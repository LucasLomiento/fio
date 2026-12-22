"use strict";
// ======================================================================
// Perguntar ao Claude sobre qualquer coisa do Slack (fio/consulta.py). Só por clique, de qualquer tela.
// A conversa fica só na memória da janela: fechar o Fio apaga. Fechar o diálogo não para a resposta.
// ======================================================================
const CONSULTA={itens:[], rascunho:'', n:0};   // itens: {id, q, fase, onde, buscas[], texto, fontes[], erro}
const dialogoConsulta=$('#consulta');
const EXEMPLOS_CONSULTA=[T`O que me pediram nos últimos sete dias?`,T`Quais prazos foram combinados este mês?`,T`O que ainda falta eu responder, e a quem?`];
function consultaAndando(){ const i=CONSULTA.itens.at(-1); return i && i.texto===undefined && !i.erro ? i : null; }

function abrirConsulta(q){
  if(q!==undefined) CONSULTA.rascunho=q;
  CONSULTA.pronta=false;
  if(!dialogoConsulta.open) dialogoConsulta.showModal();
  const ta=$('#consulta-q');
  ta.value=CONSULTA.rascunho;
  pintarConsulta(true); alturaConsulta();
  ta.focus();
  renderStatus();
}
function alturaConsulta(){
  const ta=$('#consulta-q');
  ta.style.height='auto';
  ta.style.height=Math.min(ta.scrollHeight+2,132)+'px';
}
function enviarConsulta(q){
  q=String(q||'').trim();
  if(!q || consultaAndando()) return;
  const historico=CONSULTA.itens.filter(i=>i.texto).slice(-4).map(i=>({q:i.q,r:i.texto}));
  const id=Date.now()+'-'+(++CONSULTA.n);
  CONSULTA.itens.push({id,q,fase:'pensando',buscas:[]});
  CONSULTA.rascunho=''; $('#consulta-q').value='';
  send({action:'consultar',id,q,historico});
  pintarConsulta(true); alturaConsulta(); renderStatus();
}
function pararConsulta(){
  const i=consultaAndando(); if(!i) return;
  send({action:'consulta_parar',id:i.id});
  i.erro=T`Você parou esta pergunta.`;
  pintarConsulta(); renderStatus();
}
function novaConsulta(){
  const i=consultaAndando(); if(i) send({action:'consulta_parar',id:i.id});
  CONSULTA.itens=[];
  pintarConsulta(); renderStatus();
  $('#consulta-q').focus();
}
window.__consulta=function(json){
  const r=typeof json==='string'?JSON.parse(json):json, i=CONSULTA.itens.find(x=>x.id===r?.id);
  if(!i || i!==consultaAndando()) return;
  if(r.ok===undefined){
    i.fase=r.fase; i.onde=r.onde||'';
    if(r.q) i.buscas.push(r.q);
  } else if(r.ok){
    i.texto=r.texto||''; i.fontes=r.fontes||[]; i.buscas=r.buscas||i.buscas;
  } else i.erro=r.error||T`Não consegui responder agora. Tente de novo.`;
  if(dialogoConsulta.open) pintarConsulta(true);
  else if(r.ok!==undefined){
    CONSULTA.pronta=true;
    toast(r.ok?T`O Claude respondeu a sua pergunta`:T`O Claude não conseguiu responder`,[{t:T`Ver`,fn:()=>abrirConsulta()}],12000);
  }
  renderStatus();
};

// ---------- a resposta ----------
// texto do Claude: parágrafos, listas com "- " e **negrito**; [3] vira o número que abre a mensagem
function respostaHTML(i){
  const fonte=new Map((i.fontes||[]).map(f=>[f.n,f]));
  const linha=x=>fmtSlack(x.replace(/\*\*(.+?)\*\*/g,'*$1*')).replace(/\s*\[(\d+)\]/g,(m,n)=>{
    const f=fonte.get(+n);
    return f?`<button class="fonte" ${alvoFonte(f)} title="${esc(tituloFonte(f)+': '+textoPlano(f.texto||''))}">${n}</button>`:m;
  });
  let h='', lista=false;
  for(const l of String(i.texto).split('\n')){
    const m=l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if(m && !lista){ h+='<ul>'; lista=true; }
    if(!m && lista && l.trim()){ h+='</ul>'; lista=false; }
    if(m) h+='<li>'+linha(m[1])+'</li>';
    else if(l.trim()) h+='<p>'+linha(l.replace(/^#+\s*/,''))+'</p>';
  }
  return h+(lista?'</ul>':'');
}
function alvoFonte(f){ return attrAlvo({channel:f.channel, thread:f.thread_ts&&f.thread_ts!==f.ts?f.thread_ts:null, msg:f.ts}); }
function tituloFonte(f){
  const quem=f.user && f.user===meId()?T`Você`:f.userName;
  return [quem, f.tipo==='dm'?T`mensagem direta`:label(f.label), quandoCurto(f.ts)].filter(Boolean).join(' · ');
}
function fontesHTML(i){
  const fs=i.fontes||[], todas=UI.todas['fontes:'+i.id], lim=4;
  if(!fs.length) return '';
  return `<div class="fontes"><small>${T`De onde veio`}</small>${fs.slice(0,todas?Infinity:lim).map(f=>`<button class="linha-fonte" ${alvoFonte(f)} title="${T`Abrir a conversa nesta mensagem`}">
      <span class="fonte">${f.n}</span><span><b>${esc(tituloFonte(f))}</b><span>${esc(curto(textoPlano(f.texto||''),150))}</span></span></button>`).join('')}
    ${fs.length>lim&&!todas?`<button class="btn sm ghost" data-x="consulta-fontes" data-id="${esc(i.id)}">${T`Mostrar as outras ${fs.length-lim}`}</button>`:''}</div>`;
}
function andamentoHTML(i){
  const t=i.fase==='buscando'?T`Procurando no Slack…`:i.fase==='lendo'?T`Lendo a conversa${i.onde?T` em ${label(i.onde)}`:''}…`:
    i.fase==='escrevendo'?T`Escrevendo a resposta…`:i.buscas.length?T`Lendo o que encontrou…`:T`Pensando no que procurar…`;
  return `<div class="busy-line" role="status"><span class="spin"></span>${esc(t)}</div>`;
}
function pintarConsulta(fim){
  const C=$('#consulta-corpo'), itens=CONSULTA.itens, andando=consultaAndando();
  dialogoConsulta.classList.toggle('vazia',!itens.length);
  C.innerHTML=itens.length?itens.map(i=>`<article class="consulta-item"><h3>${esc(i.q)}</h3>
      ${i.buscas.length?`<p class="procurou">${ICON.search}<span>${i.buscas.map(q=>esc(buscaLegivel(q))).join(' · ')}</span></p>`:''}
      ${i.erro?`<p class="err">${esc(i.erro)}</p><button class="btn sm" data-x="consulta-de-novo" data-id="${esc(i.id)}">${ICON.refresh} ${T`Tentar de novo`}</button>`:
        i.texto!==undefined?`<div class="resposta">${respostaHTML(i)}</div>${fontesHTML(i)}`:andamentoHTML(i)}</article>`).join(''):
    `<p class="muted">${T`Ele procura nas mensagens que você pode ver, nas conversas acompanhadas e nas suas tarefas, e mostra de onde tirou a resposta.`}</p>
     <div class="exemplos">${EXEMPLOS_CONSULTA.map(q=>`<button class="btn sm ghost" data-x="consulta-exemplo">${esc(q)}</button>`).join('')}</div>
     ${D && !D.slack_ok?`<p class="warn">${T`O Slack está desconectado. O Claude responde só com o que o Fio já leu.`}</p>`:''}`;
  if(fim) C.scrollTop=itens.length>1||andando?C.scrollHeight:0;
  if(fim && itens.length && !andando) $$('.consulta-item',C).at(-1).scrollIntoView({block:'start'});
  $('#consulta-nova').hidden=!itens.length;
  const b=$('#consulta-enviar');
  b.innerHTML=andando?T`${ICON.stop} Parar`:T`${ICON.send} Perguntar`;
  b.classList.toggle('primary',!andando);
  b.disabled=!andando && !$('#consulta-q').value.trim();
}
// 'from:<@U1> after:2026-12-01 proposta' -> '“proposta”, de Ana Prado, desde 01/12'
function buscaLegivel(q){
  const nome=v=>{ const id=v.replace(/[<@>]/g,''); return v==='me'||id===meId()?T`você`:pessoaPorId(id)?.nome||ESC.usuarios.find(u=>u.id===id)?.nome||v.replace(/^@/,''); };
  const dia=v=>/^\d{4}-\d\d-\d\d$/.test(v)?diaMes(new Date(v+'T12:00')):v;
  const filtros={from:v=>T`de ${nome(v)}`,to:v=>T`para ${nome(v)}`,with:v=>T`com ${nome(v)}`,in:v=>/^<?@/.test(v)?T`na conversa com ${nome(v)}`:T`em #${v.replace(/^#/,'')}`,
    after:v=>T`desde ${dia(v)}`,before:v=>T`até ${dia(v)}`,on:v=>T`em ${dia(v)}`,during:v=>T`em ${v}`,is:v=>v==='thread'?T`em threads`:v,has:v=>v==='link'?T`com link`:T`com ${v}`};
  const palavras=[], partes=[];
  for(const p of q.match(/-?\w+:(?:"[^"]*"|\S+)|"[^"]*"|\S+/g)||[]){
    const m=p.match(/^(-?)(\w+):(.+)$/);
    if(m && filtros[m[2]]) partes.push((m[1]?T`menos `:'')+filtros[m[2]](m[3].replace(/"/g,'')));
    else palavras.push(p.replace(/"/g,''));
  }
  return [palavras.length?'“'+palavras.join(' ')+'”':'',...partes].filter(Boolean).join(', ');
}
function acaoConsulta(a,t){
  if(a==='consulta') abrirConsulta();
  else if(a==='consulta-q'){ const q=$('#q').value.trim(); limparFiltro(); renderSide(); abrirConsulta(q); enviarConsulta(q); }
  else if(a==='consulta-exemplo') enviarConsulta(t.textContent);
  else if(a==='consulta-nova') novaConsulta();
  else if(a==='consulta-fechar') dialogoConsulta.close();
  else if(a==='consulta-enviar') consultaAndando()?pararConsulta():enviarConsulta($('#consulta-q').value);
  else if(a==='consulta-fontes'){ UI.todas['fontes:'+t.dataset.id]=true; pintarConsulta(); }
  else if(a==='consulta-de-novo'){
    const i=CONSULTA.itens.find(x=>x.id===t.dataset.id); if(!i || consultaAndando()) return;
    CONSULTA.itens=CONSULTA.itens.filter(x=>x!==i);
    enviarConsulta(i.q);
  }
}
// o botão fica no meio da barra de baixo: está em todas as telas
function botaoConsulta(){
  const andando=consultaAndando(), t=andando?T`O Claude está procurando…`:CONSULTA.pronta?T`Resposta pronta`:T`Perguntar ao Claude`;
  return `<button class="perguntar-claude${CONSULTA.pronta?' pronta':''}" data-x="consulta" title="${T`Pergunte qualquer coisa sobre o seu Slack`}">
    ${andando?'<span class="spin"></span>':ICON.spark}<span>${t}</span></button>`;
}
$('#consulta-q').addEventListener('input',e=>{
  CONSULTA.rascunho=e.target.value; alturaConsulta();
  if(!consultaAndando()) $('#consulta-enviar').disabled=!e.target.value.trim();
});
$('#consulta-q').addEventListener('keydown',e=>{
  if(e.key==='Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); enviarConsulta(e.target.value); }
});
// abrir uma fonte leva à conversa: o diálogo sai da frente e a resposta continua nele
dialogoConsulta.addEventListener('click',e=>{ if(e.target===dialogoConsulta || e.target.closest('[data-abrir]')) dialogoConsulta.close(); });
$('#consulta-fechar').innerHTML=ICON.x;
