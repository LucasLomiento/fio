"use strict";
// Um item corresponde a uma ação. Responder e entregar podem vir da mesma mensagem
// e têm chaves independentes: responder não dá baixa na entrega.
const FILTROS = {agora:'Tudo', precisa:'Responder', tarefas:'Tarefas', prometeu:'Prometi', outros:'Esperando'};
const TIPOS = {precisa:'Precisa de você', tarefas:'Tarefa', prometeu:'Você prometeu', outros:'Esperando dos outros'};
function naFila(sel){ return !!sel && sel.startsWith('lista:') && Object.hasOwn(FILTROS,sel.slice(6)); }
function forma(tipo){ return `<span class="forma ${tipo}" title="${TIPOS[tipo]}" aria-label="${TIPOS[tipo]}"></span>`; }
function dadosOrigem(i, c){
  if(i.origem) return i.origem;
  if(i.p) return {ts:i.p.ts, texto:i.p.mensagem||i.texto, de:'Você'};
  if(i.kind==='seg'){
    // A pergunta pode resumir vários pedidos. Sem uma correspondência confiável,
    // mostramos a conversa, sem atribuir o resumo a quem falou por último.
    const autor=i.texto.match(/^([^:]{1,45}): /)?.[1];
    const candidatas=(c.mensagens||[]).filter(m=>!m.eu && (!autor||mesmoNome(autor,m.userName)));
    const m=candidatas.slice().reverse().find(m=>parecidasJS(i.texto,m.text));
    if(m) return {ts:m.ts, de:m.userName, uid:m.user, texto:m.text, thread_ts:m.thread_ts, avatar:m.avatar};
  }
  if(i.x || i.ck) return {ts:i.x?.ultima_ts||i.x?.ts||i.alvo.msg, texto:i.texto, de:i.kind==='aw'?i.de:'Você'};
  return null;
}
function itemFila(tipo, i){
  const {channel,thread}=i.alvo;
  const c=i.c || (i.chave ? {...D.seguidas[i.chave],k:i.chave} : seguidaDoChat(channel,thread));
  const o=dadosOrigem(i,c);
  const alvo={channel,thread:thread||o?.thread_ts||null,msg:i.alvo.msg||o?.ts};
  const pi=i.pi||prazoInfo(i.prazo), esperando=tipo==='outros';
  const remetente=o?.de && o.de!=='Você' && !ehEu(o.de)?o.de:'';
  const quem=tipo==='precisa'?(remetente||quemEspera(i).nome):esperando?i.quem:i.para||remetente;
  const onde=label(i.conv||c?.name||i.x?.label||i.onde||nomeConversa(channel));
  const texto=i.kind==='pessoal'?i.texto:textoPlano(i.texto)||TIPOS[tipo];
  if(i.kind==='pessoal'){
    const meta=[o?'Tarefa pessoal':'',onde,remetente,quandoCurto(o?.ts)].filter(Boolean).join(' · ');
    return {...i,tipo,alvo,o,quem,onde,meta,texto,pi,rotulo:pi.txt||'sem prazo',grupo:pi.grupo};
  }
  if(i.kind==='aw'){
    // Títulos entre colchetes são escritos pelo autor. O restante é uma
    // prévia literal. A mensagem inteira e as outras marcações ficam no detalhe.
    const topico=(i.titulo||texto).match(/^\[([^\]]{3,100})\]/)?.[1];
    const tituloFila=topico||curto(texto,145);
    const marca=cobrou(i);
    const contexto=[onde,marca+(alvo.thread?' na thread':'')].filter(Boolean).join(' · ');
    const recente=i.x.marcacoes?.length>1?'última menção '+quandoCurto(i.x.marcacoes.at(-1).ts):'';
    const meta=[quem,contexto,recente].filter(Boolean).join(' · ');
    return {...i,tipo,alvo,c,o,quem,onde,meta,contexto,texto,tituloFila,topico,pi,rotulo:espera(i.desde),grupo:pi.grupo};
  }
  const assunto=i.titulo||c?.analise?.titulo||c?.titulo;
  let origem=tipo==='precisa'?'de '+quem:esperando?(quem?'com '+quem:''):o?.de?origemTxt(i):'';
  if(tipo==='prometeu') origem=[quem?'para '+quem:'você prometeu',quandoCurto(o?.ts)].filter(Boolean).join(' · ');
  const meta=[onde+(assunto && assunto!==onde?' › '+assunto:''), origem, i.bloqueante?'bloqueante':'', cobrou(i)].filter(Boolean).join(' · ');
  let prazo=pi.txt || (i.desde && (i.kind!=='ag'||i.temDesde)?espera(i.desde):'sem prazo');
  if(i.ck) prazo=estadoCobranca(i);
  return {...i,tipo,alvo,c,o,quem,onde,meta,texto,pi,rotulo:prazo,grupo:i.avisado?'Hora de conferir':esperando?TIPOS.outros:pi.grupo};
}
function filaAgora(){
  const juntar=(tipo,itens)=>itens.map(i=>itemFila(tipo,i));
  const minhas=[...juntar('precisa',precisaItens()),...juntar('tarefas',tarefasAbertas()),...juntar('prometeu',promessasItens())];
  // A prioridade muda a ordem de trabalho. O prazo real fica em pi para a agenda e os avisos.
  const {inicio,fim}=limitesDia();
  for(const i of minhas){
    i.prioridade=noFoco(i);
    const retorno=D.adiados?.[i.key]?.ate;
    if(retorno>=inicio && retorno<=agora()) i.meta='De volta às '+hhmm(retorno)+' · '+i.meta;
    if(i.prioridade) i.grupo='Foco de hoje';
    else if(i.tipo==='precisa') i.grupo='A responder';
  }
  // Pedidos vêm antes dos prazos futuros. A espera começa no primeiro pedido em aberto.
  const ordem=i=>i.tipo==='precisa'?(i.desde>0 && i.desde<inicio?1:2):i.pi.ord<fim*1000?0:3;
  minhas.sort((a,b)=>Number(b.prioridade)-Number(a.prioridade)||ordem(a)-ordem(b)||
    a.pi.ord-b.pi.ord||Number(!!b.bloqueante)-Number(!!a.bloqueante));
  return minhas.concat(juntar('outros',outrosItens()));
}
function totaisFila(fila){
  const minhas=fila.filter(i=>i.tipo!=='outros');
  return {minhas, atrasadas:minhas.filter(i=>i.pi.cls==='late').length, hoje:minhas.filter(i=>i.pi.cls==='today').length};
}
function resumoFila(fila){
  const {atrasadas,hoje,minhas}=totaisFila(fila);
  return [hoje?hoje+' para hoje':'',atrasadas?atrasadas+(atrasadas===1?' atrasada':' atrasadas'):''].filter(Boolean).join(' · ')
    || (minhas.length?'Sem prazos para hoje':adiadosTodos().length?'Sem pendências ativas':'Tudo em dia');
}
function combinarBusca(busca, texto){
  const fonte=semAcento(texto);
  return semAcento(busca).trim().split(/\s+/).every(t=>fonte.includes(t));
}
function campoFiltro(id,rotulo,valor){
  return `<label class="filtrar">${ICON.search}<input id="${id}" type="search" autocomplete="off" placeholder="${rotulo}" aria-label="${rotulo}" value="${esc(valor)}"></label>`;
}
// Evita perder a digitação ou repetir uma transição quando a ponte manda o mesmo estado.
function atualizarCentro(M,html,id){
  const campo=M.querySelector('#'+id);
  if(M._html===html && campo) return;
  const restaurar=guardarSelecao(campo);
  manterRolagem(M,()=>{ M.innerHTML=html; M._html=html; });
  restaurar?.($('#'+id));
}
function linkFila(i){
  return `<button class="atalho-fila" data-ir-item="${esc(i.key)}">${forma(i.tipo)}<span>${esc(i.tituloFila||i.texto)}</span><span class="quando ${i.pi.cls}">${esc(i.rotulo)}</span></button>`;
}
function irItem(key){
  selecionar('lista:agora',{buscaFila:'',itemAgora:key,expandido:compacta()||!UI.painel?key:null});
  const el=linhaAtual(key);
  if(el) el.scrollIntoView({block:'nearest'});
}
function semAssunto(texto,topico){
  return topico && texto.startsWith('['+topico+']') ? texto.slice(topico.length+2).replace(/^:?\s*/,'') : texto;
}
function detalheResposta(i,inline){
  const ms=i.x.marcacoes?.length?i.x.marcacoes:[{ts:i.o.ts,userName:i.de,avatar:i.avatar,text:i.texto}];
  const texto=ms.slice().reverse().map((m,pos)=>{
    const de=m.userName||i.de;
    const alvo={...i.alvo,msg:m.ts};
    const corpo=String(m.text||'').split('\n').map(textoPlano).join('\n').trim();
    return `<button class="origem-fila" ${attrAlvo(alvo)} title="Ir até esta mensagem">
      ${avatar(m.avatar,de,'sm')}<span><b>${esc(de)}</b> <time class="quando">${esc(quandoCurto(m.ts))}</time>
      ${!pos && ms.length>1?'<span class="muted"> · mais recente</span>':''}
      <span class="citacao-fila">${esc(semAssunto(corpo,i.topico)||corpo)}</span></span></button>`;
  }).join('');
  const titulo=i.topico||'Responder a '+i.de;
  return `<div class="det-fila resposta-fila${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<h2>${esc(titulo)}</h2><div class="info-fila">${esc(i.contexto)}</div>`}
    <div class="row"><button class="btn primary" data-it="abrir">${i.alvo.thread?'Responder na thread':'Responder'}</button>
    <button class="btn" data-it="concluir">${ICON.check} Já resolvi</button><button class="btn ghost" data-it="adiar">Adiar</button></div>
    <div class="row opcoes-fila">${botaoTarefaDoPedido(i)}${botaoFoco(i)}</div>
    ${texto}</div>`;
}
function detalheFila(i,inline=false){
  if(!i) return '';
  if(i.kind==='aw') return detalheResposta(i,inline);
  const {o,c,pi}=i, resumo=c?.analise?.resumo;
  const de=o?.de||i.de||'';
  const foto=o?.avatar||pessoaPorNome(de)?.avatar||(de===i.de?i.avatar:null);
  const pessoal=i.kind==='pessoal';
  const lembrete=D.tem_lembrete && i.prazo && (i.chave||pessoal) && ['tarefas','prometeu'].includes(i.tipo);
  const etapas=[];
  const passo=(t,quando='',cor='')=>etapas.push(`<div class="passo-fila"><span class="dot ${cor}"></span><span>${esc(t)}</span><span class="quando ${cor}">${esc(quando)}</span></div>`);
  if(pessoal) passo('Você criou a tarefa',quandoCurto(i.criada),'ok');
  if(o?.ts){
    const eu=de==='Você'||ehEu(de);
    const acao=eu && i.tipo==='prometeu'?'Você prometeu':eu && i.tipo==='outros'?'Você pediu':
      de?nomeCurtoDe(de,true)+' escreveu':'Mensagem recebida';
    passo(acao,quandoCurto(o.ts),'ok');
  }
  if(i.n>1) passo(cobrou(i),espera(i.desde));
  if(i.bloqueante) passo('Bloqueia outra entrega');
  if(i.tipo==='outros'){
    if(i.ck) passo('Verificar resposta',i.rotulo,i.avisado?'warn':'');
    if(!i.ck || i.prazo) passo('Aguardando '+(i.quem||'resposta'),i.ck?pi.txt:i.rotulo);
  }
  else if(i.tipo==='precisa') passo('Falta sua resposta',i.rotulo);
  else passo(pi.cls==='late'?'Prazo vencido':i.prazo?'Entregar':'Em aberto',i.rotulo,pi.cls==='late'?'err':pi.cls==='today'?'warn':'');
  const msg=o?.texto?`<div class="sub-fila">A mensagem</div><button class="origem-fila" ${attrAlvo(i.alvo)} title="Ir até a mensagem">
    ${avatar(foto,de,'sm')}<span><b>${esc(de)}</b> <span class="muted">${esc(quandoCurto(o.ts))}</span><span class="citacao-fila">${esc(textoPlano(o.texto))}</span></span></button>`:'';
  const relacionadas=inline?[]:filaVisivel.filter(x=>x.key!==i.key && x.alvo.channel===i.alvo.channel &&
    (i.alvo.thread||null)===(x.alvo.thread||null) && x.alvo.msg && x.alvo.msg===i.alvo.msg);
  const fim=i.kind==='cobrar'?(i.avisado?'Tirar da lista':'Cancelar lembrete'):i.tipo==='outros'?'Já recebi':i.tipo==='precisa'?'Já resolvi':'Feita';
  return `<div class="det-fila${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<h2>${esc(i.texto)}</h2><div class="info-fila"><span class="quando ${pi.cls}">${esc(i.rotulo)}</span><span>${esc(i.meta)}</span></div>`}
    <div class="det-col">${i.passo||resumo||msg?`<div>${i.passo?`<div class="sub-fila">Próximo passo</div><div class="passo-pessoal">${esc(i.passo)}</div>`:''}
    ${resumo?`<div class="sub-fila">O que o Claude entendeu</div><div>${esc(resumo)}</div>`:''}${msg}</div>`:''}
    <div><div class="sub-fila">Até aqui</div>${etapas.join('')}</div></div>
    <div class="row">${i.alvo.channel?`<button class="btn primary" data-it="abrir">${i.tipo==='precisa'?'Responder':'Abrir a conversa'}</button>`:''}
    ${pessoal?`<button class="btn${i.alvo.channel?'':' primary'}" data-it="editar-tarefa">${ICON.pen} Editar</button>`:''}
    ${inline && UI.sel==='lista:tarefas'?'':`<button class="btn" data-it="concluir">${ICON.check} ${fim}</button>`}
    ${i.ck?'':`<button class="btn ghost" data-it="adiar">Adiar</button>`}
    ${lembrete?`<button class="btn ghost" data-lembrar="${esc(i.key)}">Lembrar no sino</button>`:''}</div>
    ${i.tipo==='outros' && i.alvo.msg && (i.ck||i.kind==='ao'||o?.de==='Você'||ehEu(o?.de))?`
      <div class="row opcoes-fila"><button class="btn sm ghost" data-it="conferir">${ICON.clock} ${i.ck?'Mudar lembrete':'Lembrar se ninguém responder'}</button>
      ${i.ck&&i.kind!=='cobrar'?'<button class="btn ghost sm" data-it="tirar-lembrete">Cancelar lembrete</button>':''}</div>`:''}
    ${i.tipo==='outros'?'':`<div class="row opcoes-fila">${i.tipo==='precisa'?botaoTarefaDoPedido(i):''}${botaoFoco(i)}</div>`}
    ${relacionadas.length?'<div class="sub-fila">Da mesma mensagem</div>'+relacionadas.map(linkFila).join(''):''}</div>`;
}
function filaInterna(){ return UI.sel==='lista:tarefas'||!painelVisivel(); }
function linhaFila(i){
  const k=registrar(({precisa:'precisa',tarefas:'tarefa',prometeu:'promessa',outros:i.kind==='cobrar'?'cobrar':'outro'})[i.tipo],i);
  const tarefa=UI.sel==='lista:tarefas', interna=filaInterna(), ativa=interna?UI.expandido===k:UI.itemAgora===k;
  const marca=tarefa?`<button class="marcar-fila" data-it="concluir" aria-label="Marcar como feita" title="Marcar como feita">${ICON.check}</button>`:forma(i.tipo);
  const arr=i.x?.de_id?attrPessoa(i.x.de_id,i.de,i.avatar):'';
  return `<div class="item-fila${ativa?' ativa':''}" data-item="${esc(k)}">
    <div class="linha-fila" data-it="escolher">${marca}<button class="texto-fila" ${arr} ${interna?`aria-expanded="${ativa}"`:`aria-pressed="${ativa}"`}>
    <span>${esc(i.tituloFila||i.texto)}</span>${i.topico?`<span class="previa-fila">${esc(semAssunto(i.texto,i.topico))}</span>`:''}<small>${esc(i.meta)}</small></button><span class="quando ${i.pi.cls}">${esc(i.rotulo)}</span></div>
    ${interna?`<div class="abre-fila" ${ativa?'':'inert'}><div>${ativa?detalheFila(i,true):''}</div></div>`:''}</div>`;
}
let filaVisivel=[], saindo=null;
function linhaAtual(k){ return $$('.item-fila').find(el=>el.dataset.item===k); }
function escolherItem(k){
  const el=linhaAtual(k);
  if(!el || saindo===el) return;
  UI.itemAgora=k;
  const interna=filaInterna();
  UI.expandido=interna && UI.expandido!==k?k:null;
  for(const linha of $$('.item-fila')){
    const ativa=linha===el && (!interna||!!UI.expandido);
    if(linha.classList.contains('ativa')===ativa) continue;
    $('.texto-fila',linha).setAttribute(interna?'aria-expanded':'aria-pressed',String(ativa));
    const bloco=$('.abre-fila',linha);
    if(bloco){
      bloco.inert=!ativa;
      if(ativa){ bloco.firstElementChild.innerHTML=detalheFila(ITENS[k].item,true); bloco.offsetHeight; }
    }
    linha.classList.toggle('ativa',ativa);
  }
  $('#main')._html=null;
  if(!interna) renderRight();
  else if(UI.expandido) setTimeout(()=>{
    if(el.isConnected && UI.expandido===k){
      const home=el.closest('.home');
      el.scrollIntoView({block:el.offsetHeight>home.clientHeight?'start':'nearest'});
    }
  },410);
}
function concluirItem(k,it){
  const el=linhaAtual(k);
  if(!el||saindo===el) return;
  const n=filaVisivel.findIndex(i=>i.key===k);
  if(UI.itemAgora===k) UI.itemAgora=(filaVisivel[n+1]||filaVisivel[n-1])?.key||null;
  if(UI.expandido===k) UI.expandido=null;
  saindo=el;
  // Desfazer durante a saída precisa recriar a linha, mesmo se a seleção não mudou.
  $('#main')._html=null;
  el.style.setProperty('--altura',el.offsetHeight+'px');
  el.classList.add('saindo'); el.inert=true;
  // Salva já, mesmo se a janela fechar antes do fim da animação.
  const cb=cobrancas()[it.item.ck];
  if(it.item.kind==='cobrar') descobrar(it.item.ck);
  else{
    if(cb) descobrar(it.item.ck,true);
    resolver(it.item.ok||k,tituloItem(it),it.tipo==='tarefa'?'Tarefa feita':null,cb);
  }
  const fim=()=>{
    if(saindo!==el) return;
    saindo=null;
    if(naFila(UI.sel)){ renderMain(); renderRight(); }
  };
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) fim();
  else setTimeout(fim,650);
}
function correspondeItem(i,q){
  return combinarBusca(q,[i.texto,i.passo,i.meta,i.quem,i.o?.texto,i.rotulo,i.topico,
    i.x?.marcacoes?.map(m=>m.userName+' '+m.text).join(' ')].join(' '));
}
function tarefasConcluidas(q){
  return todasTarefas().filter(t=>t.tipo!=='prometi' && feito(t.key) &&
    combinarBusca(q,[t.texto,t.passo,t.conv,t.origem?.de,t.origem?.texto].join(' ')))
    .sort((a,b)=>D.feitos[b.key]-D.feitos[a.key]);
}
function concluidasFila(){
  const tarefas=tarefasConcluidas(UI.buscaFila);
  if(!tarefas.length) return '';
  const aberta=UI.verConcluidas??!!UI.buscaFila;
  return `<section class="concluidas-fila">
    <button class="btn ghost sm" data-act="concluidas" aria-expanded="${aberta}">${ICON.chev} Concluídas · ${tarefas.length}</button>
    ${aberta?tarefas.map(t=>`<div class="concluida-fila">${ICON.check}<div>${esc(t.texto)}
      <small class="muted">${esc(t.conv)} · ${esc(quandoCurto(D.feitos[t.key]))}</small></div>
      <button class="btn ghost sm" data-desfazer="${esc(t.key)}">Reabrir</button></div>`).join(''):''}
  </section>`;
}
function renderAgora(M){
  const filtro=UI.sel.slice(6), fila=filaAgora();
  const itens=fila.filter(i=>!UI.buscaFila||correspondeItem(i,UI.buscaFila));
  filaVisivel=itens.filter(i=>filtro==='agora'||i.tipo===filtro);
  if(!filaVisivel.some(i=>i.key===UI.itemAgora)) UI.itemAgora=filaVisivel[0]?.key||null;
  if(!filaVisivel.some(i=>i.key===UI.expandido)) UI.expandido=null;
  if(saindo?.isConnected && M.dataset.tela===UI.sel && !filaVisivel.some(i=>i.key===saindo.dataset.item)) return;
  for(const k in ITENS) delete ITENS[k];
  const filtros=Object.entries(FILTROS).map(([id,txt])=>{
    const n=id==='agora'?itens.length:itens.filter(x=>x.tipo===id).length;
    return `<button data-sel="lista:${id}" aria-pressed="${id===filtro}">${txt} <span>${n}</span></button>`;
  }).join('');
  let h=`<div class="home agora">${avisoConexao()}<div class="titulo-fila"><h2>Agora</h2><span class="muted">${resumoFila(fila)}</span>${botaoNovaTarefa()}${campoFiltro('busca-fila','Filtrar pendências',UI.buscaFila)}</div>
    <div class="filtros">${filtros}</div>`;
  const grupos=new Map();
  const inicio=hoje0();
  for(const i of filaVisivel){
    const grupo=filtro==='precisa' && !i.prioridade && i.desde>0?
      (i.desde<inicio?'Desde ontem ou antes':'Pedidos de hoje'):i.grupo;
    if(!grupos.has(grupo)) grupos.set(grupo,[]);
    grupos.get(grupo).push(i);
  }
  for(const [nome,grupo] of grupos) h+=`<div class="rotulo-fio">${nome==='Foco de hoje'?ICON.flag:''}${nome} <span>${grupo.length}</span></div>${grupo.map(linhaFila).join('')}`;
  const concluidas=filtro==='tarefas'?concluidasFila():'';
  if(!filaVisivel.length && !concluidas) h+=`<div class="sem-itens">${UI.buscaFila?'Nenhuma pendência corresponde à busca.':filtro==='agora'?'Você está em dia.':'Nada neste filtro.'}
    ${UI.buscaFila||filtro!=='agora'?'<button class="btn ghost" data-act="limpar-fila">Ver tudo</button>':'<button class="btn ghost" data-act="pal">Acompanhar uma conversa</button>'}</div>`;
  atualizarCentro(M,h+concluidas+'</div>','busca-fila');
}
