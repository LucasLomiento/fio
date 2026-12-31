"use strict";
// ---------- a página de alguém: filtros, projeto e resumo ----------
// As frentes (equipe.js) com os mesmos filtros de Pendências e juntas por projeto. O projeto é o mesmo de lá: o que você
// escolheu, o que o Claude disse (fio/porprojeto.py) ou o nome do canal.
const TIPOS_PESSOA={tudo:T`Tudo`,precisa:T`Responder`,tarefas:T`Tarefas`,prometeu:T`Prometeu`,outros:T`Aguardando`,feitas:T`Entregues`};
function fichaPessoa(uid){ return UI.ficha?.uid===uid?UI.ficha:(UI.ficha={uid,tipo:'tudo',projeto:null,...cfg().vista?.fichas?.[uid]}); }
function guardarFicha(f){
  const {[f.uid]:_,...fichas}=cfg().vista?.fichas||{};
  guardarVista({fichas:f.tipo==='tudo' && f.projeto===null?fichas:{...fichas,[f.uid]:{tipo:f.tipo,projeto:f.projeto}}});
}
function abertasDe(g){ return g.entregas.filter(e=>!e.feita); }
// a frente do jeito que as contas de projeto (porprojeto.js) esperam um item
function itemDaFrente(g){
  const alvos=[...g.entregas.flatMap(e=>e.juntas||[e]).map(e=>e.alvo),...g.espera.map(x=>x.alvo),...g.esperam.map(x=>({channel:x.channel,msg:x.ultima_ts}))];
  const msg=alvos.find(a=>a?.channel===g.channel && a.msg)?.msg||null, textos=g.entregas.map(e=>e.texto);
  return {g,key:'frente:'+g.fk,texto:g.titulo||textos[0]||textoPlano((g.esperam[0]||g.espera[0])?.texto),titulo:g.titulo||'',conv:g.conv?.name||g.label||'',
    alvo:{channel:g.channel,thread:g.thread||null,msg},trecho:[g.resumo,...textos].filter(Boolean).join(' ')};
}
function tiposDaEntrega(e,nome){
  if(e.feita) return ['feitas'];
  return [e.prom || (e.origem?.de && mesmoNome(e.origem.de,nome))?'prometeu':'tarefas',...(e.semResposta?['precisa']:[])];
}
// quantas coisas a frente tem de cada tipo; a espera que trava a única entrega aberta é a etapa dela e conta uma vez no total
function contaFrente(g,tipo,nome){
  if(tipo==='tudo') return abertasDe(g).length+g.esperam.length+(abertasDe(g).length===1?0:g.espera.length);
  return g.entregas.filter(e=>tiposDaEntrega(e,nome).includes(tipo)).length+(tipo==='precisa'?g.esperam.length:tipo==='outros'?g.espera.length:0);
}
// a frente só com o que é do filtro; a espera vai junto da entrega que ela trava
function noTipo(g,tipo,nome){
  if(tipo==='tudo') return g;
  const travada=abertasDe(g).length===1 && g.espera.length;
  const entregas=tipo==='outros'?(travada?abertasDe(g):[]):g.entregas.filter(e=>tiposDaEntrega(e,nome).includes(tipo));
  return {...g,entregas,esperam:tipo==='precisa'?g.esperam:[],espera:tipo==='outros'||(travada && abertasDe({entregas}).length)?g.espera:[],feita:tipo==='feitas'};
}
// o que há ali, numa linha: "3 entregas · 1 atrasada · 1 para hoje · 1 pedido sem resposta"
function resumoFrentes(frentes){
  const es=frentes.flatMap(abertasDe), n=es.length, de=cls=>es.filter(e=>prazoInfo(e.prazo).cls===cls).length;
  const late=de('late'), hoje_=de('today'), sem=frentes.reduce((s,g)=>s+g.esperam.length,0)+es.filter(e=>e.semResposta).length;
  const proxima=late||hoje_?null:es.filter(e=>e.prazo).sort((a,b)=>prazoInfo(a.prazo).ord-prazoInfo(b.prazo).ord)[0];
  return [n?(n===1?T`1 entrega`:T`${n} entregas`):'',late?(late===1?T`1 atrasada`:T`${late} atrasadas`):'',hoje_?T`${hoje_} para hoje`:'',
    proxima?T`próxima: ${contagem(proxima.prazo).txt}`:'',sem?(sem===1?T`1 pedido sem resposta`:T`${sem} pedidos sem resposta`):''].filter(Boolean).join(' · ');
}
// O Claude diz o projeto só do que ainda não tem um, e depois de ter lido a página: com o título e o resumo, ele acerta.
function projetosDaPessoa(uid,frentes){
  if(!liderOn() || !naEquipe(uid) || (faltaEntender(uid).length && !dadosDe(uid)?.entendido?.erro)) return;
  pedirProjetos(frentes.map(itemDaFrente).map(i=>({assunto:assuntoDe(i),onde:lugarDe(i),titulo:i.titulo,texto:i.trecho})));
}
function filtrosPessoaHTML(uid,nome,frentes){
  const f=fichaPessoa(uid), quadros=quadrosProjeto(frentes.map(itemDaFrente)), atual=f.projeto===null?null:quadros.find(q=>q.k===f.projeto);
  if(f.projeto!==null && !atual) f.projeto=null;
  const daqui=atual?atual.itens.map(i=>i.g):frentes, n=t=>daqui.reduce((s,g)=>s+contaFrente(g,t,nome),0);
  if(f.tipo!=='tudo' && !n(f.tipo)) f.tipo='tudo';
  const porProjeto=UI.ordemPessoa!=='urgencia';
  return `<div class="cab-frentes"><div><h3 class="rotulo-fio">${T`Entregas e pedidos nos canais`}</h3><p class="resumo-fila">${esc(resumoFrentes(daqui))}</p></div>
    <div class="controles-fila">${quadros.length>1?`<button class="btn agrupar" data-act="projeto-pessoa" title="${T`Ver um projeto só`}"><span>${esc(atual?atual.projeto||T`Sem projeto`:T`Todos os projetos`)}</span>${ICON.chev}</button>`:''}
      <button class="btn agrupar" data-act="ordem-pessoa" title="${T`Organizar por projeto ou urgência`}">${ICON.list}<span>${porProjeto?T`Por projeto`:T`Por urgência`}</span>${ICON.chev}</button></div></div>
    <div class="filtros" role="group" aria-label="${T`Filtrar entregas e pedidos`}">${Object.entries(TIPOS_PESSOA).filter(([t])=>t==='tudo'||n(t)).map(([t,txt])=>
      `<button data-tipo-pessoa="${t}" aria-pressed="${t===f.tipo}">${txt} <span>${n(t)}</span></button>`).join('')}</div>`;
}
function frentesHTML(uid,frentes,nome,pn,pess){
  const f=fichaPessoa(uid), vistas=[];
  const quadros=quadrosProjeto(frentes.map(itemDaFrente)).filter(q=>f.projeto===null||q.k===f.projeto);
  const desenhar=g=>frenteHTML(g,pn,pess);
  const doTipo=gs=>gs.filter(g=>contaFrente(g,f.tipo,nome)>0).map(g=>noTipo(g,f.tipo,nome));
  if(UI.ordemPessoa==='urgencia'){
    const ks=new Set(quadros.flatMap(q=>q.itens.map(i=>i.g.fk)));
    return doTipo(frentes.filter(g=>ks.has(g.fk))).map(desenhar).join('');
  }
  for(const q of quadros){
    const gs=doTipo(q.itens.map(i=>i.g));
    if(!gs.length) continue;
    const sub=f.tipo==='feitas'?'':resumoFrentes(gs);
    vistas.push(`<section class="projeto-pessoa" aria-label="${esc(q.projeto||T`Sem projeto`)}"><div class="cab-quadro">${pecaProjeto({nome:q.projeto})}<span><b>${esc(q.projeto||T`Sem projeto`)}</b>${sub?`<small>${esc(sub)}</small>`:''}</span></div>
      ${gs.map(desenhar).join('')}</section>`);
  }
  return vistas.join('');
}
function botaoProjetoFrente(g){
  const nome=projetoDe(itemDaFrente(g))||T`Sem projeto`, rotulo=UI.ordemPessoa==='urgencia';
  return `<button class="btn sm ghost projeto-frente" data-projeto-frente="${esc(g.fk)}" title="${T`Mudar de projeto`}" aria-label="${T`Mudar de projeto. Agora em ${esc(nome)}`}">${ICON.pasta}${rotulo?' '+esc(nome):''}</button>`;
}
function pessoaAberta(){ return UI.sel?.startsWith('p:')?UI.sel.slice(2):null; }
function menuOrdemPessoa(el){
  const opcao=(t,ordem,ic)=>({t,ic,cls:(UI.ordemPessoa==='urgencia')===(ordem==='urgencia')?'cur':'',fn:()=>{ UI.ordemPessoa=ordem; guardarVista({pessoa:ordem}); renderMain(); }});
  abrirMenu(el,[opcao(T`Por projeto`,'projeto',ICON.pasta),opcao(T`Por urgência`,'urgencia',ICON.cal)],T`Organizar a página`);
}
function menuProjetoPessoa(el){
  const uid=pessoaAberta(); if(!uid) return;
  const f=fichaPessoa(uid), nome=infoPessoa(uid).nome, frentes=frentesDe(uid);
  const opcao=(t,k,gs,ic)=>({t,ic,d:String(gs.reduce((s,g)=>s+contaFrente(g,'tudo',nome),0)||''),cls:f.projeto===k?'cur':'',fn:()=>{ f.projeto=k; f.tipo='tudo'; guardarFicha(f); renderMain(); }});
  abrirMenu(el,[opcao(T`Todos os projetos`,null,frentes,ICON.list),'-',...quadrosProjeto(frentes.map(itemDaFrente)).map(q=>opcao(q.projeto||T`Sem projeto`,q.k,q.itens.map(i=>i.g),q.projeto?ICON.pasta:ICON.x))],T`Projeto`);
}
$('#main').addEventListener('click',e=>{
  const uid=pessoaAberta(), tipo=e.target.closest('[data-tipo-pessoa]')?.dataset.tipoPessoa, fk=e.target.closest('[data-projeto-frente]');
  if(!uid || (!tipo && !fk)) return;
  if(tipo){ const f=fichaPessoa(uid); f.tipo=tipo; guardarFicha(f); renderMain(); $(`#main [data-tipo-pessoa="${tipo}"]`)?.focus({preventScroll:true}); return; }
  const g=frentesDe(uid).find(g=>g.fk===fk.dataset.projetoFrente);
  if(g) abrirMenu(fk,menuProjetos(itemDaFrente(g)),T`De que projeto é?`);
});
// A equipe é atualizada a cada 5 min; quem você abre é atualizado na hora (e de novo se a página fica aberta).
function verPessoa(uid){
  if(UI._viu?.uid===uid && agora()-UI._viu.t<120) return;
  UI._viu={uid,t:agora()};
  send({action:'ver_pessoa',id:uid});
}
function noProjetoAberto(uid,g){
  const k=fichaPessoa(uid).projeto;
  return k===null || quadrosProjeto([itemDaFrente(g)])[0].k===k;
}
