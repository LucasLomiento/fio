"use strict";
// Um item corresponde a uma ação. O pedido de resposta e a tarefa que saíram da mesma mensagem
// são uma pendência só (ver juntarPedidos): responder não dá baixa na entrega, mas concluir encerra os dois.
const FILTROS = {agora:T`Tudo`, precisa:T`Responder`, tarefas:T`Tarefas`, prometeu:T`Prometi`, outros:T`Aguardando`};
const TIPOS = {precisa:T`Pedido de resposta`, tarefas:T`Tarefa`, prometeu:T`Compromisso`, outros:T`Aguardando retorno`};
function naFila(sel){ return !!sel && sel.startsWith('lista:') && Object.hasOwn(FILTROS,sel.slice(6)); }
// a tarefa que ainda espera a sua resposta aparece nos dois filtros e conta uma vez no total
function pedeResposta(i){ return i.tipo==='precisa' || !!i.pedido; }
function noFiltro(i,filtro){ return filtro==='agora' || i.tipo===filtro || (filtro==='precisa' && pedeResposta(i)); }
function forma(tipo){
  const icone={precisa:ICON.thread,tarefas:ICON.listaAberta,prometeu:ICON.diamond,outros:ICON.hourglass}[tipo];
  return `<span class="forma ${tipo}" role="img" title="${TIPOS[tipo]}" aria-label="${TIPOS[tipo]}">${icone}</span>`;
}
function dadosOrigem(i, c){
  if(i.origem) return i.origem;
  if(i.p) return {ts:i.p.ts, texto:i.p.mensagem||i.texto, de:T`Você`};
  if(i.kind==='seg'){
    // A pergunta pode resumir vários pedidos. Sem uma correspondência confiável,
    // mostramos a conversa, sem atribuir o resumo a quem falou por último.
    const autor=i.texto.match(/^([^:]{1,45}): /)?.[1];
    const candidatas=(c.mensagens||[]).filter(m=>!m.eu && (!autor||mesmoNome(autor,m.userName)));
    const m=candidatas.slice().reverse().find(m=>parecidasJS(i.texto,m.text));
    if(m) return {ts:m.ts, de:m.userName, uid:m.user, texto:m.text, thread_ts:m.thread_ts, avatar:m.avatar};
  }
  if(i.x || i.ck) return {ts:i.x?.ultima_ts||i.x?.ts||i.alvo.msg, texto:i.texto, de:i.kind==='aw'?i.de:T`Você`};
  return null;
}
function itemFila(tipo, i){
  const {channel,thread}=i.alvo;
  const c=i.c || (i.chave ? {...D.seguidas[i.chave],k:i.chave} : seguidaDoChat(channel,thread));
  const o=dadosOrigem(i,c);
  const alvo={channel,thread:thread||o?.thread_ts||null,msg:i.alvo.msg||o?.ts};
  const pi=i.pi||prazoInfo(i.prazo), esperando=tipo==='outros';
  const remetente=o?.de && o.de!==T`Você` && !ehEu(o.de)?o.de:'';
  const quem=tipo==='precisa'?(remetente||quemEspera(i).nome):esperando?i.quem:i.para||remetente;
  const onde=[i.projeto,label(i.conv||c?.name||i.x?.label||i.onde||nomeConversa(channel))].filter(Boolean).join(' · ');
  const texto=i.kind==='pessoal'?i.texto:textoPlano(i.texto)||TIPOS[tipo];
  if(i.kind==='pessoal'){
    const meta=[o?T`Tarefa pessoal`:'',onde,remetente,quandoCurto(o?.ts)].filter(Boolean).join(' · ');
    return {...i,tipo,alvo,o,quem,onde,meta,texto,pi,rotulo:pi.txt||T`sem prazo`,grupo:pi.grupo};
  }
  if(i.kind==='aw'){
    // Títulos entre colchetes são escritos pelo autor. O restante é uma
    // prévia literal. A mensagem inteira e as outras marcações ficam no detalhe.
    const topico=(i.titulo||texto).match(/^\[([^\]]{3,100})\]/)?.[1];
    const tituloFila=topico||curto(texto,145);
    const marca=cobrou(i);
    const contexto=[i.x.tipo==='dm'?T`Mensagem direta`:onde,marca+(alvo.thread?T` na thread`:'')].filter(Boolean).join(' · ');
    const recente=i.x.marcacoes?.length>1?T`última menção ${quandoCurto(i.x.marcacoes.at(-1).ts)}`:'';
    const meta=[quem,contexto,recente].filter(Boolean).join(' · ');
    return {...i,tipo,alvo,c,o,quem,onde,meta,contexto,texto,tituloFila,topico,pi,rotulo:espera(i.desde),grupo:pi.grupo,
      notas:i.x.marcacoes?.length>1||(i.n||1)>1?[marca,recente]:[]};
  }
  const assunto=i.titulo||c?.analise?.titulo||c?.titulo;
  let origem=tipo==='precisa'?T`de ${quem}`:esperando?(quem?T`com ${quem}`:''):o?.de?origemTxt(i):'';
  if(tipo==='prometeu') origem=[quem?T`para ${quem}`:T`você prometeu`,quandoCurto(o?.ts)].filter(Boolean).join(' · ');
  const meta=[onde,origem,i.bloqueante?T`bloqueante`:'',cobrou(i)].filter(Boolean).join(' · ');
  let prazo=pi.txt || (i.desde && (i.kind!=='ag'||i.temDesde)?espera(i.desde):T`sem prazo`);
  if(i.ck) prazo=estadoCobranca(i);
  return {...i,tipo,alvo,c,o,quem,onde,meta,assunto,texto,pi,rotulo:prazo,grupo:i.avisado?T`Hora de conferir`:esperando?TIPOS.outros:pi.grupo,
    notas:[i.duvida?T`de qual projeto?`:'',i.bloqueante?T`bloqueante`:'',cobrou(i)]};
}
// uma nota sua que serve para mais de um projeto: o Claude não adivinha, você escolhe
function escolhaProjeto(i){
  if(!i.duvida?.length) return '';
  const botao=(nome,valor)=>`<button class="btn sm" data-it="projeto" data-projeto="${esc(valor)}">${esc(nome)}</button>`;
  return `<span class="de-qual" role="group" aria-label="${T`De qual projeto?`}"><span>${T`De qual projeto?`}</span>${i.duvida.map(p=>botao(p,p)).join('')}${botao(T`Nenhum`,'')}</span>`;
}
// A tarefa que saiu do mesmo pedido: pela mensagem de origem; na conversa acompanhada, também pelo texto, porque
// a pergunta do Claude resume o pedido com outras palavras.
function tarefaDoMesmoPedido(p,tarefas){
  const de=ts=>tarefas.filter(t=>t.o?.ts && t.o.ts===ts);
  if(p.kind!=='seg'){
    // com várias menções sem resposta, só junta quando cada uma virou tarefa: nenhuma fica escondida
    const marcas=p.x?.marcacoes?.length?p.x.marcacoes.map(m=>m.ts):[p.x?.ultima_ts||p.x?.ts];
    return marcas.every(ts=>de(ts).length)?de(marcas.at(-1))[0]:null;
  }
  if(p.c.esperando) return null;   // o Claude ainda não leu este pedido: nenhuma tarefa saiu dele
  const daqui=tarefas.filter(t=>t.chave===p.c.k), palavras=_pal(p.texto);
  const nota=t=>{ if(outroNumero(p.texto,t.texto)) return 0; const w=_pal(t.texto); let n=0; for(const x of w) if(palavras.has(x)) n++; return n>1?n/Math.min(w.size,palavras.size):0; };
  const ts=p.c.analise?.pergunta_ts, mesma=ts?daqui.filter(t=>t.o?.ts===ts):[];
  if(mesma.length) return mesma.sort((a,b)=>nota(b)-nota(a))[0];
  const [melhor]=daqui.map(t=>[nota(t),t]).sort((a,b)=>b[0]-a[0]);
  return melhor?.[0]>=.6?melhor[1]:null;
}
// Um pedido só não vira duas pendências ("Pode criar o projeto?" e "Criar o projeto"): fica a tarefa, que
// mostra que falta responder. Adiados em horários diferentes continuam separados.
function juntarPedidos(itens){
  const juntos=new Set();
  for(const p of itens){
    if(p.tipo!=='precisa') continue;
    const t=tarefaDoMesmoPedido(p,itens.filter(t=>['tarefas','prometeu'].includes(t.tipo) && !t.pedido &&
      t.alvo.channel===p.alvo.channel && (t.retorno||0)===(p.retorno||0)));
    if(!t) continue;
    juntos.add(p);
    t.pedido=p;
    if(!t.prazo){ t.rotulo=p.rotulo; t.desde=p.desde; }
    t.meta=[t.meta,T`falta responder`,cobrou(p)].filter(Boolean).join(' · ');
    t.notas=[...(t.notas||[]),cobrou(p)];
  }
  return itens.filter(i=>!juntos.has(i));
}
function filaAgora(){
  const juntar=(tipo,itens)=>itens.map(i=>itemFila(tipo,i));
  const minhas=juntarPedidos([...juntar('precisa',precisaItens()),...juntar('tarefas',tarefasAbertas()),...juntar('prometeu',promessasItens())]);
  // A prioridade muda a ordem de trabalho. O prazo real fica em pi para a agenda e os avisos.
  const {inicio,fim}=limitesDia();
  for(const i of minhas){
    i.prioridade=noFoco(i);
    const retorno=D.adiados?.[i.key]?.ate;
    if(retorno>=inicio && retorno<=agora()){
      i.meta=T`De volta às ${hhmm(retorno)} · ${i.meta}`;
      i.notas=[T`de volta às ${hhmm(retorno)}`,...(i.notas||[])];
    }
    if(i.prioridade) i.grupo=T`Foco de hoje`;
    else if(pedeResposta(i) && !i.pi.cls) i.grupo=T`A responder`;
  }
  // Pedidos vêm antes dos prazos futuros. A espera começa no primeiro pedido em aberto.
  const ordem=i=>i.pi.ord<fim*1000?0:pedeResposta(i)?(i.desde>0 && i.desde<inicio?1:2):3;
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
  return [hoje?T`${hoje} para hoje`:'',atrasadas?atrasadas+(atrasadas===1?T` atrasada`:T` atrasadas`):''].filter(Boolean).join(' · ')
    || (minhas.length?T`Sem prazos para hoje`:adiadosTodos().length?T`Sem pendências ativas`:conferindo()?T`Conferindo…`:T`Tudo em dia`);
}
function combinarBusca(busca, texto){
  const fonte=semAcento(texto);
  return semAcento(busca).trim().split(/\s+/).every(t=>fonte.includes(t));
}
function campoFiltro(id,rotulo,valor){
  return `<label class="filtrar">${ICON.search}<input id="${id}" type="search" autocomplete="off" placeholder="${rotulo}" aria-label="${rotulo}" value="${esc(valor)}"></label>`;
}
// Uma sincronização sem mudanças preserva a seleção e a digitação.
function atualizarCentro(M,html,id){
  const campo=M.querySelector('#'+id);
  if(M._html===html && campo) return;
  const restaurar=guardarSelecao(campo);
  manterRolagem(M,()=>{ M.innerHTML=html; M._html=html; });
  restaurar?.($('#'+id));
}
function contextoPedido(i){
  if(!['precisa','outros'].includes(i.tipo)) return '';
  const direta=i.x?.tipo==='dm' || i.onde?.startsWith('@');
  return direta?i.quem||i.onde:[i.quem,i.onde].filter(Boolean).join(' · ');
}
function linkFila(i,grupo=''){
  const contexto=contextoPedido(i);
  let quando=i.rotulo;
  if([T`Atrasadas`,T`Hoje`].includes(grupo) && quando===i.pi.txt) quando=i.pi.curto;
  if(grupo===T`Sem prazo` && quando===T`sem prazo`) quando='';
  return `<button class="atalho-fila" data-ir-item="${esc(i.key)}">${forma(i.tipo)}
    <span>${esc(i.tituloFila||i.texto)}${contexto?`<small>${esc(contexto)}</small>`:''}</span>
    ${quando?`<span class="quando ${i.pi.cls}">${esc(quando)}</span>`:''}</button>`;
}
function irItem(key){
  if(naFila(UI.sel) && linhaAtual(key)){
    if(UI.itemAgora!==key || (filaInterna() && UI.expandido!==key)) escolherItem(key);
  }else selecionar('lista:agora',{buscaFila:'',itemAgora:key,expandido:compacta()||!UI.painel?key:null});
  revelarItem(key);
}
function revelarItem(key){
  const el=linhaAtual(key);
  if(!el) return;
  const home=el.closest('.home');
  const livre=home.clientHeight-parseFloat(getComputedStyle(home).scrollPaddingTop);
  el.scrollIntoView({block:el.offsetHeight>livre?'start':'nearest'});
}
function semAssunto(texto,topico){
  return topico && texto.startsWith('['+topico+']') ? texto.slice(topico.length+2).replace(/^:?\s*/,'') : texto;
}
// nomeAvatar: as iniciais do avatar sem foto ("Você" no rótulo, as suas iniciais no avatar)
function mensagemOrigem(alvo,de,foto,ts,corpo,rotulo='',nomeAvatar=de){
  return `<button class="origem-fila" ${attrAlvo(alvo)} title="${T`Ir até esta mensagem`}">
    ${avatar(foto,nomeAvatar,'sm')}<span><span class="autor-fila"><b>${esc(de)}</b>
    <time>${esc(quandoCurto(ts))}</time>${rotulo}${ICON.ext}</span>
    <span class="citacao-fila">${esc(corpo)}</span></span></button>`;
}
function acoesPedido(i){
  return `<div class="row acoes-fila">
    <button class="btn primary" data-it="abrir">${ICON.thread}${i.alvo.thread?T`Responder na thread`:T`Responder`}</button>
    ${botaoTarefaDoPedido(i)}
  </div><div class="row opcoes-fila">
    <button class="btn ghost sm" data-it="adiar">${ICON.clock} ${T`Adiar`}</button>${botaoFoco(i)}
    <button class="btn ghost sm" data-it="concluir" title="${T`Tirar da fila sem responder nem concluir a tarefa vinculada`}">${ICON.x} ${T`Dispensar`}</button></div>`;
}
function detalheResposta(i,inline){
  const ms=i.x.marcacoes?.length?i.x.marcacoes:[{ts:i.o.ts,userName:i.de,avatar:i.avatar,text:i.texto}];
  const texto=ms.slice().reverse().map((m,pos)=>{
    const de=m.userName||i.de;
    const corpo=String(m.text||'').split('\n').map(textoPlano).join('\n').trim();
    return mensagemOrigem({...i.alvo,msg:m.ts},de,m.avatar,m.ts,semAssunto(corpo,i.topico)||corpo,
      !pos && ms.length>1?`<small>${T`Mais recente`}</small>`:'');
  }).join('');
  const titulo=i.topico||T`Responder a ${i.de}`;
  return `<div class="det-fila resposta-fila${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<h2>${esc(titulo)}</h2><div class="info-fila">${esc(i.contexto)} · ${esc(i.rotulo)}</div>`}
    ${acoesPedido(i)}
    <div class="sub-fila">${ms.length>1?T`Menções na thread`:T`Mensagem de origem`}</div>${texto}</div>`;
}
function detalheFila(i,inline=false){
  if(!i) return '';
  if(i.kind==='aw') return detalheResposta(i,inline);
  const {o,c,pi}=i, resumo=c?.analise?.resumo;
  const de=o?.de||i.de||'';
  const foto=o?.avatar||pessoaPorNome(de)?.avatar||(de===i.de?i.avatar:null)||(o?.uid && pessoaPorId(o.uid)?.avatar)||i.pedido?.avatar;
  const pessoal=i.kind==='pessoal';
  const lembrete=D.tem_lembrete && i.prazo && (i.chave||pessoal) && ['tarefas','prometeu'].includes(i.tipo);
  const etapas=[];
  const passo=(t,quando='',cor='')=>etapas.push(`<div class="passo-fila"><span class="dot ${cor}"></span><span>${esc(t)}</span><span class="quando ${cor}">${esc(quando)}</span></div>`);
  if(pessoal) passo(T`Você criou a tarefa`,quandoCurto(i.criada),'ok');
  // O caderno guarda o nome do autor. Sua própria mensagem aparece como "Você".
  const eu=de===T`Você`||ehEu(de)||(!!o?.uid && o.uid===D.me?.userId);
  if(o?.ts){
    const acao=eu && i.tipo==='prometeu'?T`Você prometeu`:eu && i.tipo==='outros'?T`Você pediu`:
      de?T`${nomeCurtoDe(de,true)} escreveu`:T`Mensagem recebida`;
    passo(acao,quandoCurto(o.ts),'ok');
  }
  if(i.n>1) passo(cobrou(i),espera(i.desde));
  if(i.bloqueante) passo(T`Bloqueia outra entrega`);
  if(i.pedido) passo(T`Falta sua resposta`,i.pedido.rotulo,'warn');
  if(fazendoDesde(i)) passo(T`Você começou`,quandoCurto(fazendoDesde(i)),'ok');
  if(i.tipo==='outros'){
    if(i.ck) passo(T`Verificar resposta`,i.rotulo,i.avisado?'warn':'');
    if(!i.ck || i.prazo) passo(i.quem?T`Aguardando ${i.quem}`:T`Aguardando resposta`,i.ck?pi.txt:i.rotulo);
  }
  else if(i.tipo==='precisa') passo(T`Falta sua resposta`,i.rotulo);
  else if(!i.pedido || i.prazo) passo(pi.cls==='late'?T`Prazo vencido`:i.prazo?T`Entregar`:T`Em aberto`,i.rotulo,pi.cls==='late'?'err':pi.cls==='today'?'warn':'');
  const msg=o?.texto?`<div class="sub-fila">${T`Mensagem de origem`}</div>${mensagemOrigem(i.alvo,eu?T`Você`:de,foto,o.ts,textoPlano(o.texto),'',eu?D.me?.nomeCompleto||de:de)}`:'';
  const relacionadas=filaCompleta.filter(x=>x.key!==i.key && x.alvo.channel===i.alvo.channel &&
    (i.alvo.thread||null)===(x.alvo.thread||null) && x.alvo.msg && x.alvo.msg===i.alvo.msg);
  const pedido=relacionadas.find(x=>x.tipo==='precisa'), outras=relacionadas.filter(x=>x!==pedido && !mesmoCartao(i,x));
  const falta=pedido?`<button class="pedido-vinculado" data-ir-item="${esc(pedido.key)}">${ICON.thread}
    <span>${pedido.quem?T`Falta responder a ${esc(pedido.quem)}`:T`Falta responder`}</span><b>${T`Ver pedido`} ${ICON.avancar}</b></button>`:'';
  const fim=i.kind==='cobrar'?(i.avisado?T`Tirar da lista`:T`Cancelar lembrete`):i.tipo==='outros'?T`Já recebi`:
    i.tipo==='prometeu'?T`Marcar como entregue`:T`Concluir`;
  const abrir=i.alvo.channel?`<button class="btn ghost sm" data-it="abrir" title="${i.alvo.thread?T`Abrir thread`:T`Abrir conversa`}">${ICON.ext} ${i.alvo.thread?T`Thread`:T`Conversa`}</button>`:'';
  const acoes=i.tipo==='precisa'?acoesPedido(i):`<div class="row acoes-fila">
    ${i.pedido?`<button class="btn primary" data-it="abrir">${ICON.thread}${i.alvo.thread?T`Responder na thread`:T`Responder`}</button>`:''}
    <button class="btn ${i.kind==='cobrar'||i.pedido?'':'primary'}" data-it="concluir">${ICON.check} ${fim}</button>
    ${pessoal?`<button class="btn" data-it="editar-tarefa">${ICON.pen} ${T`Editar`}</button>`:''}
    ${i.ck?'':`<button class="btn" data-it="adiar">${ICON.clock} ${T`Adiar`}</button>`}
    ${i.tipo==='outros' && i.alvo.msg && (i.ck||i.kind==='ao'||(o && eu))?`
      <button class="btn" data-it="conferir">${ICON.clock} ${i.ck?T`Mudar lembrete`:T`Lembrar se ninguém responder`}</button>
      ${i.ck&&i.kind!=='cobrar'?`<button class="btn ghost sm" data-it="tirar-lembrete">${T`Cancelar lembrete`}</button>`:''}`:''}
    </div><div class="row opcoes-fila">${botaoFoco(i)}${i.pedido?`<button class="btn ghost sm" data-it="respondido"
      title="${T`Tira só o aviso de resposta. A tarefa continua.`}">${ICON.check} ${T`Já respondi`}</button>`:abrir}
    ${lembrete?`<button class="btn ghost sm" data-lembrar="${esc(i.key)}" title="${T`Lembrar no sino da barra`}">${ICON.sino} ${T`Lembrar`}</button>`:''}</div>`;
  return `<div class="det-fila${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<h2>${esc(i.texto)}</h2><div class="info-fila">
      <span class="quando ${pi.cls}">${i.prazo?ICON.cal:ICON.clock}${esc(i.rotulo)}</span>
      <span>${esc(i.meta)}</span></div>`}
    ${acoes}${escolhaProjeto(i)}${falta}
    <div class="det-col"><div>${i.passo?`<div class="sub-fila">${T`Próximo passo`}</div><div class="passo-pessoal">${esc(i.passo)}</div>`:''}
    ${msg}
    ${resumo?`<div class="sub-fila">${T`Resumo da conversa`}</div><div>${esc(resumo)}</div>`:''}</div>
    <div class="etapas-fila"><div class="sub-fila">${T`Histórico`}</div>${etapas.join('')}</div></div>
    ${outras.length?`<div class="sub-fila">${T`Da mesma mensagem`}</div>${outras.map(x=>linkFila(x)).join('')}`:''}</div>`;
}
let mesmoCartao=()=>false;   // a outra parte do pedido já está logo ao lado (a tela dentro do Slack)
function filaInterna(){ return !painelVisivel(); }
// ---------- etapas ----------
// Quem pediu, o que você está fazendo e a entrega. "Fazendo" é marcado por você: o Fio não adivinha.
function fazendoDesde(i){ return ['tarefas','prometeu'].includes(i.tipo) ? Number(D.andamento?.[i.key]||0) : 0; }
function marcarFazendo(i,quieto){
  const sim=!fazendoDesde(i), a=D.andamento||(D.andamento={});
  if(sim) a[i.key]=agora(); else delete a[i.key];
  send({action:'etapa',key:i.key,fazendo:sim});
  if(!quieto) guardarVolta(i.texto,()=>marcarFazendo(i,true),()=>!!fazendoDesde(i)===sim);
  render(D);
}
function etapasDe(i){
  const o=i.o, eu=!o?.de || o.de===T`Você` || ehEu(o.de) || (!!o.uid && o.uid===meId());
  const de=eu?'':nomeCurtoDe(o.de,true), quando=quandoCurto(o?.ts||(i.kind==='pessoal'?i.criada:0));
  const com=t=>[t,quando].filter(Boolean).join(' · ');
  const ver=i.alvo.channel?{it:'abrir',dica:T`Abrir a conversa`}:{};
  if(i.tipo==='precisa') return [{t:com(T`${de||primeiroNome(i.quem)||T`Alguém`} escreveu`),feita:true,...ver},
    {t:T`Falta responder`,agora:'warn',it:'abrir',dica:T`Abrir a conversa para responder`},
    {t:T`Respondido`,it:'concluir',dica:T`Tirar da fila: já respondi ou não precisa de resposta`}];
  if(i.tipo==='outros') return [{t:com(T`Você pediu`),feita:true,...ver},
    i.avisado?{t:T`Hora de conferir`,agora:'warn',...ver}:{t:i.quem?T`Aguardando ${primeiroNome(i.quem)}`:T`Aguardando`,agora:'sim'},
    {t:T`Recebido`,it:'concluir',dica:T`Já recebi`}];
  const fazendo=fazendoDesde(i), prometi=i.tipo==='prometeu';
  const inicio=i.kind==='pessoal'&&!o?T`Você anotou`:prometi&&eu?T`Você prometeu`:de?T`${de} pediu`:T`Anotada`;
  return [{t:com(inicio),feita:true,...ver},
    ...(i.pedido?[{t:T`Falta responder`,agora:'warn',it:'abrir',dica:T`Abrir a conversa para responder`}]:[]),
    {t:T`Fazendo`,agora:fazendo?'sim':'',feita:!!fazendo,it:'fazendo',marcada:!!fazendo,dica:fazendo?T`Voltar para a fazer`:T`Marcar que você começou`},
    {t:prometi?T`Entregue`:T`Feito`,it:'concluir',dica:prometi?T`Marcar como entregue`:T`Marcar como feita`}];
}
function etapasFila(i){
  const passo=e=>{
    const classe='st'+(e.feita&&!e.agora?' feito':'')+(e.agora?' agora'+(e.agora==='warn'?' warn':''):'');
    const corpo=`<span class="dot${e.feita||e.agora?' cheio':''}"></span>${esc(e.t)}`;
    return e.it?`<button class="${classe}" data-it="${e.it}" title="${esc(e.dica)}"${e.marcada===undefined?'':` aria-pressed="${e.marcada}"`}>${corpo}</button>`
      :`<span class="${classe}">${corpo}</span>`;
  };
  return `<div class="etapas" role="group" aria-label="${T`Etapas`}">${etapasDe(i).map(passo).join('<span class="ln"></span>')}</div>`;
}
const TIPO_ITEM={precisa:'precisa',tarefas:'tarefa',prometeu:'promessa',outros:'outro'};
function linhaFila(i,quadro=false){
  const k=registrar(i.kind==='cobrar'?'cobrar':TIPO_ITEM[i.tipo],i);
  const tarefa=i.tipo==='tarefas', interna=filaInterna(), ativa=interna?UI.expandido===k:UI.itemAgora===k;
  const marca=tarefa?`<button class="marcar-fila" data-it="concluir" aria-label="${T`Concluir ${esc(i.texto)}`}" title="${T`Marcar como feita`}">${ICON.check}</button>`:forma(i.tipo);
  const tarde=i.pi.cls==='late'&&i.rotulo===i.pi.txt?i.pi.curto:i.rotulo;
  const prazo=quadro && tarde===T`sem prazo`?'':tarde;
  const notas=quadro?(i.notas||[]).filter(Boolean).join(' · '):i.meta;
  const foco=i.prioridade?`<span class="foco-marca" role="img" title="${T`Foco de hoje`}" aria-label="${T`Foco de hoje`}">${ICON.flag}</span>`:'';
  const arr=i.x?.de_id?attrPessoa(i.x.de_id,i.de,i.avatar):'';
  return `<div class="item-fila${ativa?' ativa':''}" data-item="${esc(k)}">
    <div class="linha-fila" data-it="escolher">${marca}<button class="texto-fila" ${arr} ${interna?`aria-expanded="${ativa}"`:`aria-pressed="${ativa}"`}>
    <span>${esc(i.tituloFila||i.texto)}</span>${i.topico?`<span class="previa-fila">${esc(semAssunto(i.texto,i.topico))}</span>`:''}${notas?`<small>${esc(notas)}</small>`:''}</button>
    <span class="prazo-fila">${foco}<span class="quando ${i.pi.cls}" title="${esc(i.rotulo)}">
      ${i.pi.cls==='late'?`<span class="vencido">${T`Prazo vencido`}</span>`:''}${esc(prazo)}</span></span>
    ${quadro?etapasFila(i):''}</div>
    ${interna?`<div class="abre-fila" ${ativa?'':'inert'}><div>${ativa?detalheFila(i,true):''}</div></div>`:''}</div>`;
}
function cartaoFila(grupo){ return `<div class="cartao">${grupo.itens.map(i=>linhaFila(i)).join('')}</div>`; }
let filaCompleta=[], filaVisivel=[], saindo=null;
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
      bloco.firstElementChild.innerHTML=ativa?detalheFila(ITENS[k].item,true):'';
    }
    linha.classList.toggle('ativa',ativa);
  }
  $('#main')._html=null;
  if(!interna) renderRight();
  else if(UI.expandido) revelarItem(k);
}
function fecharItem(k,it){
  const cb=cobrancas()[it.item.ck];
  if(it.item.kind==='cobrar') descobrar(it.item.ck);
  else{
    if(cb) descobrar(it.item.ck,true);
    if(it.item.pedido) resolverVarios([it.item.ok||k,it.item.pedido.ok],tituloItem(it),
      it.tipo==='tarefa'?T`Tarefa concluída`:T`Marcado como entregue`);
    else resolver(it.item.ok||k,tituloItem(it),it.tipo==='tarefa'?T`Tarefa concluída`:it.tipo==='precisa'?T`Pedido dispensado`:null,cb);
  }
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
  fecharItem(k,it);
  const fim=()=>{
    if(saindo!==el) return;
    saindo=null;
    if(naFila(UI.sel) || !UI.sel){ renderMain(); renderRight(); }
  };
  // Escondida, a página não anima, e a linha ficaria presa.
  const saida=!document.hidden && el.getAnimations?.().find(a=>a.animationName==='sair-fila');
  if(saida) saida.finished.then(fim,fim);
  else fim();
}
function correspondeItem(i,q){
  return combinarBusca(q,[i.texto,i.passo,i.meta,i.onde,i.assunto,i.quem,i.o?.texto,i.rotulo,i.topico,i.pedido?.texto,
    i.x?.marcacoes?.map(m=>m.userName+' '+m.text).join(' ')].join(' '));
}
function tarefasConcluidas(q){
  return todasTarefas().filter(t=>t.tipo!=='prometi' && feito(t.key) &&
    combinarBusca(q,[t.texto,t.passo,t.conv,t.origem?.de,t.origem?.texto].join(' ')))
    .sort((a,b)=>D.feitos[b.key]-D.feitos[a.key]);
}
// Em Tudo entra o que você fechou de qualquer tipo. De resposta dispensada e promessa entregue, o Fio guarda o título até o fim do dia.
function fechadasFila(filtro){
  const tipo=k=>/^(?:ok|pend):/.test(k)?'precisa':k.startsWith('pr:')?'prometeu':'agora';
  const minhas=filtro==='tarefas'||filtro==='agora'?tarefasConcluidas(UI.buscaFila):[];
  if(filtro==='tarefas') return minhas;
  const prometidas=todasTarefas().filter(t=>t.tipo==='prometi' && feito(t.key)), ja=new Set([...minhas,...prometidas].map(t=>t.key));
  const dia=D.dia?.data && D.dia.data!==diaLocal()?[]:D.dia?.resolvidas||[];
  const soltas=dia.filter(r=>r.titulo && feito(r.key) && !ja.has(r.key) && (filtro==='agora' || tipo(r.key)===filtro)).map(r=>({key:r.key,texto:r.titulo,conv:''}));
  return [...minhas,...[...(['agora','prometeu'].includes(filtro)?prometidas:[]),...soltas].filter(t=>combinarBusca(UI.buscaFila,[t.texto,t.conv].join(' ')))]
    .sort((a,b)=>D.feitos[b.key]-D.feitos[a.key]);
}
function concluidasFila(filtro){
  const tarefas=fechadasFila(filtro);
  if(!tarefas.length) return '';
  const aberta=UI.verConcluidas??!!UI.buscaFila;
  return `<section class="concluidas-fila">
    <button class="btn ghost sm" data-act="concluidas" aria-expanded="${aberta}">${ICON.chev} ${T`Concluídas · ${tarefas.length}`}</button>
    ${aberta?tarefas.map(t=>`<div class="concluida-fila">${ICON.check}<div>${esc(t.texto)}
      <small class="muted">${esc([t.conv,quandoCurto(D.feitos[t.key])].filter(Boolean).join(' · '))}</small></div>
      <button class="btn ghost sm" data-desfazer="${esc(t.key)}">${T`Reabrir`}</button></div>`).join(''):''}
  </section>`;
}
// O agrupamento também define a ordem de seleção ao dar baixa em uma pendência.
function organizarFila(el){
  const opcao=(t,quadros)=>({t,ic:quadros?ICON.thread:ICON.cal,cls:UI.quadros===quadros?'cur':'',fn:()=>{
    UI.quadros=quadros;
    localStorage.setItem('fio.quadros',quadros?'1':'0');
    renderMain(); renderRight();
    revelarItem(UI.itemAgora);
  }});
  abrirMenu(el,[opcao(T`Por conversa`,true),opcao(T`Por urgência`,false)],T`Organizar pendências`);
}
function gruposFila(itens,filtro){
  const grupos=new Map(), inicio=hoje0();
  for(const i of itens){
    if(!noFiltro(i,filtro)) continue;
    let grupo=i.grupo;
    if(filtro==='precisa' && !i.prioridade && i.desde>0) grupo=i.desde<inicio?T`Desde ontem ou antes`:T`Pedidos de hoje`;
    if(!grupos.has(grupo)) grupos.set(grupo,{nome:grupo,itens:[]});
    grupos.get(grupo).itens.push(i);
  }
  return [...grupos.values()];
}
// ---------- um quadro por conversa ----------
// Cada thread (ou conversa) é um quadro com as tarefas dela dentro. A ordem é a da pendência mais urgente.
function quadrosFila(itens,filtro){
  const quadros=new Map(), lista=itens.filter(i=>noFiltro(i,filtro));
  const threads=new Set(lista.filter(i=>i.alvo.thread).map(i=>chaveFrente(i.alvo.channel,i.alvo.thread)));
  for(const i of lista){
    const {channel,thread,msg}=i.alvo;
    let k=chaveFrente(channel,thread)||'pessoais';
    // a mensagem que abriu a thread e as respostas dela são a mesma conversa
    if(channel && !thread && msg && (threads.has(channel+':'+msg) || D.seguidas?.[channel+':'+msg])) k=channel+':'+msg;
    if(!quadros.has(k)) quadros.set(k,{k,itens:[]});
    quadros.get(k).itens.push(i);
  }
  return [...quadros.values()];
}
function dadosQuadro({k,itens}){
  if(k==='pessoais') return {titulo:T`Suas tarefas`,onde:T`Anotadas no Fio`,feitas:0,outras:[]};
  const [channel,thread]=k.split(':'), c=convDaFrente(k), nome=label(c?.name||nomeConversa(channel)), dm=channel.startsWith('D');
  // o título do Claude é da conversa acompanhada; uma thread de um canal acompanhado inteiro tem o assunto dela
  const exata=c && (c.k===k || !thread), raiz=thread && c?.mensagens?.find(m=>m.ts===thread);
  const deThread=thread && itens.find(i=>i.x?.titulo)?.x.titulo;
  const assunto=(exata && (c.analise?.titulo||c.titulo)) || (deThread && curto(textoPlano(deThread),80)) || (raiz && curto(textoPlano(raiz.text),80));
  const pessoa=dm?nome.replace(/^@/,''):nome;
  const outras=exata?(c.analise?.outros||[]).filter(x=>!feito(chaveTar(c.k,x))):[];
  const feitas=!exata?0:(c.analise?.feitas||[]).filter(f=>f.dono==='eu').length+tarefasDe(c).filter(t=>feito(t.key)).length;
  if(c?.notas){   // as suas notas: o título é o projeto, quando é um só
    const [projeto,...mais]=new Set(itens.map(i=>i.projeto||'')), um=!mais.length && projeto;
    return {titulo:um||nome,onde:um?nome:'',um,notas:true,alvo:{channel,thread:null},c,outras,feitas,nome};
  }
  const r=conversa(channel), av=c?avatarConversa(c):{url:dm?r?.avatar||itens[0].avatar:null,tipo:dm?'dm':r?.tipo||tipoDe(nome)};
  return {titulo:assunto||pessoa,onde:[assunto?pessoa:dm?T`Mensagem direta`:'',thread?'thread':''].filter(Boolean).join(' · '),
    alvo:{channel,thread:thread||null},c,outras,feitas,av,nome};
}
// o que outra pessoa ficou de fazer na mesma conversa: sem contar como pendência sua
function outraNoQuadro(c,x){
  const pi=prazoInfo(x.prazo), alvo=alvoOrigem(c,x.origem), p=x.quem_id && pessoaPorId(x.quem_id);
  return `<button class="outra-quadro" ${attrAlvo(alvo)} title="${T`Ver a mensagem`}">${avatar(p?.avatar,x.quem,'xs')}
    <span><b>${esc(nomeCurtoDe(x.quem,true)||T`Alguém`)}</b> ${esc(x.texto)}${x.bloqueante?` <span class="muted">${T`· bloqueante`}</span>`:''}</span>
    ${pi.txt?`<span class="quando ${pi.cls}">${esc(pi.cls==='late'?pi.curto:pi.txt)}</span>`:''}</button>`;
}
function quadroHTML(q,comOutras){
  const d=dadosQuadro(q), n=q.itens.length;
  const sub=[d.onde,n>1?T`${n} em aberto`:'',d.feitas?d.feitas+(d.feitas===1?T` feita`:T` feitas`):''].filter(Boolean).join(' · ');
  const cab=`${d.notas?`<div class="av">${ICON.pen}</div>`:d.alvo?avatar(d.av.url,d.nome,'',d.av.tipo):`<div class="av">${ICON.tasks}</div>`}
    <span><b>${esc(d.titulo)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span>`;
  const lim=UI.todas['quadro:'+q.k]?Infinity:3, outras=comOutras?d.outras:[];
  return `<section class="quadro" aria-label="${esc(d.titulo)}">
    ${d.alvo?`<button class="cab-quadro" ${attrAlvo(d.alvo)} title="${T`Abrir a conversa`}">${cab}</button>`:`<div class="cab-quadro">${cab}</div>`}
    ${q.itens.map(i=>linhaFila(d.um?{...i,projetoNoTitulo:true}:i,true)).join('')}
    ${outras.length?`<div class="outras-quadro"><small>${T`Com outras pessoas`}</small>${outras.slice(0,lim).map(x=>outraNoQuadro(d.c,x)).join('')}
      ${outras.length>lim?`<button class="btn sm ghost" data-todas="quadro:${esc(q.k)}">${T`Mostrar as outras ${outras.length-lim}`}</button>`:''}</div>`:''}</section>`;
}
// Colunas do tamanho da janela. Cada quadro vai para a coluna mais curta, sempre do mais urgente para o menos.
function colunasQuadros(n){
  const home=$('#main'), z=parseFloat(document.body.style.zoom)||1;
  return Math.max(1,Math.min(3,n,Math.floor((home.clientWidth/z-60)/410)));
}
function quadrosHTML(quadros,comOutras){
  const n=UI._colunas=colunasQuadros(UI._quadros=quadros.length);
  const colunas=Array.from({length:n},()=>({altura:0,html:''}));
  for(const q of quadros){
    const c=colunas.reduce((a,b)=>b.altura<a.altura?b:a);
    c.html+=quadroHTML(q,comOutras);
    c.altura+=1.4+q.itens.length;
  }
  return `<div class="quadros" style="--colunas:${n}">${colunas.map(c=>`<div>${c.html}</div>`).join('')}</div>`;
}
new ResizeObserver(()=>{
  if(!D || !UI.quadros || !naFila(UI.sel) || !$('.quadros')) return;
  if(colunasQuadros(UI._quadros)!==UI._colunas) renderMain();
}).observe($('#main'));
function filaVazia(filtro){
  const busca=!!UI.buscaFila, adiados=adiadosTodos().length;
  if(!busca && conferindo()) return conferindo()==='busca'||DENTRO?conferindoHTML():'';   // sem o Slack, o aviso já está no topo
  const vazio={precisa:T`Nenhum pedido de resposta`,tarefas:T`Nenhuma tarefa em aberto`,
    prometeu:T`Nenhum compromisso em aberto`,outros:T`Nenhum retorno pendente`,agora:D.slack_ok?T`Tudo em dia`:T`Nenhuma pendência salva`};
  const titulo=busca?T`Nenhum resultado neste filtro`:vazio[filtro];
  const voltar=`<button class="btn" data-sel="lista:agora">${T`Ver todas as pendências`}</button>`;
  const limpar=`<button class="btn" data-act="limpar-fila">${T`Limpar busca`}</button>`;
  const acao=busca?limpar:filtro==='tarefas'||filtro==='agora'?botaoNovaTarefa():voltar;
  const adiado=!busca && adiados?`<button class="btn ghost" data-sel="lista:adiados">${T`Ver adiados (${adiados})`}</button>`:'';
  return `<div class="sem-itens"><strong>${titulo}</strong><div class="row">${acao}${adiado}</div></div>`;
}
function contagemFila(itens){
  const aguardando=itens.filter(i=>i.tipo==='outros').length;
  return T`${itens.length-aguardando} com você · ${aguardando} aguardando`;
}
function corGrupo(nome){ return nome===T`Atrasadas`?'late':nome===T`Hoje`?'today':''; }
function renderAgora(M){
  const filtro=UI.sel.slice(6);
  filaCompleta=filaAgora();
  const itens=filaCompleta.filter(i=>!UI.buscaFila||correspondeItem(i,UI.buscaFila));
  const grupos=UI.quadros?quadrosFila(itens,filtro):gruposFila(itens,filtro);
  filaVisivel=grupos.flatMap(g=>g.itens);
  if(!filaVisivel.some(i=>i.key===UI.itemAgora)) UI.itemAgora=filaVisivel[0]?.key||null;
  if(!filaVisivel.some(i=>i.key===UI.expandido)) UI.expandido=null;
  if(saindo?.isConnected && M.dataset.tela===UI.sel && !filaVisivel.some(i=>i.key===saindo.dataset.item)) return;
  for(const k in ITENS) delete ITENS[k];
  const filtros=Object.entries(FILTROS).map(([id,txt])=>{
    const n=itens.filter(x=>noFiltro(x,id)).length;
    return `<button data-sel="lista:${id}" aria-pressed="${id===filtro}">${txt} <span>${n}</span></button>`;
  }).join('');
  const ordem=UI.quadros?T`Conversa`:T`Urgência`;
  let h=`<div class="home agora${UI.quadros?' com-quadros':''}">${avisoConexao()}<header class="cab-fila">
    <div class="titulo-fila"><div><h2>${T`Pendências`}</h2><p class="resumo-fila">${contagemFila(itens)}</p></div>
      <div class="controles-fila">${campoFiltro('busca-fila',T`Filtrar lista`,UI.buscaFila)}
        <button class="btn agrupar" data-act="agrupar-fila" title="${T`Organizar por conversa ou por urgência`}" aria-label="${T`Organizar pendências. Agora por ${ordem.toLowerCase()}`}">
          ${UI.quadros?ICON.thread:ICON.list}<span>${ordem}</span>${ICON.chev}</button>
      </div>
    </div>
    <div class="filtros" role="group" aria-label="${T`Tipo de pendência`}">${filtros}</div></header>`;
  if(UI.quadros && grupos.length) h+=quadrosHTML(grupos,filtro==='agora' && !UI.buscaFila);
  else for(const g of grupos){
    const {nome}=g, destaque=nome===T`Foco de hoje`?ICON.flag:'';
    h+=`<section class="grupo-fila"><h3 class="rotulo-fio ${corGrupo(nome)}">${destaque}${esc(nome)} <span>${g.n??g.itens.length}</span></h3>${cartaoFila(g)}</section>`;
  }
  const concluidas=concluidasFila(filtro);
  if(!filaVisivel.length && !(concluidas && UI.buscaFila)) h+=filaVazia(filtro);
  atualizarCentro(M,h+concluidas+'</div>','busca-fila');
}
