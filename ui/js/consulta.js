"use strict";
// ======================================================================
// Pedir ao Claude: perguntas sobre o Slack e pedidos ao Fio (fio/consulta.py). Só por clique, de qualquer tela.
// O que ele propõe fazer aparece em cartões (acoes.js) e espera a confirmação.
// A conversa fica só na memória da janela: fechar o Fio apaga. Fechar o diálogo não para a resposta.
// ======================================================================
// Cada janela tem uma conversa própria. Reabrir o diálogo não muda o ID, recarregar a janela muda.
function criarIdConversa(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}
const CONSULTA={conversa:criarIdConversa(), itens:[], rascunho:'', n:0};
const dialogoConsulta=$('#consulta');
const EXEMPLOS_CONSULTA=[T`O que me pediram nos últimos sete dias?`,T`O que ainda falta eu responder, e a quem?`,
  T`Crie uma rotina: resumo da semana, toda sexta às 16h`,T`Adie para segunda o que não é para hoje`];
function consultaAndando(){ const i=CONSULTA.itens.at(-1); return i && i.texto===undefined && !i.erro ? i : null; }

// Esforço é uma preferência do usuário. O modelo continua sendo o de Perguntas e pedidos.
const ESFORCOS=$$('#consulta-esforco button');
function perfilConsulta(){
  const a=cfg().agente||{}, padrao=padroesAgente(tipoAgente).perguntas;
  const modelo=a.modelos?.perguntas||a.modelo||padrao||(tipoAgente==='claude'?'sonnet':'');
  const effort=['claude','codex'].includes(tipoAgente)?
    ESFORCOS.find(b=>b.dataset.effort===cfg().vista?.esforco)?.dataset.effort||'medium':null;
  // O histórico de um destinatário ou de outra conta do Slack nunca vai para o próximo.
  return {perfil:JSON.stringify([D?.me?.teamId,meId(),tipoAgente,a.url||'',modelo]),
    agente:[NOMES_AGENTES[tipoAgente],modelo].filter(Boolean).join(' · '),effort};
}
function atualizarPerfilConsulta(){
  const i=consultaAndando();
  if(i && i.perfil!==perfilConsulta().perfil){
    // Outra janela pode alterar o provedor durante a resposta. Não deixe a pergunta presa em "Parar".
    i.erro=T`O agente ou o modelo mudou durante a pesquisa.`;
    if(dialogoConsulta.open) pintarConsulta();
  }else if(dialogoConsulta.open) pintarOpcoesConsulta();
}
function pintarOpcoesConsulta(){
  const {agente,effort}=perfilConsulta();
  const b=$('#consulta-agente');
  if(b.textContent!==agente){
    b.innerHTML=ICON.gear+'<span>'+esc(agente)+'</span>';
    b.setAttribute('aria-label',T`Configurar agente`+' · '+agente);
  }
  $('#consulta-esforco').hidden=!effort;
  for(const botao of ESFORCOS) botao.setAttribute('aria-pressed',String(botao.dataset.effort===effort));
}
for(const botao of ESFORCOS) botao.onclick=()=>{
  if(consultaAndando() || !perfilConsulta().effort) return;
  guardarVista({esforco:botao.dataset.effort});
  atualizarPerfilConsulta();
};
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
function enviarConsulta(q,repetir){
  q=String(q||'').trim();
  if(!q || consultaAndando()) return;
  const perfil=perfilConsulta();
  if(repetir) CONSULTA.itens=CONSULTA.itens.filter(i=>i!==repetir);
  const historico=CONSULTA.itens.filter(i=>i.perfil===perfil.perfil && (i.texto||i.acoes?.length)).slice(-4)
    .map(i=>({q:i.q,r:i.texto,...(i.acoes?.length?{acoes:resumoAcoes(i.acoes)}:{})}));
  const conversa=CONSULTA.conversa, id=conversa+'-'+(++CONSULTA.n);
  CONSULTA.itens.push({id,q,fase:'pensando',buscas:[],...perfil});
  CONSULTA.rascunho=''; $('#consulta-q').value='';
  send({action:'consultar',conversa,id,q,historico,itens:pendenciasParaClaude(),effort:perfil.effort});
  pintarConsulta(true); alturaConsulta(); renderStatus();
}
function pararConsulta(){
  const i=consultaAndando(); if(!i) return;
  send({action:'consulta_parar',id:i.id});
  if(i.pesquisa) i.pesquisa={...i.pesquisa,segundos:segundosPesquisa(i)};
  i.erro=T`Você parou esta pergunta.`;
  pintarConsulta(); renderStatus();
}
function novaConsulta(){
  const i=consultaAndando(); if(i) send({action:'consulta_parar',id:i.id});
  send({action:'consulta_nova',conversa:CONSULTA.conversa});
  for(const item of CONSULTA.itens) delete UI.todas['fontes:'+item.id];
  CONSULTA.conversa=criarIdConversa();
  CONSULTA.itens=[];
  CONSULTA.pronta=false;
  CONSULTA.rascunho=''; $('#consulta-q').value='';
  pintarConsulta(); alturaConsulta(); renderStatus();
  $('#consulta-q').focus();
}
window.__consulta=function(json){
  const r=typeof json==='string'?JSON.parse(json):json, i=CONSULTA.itens.find(x=>x.id===r?.id);
  if(!i || i!==consultaAndando()) return;
  if(r.pesquisa){ i.pesquisa=r.pesquisa; i.avisoEm=performance.now(); }
  if(r.ok===undefined){
    i.fase=r.fase; i.onde=r.onde||'';
    if(r.q) i.buscas.push(r.q);
  } else if(r.ok){
    i.texto=r.texto||''; i.fontes=r.fontes||[]; i.buscas=r.buscas||i.buscas;
    i.acoes=i.pesquisa||!Array.isArray(r.acoes)?[]:r.acoes.filter(a=>typeof a?.tipo==='string' && Object.hasOwn(FAZER,a.tipo));
    aposentarPropostas(i);
  } else i.erro=r.error||T`Não consegui responder agora. Tente de novo.`;
  if(dialogoConsulta.open && r.ok===undefined){
    // Uma pesquisa longa não deve perder o foco nem a rolagem de quem lê uma resposta anterior.
    const corpo=$('#consulta-corpo'), ultimo=$('.consulta-item:last-child',corpo);
    const noFim=corpo.scrollHeight-corpo.scrollTop-corpo.clientHeight<40;
    if(ultimo) ultimo.innerHTML=itemConsultaHTML(i);
    relogioPesquisa();
    if(noFim) corpo.scrollTop=corpo.scrollHeight;
  }else if(dialogoConsulta.open) pintarConsulta(true);
  else if(r.ok!==undefined){
    CONSULTA.pronta=true;
    toast(r.ok?i.acoes.length?T`O Claude preparou o que você pediu`:T`O Claude respondeu a sua pergunta`:T`O Claude não conseguiu responder`,[{t:T`Ver`,fn:()=>abrirConsulta()}],12000);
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
  return trabalhando(esc(t));
}
// Só o relógio avança entre os avisos do núcleo. Páginas, mensagens e chamadas são contagens reais.
function segundosPesquisa(i){
  const passou=i===consultaAndando()?(performance.now()-i.avisoEm)/1000:0;
  return Math.floor(i.pesquisa.segundos+passou);
}
function tempoPesquisa(i){
  const seg=segundosPesquisa(i);
  return seg<60?T`${seg} s`:T`${Math.floor(seg/60)} min ${seg%60} s`;
}
function relogioPesquisa(){
  clearTimeout(CONSULTA.relogio);
  const i=consultaAndando();
  if(!dialogoConsulta.open || !i?.pesquisa) return;
  const tempo=$('#consulta .consulta-item:last-child .pesquisa-tempo');
  if(tempo) tempo.textContent=tempoPesquisa(i);
  CONSULTA.relogio=setTimeout(relogioPesquisa,1000);
}
function coberturaPesquisaHTML(i){
  const nivel=ESFORCOS.find(b=>b.dataset.effort===i.effort)?.textContent;
  const p=i.pesquisa, dados=[i.agente];
  if(nivel) dados.push(T`Esforço ${nivel.toLocaleLowerCase(LOCALE)}`);
  if(!p) return `<p class="pesquisa-dados">${esc(dados.join(' · '))}</p>`;
  const alcance=[p.paginas===1?T`1 página`:T`${p.paginas} páginas`,p.mensagens===1?T`1 mensagem`:T`${p.mensagens} mensagens`,
    p.threads===1?T`1 thread`:T`${p.threads} threads`];
  if(p.projetos) alcance.push(p.projetos===1?T`1 projeto`:T`${p.projetos} projetos`);
  const progresso=`<p class="pesquisa-dados">${esc(dados.join(' · '))} · <span class="pesquisa-tempo">${esc(tempoPesquisa(i))}</span><br>${esc(alcance.join(' · '))}</p>`;
  // Enquanto houver páginas na fila, elas também entram nos cortes provisórios.
  if(i===consultaAndando()) return progresso;
  const avisos=[], motivo={
    tempo:T`O tempo acabou.`,chamadas:T`O agente atingiu o limite de rodadas.`,
    limite:T`A pesquisa atingiu um limite de leitura.`,sem_progresso:T`As últimas buscas não trouxeram novos resultados.`,
    sem_slack:T`O Slack está desconectado.`,erro:T`Um erro interrompeu a pesquisa.`,
    agente:T`O agente ou o modelo mudou durante a pesquisa.`
  }[p.motivo];
  if(motivo) avisos.push(motivo);
  if(p.cortes) avisos.push(p.cortes===1?T`1 item ficou incompleto ou de fora.`:T`${p.cortes} itens ficaram incompletos ou de fora.`);
  if(p.falhas) avisos.push(p.falhas===1?T`1 falha de leitura.`:T`${p.falhas} falhas de leitura.`);
  return progresso+(avisos.length?`<p class="pesquisa-parcial"><b>${T`Cobertura parcial`}</b> ${esc(avisos.join(' '))}</p>`:'');
}
function itemConsultaHTML(i){
  return `<h3>${esc(i.q)}</h3>${coberturaPesquisaHTML(i)}
    ${i.buscas.length?`<p class="procurou">${ICON.search}<span>${i.buscas.slice().reverse().map(q=>esc(buscaLegivel(q))).join(' · ')}</span></p>`:''}
    ${i.erro?`<p class="err">${esc(i.erro)}</p><button class="btn sm" data-x="consulta-de-novo" data-id="${esc(i.id)}">${ICON.refresh} ${T`Tentar de novo`}</button>`:
      i.texto!==undefined?`<div class="resposta">${respostaHTML(i)}</div>${acoesHTML(i)}${fontesHTML(i)}`:andamentoHTML(i)}`;
}
function exemplosConsultaHTML(){
  return `<p class="muted">${T`Pergunte sobre uma conversa ou peça ao Fio para preparar uma tarefa, rotina ou resposta.`}</p>
    <div class="exemplos">${EXEMPLOS_CONSULTA.map(q=>`<button class="btn sm ghost" data-x="consulta-exemplo">${esc(q)}</button>`).join('')}</div>
    ${D && !D.slack_ok?`<p class="warn">${T`O Slack está desconectado. O Claude responde só com o que o Fio já leu.`}</p>`:''}`;
}
function pintarConsulta(fim){
  const C=$('#consulta-corpo'), itens=CONSULTA.itens, andando=consultaAndando();
  dialogoConsulta.classList.toggle('vazia',!itens.length);
  $('#consulta-opcoes').hidden=!!andando;
  pintarOpcoesConsulta();
  C.innerHTML=itens.length?itens.map(i=>`<article class="consulta-item">${itemConsultaHTML(i)}</article>`).join(''):exemplosConsultaHTML();
  relogioPesquisa();
  if(fim) C.scrollTop=itens.length>1||andando?C.scrollHeight:0;
  if(fim && itens.length && !andando) $$('.consulta-item',C).at(-1).scrollIntoView({block:'start'});
  $('#consulta-nova').hidden=!itens.length&&!CONSULTA.rascunho;
  const b=$('#consulta-enviar');
  b.innerHTML=andando?T`${ICON.stop} Parar`:T`${ICON.send} Pedir`;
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
  else if(a.startsWith('consulta-acao-')) acaoDoCartao(a.slice(14),t);
  else if(a==='consulta-nova') novaConsulta();
  else if(a==='consulta-fechar') dialogoConsulta.close();
  else if(a==='consulta-enviar') consultaAndando()?pararConsulta():enviarConsulta($('#consulta-q').value);
  else if(a==='consulta-fontes'){ UI.todas['fontes:'+t.dataset.id]=true; pintarConsulta(); }
  else if(a==='consulta-de-novo'){
    const i=CONSULTA.itens.find(x=>x.id===t.dataset.id); if(!i || consultaAndando()) return;
    enviarConsulta(i.q,i);
  }
}
// o botão fica no meio da barra de baixo: está em todas as telas
function botaoConsulta(){
  const andando=consultaAndando(), t=andando?T`O Claude está procurando…`:CONSULTA.pronta?T`Resposta pronta`:T`Pedir ao Claude`;
  return `<button class="perguntar-claude${CONSULTA.pronta?' pronta':''}" data-x="consulta" title="${T`Pergunte sobre o Slack ou peça algo do Fio`}">
    ${andando?'<span class="spin"></span>':ICON.spark}<span>${t}</span></button>`;
}
$('#consulta-q').addEventListener('input',e=>{
  CONSULTA.rascunho=e.target.value; alturaConsulta();
  $('#consulta-nova').hidden=!CONSULTA.itens.length&&!CONSULTA.rascunho;
  if(!consultaAndando()) $('#consulta-enviar').disabled=!e.target.value.trim();
});
$('#consulta-q').addEventListener('keydown',e=>{
  if(e.key==='Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); enviarConsulta(e.target.value); }
});
dialogoConsulta.addEventListener('change',e=>{
  const k=e.target.dataset.acaoItem, a=k&&CONSULTA.itens.find(x=>x.id===e.target.dataset.id)?.acoes[+e.target.dataset.n]; if(!a) return;
  (a.fora??=new Set())[e.target.checked?'delete':'add'](k);
  pintarConsulta();
  $$('[data-acao-item]',dialogoConsulta).find(x=>x.dataset.acaoItem===k)?.focus({preventScroll:true});
});
// abrir uma fonte leva à conversa: o diálogo sai da frente e a resposta continua nele
dialogoConsulta.addEventListener('click',e=>{ if(e.target===dialogoConsulta || e.target.closest('[data-abrir]')) dialogoConsulta.close(); });
$('#consulta-fechar').innerHTML=ICON.x;
