"use strict";
// O que você já fez, com a mesma cara do que está em aberto: o cartão abre e mostra o que era, os itens e como terminou.
// Vem das tarefas (marcadas por você ou pelo Claude) e do histórico (fio/historico.py): o que te passaram e você entregou
// sem acompanhar a conversa, os pedidos que respondeu, as promessas e o que era de uma conversa que você parou de acompanhar.
const DO_HISTORICO={resposta:'precisa',prometi:'prometeu'};
function itemFechado(t,tipo,fechado){
  const i=itemFila(tipo==='precisa'?'tarefas':tipo,{...t,prazo:null,pi:prazoInfo(null)}), quem=primeiroNome(t.quem), quando=quandoCurto(t.origem?.ts);
  const inicio={passou:T`${quem} te passou`,apontou:T`${quem} te falou desta conversa`,assumiu:T`Você assumiu`,resposta:T`${quem} escreveu`}[t.tipo];
  const comecou=inicio&&[inicio,quando].filter(Boolean).join(' · ');
  return {...i,tipo,inicio:comecou,fechado,prioridade:false,bloqueante:false,duvida:null,n:1,notas:[],
    rotulo:quandoCurto(fechado.t),meta:[i.kind==='pessoal'?T`Tarefa pessoal`:i.onde,comecou||etapasDe(i)[0].t].filter(Boolean).join(' · ')};
}
function todasFechadas(){
  const out=[], por=(t,tipo,f)=>out.push(itemFechado(t,tipo,f)), tipoDaTarefa=t=>t.tipo==='prometi'?'prometeu':'tarefas';
  for(const t of todasTarefas()) if(feito(t.key)) por({...t,alvo:alvoTarefa(t)},tipoDaTarefa(t),{t:D.feitos[t.key],voltar:`data-desfazer="${esc(t.key)}"`});
  for(const c of seguidas()) for(const f of c.analise?.feitas||[]){
    if(f.dono!=='eu') continue;
    const key=chaveTar(c.k,f);
    if(!feito(key)) por({...f,chave:c.k,conv:c.name,key,alvo:alvoOrigem(c,f.origem||(!f.prova?.channel&&f.prova))},tipoDaTarefa(f),
      {t:f.feita_em||f.prova?.ts,claude:true,prova:f.prova,voltar:`data-reabrir="${esc(c.k)}" data-id="${esc(f.id)}"`});
  }
  const ja=new Set(out.map(i=>i.key)), prometidas=new Set(out.filter(i=>i.tipo==='prometeu').map(i=>i.o?.ts)), respondidas=new Set();
  for(const h of Object.values(D.historico||{})){
    if(h.reaberta || ja.has(h.key) || (h.tipo==='prometi' && prometidas.has(h.origem?.ts))) continue;
    const tipo=DO_HISTORICO[h.tipo]||'tarefas', msg=['passou','apontou'].includes(h.tipo)?h.thread_ts:h.origem?.ts;
    if(h.tipo==='resposta') respondidas.add(h.key.slice(3));
    por({...h,kind:'hist',x:h.sobre?{sobre:h.sobre}:null,alvo:{channel:h.channel,thread:h.thread_ts||null,msg}},tipo,
      {t:h.feito_em,prova:h.prova,tipo:h.tipo,marcada:h.marcada,voltar:h.marcada?`data-desfazer="${esc(h.key.replace(/^re:/,'ok:'))}"`:/^(?:as|pr):/.test(h.key)?`data-desfazer="${esc(h.key)}"`:''});
    ja.add(h.key);
  }
  // o pedido dispensado hoje: o Fio guarda só o título, até o fim do dia
  for(const r of D.dia?.data && D.dia.data!==diaLocal()?[]:D.dia?.resolvidas||[]){
    if(!r.titulo || !feito(r.key) || ja.has(r.key) || respondidas.has(r.key.replace(/^ok:/,''))) continue;
    const [,channel,thread]=/^ok:a[wo]:([A-Z]\w+)(?::(\d+\.\d+))?:\d+\.\d+$/.exec(r.key)||[];
    por({key:r.key,texto:r.titulo,kind:'hist',conv:' ',alvo:{channel,thread:thread||null}},/^(?:ok|pend):/.test(r.key)?'precisa':r.key.startsWith('pr:')?'prometeu':'tarefas',
      {t:D.feitos[r.key],dispensado:/^(?:ok|pend):/.test(r.key),voltar:`data-desfazer="${esc(r.key)}"`});
  }
  return out.sort((a,b)=>b.fechado.t-a.fechado.t);
}
function tarefasConcluidas(q){ return todasFechadas().filter(i=>i.tipo==='tarefas' && correspondeItem(i,q)); }
function fechadasFila(filtro){ return todasFechadas().filter(i=>(filtro==='agora'||i.tipo===filtro) && (!UI.buscaFila||correspondeItem(i,UI.buscaFila))); }
let fechadasVisiveis=[];
function concluidasFila(filtro){
  const todas=fechadasFila(filtro), aberta=UI.verConcluidas??!!UI.buscaFila;
  fechadasVisiveis=[];
  if(!todas.length) return '';
  const lim=UI.buscaFila||UI.todas.concluidas?Infinity:15, dias=new Map(), vistas=aberta?todas.slice(0,lim):[];
  // o mesmo agrupamento do que está em aberto: por projeto, por conversa ou, na lista por urgência, por dia
  const quadros=!UI.quadros?[]:UI.quadros===POR_PROJETO?quadrosProjeto(vistas):quadrosFila(vistas);
  fechadasVisiveis=UI.quadros?quadros.flatMap(q=>q.itens):vistas;
  if(!UI.quadros) for(const i of vistas){
    const dia=diaRotulo(i.fechado.t), nome=[T`Hoje`,T`Ontem`].includes(dia)?dia:T`Antes`;
    dias.set(nome,[...(dias.get(nome)||[]),i]);
  }
  return `<section class="concluidas-fila">
    <button class="btn ghost sm" data-act="concluidas" aria-expanded="${aberta}">${ICON.chev} ${T`Concluídas · ${todas.length}`}</button>
    ${quadros.length?quadrosHTML(quadros,false,true):''}${[...dias].map(([nome,l])=>`<div class="grupo-fila"><h3 class="rotulo-fio">${esc(nome)} <span>${l.length}</span></h3>${l.map(i=>`<div class="cartao">${linhaFila(i)}</div>`).join('')}</div>`).join('')}
    ${aberta && todas.length>lim?`<button class="btn sm" data-todas="concluidas">${T`Mostrar as outras ${todas.length-lim}`}</button>`:''}
  </section>`;
}
function bolinhaFeita(i){
  const {voltar}=i.fechado;
  return voltar?`<button class="marcar-fila feita ${i.tipo}" ${voltar} title="${T`Reabrir`}" aria-label="${T`Reabrir ${esc(i.texto)}`}">${ICON.check}</button>`
    :`<span class="marcar-fila feita ${i.tipo}" role="img" aria-label="${T`Concluída`}">${ICON.check}</span>`;
}
// O mesmo cartão de um trabalho em aberto, só para ler: o que foi feito de um lado e, do outro, de onde veio e como terminou.
function detalheFechado(i,inline){
  const {o,c,fechado:f}=i, resumo=i.kind==='hist'?'':i.resumo||c?.analise?.resumo, passos=[];
  const passo=(t,quando,alvo)=>passos.push(`<${alvo?`button ${attrAlvo(alvo)} title="${T`Ver a mensagem`}"`:'div'} class="passo-fila"><span class="dot ok"></span><span>${esc(t)}</span><span class="quando">${esc(quando)}</span></${alvo?'button':'div'}>`);
  const aspas=t=>`“${curto(textoPlano(t),120)}”`, passada=['passou','apontou'].includes(f.tipo);
  if(o?.ts || i.criada) passo(etapasDe(i)[0].t.split(' · ')[0]+(passada&&o?.texto?': '+aspas(o.texto):''),quandoCurto(o?.ts||i.criada));
  if(i.disse) passo(T`Você respondeu “${curto(i.disse,60)}”`,'');
  if(fazendoDesde(i)) passo(T`Você começou`,quandoCurto(fazendoDesde(i)));
  const fim=f.dispensado?T`Dispensado`:f.marcada?T`Você tirou da fila`:f.tipo==='resposta'?T`Você respondeu`:i.tipo==='prometeu'?T`Entregue`:T`Feito`, p=f.prova;
  const eu=!p?.de || p.de===T`Você` || ehEu(p.de);
  passo(fim+(p?.texto?`: ${eu?'':nomeCurtoDe(p.de,true)+' '}${aspas(p.texto)}`:''),quandoCurto(f.t),
    p?.channel?alvoOrigem(c,p):p?.ts&&i.alvo.channel?{...i.alvo,msg:p.ts}:null);
  // no que te passaram, o pedido é a mensagem de lá, e não o recado de quem passou
  const de=passada||f.tipo==='assumiu'?i.autor||i.quem:o?.de, texto=passada?i.texto:o?.texto, minha=!de || de===T`Você` || ehEu(de);
  const foto=(de===o?.de && o?.avatar) || pessoaPorNome(de||'')?.avatar;
  const msg=texto && i.alvo.channel?`<div class="sub-fila">${T`Mensagem de origem`}</div>${mensagemOrigem(i.alvo,minha?T`Você`:de,minha?D.me?.avatar:foto,passada?i.alvo.msg:o?.ts,textoPlano(texto),'',minha?D.me?.nomeCompleto||T`Você`:de)}`:'';
  const itens=(i.itens||[]).map(x=>`<div class="sub-item lido${x.feito?' feito':''}"><span class="marca-item"><span class="caixa-item">${ICON.check}</span><span class="texto-item">${esc(x.texto)}</span></span>${provaItem(x)}</div>`).join('');
  const esquerda=itens?`${progressoItens({...i,fechado:f})}<div class="subs-itens">${itens}</div>`:msg+sobreHTML(i.x?.sobre);
  return `<div class="det-fila trabalho fechado${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<div class="titulo-trabalho">${bolinhaFeita(i)}<h2>${esc(curto(i.texto,200))}</h2></div><div class="info-fila"><span class="quando">${ICON.check}${esc(i.rotulo)}</span><span>${esc(i.meta)}</span></div>`}
    <div class="row acoes-trabalho">${f.voltar?`<button class="btn sm" ${f.voltar}>${ICON.refresh} ${T`Reabrir`}</button>`:''}${botaoProjeto(i)}
      ${i.alvo.channel?`<button class="btn ghost sm" data-it="abrir">${ICON.ext} ${i.alvo.thread?T`Thread`:T`Conversa`}</button>`:''}</div>
    <div class="corpo-trabalho">${esquerda?`<div class="esq-trabalho">${esquerda}</div>`:''}
    <div class="lado-trabalho">${resumo?`<div class="sub-fila">${T`Resumo da conversa`}</div><div>${esc(resumo)}</div>`:''}${itens?msg:''}
      <div class="sub-fila">${T`Histórico`}</div><div class="etapas-fila">${passos.join('')}</div></div></div></div>`;
}
