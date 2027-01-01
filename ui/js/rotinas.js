"use strict";
// Rotinas: mensagens que você manda de tempos em tempos para alguém, um canal ou um grupo.
// O Fio lembra no dia. O texto só é escrito, e a mensagem só sai, quando você pede aqui.
// As datas (a vez que espera, a próxima) vêm prontas de fio/rotinas.py.
const CADAS={uteis:T`Dias úteis`,dia:T`Todos os dias`,semana:T`Toda semana`,mes:T`Todo mês`};
const SEMANA=[1,2,3,4,5,6,0];
function rotinas(){ return Object.values(D.rotinas||{}); }
function rotinasEsperando(){
  return rotinas().filter(r=>r.vez).sort((a,b)=>(a.vez+a.hora).localeCompare(b.vez+b.hora));
}
function diaRotina(iso){
  const p=prazoInfo(iso);
  return p.cls==='late'?rel(new Date(iso+'T12:00').getTime()/1000):p.txt;
}
function quandoRotina(r){
  const {cada,dias,dia}=r.repete;
  const txt=cada==='uteis'?T`dias úteis`:cada==='dia'?T`todos os dias`
    :cada==='mes'?(dia===31?T`último dia do mês`:T`todo dia ${dia}`)
    :listaPalavras(SEMANA.filter(d=>dias.includes(d)).map(d=>DIAS[d]));
  return txt+' · '+r.hora;
}
function avatarRotina(d,cls=''){
  const c=conversa(d.channel), foto=d.tipo==='dm'?c?.avatar||pessoaPorId(d.uid)?.avatar:null;
  return avatar(foto,d.nome,cls,d.tipo==='dm'?'':d.tipo);
}
// Uma linha da lista, igual em Rotinas e em Meu dia.
function linhaRotina(r){
  const quando=r.atrasada?`<span class="quando late">${esc(diaRotina(r.vez))}</span>`
    :r.vez?`<span class="quando today">${esc(r.hora)}</span>`
    :r.pausada||!r.proxima?'':`<span class="quando">${esc(diaRotina(r.proxima))}</span>`;
  const rascunho=D.rascunhos?.['r:'+r.id]?.texto?T` · rascunho salvo`:'';
  return `<button class="linha-rotina" data-sel="rotina:${esc(r.id)}">${avatarRotina(r.destino)}
    <span class="tx"><b>${esc(r.nome)}</b><small>${esc(r.destino.nome)} · ${esc(quandoRotina(r))}${rascunho}</small></span>${quando}</button>`;
}
function rotinasDoDia(exceto){
  const rs=rotinasEsperando().filter(r=>r.id!==exceto?.id);
  return !rs.length?'':`<section class="rotinas-dia"><div class="rotulo-fio">${T`Rotinas de hoje`} <span>${rs.length}</span></div>
    <div class="cartao">${rs.map(r=>linhaRotina(r)).join('')}</div></section>`;
}
// Para não começar do zero. O que está entre colchetes é da pessoa: a rotina não é salva com ele no contexto.
const EXEMPLOS_ROTINA=[
  {id:'status',nome:T`Status do projeto`,quando:T`Para o cliente, toda sexta`,dias:[5],hora:'16:00',tipo:'claude',
    contexto:T`Status do projeto [nome do projeto] para [nome do cliente]. Comece com uma frase sobre como o projeto está. Depois, duas listas curtas: o que foi feito nesta semana e os próximos passos. Escreva simples, sem termos técnicos. Se algo depende do cliente, diga o quê. Não prometa datas que eu não informar.`},
  {id:'resumo',nome:T`Resumo da minha semana`,quando:T`Para quem lidera você, toda sexta`,dias:[5],hora:'17:00',tipo:'claude',
    contexto:T`Resumo da minha semana para [nome de quem me lidera]. Até cinco tópicos curtos: o que entreguei, o que está em andamento e o que travou, com o motivo. Se eu precisar de uma decisão, deixe para o fim, bem claro.`},
  {id:'aviso',nome:T`Aviso da reunião`,quando:T`Para o canal da equipe, toda segunda`,dias:[1],hora:'09:00',tipo:'texto',
    texto:T`Bom dia! Nossa reunião é hoje às [[hora]]. Se tiver algo para a pauta, responda aqui.`},
];
function rotinaDeExemplo(id){
  const e=EXEMPLOS_ROTINA.find(e=>e.id===id); if(!e) return;
  abrirEditorRotina({nome:e.nome,repete:{cada:'semana',dias:e.dias},hora:e.hora,tipo:e.tipo,contexto:e.contexto,texto:e.texto});
}
function exemplosHTML(){
  return `<section class="exemplos-rotina"><h3 class="rotulo-fio">${T`Comece por um exemplo`}</h3><div class="cartao">${EXEMPLOS_ROTINA.map(e=>`<div class="exemplo-rotina">
    <span class="tx"><b>${esc(e.nome)}</b><small>${esc(e.quando)}</small><span class="trecho">${esc((e.contexto||e.texto).replace(/\[\[|\]\]/g,x=>x[0]))}</span></span>
    <button class="btn sm" data-x="rotina-exemplo" data-id="${e.id}">${T`Usar`}</button></div>`).join('')}</div></section>`;
}
function renderRotinas(M){
  const todas=rotinas().sort((a,b)=>String(a.proxima).localeCompare(String(b.proxima))||a.nome.localeCompare(b.nome));
  const secao=(nome,lista)=>!lista.length?'':`<section><h3 class="rotulo-fio">${nome} <span>${lista.length}</span></h3><div class="cartao">${lista.map(r=>linhaRotina(r)).join('')}</div></section>`;
  const nova=`<button class="btn primary" data-x="rotina-nova">${ICON.plus} ${T`Nova rotina`}</button>`;
  manterRolagem(M,()=>{M.innerHTML=`<div class="home rotinas"><div class="titulo-fila"><div><h2>${T`Rotinas`}</h2>
    <p class="resumo-fila">${T`O Fio lembra no dia. A mensagem só é escrita e enviada quando você pede.`}</p></div>${todas.length?nova:''}</div>
    ${secao(T`Esperando você`,rotinasEsperando())}
    ${secao(T`Próximas`,todas.filter(r=>!r.vez&&!r.pausada))}
    ${secao(T`Pausadas`,todas.filter(r=>r.pausada))}
    ${todas.length?'':`<div class="sem-itens"><strong>${T`Nenhuma rotina ainda`}</strong>
      <span>${T`Crie uma para o que você sempre manda: o resumo da semana, a planilha do mês, o aviso de segunda.`}</span>${nova}</div>${exemplosHTML()}`}</div>`;});
}

// ======================================================================
// a rotina aberta
// ======================================================================
function vezAberta(r){ return r.vez||(UI.rotAdiantar===r.id?r.proxima:null); }
function composerRotina(r){
  const k='r:'+r.id, c=COMP[k]??={ch:null,th:null,rotina:r.id,arquivos:[],mencoes:{},armado:false,enviando:false};
  c.ch=r.destino.channel; c.data=vezAberta(r); c.tituloHoje=r.titulo_hoje||r.titulo||'';
  return c;
}
function renderRotina(M,id){
  const r=D.rotinas?.[id];
  if(!r){ selecionar('lista:rotinas'); return; }
  const data=vezAberta(r), marca=[id,data,r.tipo,r.destino.channel,r.titulo_hoje||r.titulo||'',r.fundo,...(r.projetos||[])].join('|');
  // O que se digita fica montado: a sincronização só troca os pedaços em volta.
  if($('#tela-rotina')?.dataset.marca!==marca){
    const escreve=data && r.tipo!=='lembrete', claude=r.tipo==='claude', pedir='<div id="rot-feito"></div><div id="rot-pedir"></div>';
    M.innerHTML=`<div class="home rotina" id="tela-rotina" data-marca="${esc(marca)}">
      <button class="btn ghost sm volta-rotina" data-sel="lista:rotinas">${ICON.voltar} ${T`Rotinas`}</button>
      <div id="rot-cab"></div><div id="rot-estado"></div>
      <div class="partes-rotina"><div>${!escreve?'':`${claude?`<section class="entra-rotina"><label class="rotulo-fio" for="rot-notas">${T`O que entra desta vez`} <span>${T`opcional`}</span></label>
          <div class="cartao"><textarea id="rot-notas" class="campo-rotina" rows="3" maxlength="4000" placeholder="${T`Conte os fatos de hoje em poucas palavras. O Claude escreve no formato de sempre.`}"></textarea>${pedir}</div></section>`:''}
        <section class="mensagem-rotina">${DENTRO?`<h3 class="rotulo-fio">${T`Mensagem`}</h3>`:''}
          <div class="cartao">${claude?'':pedir}<div id="rot-arq"></div><div id="rot-thread"></div>${composerHTML('rotina')}</div></section>`}
        <div id="rot-fim"></div></div><div id="rot-base"></div></div></div>`;
    M.dataset.tela=UI.sel; M._html=null;
    if(escreve){
      prepararComposer('rotina',r.destino.channel,null,composerRotina(r));
      const n=$('#rot-notas');
      if(n){ n.value=UI.rotNotas?.[id]?.data===data?UI.rotNotas[id].texto:'';
        n.oninput=()=>{ (UI.rotNotas??={})[id]={data,texto:n.value}; }; }
      verTrabalho(r,data);
    }
  }
  if($('#resp-rotina')) pintarComposer('rotina');
  pintarRotina(r);
}
function estadoRotina(r){
  const hoje=diaLocal(), v=r.vezes[hoje];
  if(r.pausada) return [T`Pausada`,T`O Fio não vai lembrar até você retomar.`];
  if(r.vez) return r.atrasada?[T`Era para ${diaRotina(r.vez)}, às ${r.hora}`,T`Ainda dá para enviar, ou pule e espere a próxima.`,'late']
    :[T`Hoje, às ${r.hora}`,'','today'];
  const prox=r.proxima?T`Próxima: ${diaRotina(r.proxima)}, às ${r.hora}`:'';
  if(vezAberta(r)) return [T`Adiantando a de ${diaRotina(r.proxima)}`,''];
  if(v) return [{enviada:T`Enviada hoje às ${hhmm(v.t)}`,agendada:T`Agendada para ${quandoFuturo(v.quando||v.t)}`,feita:T`Feita hoje`,pulada:T`Pulada hoje`}[v.como],prox,'ok'];
  return [prox,''];
}
function cabRotina(r){
  return `<div class="titulo-fila cab-rotina">${avatarRotina(r.destino,'lg')}
    <div class="tx"><h2>${esc(r.nome)}</h2><p class="resumo-fila">${r.destino.channel?`<button class="link-rotina" data-abrir="${esc(r.destino.channel)}" title="${T`Abrir a conversa`}">${esc(r.destino.nome)}</button>`:esc(r.destino.nome)} · ${esc(quandoRotina(r))}</p></div>
    <div class="row"><button class="btn sm ghost" data-x="rotina-editar">${ICON.pen} ${T`Editar`}</button>
      <button class="btn sm ghost" data-x="rotina-pausar">${r.pausada?T`${ICON.refresh} Retomar`:T`${ICON.pausa} Pausar`}</button></div></div>`;
}
function vezRotina(r){
  const [titulo,texto,cls]=estadoRotina(r), aberta=vezAberta(r), feita=!aberta && r.vezes[diaLocal()];
  const rever=!feita?'':feita.como==='agendada'
    ?`<button class="btn sm ghost" data-sel="lista:rascunhos">${T`Rascunhos e agendadas`}</button>`
    :`<button class="btn sm ghost" data-x="rotina-desfazer">${feita.como==='enviada'?T`Reabrir`:T`Desfazer`}</button>`;
  return `<div class="estado-rotina"><span class="${cls||''}">${esc(titulo)}</span>${texto?`<span class="muted">${esc(texto)}</span>`:''}
    ${rever}
    ${!aberta&&!r.pausada&&r.proxima&&r.tipo!=='lembrete'?`<button class="btn sm ghost" data-x="rotina-adiantar">${T`Adiantar a próxima`}</button>`:''}</div>`;
}
function pintarRotina(r){
  const aberta=vezAberta(r);
  atualizarTrecho($('#rot-cab'),cabRotina(r));
  atualizarTrecho($('#rot-estado'),vezRotina(r));
  if($('#rot-pedir')){ pedirNaRotina(r); pintarTrabalho(r); }
  atualizarTrecho($('#rot-fim'),!aberta?'':`<div class="row fim-rotina">
    ${r.tipo==='lembrete'?`<button class="btn primary" data-x="rotina-feita">${ICON.check} ${T`Marcar como feita`}</button>
      ${r.destino.channel?`<button class="btn" data-abrir="${esc(r.destino.channel)}">${T`Abrir a conversa`}</button>`:''}`
      :`<button class="btn sm ghost" data-x="rotina-feita" title="${T`Você já mandou por outro lugar`}">${ICON.check} ${T`Já mandei`}</button>`}
    <button class="btn sm ghost" data-x="rotina-pular">${T`Pular desta vez`}</button></div>`);
  atualizarTrecho($('#rot-base'),baseRotina(r));
}
function vezesRotina(r){ return Object.entries(r.vezes).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,6); }
function comoFoi(v){ return {enviada:T`Enviada`,agendada:T`Agendada`,feita:T`Feita`,pulada:T`Pulada`}[v.como]||''; }
function baseRotina(r){
  const modelos=r.modelos||[], vezes=vezesRotina(r);
  const arquivos=l=>l?.length?`<small>${ICON.clip}${esc(l.join(', '))}</small>`:'';
  return `${r.contexto?`<section><h3 class="rotulo-fio">${T`Contexto`}</h3><p class="texto-rotina">${esc(r.contexto)}</p></section>`:''}
    ${modelos.length?`<section><h3 class="rotulo-fio">${T`Modelos`} <span>${modelos.length}</span></h3>${modelos.map(m=>
      `<div class="modelo-rotina"><small>${esc(quandoCurto(m.ts))}</small><p class="texto-rotina">${esc(curto(m.texto,420))}</p>${arquivos(m.arquivos)}</div>`).join('')}</section>`:''}
    ${vezes.length?`<section><h3 class="rotulo-fio">${T`Últimas vezes`}</h3>${vezes.map(([dia,v])=>{
      const dentro=`<span>${esc(diaRotina(dia))}</span><span class="tx"><b>${comoFoi(v)}</b>${v.texto?` · ${esc(curto(textoPlano(v.texto),130))}`:''}</span>`;
      return v.ts&&r.destino.channel?`<button class="vez-rotina" ${attrAlvo({channel:r.destino.channel,thread:v.th,msg:v.ts})} title="${T`Ver a mensagem`}">${dentro}</button>`:`<div class="vez-rotina">${dentro}</div>`;
    }).join('')}</section>`:''}`;
}
// O que foi feito nas pastas do projeto desde o último envio, e a thread de hoje. O Fio só lê, e lê aqui no
// computador: nada vai para o Claude antes do botão.
function verTrabalho(r,data,desde){
  if(!r.projetos?.length && !r.titulo) return;
  const tudo=UI.rotFeito??={}, chave=JSON.stringify([data,r.destino.channel,r.titulo_hoje||r.titulo,r.fundo,r.projetos]), antes=tudo[r.id];
  if(desde===undefined && antes?.chave===chave && (antes.lendo||agora()-antes.t<60)) return;
  const mesmo=antes?.chave===chave;
  desde=desde===undefined?(mesmo?antes.desde:null):desde;
  tudo[r.id]={chave,desde,lendo:true,pedido:'f'+Date.now()+'-'+(++seqRascunho),fora:mesmo?antes.fora:new Set(),incluir:mesmo?antes.incluir:new Set(),semProjeto:mesmo?antes.semProjeto:new Set(),todos:mesmo&&antes.todos,r:mesmo?antes.r:null,t:agora()};
  send({action:'rotina_conferir',id:r.id,data,desde,pedido:tudo[r.id].pedido});
}
function trabalhoLido(res){
  const e=Object.values(UI.rotFeito||{}).find(x=>x.pedido===res.pedido); if(!e) return;
  Object.assign(e,{lendo:false,r:res,t:agora()});
  // o trabalho novo de um projeto desmarcado chega desmarcado
  for(const i of res.itens||[]) if(e.semProjeto.has(i.projeto) || (i.revisar && !e.incluir.has(i.id))) e.fora.add(i.id);
  const r=D.rotinas?.[res.id]; if(r && UI.sel==='rotina:'+r.id && $('#rot-feito')) pintarTrabalho(r);
}
// Os projetos encontrados desta vez: um clique tira ou devolve um inteiro. O que só teve arquivo mexido pede uma linha sua.
function projetosDaVez(x,e){
  const ps=x.projetos||[];
  if(ps.length===1 && ps[0].raiz && !ps[0].arquivos) return '';
  const linha=p=>{
    const nome=`<b>${esc(p.nome)}</b>${p.novo?` <i title="${T`Sem trabalho seu ali antes do último envio`}">${T`novo`}</i>`:''}`;
    if(p.arquivos){
      const n=p.arquivos>1000?T`mais de 1.000 arquivos mexidos`:p.arquivos===1?T`1 arquivo mexido`:T`${p.arquivos} arquivos mexidos`;
      return `<div class="projeto-vez so-arquivos">${ICON.pasta}<span>${nome}<small title="${esc(p.ultimo||'')}">${esc(n)}${T`, sem pedido nem commit`} · ${esc(quandoCurto(p.t))}</small></span>
        <button class="btn sm ghost" data-x="rotina-contar" data-nome="${esc(p.nome)}">${T`Contar o que foi feito`}</button></div>`;
    }
    const dele=(x.itens||[]).filter(i=>i.projeto===p.nome), dentro=dele.filter(i=>!e.fora.has(i.id)).length;
    const conta=[p.pedidos?p.pedidos===1?T`1 pedido`:T`${p.pedidos} pedidos`:'',p.commits?p.commits===1?T`1 commit`:T`${p.commits} commits`:'',quandoCurto(p.t)];
    return `<label class="projeto-vez"><input type="checkbox" data-feito-projeto="${esc(p.nome)}" ${dentro?'checked':''} ${dentro&&dentro<dele.length?'data-parte':''}>
      <span>${nome}<small>${p.solto?T`sem projeto certo`+' · ':''}${esc(conta.filter(Boolean).join(' · '))}</small></span></label>`;
  };
  return ps.length?`<div class="projetos-vez">${ps.map(linha).join('')}</div>`:'';
}
function campoDesde(ts){ return `<label class="muted">${T`desde`} <input type="date" id="rot-desde" value="${diaLocal(new Date(ts*1000))}" max="${diaLocal()}"></label>`; }
function pintarTrabalho(r){
  const e=UI.rotFeito?.[r.id], x=e?.r, el=$('#rot-feito'); if(!el) return;
  if(!r.projetos?.length) atualizarTrecho(el,'');
  else if(!x) atualizarTrecho(el,`<p class="muted lendo-rotina"><span class="spin"></span> ${T`Lendo o que foi feito nos projetos…`}</p>`);
  else if(!x.ok) atualizarTrecho(el,`<p class="warn lendo-rotina">${T`Não consegui ler os projetos.`} ${esc(x.error||'')}</p>`);
  else{
    const itens=x.itens||[], dentro=itens.filter(i=>!e.fora.has(i.id)).length, mostra=e.todos?itens:itens.slice(0,5);
    atualizarTrecho(el,`<div class="cab-feito"><span class="rotulo-fio">${T`Feito nos projetos`}${itens.length?` <span>${dentro===itens.length?itens.length:T`${dentro} de ${itens.length}`}</span>`:''}</span>
        ${campoDesde(x.desde||agora())}${e.lendo?'<span class="spin"></span>':''}</div>
      ${(x.faltam||[]).map(p=>`<p class="warn">${T`Não achei a pasta ${esc(caminhoCurto(p))}.`}</p>`).join('')}
      ${x.fontes?.length?`<p class="muted">${T`Fontes locais`} · ${esc(x.fontes.join(' · '))}</p>`:''}
      ${projetosDaVez(x,e)}
      ${itens.length?`<p class="muted">${itens.some(i=>i.revisar)?T`Marque as menções de outras pastas que você quer incluir.`:T`Desmarque o que não deve entrar.`}${x.cortados?' '+T`Mostro os ${itens.length} mais novos; ${x.cortados} ficaram de fora.`:''}</p>
        <div class="itens-feito">${mostra.map(i=>`<label class="item-feito${i.revisar?' sugerido':''}"><input type="checkbox" data-feito="${esc(i.id)}" ${e.fora.has(i.id)?'':'checked'}>
          <span><span class="tx">${esc(i.titulo)}</span><small>${esc([quandoCurto(i.t),i.onde,i.tipo==='commit'?T`commit`:i.agente,i.autor,i.revisar?T`Menção em outra pasta`:''].filter(Boolean).join(' · '))}</small></span></label>`).join('')}</div>
        ${itens.length>5?`<button class="btn sm ghost" data-x="rotina-feitos">${e.todos?T`Mostrar menos`:T`Ver todos (${itens.length})`}</button>`:''}`
      :`<p class="muted">${T`Nenhum pedido ou commit do projeto encontrado neste computador desde ${esc(quandoCurto(x.desde))}.`}</p>`}`);
    $$('[data-parte]',el).forEach(c=>c.indeterminate=true);
  }
  const elThread=$('#rot-thread');
  if(!r.titulo){ atualizarTrecho(elThread,''); return; }
  const c=UI.comp.rotina, th=threadRevisada(c), t=th&&x.thread;
  if(c?.armado) pintarComposer('rotina');  // uma nova consulta pode mudar o destino da confirmação
  const aviso=e?.lendo?T`Conferindo a thread…`:th===false?T`Não consegui conferir a thread.`
    :t?(t.eu?T`Vai na thread que você abriu às ${esc(hhmm(t.t))}.`:T`Vai na thread que ${esc(t.de||T`alguém`)} abriu às ${esc(hhmm(t.t))}.`)
    :T`Ao enviar, abre a thread “${esc(textoPlano(r.titulo_hoje||r.titulo))}” e coloca o texto dentro.`;
  atualizarTrecho(elThread,`<div class="arq-rotina">${ICON.thread}<span>${aviso}</span>
    ${e?.lendo?'<span class="spin"></span>':t?`<button class="btn sm ghost" ${attrAlvo({channel:r.destino.channel,thread:t.ts})}>${T`Ver`}</button>`
      :`<button class="btn sm ghost" data-x="rotina-rever-thread">${T`Conferir de novo`}</button>`}</div>`);
}
// false bloqueia o envio. null só autoriza abrir um título depois de conferir o canal.
function threadRevisada(c){
  if(!c?.tituloHoje) return null;
  const e=UI.rotFeito?.[c.rotina], x=e?.r;
  if(e?.lendo || !x?.ok || 'thread_erro' in x) return false;
  return x.thread===null?null:x.thread?.ts||false;
}
function reverThreadRotina(c){
  const r=D.rotinas?.[c?.rotina], e=UI.rotFeito?.[c?.rotina];
  if(!r?.titulo) return;
  if(e) e.t=0;
  if(UI.sel!=='rotina:'+r.id || !$('#rot-thread')) return;
  verTrabalho(r,vezAberta(r),e?.desde||null);
  pintarTrabalho(r);
}
function caminhoCurto(p){ return String(p||'').replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/]|$)/,'~'); }
function nomePasta(p){ return String(p||'').split(/[\\/]/).filter(Boolean).pop()||p; }
function pedirNaRotina(r){
  const c=UI.comp.rotina, ta=$('#resp-rotina'), ocupado=D.ocupado?.['r:'+r.id], tem=!!ta?.value.trim();
  const trocar=armado('rot-trocar');
  const rotulo=trocar?T`Trocar o texto que está na caixa`:r.tipo==='texto'?T`Usar o texto pronto`:tem?T`Escrever de novo`:T`Escrever com o Claude`;
  atualizarTrecho($('#rot-pedir'),`<div class="row pedir-rotina"><button class="btn ${tem&&!trocar?'':trocar?'danger':'primary'}" data-x="rotina-escrever" ${ocupado?'disabled':''}>
    ${ocupado?`<span class="spin"></span> ${T`Escrevendo…`}`:(r.tipo==='texto'?ICON.pronta:ICON.spark)+' '+rotulo}</button>
    ${tem||ocupado?'':`<span class="muted">${r.tipo==='texto'?T`Ou escreva direto na caixa.`:T`Ou escreva você na caixa.`}</span>`}</div>${ocupado?trabalhando(T`O Claude está escrevendo a mensagem`,T`Ela aparece na caixa para você revisar. Nada é enviado sozinho.`):''}`);
  atualizarTrecho($('#rot-arq'),!r.arquivos?'':c.arquivos.length?`<div class="arq-rotina ok">${ICON.check}<span>${c.arquivos.length===1?T`1 arquivo anexado`:T`${c.arquivos.length} arquivos anexados`}</span></div>`
    :`<div class="arq-rotina">${ICON.clip}<span>${T`Esta mensagem leva arquivos${r.quais?': '+esc(r.quais):''}`}</span><button class="btn sm" data-fer="anexar" data-onde="rotina">${T`Anexar`}</button></div>`);
}
// Menções fora da pasta precisam de seleção positiva, inclusive se os arquivos mudarem antes do clique.
function selecaoTrabalho(e){
  const sugestoes=new Set((e?.r?.itens||[]).filter(i=>i.revisar).map(i=>i.id));
  const fora=[...(e?.fora||[])].filter(id=>!sugestoes.has(id));
  return {desde:e?.desde||null,fora:[...fora,...(e?.semProjeto||[])],incluir:[...(e?.incluir||[])].filter(id=>sugestoes.has(id))};
}
function escreverRotina(instrucao){
  const c=UI.comp.rotina, ta=$('#resp-rotina'), r=c&&D.rotinas?.[c.rotina]; if(!r||!ta) return;
  if(r.tipo==='texto' && !instrucao){ ta.value=r.texto; digitou('rotina'); ta.focus(); return; }
  salvarRascunho(c);
  send({action:'rotina_escrever',id:r.id,notas:$('#rot-notas')?.value||'',arquivos:c.arquivos.map(a=>a.nome),
    instrucao:instrucao||null,texto:ta.value,revisao:rascunhoDe(c)?.revisao||'',
    ...selecaoTrabalho(UI.rotFeito?.[r.id])});
  (D.ocupado??={})['r:'+r.id]='escrevendo';
  pintarComposer('rotina'); pedirNaRotina(r);
}
// Antes de sair: as lacunas que o Claude deixou e o arquivo que costuma ir junto.
function conferirRotina(c,txt){
  if(threadRevisada(c)===false){
    toast(UI.rotFeito?.[c.rotina]?.lendo?T`Conferindo a thread…`:T`Não consegui conferir a thread.`);
    return false;
  }
  const lacuna=/\[\[[^\]]*\]\]/.exec(txt), ta=$('#resp-rotina');
  if(lacuna){
    toast(T`Falta completar: ${lacuna[0].slice(2,-2)}`);
    const i=ta.value.indexOf(lacuna[0]); ta.focus(); ta.setSelectionRange(i,i+lacuna[0].length);
    return false;
  }
  const r=D.rotinas?.[c.rotina];
  if(r?.arquivos && !c.arquivos.length && !c.semArquivo){
    c.semArquivo=true;
    toast(T`Esta mensagem costuma levar arquivos e nenhum foi anexado. Para mandar assim mesmo, envie de novo.`);
    return false;
  }
  return true;
}
function marcarVez(como,data){
  const r=D.rotinas?.[UI.sel?.slice(7)]; if(!r) return;
  data??=vezAberta(r); if(!data) return;
  const c=COMP['r:'+r.id];
  if(como==='pulada'||como==='feita'){
    if(c){ clearTimeout(c.timerSalvar); c.edicao=null; c.servidor=''; c.arquivos=[]; }
    if(D.rascunhos) delete D.rascunhos['r:'+r.id];
    toast(como==='pulada'?T`Pulada desta vez`:T`Rotina marcada como feita`,[{t:T`Desfazer`,fn:()=>send({action:'rotina_vez',id:r.id,data,como:null})}]);
  }
  if(UI.rotNotas) delete UI.rotNotas[r.id];
  if(UI.rotFeito) delete UI.rotFeito[r.id];
  UI.rotAdiantar=null;
  send({action:'rotina_vez',id:r.id,data,como});
}
function acaoRotina(a,t){
  const r=D.rotinas?.[UI.sel?.startsWith('rotina:')?UI.sel.slice(7):''];
  if(a==='rotina-nova') return abrirEditorRotina();
  if(a==='rotina-exemplo') return rotinaDeExemplo(t.dataset.id);
  if(!r) return;
  if(a==='rotina-editar') abrirEditorRotina(r);
  else if(a==='rotina-pausar') send({action:'rotina_pausar',id:r.id,sim:!r.pausada});
  else if(a==='rotina-adiantar'){ UI.rotAdiantar=r.id; renderMain(); }
  else if(a==='rotina-feita') marcarVez('feita');
  else if(a==='rotina-pular') marcarVez('pulada');
  else if(a==='rotina-desfazer') marcarVez(null,diaLocal());
  else if(a==='rotina-rever-thread') reverThreadRotina(UI.comp.rotina);
  else if(a==='rotina-feitos'){ const e=UI.rotFeito?.[r.id]; if(e){ e.todos=!e.todos; pintarTrabalho(r); $('[data-x="rotina-feitos"]')?.focus({preventScroll:true}); } }
  else if(a==='rotina-contar'){
    // a linha começa com o nome do projeto, no campo do que entra desta vez
    const n=$('#rot-notas'), inicio=t.dataset.nome+': '; if(!n) return;
    const ja=n.value.split('\n').findIndex(l=>l.startsWith(inicio.trim()));
    if(ja<0) n.value=(n.value.trimEnd()?n.value.trimEnd()+'\n':'')+inicio;
    n.dispatchEvent(new Event('input',{bubbles:true}));
    const fim=ja<0?n.value.length:n.value.split('\n').slice(0,ja+1).join('\n').length;
    n.focus(); n.setSelectionRange(fim,fim); n.scrollIntoView({block:'center'});
  }
  else if(a==='rotina-escrever'){
    // o que você digitou não some num clique só; a sugestão do Claude pode ser refeita direto
    const c=UI.comp.rotina, meu=$('#resp-rotina').value.trim() && !c.doClaude;
    if(meu && !armado('rot-trocar')){ armar('rot-trocar',()=>{ const x=D.rotinas?.[r.id]; if(x && $('#rot-pedir')) pedirNaRotina(x); }); return; }
    UI.armado=null; escreverRotina();
  }
}

document.addEventListener('change',e=>{
  const t=e.target, r=D?.rotinas?.[UI.sel?.startsWith('rotina:')?UI.sel.slice(7):''], x=r&&UI.rotFeito?.[r.id];
  if(!x) return;
  const nome=t.dataset.feitoProjeto;
  function marcar(i){
    if(!i) return;
    x.fora[t.checked?'delete':'add'](i.id);
    if(i.revisar) x.incluir[t.checked?'add':'delete'](i.id);
  }
  if(nome!==undefined){
    x.semProjeto[t.checked?'delete':'add'](nome);
    for(const i of x.r?.itens||[]) if(i.projeto===nome && (!t.checked || !i.revisar)) marcar(i);
    pintarTrabalho(r); $$('[data-feito-projeto]').find(c=>c.dataset.feitoProjeto===nome)?.focus({preventScroll:true});
  }
  else if(t.dataset.feito){
    marcar(x.r?.itens?.find(i=>i.id===t.dataset.feito));
    if(t.checked) x.semProjeto.delete(x.r?.itens?.find(i=>i.id===t.dataset.feito)?.projeto);
    pintarTrabalho(r); $(`[data-feito="${t.dataset.feito}"]`)?.focus({preventScroll:true}); }
  else if(t.id==='rot-desde' && t.value){ verTrabalho(r,vezAberta(r),t.value); pintarTrabalho(r); }
});

// ======================================================================
// criar e editar
// ======================================================================
const editorRotina=$('#editor-rotina');
let ER=null;     // {id, destino, cada, dias, tipo, modelos, achadas, pedido, salvando}
// r sem id: uma rotina nova já preenchida (a proposta do Claude). depois(id, dados): quando salvar
function abrirEditorRotina(r=null,de=null,depois=null){
  const rep=r?.repete||{}, velha=!!r?.id;
  ER={id:r?.id,destino:r?.destino||de?.destino||null,cada:rep.cada||'semana',dias:new Set(rep.dias||[new Date().getDay()]),tipo:r?.tipo||'claude',
    modelos:(r?.modelos||(de?.modelo?[de.modelo]:[])).slice(),achadas:null,salvando:false,
    projetos:(r?.projetos||[]).slice(),fundo:!!r?.fundo,pastas:null,escolhendo:false,quem:mencoesDe(r?.titulo),depois};
  $('#titulo-rotina').textContent=velha?T`Editar rotina`:T`Nova rotina`;
  $('#fechar-rotina').innerHTML=ICON.x;
  $('#rot-nome').value=r?.nome||'';
  $('#rot-busca').value='';
  $('#rot-dia').innerHTML=Array.from({length:31},(_,i)=>`<option value="${i+1}">${i===30?T`Último dia`:T`Dia ${i+1}`}</option>`).join('');
  $('#rot-dia').value=String(rep.dia||Math.min(31,new Date().getDate()));
  $('#rot-hora').value=r?.hora||'09:00';
  $('#rot-contexto').value=r?.contexto||'';
  $('#rot-texto').value=r?.texto||'';
  $('#rot-arquivos').checked=r?!!r.arquivos:!!de?.modelo?.arquivos.length;
  $('#rot-quais').value=r?.quais||'';
  $('#rot-titulo').value=textoCopiar(r?.titulo||''); $('#rot-na-thread').checked=!!r?.titulo; $('#rot-pasta').value='';
  if(!velha && ER.modelos[0]) verModelo(ER.modelos[0]);
  $('#erro-rotina').textContent='';
  $('#excluir-rotina').hidden=!velha||!!depois; $('#excluir-rotina').textContent=T`Excluir`;
  $('#salvar-rotina').textContent=velha?T`Salvar`:T`Criar rotina`;
  $('#salvar-rotina').disabled=false;
  if(!ESC.usuarios.length && !ESC.pedido && D.slack_ok){ ESC.pedido=true; send({action:'escrita'}); }
  pintarEditorRotina();
  editorRotina.showModal();
  $('.corpo-editor',editorRotina).scrollTop=0;
  $('#rot-nome').focus({preventScroll:true});
}
// "Criar rotina com esta mensagem": já vem com o destino e a mensagem como modelo.
function rotinaDaMensagem({m,ch}){
  const c=conversa(ch), nome=nomeConversa(ch);
  abrirEditorRotina(null,{destino:{channel:ch,uid:c?.tipo==='dm'?c.user:null,nome,tipo:c?.tipo||tipoDe(nome)},
    modelo:{ts:m.ts,texto:textoCopiar(m.text||''),arquivos:(m.arquivos||[]).map(f=>f.nome).filter(Boolean),
      th:m.thread_ts&&m.thread_ts!==m.ts?m.thread_ts:null,mencoes:mencoesDe(m.text)}});
}
function pintarEditorRotina(){
  if(!ER) return;
  const escolhas=(id,ops,atual)=>{ $(id).innerHTML=Object.entries(ops).map(([k,t])=>`<button type="button" class="btn sm" data-rot="${k}" aria-pressed="${k===atual}">${t}</button>`).join(''); };
  escolhas('#rot-cada',CADAS,ER.cada);
  escolhas('#rot-tipo',{claude:T`O Claude escreve quando eu pedir`,texto:T`Texto pronto`,lembrete:T`Só me lembre`},ER.tipo);
  $('#rot-dias').innerHTML=SEMANA.map(d=>`<button type="button" class="btn sm" data-rotdia="${d}" aria-pressed="${ER.dias.has(d)}" title="${DIAS[d]}">${DIAS[d].slice(0,3)}</button>`).join('');
  $('#rot-dias').hidden=ER.cada!=='semana';
  $('#campo-rot-dia').hidden=ER.cada!=='mes';
  $('#rot-mes-curto').hidden=ER.cada!=='mes'||Number($('#rot-dia').value)<29;
  $('#rot-parte-claude').hidden=ER.tipo!=='claude';
  $('#rot-parte-texto').hidden=ER.tipo!=='texto';
  $('#rot-parte-arquivos').hidden=ER.tipo==='lembrete';
  $('#rot-quais').hidden=!$('#rot-arquivos').checked;
  $('#rot-parte-titulo').hidden=ER.tipo==='lembrete';
  $('#rot-campo-titulo').hidden=!$('#rot-na-thread').checked;
  escolhas('#rot-fundo',{pouco:T`Só o principal`,fundo:T`A fundo`},ER.fundo?'fundo':'pouco');
  $('#rot-fundo-dica').textContent=ER.fundo?T`Lê as respostas inteiras e o que apresenta o projeto. Demora mais e gasta mais do seu plano.`
    :T`Bom para relatórios curtos: o que você pediu e como terminou.`;
  pintarExemplos(); pintarDestino(); pintarModelos(); pintarProjetos();
}
function pintarExemplos(){
  $('#rot-exemplos').innerHTML=$('#rot-contexto').value.trim()?'':`<span class="muted">${T`Não sabe por onde começar? Use um exemplo:`}</span>
    ${EXEMPLOS_ROTINA.filter(e=>e.contexto).map(e=>`<button type="button" class="btn sm" data-rot-exemplo="${e.id}">${esc(e.nome)}</button>`).join('')}`;
}
// o primeiro trecho entre colchetes de um exemplo, já selecionado para a pessoa trocar
function trechoPorTrocar(){
  const ta=$('#rot-contexto'), m=EXEMPLOS_ROTINA.flatMap(e=>(e.contexto||'').match(/\[[^\]]+\]/g)||[]).find(x=>ta.value.includes(x));
  if(!m) return '';
  ta.focus(); ta.setSelectionRange(ta.value.indexOf(m),ta.value.indexOf(m)+m.length);
  return m;
}
// {"Ana Prado":"U0ANA"}: as pessoas marcadas num texto do Slack
function mencoesDe(t){ return Object.fromEntries([...String(t||'').matchAll(/<@([UW][A-Z0-9]+)\|([^>]+)>/g)].map(m=>[m[2],m[1]])); }
function tituloParaSlack(txt){
  const mapa={...Object.fromEntries(ESC.usuarios.map(u=>[u.nome,u.id])),...ER.quem}, tok=[];
  let s=txt.replace(/[<>\u0001\u0002]/g,'');
  for(const n of Object.keys(mapa).filter(Boolean).sort((a,b)=>b.length-a.length)) s=s.split('@'+n).join('\u0001'+(tok.push(`<@${mapa[n]}|${n}>`)-1)+'\u0002');
  return s.replace(/\u0001(\d+)\u0002/g,(_,i)=>tok[+i]).trim();
}
// O modelo saiu dentro de uma thread que tem título com data? A rotina faz igual. O texto dele volta com o negrito.
function verModelo(m){
  if(m.th && ER.destino?.channel) send({action:'rotina_modelo',destino:ER.destino,ts:m.ts,th:m.th,pedido:m.ts});
}
function modeloLido(r){
  const m=ER?.modelos.find(x=>x.ts===r.pedido); if(!m) return;
  if(r.texto){ m.texto=textoCopiar(r.texto); m.mencoes=mencoesDe(r.texto); pintarModelos(); }
  if(!r.titulo || $('#rot-titulo').value.trim()) return;
  ER.quem={...ER.quem,...mencoesDe(r.titulo)};
  $('#rot-titulo').value=textoCopiar(r.titulo); $('#rot-na-thread').checked=true; $('#rot-campo-titulo').hidden=false;
  toast(T`Essa mensagem foi na thread de um título com data. A rotina vai fazer igual.`);
}
function pintarProjetos(){
  const q=$('#rot-pasta').value.trim(), ql=semAcento(q);
  $('#rot-projetos').innerHTML=ER.projetos.map((p,i)=>`<div class="destino-rotina projeto-rotina"><span><b>${esc(nomePasta(p))}</b><small>${esc(caminhoCurto(p))}</small></span>
    <button type="button" class="btn sm ghost" data-rottira="${i}">${T`Tirar`}</button></div>`).join('')
    +(ER.escolhendo||ER.projetos.length>=10?'':`<button type="button" class="btn sm" data-rot-acao="projeto">${ICON.plus} ${ER.projetos.length?T`Outro projeto`:T`Escolher projeto`}</button>`)
    +(ER.projetos.length>=10?'':`<button type="button" class="btn sm" data-rot-acao="pasta"${ER.procurando?' disabled':''}>${ICON.pasta} ${T`Procurar no computador`}</button>`);
  $('#rot-pasta').hidden=!ER.escolhendo;
  $('#rot-pastas').hidden=!ER.escolhendo;
  $('#rot-ler').hidden=!ER.projetos.length;
  if(!ER.escolhendo){ $('#rot-pastas').innerHTML=''; return; }
  const caminho=/^(?:~|\/|[A-Za-z]:[\\/]|\\\\)/.test(q);
  const lista=ER.listaPastas=(caminho?[{pasta:q}]:[]).concat((ER.pastas||[]).filter(x=>x.pasta!==q&&!ER.projetos.includes(x.pasta)&&(!ql||semAcento(x.pasta).includes(ql)))).slice(0,6);
  $('#rot-pastas').innerHTML=lista.map((x,i)=>`<button type="button" class="achado-rotina" data-rotpasta="${i}"><span><b>${esc(nomePasta(x.pasta))}</b> <small>${esc(caminhoCurto(x.pasta))}</small></span></button>`).join('')
    ||`<p class="muted">${ER.pastas?T`Nenhum projeto com esse nome. Cole o caminho da pasta.`:`<span class="spin"></span> ${T`Procurando os projetos…`}`}</p>`;
}
function escolherPasta(i){
  const x=ER.listaPastas?.[i]; if(!x) return;
  if(!ER.projetos.includes(x.pasta)) ER.projetos.push(x.pasta);
  ER.escolhendo=false; $('#rot-pasta').value=''; pintarProjetos();
  $('[data-rot-acao="projeto"]',editorRotina)?.focus({preventScroll:true});
}
// O seletor de pastas do sistema. Começa ao lado do último projeto escolhido.
function procurarPasta(){
  if(ER.procurando) return;
  const p=ER.projetos.at(-1);
  ER.procurando='p'+Date.now();
  send({action:'rotina_procurar_pasta',pedido:ER.procurando,inicial:p?p.replace(/[\\/][^\\/]+[\\/]?$/,'')||null:null});
  pintarProjetos();
}
function pastaEscolhida(r){
  if(!ER || r.pedido!==ER.procurando) return;
  ER.procurando=null;
  if(r.pasta){
    if(ER.projetos.includes(r.pasta)) toast(T`Esta pasta já está na rotina`);
    else ER.projetos.push(r.pasta);
    ER.escolhendo=false; $('#rot-pasta').value='';
  }
  pintarProjetos();
  $('[data-rot-acao="pasta"]',editorRotina)?.focus({preventScroll:true});
}
function candidatosRotina(q){
  const ql=semAcento(q).replace(/^[#@]/,''), dms=new Set();
  const conversas=(D.recentes||[]).filter(c=>c.user!==meId()).map(c=>{ if(c.tipo==='dm'&&c.user) dms.add(c.user);
    return {channel:c.id,uid:c.tipo==='dm'?c.user:null,nome:c.label,tipo:c.tipo,ordem:Number(c.latest||0)}; });
  const pessoas=ESC.usuarios.filter(u=>u.id!==meId()&&!dms.has(u.id)).map(u=>({channel:null,uid:u.id,nome:'@'+u.nome,apelido:u.apelido,tipo:'dm',ordem:0}));
  return conversas.concat(pessoas).filter(x=>!ql||semAcento(x.nome+' '+(x.apelido||'')).includes(ql)).sort((a,b)=>b.ordem-a.ordem).slice(0,7);
}
function pintarDestino(){
  const d=ER.destino, q=$('#rot-busca').value.trim();
  $('#rot-destino').innerHTML=d?`<div class="destino-rotina">${avatarRotina(d,'sm')}<span>${esc(d.nome)}</span><button type="button" class="btn sm ghost" data-rot-acao="trocar">${T`Trocar`}</button></div>`:'';
  $('#rot-busca').hidden=!!d;
  const lista=d?[]:ER.candidatos=candidatosRotina(q);
  $('#rot-achados').hidden=!!d;
  $('#rot-achados').innerHTML=lista.map((x,i)=>`<button type="button" class="achado-rotina" data-rotdest="${i}">${avatarRotina(x,'sm')}<span>${esc(x.nome)}</span></button>`).join('')
    ||(d?'':`<p class="muted">${D.recentes?.length||ESC.usuarios.length?T`Ninguém e nenhuma conversa com esse nome.`:T`Conecte o Slack para escolher.`}</p>`);
}
function pintarModelos(){
  const el=$('#rot-modelos'), achadas=ER.achadas, foco=document.activeElement?.id==='rot-filtro';
  const linha=(m,sim)=>`<label class="opcao-modelo"><input type="checkbox" data-modelo="${esc(m.ts)}" ${sim?'checked':''}>
    <span><small>${esc(quandoCurto(m.ts))}${m.arquivos.length?' · '+ICON.clip+esc(curto(m.arquivos.join(', '),70)):''}</small><span class="texto-modelo">${esc(curto(m.texto,420)||T`Só arquivos`)}</span></span></label>`;
  const escolhidos=new Set(ER.modelos.map(m=>m.ts));
  const outras=Array.isArray(achadas)?achadas.filter(m=>!escolhidos.has(m.ts)):[];
  const filtro=foco?null:el.querySelector('#rot-filtro')?.value;
  const valor=$('#rot-filtro')?.value||'', cursor=foco?$('#rot-filtro').selectionStart:0;
  el.innerHTML=`${ER.modelos.map(m=>linha(m,true)).join('')}
    ${achadas===null?`<button type="button" class="btn sm" data-rot-acao="procurar" ${ER.destino?'':'disabled'}>${ICON.search} ${ER.modelos.length?T`Escolher outras`:T`Procurar nas minhas mensagens`}</button>
      ${ER.destino?'':`<span class="muted">${T`Escolha primeiro para quem é.`}</span>`}`
    :`<div class="filtro-modelos"><input id="rot-filtro" type="search" placeholder="${T`Filtrar por uma palavra e Enter`}" aria-label="${T`Filtrar minhas mensagens`}" maxlength="120">
        ${achadas==='lendo'?`<span class="muted"><span class="spin"></span> ${T`Procurando…`}</span>`:''}</div>
      ${typeof achadas==='string'&&achadas!=='lendo'?`<p class="warn">${esc(achadas)}</p>`:''}
      ${Array.isArray(achadas)?`<div class="achadas-rotina">${outras.map(m=>linha(m,false)).join('')||`<p class="muted">${T`Nenhuma mensagem sua encontrada aqui.`}</p>`}</div>`:''}`}`;
  const f=$('#rot-filtro'); if(f){ f.value=foco?valor:filtro||''; if(foco){ f.focus({preventScroll:true}); f.setSelectionRange(cursor,cursor); } }
}
function procurarModelos(){
  if(!ER?.destino) return;
  if(!D.slack_ok){ toast(T`O Slack não está conectado ao Fio`); return; }
  const busca=$('#rot-filtro')?.value.trim()||'';
  ER.achadas='lendo'; ER.pedido='m'+Date.now();
  send({action:'rotina_antigas',destino:ER.destino,busca,pedido:ER.pedido});
  pintarModelos();
}
function escolherModelo(ts,sim){
  if(!sim) ER.modelos=ER.modelos.filter(m=>m.ts!==ts);
  else if(ER.modelos.length>=5) toast(T`Escolha até 5 modelos`);
  else{
    const m=Array.isArray(ER.achadas)&&ER.achadas.find(x=>x.ts===ts);
    if(m){ ER.modelos.push(m); verModelo(m); }
    // quem costuma mandar arquivos não precisa lembrar de marcar a opção
    if(m?.arquivos.length && !$('#rot-arquivos').checked){
      $('#rot-arquivos').checked=true; $('#rot-quais').hidden=false;
      toast(T`Essa mensagem levou arquivos. Marquei a opção para o Fio pedir os de cada vez.`);
    }
  }
  pintarModelos();
}
function salvarRotina(){
  if(!ER||ER.salvando) return;
  const falta=ER.tipo==='claude' && trechoPorTrocar();
  if(falta){ $('#erro-rotina').textContent=T`No contexto, troque ${falta} pelo nome certo.`; return; }
  ER.salvando=true; $('#erro-rotina').textContent=''; $('#salvar-rotina').disabled=true;
  ER.dados={nome:$('#rot-nome').value,destino:ER.destino,hora:$('#rot-hora').value,tipo:ER.tipo,
    repete:{cada:ER.cada,dias:[...ER.dias],dia:Number($('#rot-dia').value)},
    contexto:$('#rot-contexto').value,texto:ER.tipo==='texto'?$('#rot-texto').value:'',modelos:ER.tipo==='claude'?ER.modelos:[],
    arquivos:ER.tipo!=='lembrete'&&$('#rot-arquivos').checked,quais:$('#rot-quais').value,
    titulo:$('#rot-na-thread').checked?tituloParaSlack($('#rot-titulo').value):'',projetos:ER.projetos,fundo:ER.fundo};
  send({action:'rotina_salvar',id:ER.id,...ER.dados});
}
function resultadoRotina(r){
  if(r.acao==='rotina_antigas'){
    if(!ER||r.pedido!==ER.pedido) return;
    ER.achadas=r.ok?(r.itens||[]).map(m=>({...m,texto:textoCopiar(m.texto),mencoes:mencoesDe(m.texto)})):T`Não consegui procurar. ${erroSlack(r.error)}`;
    pintarModelos(); return;
  }
  if(r.acao==='rotina_escrever'){ toast(r.error); return; }
  if(r.acao==='rotina_conferir'){ trabalhoLido(r); return; }
  if(r.acao==='rotina_pastas'){ if(ER){ ER.pastas=r.pastas||[]; if(ER.escolhendo) pintarProjetos(); } return; }
  if(r.acao==='rotina_procurar_pasta'){ pastaEscolhida(r); return; }
  if(r.acao==='rotina_modelo'){ modeloLido(r); return; }
  if(['rotina_salvar','rotina_excluir'].includes(r.acao) && ER){
    ER.salvando=false; $('#salvar-rotina').disabled=false;
    if(!r.ok){ $('#erro-rotina').textContent=r.error; return; }
    const nova=!ER.id, {depois,dados}=ER; editorRotina.close();
    if(depois){ depois(r.id,dados); return; }
    if(r.acao==='rotina_excluir'){ toast(T`Rotina excluída`); selecionar('lista:rotinas'); return; }
    toast(nova?T`Rotina criada`:T`Alterações salvas`);
    selecionar('rotina:'+r.id); return;
  }
  if(!r.ok) toast(r.error);
}
editorRotina.addEventListener('click',e=>{
  const t=e.target.closest('button'); if(!t||!ER) return;
  const ds=t.dataset;
  if(ds.rot){ if(t.parentNode.id==='rot-cada') ER.cada=ds.rot; else if(t.parentNode.id==='rot-fundo') ER.fundo=ds.rot==='fundo'; else ER.tipo=ds.rot; pintarEditorRotina();
    $(`[data-rot="${ds.rot}"]`,editorRotina)?.focus({preventScroll:true}); }
  else if(ds.rotdia){ const d=Number(ds.rotdia); ER.dias.has(d)?ER.dias.delete(d):ER.dias.add(d); pintarEditorRotina();
    $(`[data-rotdia="${d}"]`,editorRotina)?.focus({preventScroll:true}); }
  else if(ds.rotdest){ ER.destino=(({channel,uid,nome,tipo})=>({channel,uid,nome,tipo}))(ER.candidatos[+ds.rotdest]); ER.achadas=null; pintarDestino(); pintarModelos(); }
  else if(ds.rotAcao==='trocar'){ ER.destino=null; ER.achadas=null; pintarDestino(); pintarModelos(); $('#rot-busca').focus(); }
  else if(ds.rotAcao==='procurar') procurarModelos();
  else if(ds.rotAcao==='pasta') procurarPasta();
  else if(ds.rotAcao==='projeto'){
    ER.escolhendo=true; if(!ER.pastas) send({action:'rotina_pastas'});
    pintarProjetos(); $('#rot-pasta').focus({preventScroll:true}); $('#rot-pastas').scrollIntoView({block:'nearest'});
  }
  else if(ds.rotExemplo){ $('#rot-contexto').value=EXEMPLOS_ROTINA.find(e=>e.id===ds.rotExemplo).contexto; pintarExemplos(); trechoPorTrocar(); }
  else if(ds.rottira){ ER.projetos.splice(+ds.rottira,1); pintarProjetos(); }
  else if(ds.rotpasta) escolherPasta(+ds.rotpasta);
  else if(t.id==='salvar-rotina') salvarRotina();
  else if(t.id==='cancelar-rotina'||t.id==='fechar-rotina'){ if(!ER.salvando) editorRotina.close(); }
  else if(t.id==='excluir-rotina'){
    if(ER.excluir){ send({action:'rotina_excluir',id:ER.id}); return; }
    ER.excluir=true; t.textContent=T`Confirmar exclusão`;
    $('#erro-rotina').textContent=T`A rotina e o histórico dela serão apagados do Fio.`;
  }
});
editorRotina.addEventListener('input',e=>{ if(e.target.id==='rot-busca') pintarDestino(); else if(e.target.id==='rot-pasta') pintarProjetos(); else if(e.target.id==='rot-contexto') pintarExemplos(); });
editorRotina.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset.modelo) escolherModelo(t.dataset.modelo,t.checked);
  else if(['rot-dia','rot-arquivos','rot-na-thread'].includes(t.id)) pintarEditorRotina();
});
editorRotina.addEventListener('keydown',e=>{
  if(comListaNaCaixa(e.target) && teclaNaLista(e.target,e)){ e.preventDefault(); return; }
  if(e.key!=='Enter') return;
  if(e.target.id==='rot-filtro'){ e.preventDefault(); procurarModelos(); }
  else if(e.target.id==='rot-busca'){ e.preventDefault(); $('#rot-achados button')?.click(); }
  else if(e.target.id==='rot-pasta'){ e.preventDefault(); $('#rot-pastas button')?.click(); }
});
editorRotina.oncancel=e=>{ if(ER?.salvando) e.preventDefault(); };
editorRotina.onclose=()=>{ if(!editorRotina.open) ER=null; };
