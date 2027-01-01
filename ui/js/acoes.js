"use strict";
// ======================================================================
// O que o Claude propõe em "Pedir ao Claude". O fio/acoes.py confere e cada proposta vira um cartão aqui: só o clique
// grava, e dá para desfazer. Nenhuma mensagem é enviada: o rascunho fica na caixa da conversa, para a pessoa revisar.
// Uma proposta: {tipo, …, estado: feito|desfeito|cancelada|trocada, andando, erro, desfazer(), ver()}
// ======================================================================
const ESPERANDO={};      // pedido -> quem espera a resposta do Fio
let seqPedido=0;
function pedirAoFio(msg){
  return new Promise(pronto=>{
    const pedido='ac'+Date.now()+'-'+(++seqPedido);
    const t=setTimeout(()=>chegou({ok:false,error:T`O Fio não respondeu. Confira se a mudança foi feita antes de tentar de novo.`}),20000);
    const chegou=r=>{ clearTimeout(t); delete ESPERANDO[pedido]; pronto(r); };
    ESPERANDO[pedido]=chegou;
    send({...msg,pedido});
  });
}
async function feitoOuErro(msg){ const r=await pedirAoFio(msg); if(!r.ok) throw Error(erroSlack(r.error)); return r; }

// ---------- o que ele pode mudar ----------
function diaHora(t){ return diaLocal(new Date(t*1000))+'T'+hhmm(t); }
function pendenciasParaClaude(){
  const linha=(i,ate)=>({k:i.key,t:i.kind==='pessoal'?i.texto:i.tituloFila||i.texto,tipo:i.tipo,quem:i.quem||'',onde:i.kind==='pessoal'&&!i.o?'':i.onde,
    itens:itensEmTexto(i),prazo:i.prazo||null,meu:i.kind==='pessoal',ate:ate?diaHora(ate):null});
  return [...filaAgora().filter(i=>i.kind!=='cobrar').map(i=>linha(i)),...adiadosTodos().map(i=>linha(i,i.retorno))].slice(0,120);
}
// a tarefa e o pedido da mesma mensagem são uma pendência só
function pendenciasDasChaves(ks){
  const todas=[...filaAgora(),...adiadosTodos()], out=[];
  for(const k of ks){ const i=todas.find(i=>i.key===k||i.pedido?.key===k); if(i && !out.includes(i)) out.push(i); }
  return out;
}
function escolhidas(a){ return pendenciasDasChaves(a.keys).filter(i=>!a.fora?.has(i.key)); }

// ---------- em palavras ----------
const COMO_ROTINA={get claude(){ return T`O Claude escreve quando você pedir`; },texto:T`Texto pronto`,lembrete:T`Só lembra`};
function quandoTarefa(p){
  if(!p) return T`sem prazo`;
  const t=Date.parse(p.includes('T')?p:p+'T12:00')/1000;
  return p.includes('T')?T`${diaCurto(t)} às ${hhmm(t)}`:diaCurto(t);
}
function valorRotina(k,d){
  if(k==='destino') return d.destino?.nome||'';
  if(k==='repete') return d.repete&&d.hora?quandoRotina(d):d.repete?quandoRotina({...d,hora:''}).replace(/ · $/,''):'';
  if(k==='tipo') return COMO_ROTINA[d.tipo];
  if(k==='modelos') return d.modelos?.length?(d.modelos.length===1?T`1 mensagem sua`:T`${d.modelos.length} mensagens suas`):'';
  if(k==='arquivos') return d.arquivos?d.quais||T`Sim`:'';
  if(k==='projetos') return (d.projetos||[]).map(nomePasta).join(', ');
  return textoCopiar(d[k]||'');
}
const NOMES_ROTINA={nome:T`O que é`,destino:T`Para`,repete:T`Quando`,tipo:T`Como`,texto:T`Texto`,contexto:T`Contexto`,modelos:T`Modelos`,arquivos:T`Arquivos`,projetos:T`Projeto`};
function linhasAcao(a){
  if(a.tipo==='rotina'){
    const mudou=a.mudou&&new Set(a.mudou.map(k=>k==='hora'?'repete':k==='quais'?'arquivos':k)), antes=a.antes||D.rotinas?.[a.id];
    return Object.entries(NOMES_ROTINA).filter(([k])=>mudou?mudou.has(k):k!=='texto'||a.dados.tipo==='texto').map(([k,nome])=>
      [nome,valorRotina(k,a.dados),mudou&&antes?valorRotina(k,antes):'']).filter(l=>l[1]||l[2]);
  }
  if(a.tipo==='tarefa' && !a.key) return [[T`Prazo`,quandoTarefa(a.prazo)],...(a.origem?[[T`De onde veio`,[a.origem.de,label(a.origem.conv)].filter(Boolean).join(' · ')]]:[])];
  if(a.tipo==='tarefa'){
    const t=a.eraAssim||D.pessoais?.[a.key]||{};
    return a.mudou.map(k=>k==='prazo'?[T`Prazo`,quandoTarefa(a.prazo),quandoTarefa(t.prazo)]:[T`Texto`,a.texto,t.texto]);
  }
  return [];
}
function tituloAcao(a){
  const n=a.keys?.length?(a.quantas??escolhidas(a).length):0;
  switch(a.tipo){
    case 'rotina': return a.id?T`Mudar a rotina “${(a.antes||D.rotinas?.[a.id])?.nome||a.dados.nome}”`:T`Nova rotina`;
    case 'pausa': return a.sim?T`Pausar a rotina “${a.nome}”`:T`Retomar a rotina “${a.nome}”`;
    case 'tarefa': return a.key?T`Mudar a tarefa “${curto(a.antes||'',90)}”`:T`Nova tarefa: ${a.texto}`;
    case 'adiar': return (n===1?T`Adiar 1 pendência`:T`Adiar ${n} pendências`)+T` até ${quandoTarefa(diaHora(a.ate))}`;
    case 'feito': return n===1?T`Marcar 1 pendência como feita`:T`Marcar ${n} pendências como feitas`;
    case 'seguir': return T`Acompanhar ${label(a.nome)}`+(a.thread_ts?T` (só a thread)`:'');
    case 'parar': return T`Parar de acompanhar ${label(a.nome)}`+(a.titulo?' › '+a.titulo:'');
    case 'rascunho': return (a.thread_ts?T`Rascunho para a thread em ${label(a.nome)}`:T`Rascunho para ${label(a.nome)}`);
  }
}
const FEITO={rotina:a=>a.id?T`Rotina alterada`:T`Rotina criada`,pausa:a=>a.sim?T`Rotina pausada`:T`Rotina retomada`,
  tarefa:a=>a.key?T`Tarefa alterada`:T`Tarefa criada`,adiar:()=>T`Adiado`,feito:()=>T`Marcado como feito`,
  seguir:()=>T`O Claude está lendo a conversa`,parar:()=>T`Você parou de acompanhar`,rascunho:()=>T`Rascunho na caixa da conversa`};
function botaoAcao(a){
  if(a.tipo==='rotina') return a.id?T`Salvar mudança`:a.falta?.length?T`Completar`:T`Criar`;
  if(a.tipo==='rascunho') return a.trocar?T`Trocar o que está lá`:T`Pôr na conversa`;
  return {pausa:a.sim?T`Pausar`:T`Retomar`,tarefa:a.key?T`Salvar mudança`:T`Criar`,adiar:T`Adiar`,feito:T`Marcar como feitas`,seguir:T`Acompanhar`,parar:T`Parar de acompanhar`}[a.tipo];
}
const FALTA={nome:T`o nome`,destino:T`para quem`,repete:T`os dias`,hora:T`a hora`,texto:T`o texto`};
// para a próxima pergunta: "muda para as 10h" precisa saber o que foi proposto e se já valeu
function resumoAcoes(lista){
  return (lista||[]).map(a=>'- '+[tituloAcao(a),...linhasAcao(a).map(([n,v])=>n+': '+v),
    ...(a.keys?[pendenciasDasChaves(a.keys).map(i=>curto(i.tituloFila||i.texto,90)).join('; ')]:[]),a.tipo==='rascunho'?a.texto:''].filter(Boolean).join(' | ')
    +' ['+({feito:'ele confirmou',desfeito:'ele confirmou e desfez',cancelada:'ele cancelou',trocada:'trocada por outra'}[a.estado]||'ainda não confirmada')+']').join('\n');
}

// ---------- o cartão ----------
function acoesHTML(i){
  return (i.acoes||[]).map((a,n)=>{
    const dados=`data-id="${esc(i.id)}" data-n="${n}"`, aberta=!a.estado||a.estado==='desfeito', linhas=linhasAcao(a);
    const itens=a.keys&&aberta?pendenciasDasChaves(a.keys):[];
    const cancelar=`<button class="btn sm ghost" data-x="consulta-acao-cancelar" ${dados}>${T`Cancelar`}</button>`;
    const pe=a.estado==='feito'?`<span class="feita">${ICON.check} ${esc(FEITO[a.tipo](a))}</span>
        ${a.ver?`<button class="btn sm ghost" data-x="consulta-acao-ver" ${dados}>${T`Ver`}</button>`:''}
        ${a.desfazer?`<button class="btn sm ghost" data-x="consulta-acao-desfazer" ${dados}${a.andando?' disabled':''}>${T`Desfazer`}</button>`:''}`
      :a.estado==='cancelada'?`<span class="muted">${T`Cancelada`}</span>`
      :a.estado==='trocada'?`<span class="muted">${T`Trocada pela proposta mais nova`}</span>`
      :`<button class="btn sm primary" data-x="consulta-acao-fazer" ${dados}${a.andando||(a.keys&&!escolhidas(a).length)?' disabled':''}>${a.andando?'<span class="spin"></span> ':''}${botaoAcao(a)}</button>
        ${['rotina','tarefa'].includes(a.tipo)&&!a.falta?.length?`<button class="btn sm ghost" data-x="consulta-acao-editar" ${dados}${a.andando?' disabled':''}>${T`Editar`}</button>`:''}${cancelar}`;
    return `<section class="acao${aberta||a.estado==='feito'?'':' fora'}"><h4>${esc(tituloAcao(a))}</h4>
      ${linhas.length?`<dl>${linhas.map(([nome,v,antes])=>`<dt>${nome}</dt><dd>${antes?`<s>${esc(curto(antes,200))}</s> `:''}${esc(curto(v,600))||`<span class="muted">${T`nada`}</span>`}</dd>`).join('')}</dl>`:''}
      ${itens.length?`<div class="acao-itens">${itens.map(p=>`<label><input type="checkbox" data-acao-item="${esc(p.key)}" ${dados} ${a.fora?.has(p.key)?'':'checked'}${a.andando?' disabled':''}>
        <span>${esc(curto(p.tituloFila||p.texto,150))}<small>${esc([contextoAcao(p),p.pi?.txt].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>`
        :a.keys&&aberta?`<p class="muted">${T`Essas pendências já não estão na lista.`}</p>`:''}
      ${a.tipo==='rascunho'?`<div class="acao-texto body">${fmtSlack(paraSlack(emListas(a.texto),{}))}</div>`:''}
      ${aberta&&a.falta?.length?`<p class="muted">${T`Falta escolher: ${listaPalavras(a.falta.map(f=>FALTA[f]))}.`}</p>`:''}
      ${aberta&&a.trocar?`<p class="muted">${T`Esta conversa já tem um rascunho seu na caixa.`}</p>`:''}
      ${a.erro?`<p class="err" role="alert">${esc(a.erro)}</p>`:''}
      <div class="row">${pe}</div></section>`;
  }).join('');
}
function contextoAcao(p){ return [p.quem,p.kind==='pessoal'&&!p.o?'':p.onde].filter((x,n,l)=>x&&l.indexOf(x)===n&&!(n&&x==='@'+l[0])).join(' · '); }

// ---------- fazer e desfazer ----------
const CAMPOS_ROTINA=['nome','destino','repete','hora','tipo','contexto','texto','modelos','arquivos','quais','titulo','projetos','fundo'];
function camposRotina(r){ return Object.fromEntries(CAMPOS_ROTINA.map(k=>[k,r[k]])); }
function dadosRotina(a){
  if(!a.id) return camposRotina(a.dados);
  // só o que ele propôs mudar: o resto é o de agora, que pode ter mudado depois da proposta
  const atual=D.rotinas?.[a.id]; if(!atual) throw Error(T`Esta rotina já foi removida.`);
  return {...camposRotina(atual),...Object.fromEntries(a.mudou.filter(k=>CAMPOS_ROTINA.includes(k)).map(k=>[k,a.dados[k]]))};
}
async function canalDaAcao(a){
  if(a.channel) return a.channel;
  const r=await feitoOuErro({action:'canal_de',uid:a.uid});
  DMNOME[r.channel]=a.nome; a.channel=r.channel;
  return r.channel;
}
const FAZER={
  async rotina(a){
    const antes=a.id?camposRotina(D.rotinas[a.id]||{}):null, r=await feitoOuErro({action:'rotina_salvar',id:a.id||undefined,...dadosRotina(a)});
    rotinaFeita(a,r.id,antes);
  },
  async pausa(a){
    await feitoOuErro({action:'rotina_pausar',id:a.id,sim:a.sim});
    a.desfazer=()=>feitoOuErro({action:'rotina_pausar',id:a.id,sim:!a.sim}); a.ver=()=>selecionar('rotina:'+a.id);
  },
  async tarefa(a){
    const t=a.key?D.pessoais?.[a.key]:null;
    if(a.key && !t) throw Error(T`Esta tarefa já foi removida.`);
    const novo=t?{key:a.key,texto:a.texto??t.texto,prazo:'prazo' in a?a.prazo:t.prazo,passo:t.passo||'',prioridade:noFoco(t)}
      :{texto:a.texto,prazo:a.prazo,origem:a.origem,passo:'',prioridade:false};
    const r=await feitoOuErro({action:'tarefa_salvar',...novo});
    tarefaFeita(a,r.key,t);
  },
  adiar(a){
    const alvos=escolhidas(a);
    if(a.ate<=agora()) throw Error(T`Escolha um horário futuro.`);
    a.quantas=alvos.length; a.desfazer=adiarQuieto(alvos,a.ate); a.ver=()=>selecionar('lista:adiados');
  },
  feito(a){ const alvos=escolhidas(a); a.quantas=alvos.length; a.desfazer=fecharQuieto(alvos); },
  async seguir(a){
    const ch=await canalDaAcao(a);
    send({action:'seguir',channel:ch,thread_ts:a.thread_ts,name:a.nome,silencioso:true});
    a.desfazer=()=>send({action:'parar',channel:a.thread_ts?ch+':'+a.thread_ts:ch}); a.ver=()=>abrirChat(ch,{thread:a.thread_ts});
  },
  parar(a){ send({action:'parar',channel:a.chave}); a.desfazer=()=>send({action:'voltar_a_acompanhar',chave:a.chave}); },
  async rascunho(a){
    const ch=await canalDaAcao(a), c=composerPara(ch,a.thread_ts||null), texto=emListas(a.texto), antes=rascunhoDe(c);
    if(c.enviando||c.agendando) throw Error(T`Há uma mensagem saindo desta conversa. Espere um instante.`);
    if(antes?.texto?.trim() && antes.texto!==texto && !a.trocar){ a.trocar=true; return 'espera'; }
    porRascunho(c,texto,a.mencoes,true);
    a.desfazer=()=>{
      if(rascunhoDe(c)?.texto!==texto) throw Error(T`O rascunho mudou depois disso. Ele ficou como está.`);
      porRascunho(c,antes?.texto||'',antes?.mencoes,!!antes?.do_claude);
    };
    a.ver=()=>abrirChat(ch,{thread:a.thread_ts});
    dialogoConsulta.close(); a.ver();
  },
};
function rotinaFeita(a,id,antes){
  a.antes=antes;
  // volta só o que mudou aqui: o resto pode ter mudado depois
  const mudou=(a.mudou||[]).filter(k=>CAMPOS_ROTINA.includes(k));
  a.desfazer=()=>feitoOuErro(antes?{action:'rotina_salvar',id,...camposRotina(D.rotinas?.[id]||antes),...Object.fromEntries(mudou.map(k=>[k,antes[k]]))}:{action:'rotina_excluir',id});
  a.ver=()=>selecionar('rotina:'+id);
}
function tarefaFeita(a,key,antes){
  a.eraAssim=antes&&{...antes};
  a.desfazer=()=>feitoOuErro(antes?{action:'tarefa_salvar',key,texto:antes.texto,prazo:antes.prazo,passo:antes.passo||'',prioridade:noFoco(antes)}:{action:'tarefa_excluir',key});
  a.ver=()=>irItem(key);
}
function porRascunho(c,texto,mencoes,doClaude){
  c.mencoes={...mencoes};
  iniciarRascunho(c,texto); c.edicao.do_claude=doClaude; salvarRascunho(c);
  const onde=caixaDe(c), ta=onde&&$('#resp-'+onde);
  if(ta){ ta.value=texto; autoAltura(ta); pintarComposer(onde); }
}
// encerra as pendências (a tarefa leva o pedido da mesma mensagem e o lembrete) e devolve como desfazer
function fecharQuieto(alvos){
  const voltar=[];
  D.feitos??={}; const d=D.dia??={}; d.resolvidas??=[];
  for(const i of alvos){
    const cb=cobrancas()[i.ck]; if(cb) descobrar(i.ck,true);
    if(i.kind==='cobrar'){ voltar.push(()=>restaurarCobranca(cb)); continue; }
    const titulo=i.kind==='aw'?(i.de||i.quem)+(i.x?.tipo==='dm'?'':T` em ${i.onde}`):i.tituloFila||i.texto;
    [i.ok||i.key,i.pedido&&(i.pedido.ok||i.pedido.key)].filter(Boolean).forEach((key,n)=>{
      send({action:'dispensar',key,titulo:n?undefined:titulo}); D.feitos[key]=agora();
      if(!n) d.resolvidas.push({key,titulo,t:agora()});
      voltar.push(()=>desfazer(key));
    });
    if(cb) voltar.push(()=>restaurarCobranca(cb));
  }
  render(D);
  return ()=>voltar.forEach(f=>f());
}

async function fazerAcao(i,a,desfaz){
  if(a.andando) return;
  a.andando=true; a.erro=''; pintarConsulta();
  try{
    if(desfaz){ await a.desfazer(); a.estado='desfeito'; a.desfazer=a.ver=a.antes=a.eraAssim=null; delete a.quantas; a.trocar=false; }
    else if(await FAZER[a.tipo](a)!=='espera') a.estado='feito';
  }catch(e){ a.erro=e.message; }
  a.andando=false;
  if(dialogoConsulta.open) pintarConsulta();
}
function editarAcao(a){
  const pronta=fn=>(...x)=>{ fn(...x); a.estado='feito'; a.erro=''; if(dialogoConsulta.open) pintarConsulta(); };
  if(a.tipo==='rotina'){
    const antes=a.id?camposRotina(D.rotinas[a.id]||{}):null;
    abrirEditorRotina({...dadosRotina(a),id:a.id||undefined},null,pronta((id,dados)=>{ Object.assign(a.dados,dados); a.falta=[];
      if(a.id) a.mudou=CAMPOS_ROTINA.filter(k=>JSON.stringify(antes[k])!==JSON.stringify(a.dados[k])); rotinaFeita(a,id,antes); }));
  }else{
    const t=a.key?D.pessoais?.[a.key]:null;
    abrirEditorTarefa(t?{...t,kind:'pessoal',texto:a.texto??t.texto,prazo:'prazo' in a?a.prazo:t.prazo}:{texto:a.texto,prazo:a.prazo,origem:a.origem},null,
      pronta((key,dados)=>{ Object.assign(a,dados); if(a.key) a.mudou=['texto','prazo'].filter(k=>(t[k]||null)!==(a[k]||null)); tarefaFeita(a,key,t); }));
  }
}
function acaoDoCartao(qual,t){
  const i=CONSULTA.itens.find(x=>x.id===t.dataset.id), a=i?.acoes?.[+t.dataset.n]; if(!a) return;
  if(qual==='fazer') a.falta?.length?editarAcao(a):fazerAcao(i,a);
  else if(qual==='editar'){ try{ editarAcao(a); }catch(e){ a.erro=e.message; pintarConsulta(); } }
  else if(qual==='desfazer') fazerAcao(i,a,true);
  else if(qual==='cancelar'){ a.estado='cancelada'; pintarConsulta(); }
  else if(qual==='ver'){ dialogoConsulta.close(); a.ver(); }
}
// uma correção ("muda para as 10h") aposenta a proposta anterior que ainda esperava o clique
function aposentarPropostas(atual){
  for(const n of atual.acoes) if(n.troca){
    const velha=CONSULTA.itens.filter(i=>i!==atual && i.perfil===atual.perfil).flatMap(i=>i.acoes||[])
      .filter(a=>a.tipo===n.tipo && (!a.estado||a.estado==='desfeito')).at(-1);
    if(velha) velha.estado='trocada';
  }
}
