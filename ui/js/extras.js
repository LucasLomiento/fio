"use strict";
// ======================================================================
// extras sem Claude: buscar nas mensagens, enviar mais tarde, respostas prontas,
// "lembrar se ninguém responder" e o aviso de limite do plano
// (contrato em docs/caderno-ritmo-lider.md, partes 4 e 5)
// ======================================================================

// ---------- tempo ----------
function emHora(d, h, m=0){ const x=new Date(d); x.setHours(h,m,0,0); return Math.round(x.getTime()/1000); }
// "sex, 12/12"
function diaCurto(d){ d=d instanceof Date?d:new Date(d*1000); return DIAS[d.getDay()].slice(0,3)+', '+diaMes(d); }
// "hoje às 15:30", "amanhã às 09:00", "segunda às 09:00", "22/12 às 09:00"
function quandoFuturo(ts){
  const d=new Date(ts*1000), hoje=new Date(); hoje.setHours(0,0,0,0);
  const dias=Math.round((new Date(d).setHours(0,0,0,0)-hoje.getTime())/86400000);
  const dia = dias===0 ? T`hoje` : dias===1 ? T`amanhã` : dias>1 && dias<7 ? DIAS[d.getDay()] : diaMes(d);
  return T`${dia} às ${hhmm(ts)}`;
}
// Sugestões no horário local da pessoa
function opcoesMaisTarde(){
  const h1=Math.round(agora()/60)*60+3600;
  const ops=[{t:T`Daqui a 1 hora`, d:T`às ${hhmm(h1)}`, quando:h1}];
  for(const {t,quando} of retornosRapidos()) ops.push({t,d:diaCurto(quando),quando});
  // o agendamento pede pelo menos 1 minuto (o seletor, 2): nada colado em agora nem repetido
  const vale=ops.filter(o=>o.quando-agora()>=120);
  return vale.filter((o,j)=>vale.findIndex(x=>Math.abs(x.quando-o.quando)<60)===j);
}
// o menu reaberto no mesmo lugar (para os passos de um mesmo menu)
function abrirMenuAqui(itens, titulo){
  const M=$('#menu'), x=M.style.left, y=M.style.top;
  abrirMenu(document.body, itens, titulo);
  M.style.left=x; M.style.top=y;
  const r=M.getBoundingClientRect();
  posicionarPop(M,r.left,r.top);
}

// ======================================================================
// a) buscar em todas as mensagens
// ======================================================================
const BUSCA = {q:'', pagina:0, paginas:0, total:0, itens:[], carregando:false, erro:null, t:0};
function abrirBusca(q){
  q=String(q||'').trim();
  if(!q){ toast(T`Escreva o que procurar`); return; }
  const mesma = q===BUSCA.q && !BUSCA.erro && (BUSCA.carregando || Date.now()-BUSCA.t<5*60000);
  if(!mesma){
    Object.assign(BUSCA, {q, pagina:0, paginas:0, total:0, itens:[], carregando:true, erro:null, t:Date.now()});
    send({action:'buscar', q, pagina:1});
  }
  const b=$('#bq');
  if(b && b.value.trim()!==q) b.value=q;
  if(!mesma && $('#bview')) $('#bview').scrollTop=0;
  if(UI.sel==='busca'){ renderMain(true); renderSide(); } else selecionar('busca');
}
function buscarMais(){
  if(BUSCA.carregando || BUSCA.pagina>=BUSCA.paginas) return;
  BUSCA.carregando=true; send({action:'buscar', q:BUSCA.q, pagina:BUSCA.pagina+1}); pintarBusca();
}
window.__busca = function(json){
  const r=typeof json==='string'?JSON.parse(json):json;
  if(!r || r.q!==BUSCA.q) return;
  BUSCA.carregando=false;
  if(!r.ok){ BUSCA.erro=r.error||'erro'; }
  else {
    BUSCA.erro=null;
    const vistos=new Set(BUSCA.itens.map(x=>x.channel+':'+x.ts));
    const novos=(r.itens||[]).filter(x=>!vistos.has(x.channel+':'+x.ts));
    BUSCA.itens = (r.pagina||1)>1 ? BUSCA.itens.concat(novos) : (r.itens||[]);
    BUSCA.pagina=r.pagina||1; BUSCA.paginas=r.paginas||1; BUSCA.total=r.total||BUSCA.itens.length;
  }
  if(UI.sel==='busca') pintarBusca();
};
// as palavras da busca (sem os filtros do Slack, como in:#canal e from:@pessoa)
function termosBusca(q){
  return String(q||'').split(/\s+/).filter(p=>p && !/^[a-z]+:/i.test(p)).map(p=>p.replace(/["*]/g,'')).filter(p=>p.length>1);
}
// o texto com as palavras buscadas realçadas (sem acento e sem diferença de maiúsculas)
function realce(txt, termos){
  txt=String(txt||'');
  if(!termos.length) return esc(txt);
  const base=semAcento(txt);
  if(base.length!==txt.length) return esc(txt);
  const re=new RegExp(termos.map(t=>semAcento(t).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'g');
  let h='', i=0, m;
  while((m=re.exec(base))){ if(!m[0]){ re.lastIndex++; continue; } h+=esc(txt.slice(i,m.index))+'<mark>'+esc(txt.slice(m.index,m.index+m[0].length))+'</mark>'; i=m.index+m[0].length; }
  return h+esc(txt.slice(i));
}
// recorte do texto em volta da primeira palavra achada (mensagens longas)
function trechoBusca(txt, termos){
  txt=textoPlano(txt);
  if(txt.length<=260) return txt;
  const base=semAcento(txt);
  const pos=Math.min(...termos.map(t=>base.indexOf(semAcento(t))).filter(p=>p>=0), Infinity);
  if(!isFinite(pos) || pos<160) return txt.slice(0,259)+'…';
  const ini=txt.lastIndexOf(' ', pos-60);
  return '…'+txt.slice(ini>0?ini+1:pos-60, (ini>0?ini+1:pos-60)+250)+'…';
}
function limparFiltro(){
  const q=$('#q'); if(q){ q.value=''; q.parentNode.classList.remove('tem'); }
  UI.q='';
}
function linhaBusca(x, termos){
  // resposta numa thread: abre a thread e vai até ela; mensagem do canal: vai até ela no canal
  const th = x.thread_ts && x.thread_ts!==x.ts ? x.thread_ts : null;
  const onde = x.tipo==='dm' ? T`mensagem direta` : label(x.label);
  const eu = x.user && x.user===meId();
  return `<button class="lin bres" ${attrAlvo({channel:x.channel, thread:th, msg:x.ts})} title="${T`Abrir a conversa nesta mensagem`}">
    ${avatar(x.avatar, x.userName, '', null, eu?'':attrPessoa(x.user, x.userName, x.avatar))}
    <div class="tx"><div class="a"><b>${esc(eu?T`Você`:x.userName||T`Alguém`)}</b> <span class="muted">· ${esc(onde)}${th?T` · numa thread`:''}</span></div>
      <div class="bt">${realce(trechoBusca(x.text, termos), termos)}</div></div>
    <div class="w"><span>${esc(quandoCurto(x.ts))}</span></div></button>`;
}
function renderBusca(M){
  // a caixa de busca da tela fica (não perde o que você está digitando quando o Fio atualiza)
  if(!$('#bres') || M.dataset.tela!=='busca'){
    M.dataset.tela='busca';
    M.innerHTML=`<div class="home" id="bview">
      <div class="titulo-fila"><div><h2>${T`Buscar no Slack`}</h2>
        <p class="resumo-fila">${T`Mensagens das suas conversas, da mais recente para a mais antiga.`}</p></div>
        <button class="btn ghost sm" data-sel="">${ICON.home} ${T`Meu dia`}</button></div>
      <div class="bbar"><label class="search">${ICON.search}<input id="bq" type="search" autocomplete="off" placeholder="${T`Palavras da mensagem`}" aria-label="${T`Buscar nas mensagens do Slack`}"></label>
        <button class="btn primary" data-x="buscar-ir">${T`Buscar`}</button></div>
      <div id="bres"></div></div>`;
    $('#bq').value=BUSCA.q;
  }
  pintarBusca();
}
function pintarBusca(){
  const R=$('#bres'); if(!R) return;
  const q=BUSCA.q, termos=termosBusca(q);
  let h='';
  if(!q) h=`<div class="vazio">${T`Escreva uma palavra e clique em Buscar.`}</div>`;
  else if(BUSCA.erro && !BUSCA.itens.length) h=`<div class="center-msg" style="padding:50px 0"><div class="big">${T`Não consegui buscar`}</div>
      <div>${BUSCA.erro==='o Slack não está conectado'?T`O Slack não está conectado ao Fio.`:esc(erroSlack(BUSCA.erro))}</div>
      <div style="margin-top:12px"><button class="btn" data-x="buscar-ir">${ICON.refresh} ${T`Tentar de novo`}</button></div></div>`;
  else if(BUSCA.carregando && !BUSCA.itens.length) h=`<div class="busy-line"><span class="spin"></span>${T`Procurando “${esc(q)}” no Slack…`}</div>`;
  else if(!BUSCA.itens.length) h=`<div class="center-msg" style="padding:50px 0"><div class="big">${T`Nada encontrado para “${esc(q)}”`}</div>
      <div>${T`Tente outra palavra, uma parte só, ou menos palavras. O Fio procura nas conversas em que você está.`}</div></div>`;
  else {
    const n=BUSCA.total||BUSCA.itens.length;
    h=`<div class="sec-t">${T`${n>1?T`${n} mensagens`:T`1 mensagem`} com “${esc(q)}”`}${n>BUSCA.itens.length?` <span class="n">${T`mostrando ${BUSCA.itens.length}`}</span>`:''}</div>`;
    let dia='';
    for(const x of BUSCA.itens){ const d=diaRotulo(x.ts); if(d!==dia){ dia=d; h+=`<div class="tgrp">${esc(d)}</div>`; } h+=linhaBusca(x, termos); }
    if(BUSCA.pagina<BUSCA.paginas) h+=`<div class="bmais">${BUSCA.carregando?`<span class="busy-line" style="padding:0"><span class="spin"></span>${T`Buscando mais…`}</span>`
      :`<button class="btn sm" data-x="buscar-mais">${T`Mostrar mais resultados`}</button>`}</div>`;
    else if(BUSCA.itens.length>8) h+=`<div class="bmais muted">${T`Fim dos resultados.`}</div>`;
  }
  if(R._html!==h){ R.innerHTML=h; R._html=h; }
}

// ======================================================================
// b) enviar mais tarde (o "Agendar mensagem" do Slack; só texto)
// ======================================================================
const AGD = {pedido:0, cancelando:null, picker:null};
function pedirAgendadas(){ if(Date.now()-AGD.pedido>30000){ AGD.pedido=Date.now(); send({action:'agendadas'}); } }
function agendadasDe(ch, th){
  return listaAgendadas().filter(x=>x.channel===ch && (x.thread_ts||null)===(th||null));
}
function pintarAgendadas(onde){
  const c=UI.comp[onde], el=$('#agd-'+onde); if(!c||!el) return;
  const it=agendadasDe(c.ch, c.th);
  el.innerHTML=it.slice(0,3).map(x=>{ const arm=armado('desag:'+x.id);
    return `<div class="agd">${ICON.clock}<span class="q">${T`Vai ${esc(quandoFuturo(Number(x.post_at)))}`}</span><span class="tx" title="${esc(textoPlano(x.text))}">${esc(textoPlano(x.text))}</span>
      <button class="btn sm ghost" data-x="desagendar" data-id="${esc(x.id)}" data-ch="${esc(x.channel)}"${arm?' style="color:var(--warn)"':''} title="${T`A mensagem não vai mais`}">${arm?T`Clique de novo para cancelar`:T`Cancelar`}</button></div>`; }).join('')
    + (it.length>3 ? `<div class="agd muted">${ICON.clock}<span class="q">${it.length>4?T`e mais ${it.length-3} agendadas aqui`:T`e mais 1 agendada aqui`}</span></div>` : '');
}
function menuMaisTarde(el, onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  if(!D.slack_ok){ toast(T`O Slack não está conectado ao Fio`); return; }
  if(c.arquivos.length){
    abrirMenu(el, [{nota:T`Mensagem agendada vai só com texto. Tire os arquivos da caixa (no ×) para agendar, ou envie agora.`}], T`Enviar mais tarde`);
    return;
  }
  if(!ta.value.trim()){ toast(T`Escreva a mensagem na caixa primeiro`); focarComposer(onde); return; }
  if(c.rotina && !conferirRotina(c,ta.value)) return;
  if(c.tituloHoje && threadRevisada(c)===null){
    toast(T`A thread de hoje ainda não foi aberta. Envie agora ou agende depois que alguém abrir.`);
    reverThreadRotina(c); return;
  }
  const origem={c,revisao:revisaoEnvio(c,ta)};
  const confirmar=c.doClaude?T`Revisei, agendar`:T`Agendar`;
  const itens=opcoesMaisTarde().map(o=>({t:o.t,d:o.d,ic:ICON.clock,slack:'agendar',confirmar:confirmar+' · '+o.t,
    fn:enviar=>agendarEnvio(onde,o.quando,origem,enviar)}));
  itens.push({t:T`Escolher dia e hora…`, ic:ICON.cal, fn:()=>abrirEscolha(onde,origem)});
  if(c.doClaude) itens.push('-', {nota:T`Revise o texto da IA antes de agendar.`});
  abrirMenu(el, itens, T`Enviar mais tarde`);
}
// escolher dia e hora: os próximos dias em botões e a hora numa lista
// Hoje, a próxima meia hora com folga. Outro dia, a hora de retomada.
function horaSugerida(dia){
  if(dia) return hhmm(retornoEm(dia));
  const d=new Date(), m=Math.ceil((d.getHours()*60+d.getMinutes()+20)/30)*30;
  return m>=24*60 ? null : String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
}
function abrirEscolha(onde,origem){
  const r=$('#menu').getBoundingClientRect(), h=horaSugerida(0);
  AGD.picker={onde, origem, dia:h?0:1, hora:h||horaSugerida(1), auto:true, direita:r.right};
  pintarEscolha(true);
}
function quandoEscolha(){
  const p=AGD.picker; const d=new Date(); d.setDate(d.getDate()+p.dia);
  const [h,m]=p.hora.split(':').map(Number); return emHora(d,h,m);
}
function pintarEscolha(reposicionar){
  const p=AGD.picker, M=$('#menu'); if(!p) return;
  const dias=[]; for(let i=0;i<10;i++){ const d=new Date(); d.setDate(d.getDate()+i);
    dias.push(`<button class="dchip${p.dia===i?' on':''}" data-x="agp-dia" data-dia="${i}">${i===0?T`Hoje`:i===1?T`Amanhã`:DIAS[d.getDay()].slice(0,3)+' '+d.getDate()}</button>`); }
  const horas=[]; for(let h=0;h<24;h++) for(const m of [0,30]){ const v=String(h).padStart(2,'0')+':'+(m?'30':'00'); horas.push(`<option${v===p.hora?' selected':''}>${v}</option>`); }
  const q=quandoEscolha(), c=p.origem?.c||UI.comp[p.onde];
  p.instante=q;
  const invalida=hhmm(q)!==p.hora;
  const aviso=invalida?T`Esse horário não existe neste dia no seu fuso. Escolha outro.`:
    q<agora()+120?T`Escolha um horário daqui a alguns minutos, pelo menos.`:'';
  const onde=c ? (c.th||threadRevisada(c)?T`na thread de ${nomeConversa(c.ch)}`:T`em ${nomeConversa(c.ch)}`) : '';
  // o foco continua no mesmo controle depois de redesenhar; vindo do teclado, entra no dia escolhido
  const a=document.activeElement, teclado=focoTeclado(M);
  const foco=M.contains(a) && a.matches('[data-x],select') ? (a.id?'#'+a.id:a.dataset.dia?`[data-dia="${a.dataset.dia}"]`:`[data-x="${a.dataset.x}"]`) : null;
  M._itens=[];
  M.innerHTML=`<div class="t">${T`Escolher dia e hora`}</div><div class="agp">
    <div class="dias">${dias.join('')}</div>
    <div class="hora"><label class="muted" for="agp-h">${T`Às`}</label><span class="sel"><select id="agp-h" aria-label="${T`Hora do envio`}">${horas.join('')}</select>${ICON.chev}</span></div>
    <div class="muted">${esc(cidadeFuso(fusoLocal()))} · ${esc(p.hora)}${!invalida&&segundoFuso()?`<br>${esc(compararHora(q))}`:''}</div>
    <div class="res">${aviso?`<span class="warn">${aviso}</span>`:T`Vai ${esc(quandoFuturo(q))}${q-agora()>6*86400?'':' ('+esc(diaCurto(new Date(q*1000)))+')'} ${esc(onde)}.`}</div>
    <div class="row"><button class="btn sm primary" data-x="agp-ok"${aviso?' disabled':''}>${ICON.clock} ${c?.doClaude?T`Revisei, agendar`:T`Agendar`}</button><button class="btn sm ghost" data-x="agp-voltar">${T`Voltar`}</button></div></div>`;
  M.classList.add('on','largo');
  if(reposicionar){
    const r=M.getBoundingClientRect();
    posicionarPop(M,p.direita?p.direita-r.width:r.left,r.top);
  }
  ((foco&&M.querySelector(foco))||(teclado?M.querySelector('.dchip.on'):null))?.focus();
}
function agendarEnvio(onde, quando, origem, confirmar){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!confirmar||!c||!ta) return;
  if(c!==origem?.c || revisaoEnvio(c,ta)!==origem.revisao){
    toast(T`A conversa ou o texto mudou. Confira antes de agendar.`); return;
  }
  if(quando<agora()+120){ toast(T`Escolha um horário daqui a alguns minutos, pelo menos.`); return; }
  const txt=ta.value.trim();
  if(!txt){ toast(T`Escreva a mensagem na caixa primeiro`); return; }
  if(c.arquivos.length){ toast(T`Mensagem agendada vai só com texto: tire os arquivos para agendar`); return; }
  if(c.agendando||c.enviando||!D.slack_ok) return;
  salvarRascunho(c);
  const pedido='ag'+Date.now()+'-'+(++seqRascunho),revisao=rascunhoDe(c)?.revisao||'';
  const thread_revisada=threadRevisada(c);
  c.agendando={pedido,quando,texto:txt,revisao,ch:c.ch,th:thread_revisada||c.th};
  const vai=emListas(txt);
  confirmar({revisao,exibicao:vai,channel:c.ch, thread_ts:c.th, texto:paraSlack(vai, c.mencoes), quando, pedido, ...(c.rotina?{rotina:c.rotina,data:c.data,titulo_hoje:c.tituloHoje,thread_revisada}:{})});
  pintarComposer(onde);
}
function agendou(r){
  const c=Object.values(COMP).find(x=>x.agendando && x.agendando.pedido===r.pedido); if(!c) return;
  const onde=caixaDe(c), ag=c.agendando; c.agendando=null;
  if(r.ok){
    limparTextoEnviado(c,ag.revisao);
    const post=Number(r.post_at||ag.quando);
    if(r.id){
      D.agendadas??={};
      D.agendadas.itens=(D.agendadas.itens||[]).filter(x=>x.id!==r.id)
        .concat([{id:r.id,channel:ag.ch,post_at:post,text:ag.texto,thread_ts:ag.th||null}]);
    }
    toast(r.aviso_local||T`Agendada para ${quandoFuturo(post)}${ag.th?T` na thread`:T` em ${nomeConversa(ag.ch)}`}`, r.id?[{t:T`Cancelar`,slack:'desagendar',fn:confirmar=>desagendar(ag.ch,r.id,confirmar)}]:[]);
  } else if(r.incerto) toast(T`${erroSlack(r.error)} O texto continua na caixa.`);   // pode ter agendado
  else toast(T`Não foi agendada. ${erroSlack(r.error)} O texto continua na caixa.`);
  if(!r.ok && c.tituloHoje) reverThreadRotina(c);
  if(onde) pintarComposer(onde);
  atualizarRascunhos();
}
function desagendar(ch, id, confirmar){
  if(!confirmar || AGD.cancelando || !D.slack_ok) return;
  const x=listaAgendadas().find(i=>i.id===id && i.channel===ch);
  if(!x) return;
  AGD.cancelando={ch,id,th:x.thread_ts||null,texto:String(x.text||'').split('\n').map(textoPlano).join('\n')};
  confirmar({channel:ch,id});
  atualizarRascunhos();
}
function desagendou(r){
  const a=AGD.cancelando;
  if(!a || a.id!==r.id || a.ch!==r.channel) return;
  AGD.cancelando=null;
  if(r.ok){
    if(D.agendadas) D.agendadas.itens=(D.agendadas.itens||[]).filter(x=>x.id!==a.id);
    toast(r.aviso_local||T`Envio cancelado`,a.texto?[{t:T`Recuperar texto`,fn:()=>{
      abrirChat(a.ch,{thread:a.th,foco:false});
      const onde=a.th?'thread':'main',ta=$('#resp-'+onde);
      if(!ta) return;
      ta.setSelectionRange(ta.value.length,ta.value.length);
      inserir(onde,(ta.value?'\n':'')+a.texto);
    }}]:[]);
  }else toast(T`Não consegui cancelar. ${erroSlack(r.error)}`);
  ['main','thread','rotina'].forEach(pintarAgendadas);
  atualizarRascunhos();
}

// ======================================================================
// c) respostas prontas
// ======================================================================
function prontas(){ return (D && D.prontas) || []; }
// sem nome dado por você, o nome é o começo do texto: mostra com reticências, sem cortar no meio da palavra
function nomeAuto(p){ const t=String(p.texto||'').replace(/\s+/g,' ').trim(), n=String(p.titulo||'').trim(); return !n || (t.startsWith(n) && n.length<t.length) || n===t; }
function tituloPronta(p){ return nomeAuto(p) ? curto(String(p.texto||'').replace(/\s+/g,' ').trim().replace(/^(.{1,52})\s.*$/,'$1…'),56) : p.titulo; }
function menuProntas(el, onde){
  const ta=$('#resp-'+onde), txt=ta?ta.value.trim():'';
  const ps=prontas();
  const itens=ps.slice(0,10).map(p=>({t:tituloPronta(p), tt:p.texto, cls:'pr', fn:()=>inserir(onde, p.texto)}));
  if(!ps.length) itens.push({nota:T`Nenhuma ainda. São textos que você manda sempre: escreva um na caixa e salve aqui.`});
  if(ps.length>10) itens.push({nota:T`E mais ${ps.length-10} em Ajustes.`});
  itens.push('-');
  itens.push(txt ? {t:T`Salvar o texto da caixa como resposta pronta`, ic:ICON.plus, fn:()=>salvarPronta('', txt)}
    : {t:T`Salvar o texto da caixa como resposta pronta`, ic:ICON.plus, desab:true, tt:T`Escreva o texto na caixa primeiro`});
  itens.push({t:T`Organizar em Ajustes`, ic:ICON.gear, fn:()=>{ UI.ajFoco='prontas'; selecionar('ajustes'); }});
  abrirMenu(el, itens, T`Respostas prontas`);
}
function salvarPronta(titulo, texto, id){
  texto=String(texto||'').trim(); if(!texto){ toast(T`Escreva o texto da resposta`); return false; }
  const item={id:id||'novo'+Date.now(), titulo:(titulo||'').trim()||curto(texto.replace(/\s+/g,' '),60), texto};
  send({action:'pronta_salvar', titulo:(titulo||'').trim(), texto, ...(id?{id}:{})});
  D.prontas=prontas().filter(p=>p.id!==id).concat([item]);
  toast(id?T`Resposta pronta salva`:T`Salva nas respostas prontas: está no botão “Prontas” da caixa de escrever`);
  return true;
}
function apagarPronta(id){
  const p=prontas().find(x=>x.id===id); if(!p) return;
  send({action:'pronta_apagar', id});
  D.prontas=prontas().filter(x=>x.id!==id);
  toast(T`Resposta pronta apagada`, [{t:T`Desfazer`, fn:()=>{ send({action:'pronta_salvar', id:p.id, titulo:p.titulo, texto:p.texto}); D.prontas=prontas().concat([p]); if(UI.sel==='ajustes') renderAjustes($('#main'), true); }}]);
  if(UI.sel==='ajustes') renderAjustes($('#main'), true);
}
// o bloco de Ajustes: a lista e o formulário (o que você digita fica guardado se a tela redesenhar)
const PRF = {id:null, t:'', x:''};
function prontasAjustesHTML(){
  const ps=prontas();
  let h = ps.length ? ps.map(p=>`<div class="opt pr${PRF.id===p.id?' ed':''}"><div class="tx">${nomeAuto(p)?`<div class="a nb">${esc(p.texto)}</div>`:`<div class="a">${esc(p.titulo)}</div><div class="b">${esc(p.texto)}</div>`}</div>
      <div class="acts"><button class="btn sm ghost" data-x="pr-editar" data-id="${esc(p.id)}">${ICON.pen} ${T`Editar`}</button>${armado('prap:'+p.id)
        ?`<button class="btn sm ghost" data-x="pr-apagar" data-id="${esc(p.id)}" style="color:var(--warn)">${T`Clique de novo para apagar`}</button>`
        :`<button class="btn sm ghost" data-x="pr-apagar" data-id="${esc(p.id)}">${ICON.trash} ${T`Apagar`}</button>`}</div></div>`).join('')
    : `<div class="opt"><div class="tx"><div class="b">${T`Textos que você manda sempre, como “Bom dia! Já estou vendo isso” ou “Pode me mandar o link?”. Ficam no botão`} <b>${T`Prontas`}</b> ${T`da caixa de escrever: um clique põe o texto na caixa.`}</div></div></div>`;
  h+=`<div class="opt prf"><div class="tx"><div class="a">${PRF.id?T`Editar resposta pronta`:T`Nova resposta pronta`}</div>
      <input id="pr-t" placeholder="${T`Nome curto (opcional), ex.: Bom dia`}" autocomplete="off" value="${esc(PRF.t)}">
      <textarea id="pr-x" placeholder="${T`O texto que vai para a caixa de escrever`}" rows="3">${esc(PRF.x)}</textarea></div>
    <div class="acts"><button class="btn sm primary" data-x="pr-salvar">${ICON.check} ${T`Salvar`}</button>${PRF.id||PRF.t||PRF.x?`<button class="btn sm ghost" data-x="pr-limpar">${PRF.id?T`Cancelar`:T`Limpar`}</button>`:''}</div></div>`;
  return h;
}

// ======================================================================
// d) "lembrar se ninguém responder" (nas suas mensagens)
// ======================================================================
function cobrancas(){ return (D && D.cobrar) || {}; }
function repintarChats(){ render(D); if(chatAberto()) pintarMensagens('main'); if(UI.thread) pintarMensagens('thread'); }
function cobrancaDe(ch, ts){ return cobrancas()[ch+':'+ts] || null; }
function opcoesCobrar(){
  const am=retornoEm(), hoje=proximoRetorno();
  const h1=Math.round(agora()/60)*60+3600, h3=h1+7200;
  const ops=[{t:T`Daqui a 1 hora`, d:T`às ${hhmm(h1)}`, ate:h1}, {t:T`Daqui a 3 horas`, d:T`às ${hhmm(h3)}`, ate:h3}];
  // de madrugada ou antes do turno da noite, o próximo começo do dia ainda é hoje
  if(hoje<am && hoje>agora()) ops.push({t:T`Hoje às ${hhmm(hoje)}`, d:diaCurto(hoje), ate:hoje});
  ops.push({t:T`Amanhã às ${hhmm(am)}`, d:diaCurto(am), ate:am});
  return ops.filter((o,j)=>ops.findIndex(x=>Math.abs(x.ate-o.ate)<60)===j);
}
function menuCobrar({m,ch,th},el){
  const itens=opcoesCobrar().map(o=>({t:o.t,d:o.d,ic:ICON.clock,fn:()=>cobrar(ch,m,th,o.ate)}));
  itens.push({t:T`Escolher dia e hora…`,ic:ICON.cal,fn:()=>escolherRetorno({
    texto:textoPlano(m.text),retorno:cobrancaDe(ch,m.ts)?.ate
  },ate=>cobrar(ch,m,th,ate))});
  itens.push('-',{nota:T`O Fio confere se alguém respondeu e avisa só você. Não envia uma cobrança.`});
  const titulo=T`Lembrar se ninguém responder`;
  if(el) abrirMenu(el,itens,titulo);
  else abrirMenuAqui(itens,titulo);
}
function restaurarCobranca(x){
  const k=x.channel+':'+x.ts;
  if(cobrancas()[k]) return;
  send({action:'cobrar',channel:x.channel,ts:x.ts,thread_ts:x.thread_ts||null,ate:x.ate,texto:x.texto,onde:x.onde,
    avisado:x.avisado,inconclusivo:x.inconclusivo});
  D.cobrar=cobrancas(); D.cobrar[k]=x; repintarChats();
}
function cobrar(ch, m, th, ate){
  const k=ch+':'+m.ts, onde=(th?T`thread em `:'')+nomeConversa(ch), texto=curto(textoPlano(m.text),200);
  const anterior=cobrancas()[k];
  send({action:'cobrar', channel:ch, ts:m.ts, thread_ts:th||null, ate, texto, onde});
  D.cobrar=cobrancas(); D.cobrar[k]={channel:ch, ts:m.ts, thread_ts:th||null, ate, texto, onde, criado:agora()};
  toast(T`Vou conferir ${voltaQuando(ate)} se houve resposta.`,[{t:T`Desfazer`,fn:()=>{
    if(cobrancas()[k]?.ate!==ate) return;
    descobrar(k,true);
    if(anterior) restaurarCobranca(anterior);
  }}]);
  repintarChats();
  // a nota "O Fio avisa…" aparece embaixo da mensagem: rola até ela ficar à vista
  requestAnimationFrame(()=>{ for(const el of $$('.msg[data-ts="'+CSS.escape(String(m.ts))+'"] .mlemb')) el.scrollIntoView({block:'nearest'}); });
}
function descobrar(k, quieto){
  const x=cobrancas()[k]; if(!x) return;
  send({action:'descobrar', key:k});
  delete D.cobrar[k];
  if(!quieto) toast(x.avisado?T`Tirado da lista`:T`Lembrete cancelado`, [{t:T`Desfazer`,fn:()=>restaurarCobranca(x)}]);
  repintarChats();
}
// os lembretes entram em "Esperando dos outros"
function cobrarItens(){
  return Object.entries(cobrancas()).map(([k,x])=>({kind:'cobrar', key:'cb:'+k, ck:k, quem:'', texto:x.texto||'', desde:Number(x.ts), ate:Number(x.ate||0),
    avisado:x.avisado||null, inconclusivo:x.inconclusivo, onde:x.onde||nomeConversa(x.channel), alvo:{channel:x.channel, thread:x.thread_ts||null, msg:x.ts}}));
}
// na mensagem: um sinal discreto de que há um lembrete
function marcaCobrar(ch, m){
  const x=m.eu && cobrancaDe(ch, m.ts); if(!x) return '';
  return `<div class="mlemb">${ICON.clock}${esc(estadoCobranca(x))}</div>`;
}
function estadoCobranca(x){
  if(x.avisado) return x.inconclusivo?T`Confira se responderam`:T`Sem resposta até ${quandoCurto(x.avisado)}`;
  if(+x.ate<=agora()) return T`Aguardando verificação`;
  return T`Conferir ${voltaQuando(+x.ate)}`;
}

// ======================================================================
// e) limite do plano do Claude
// ======================================================================
function pausaClaude(){ const p=D && D.claude_pausa; return p && Number(p.ate)>agora() ? p : null; }
// "às 09:00" hoje; em outro dia, "amanhã às 09:00", "sábado às 09:00"
function frasePausa(ate){ const hoje=new Date(ate*1000).toDateString()===new Date().toDateString();
  return T`O Claude chegou no limite do plano; volta a ler sozinho ${hoje?T`às ${hhmm(ate)}`:quandoFuturo(ate)}.`; }

// ======================================================================
// cliques (data-x) e o que chega da ponte
// ======================================================================
function acaoExtra(a, t, evento){
  const ds=t.dataset;
  if(a.startsWith('rotina-')){ acaoRotina(a,t); return; }
  if(a==='abrir-oferta'){ abrirOferta(ds.k); return; }
  if(a==='oferta-tarefa'){ tarefaDaOferta(ds.k); return; }
  if(a==='contexto-oferta'){ pedirContexto(ds.k); renderMain(); return; }
  if(a.startsWith('consulta')){ acaoConsulta(a,t); return; }
  if(a==='buscar-q'){ const q=$('#q').value; limparFiltro(); abrirBusca(q); return; }
  if(a==='buscar-ir'){ const b=$('#bq'); BUSCA.t=0; abrirBusca(b?b.value:BUSCA.q); return; }
  if(a==='buscar-mais'){ buscarMais(); return; }
  if(a==='threads-seg'){ const ch=ds.ch;
    abrirMenu(t, threadsSeguidas(ch).map(c=>({t:curto(tituloThread(c),48), ic:ICON.thread, fn:()=>abrirThread(ch, c.thread_ts)})), T`Threads que o Claude acompanha`); return; }
  if(a==='mais-tarde'){ menuMaisTarde(t, ds.onde); return; }
  if(a==='agp-dia'){ const p=AGD.picker; p.dia=+ds.dia; if(p.auto) p.hora=horaSugerida(p.dia)||horaCheia(horaRetorno()); pintarEscolha(); return; }
  if(a==='agp-voltar'){ const o=AGD.picker&&AGD.picker.onde; AGD.picker=null; $('#menu').classList.remove('largo'); const b=$('#comp-'+o+' [data-x="mais-tarde"]'); if(b) menuMaisTarde(b, o); return; }
  if(a==='agp-ok'){
    const p=AGD.picker, confirmar=escritaSlack.peloBotao(evento,$('#menu .agp [data-x="agp-ok"]'),'agendar');
    if(!p || !confirmar) return;
    const q=quandoEscolha();
    // Se a janela passou a meia-noite aberta, o usuário precisa ver a nova data.
    if(q!==p.instante || hhmm(q)!==p.hora || q<agora()+120){ pintarEscolha(); return; }
    AGD.picker=null; fecharMenu(); $('#menu').classList.remove('largo');
    agendarEnvio(p.onde,q,p.origem,confirmar); return;
  }
  if(a==='desagendar'){
    const id=ds.id, confirmar=escritaSlack.peloBotao(evento,t,'desagendar');
    if(!confirmar) return;
    if(armado('desag:'+id)){ UI.armado=null; desagendar(ds.ch,id,confirmar); }
    else armar('desag:'+id,()=>{['main','thread','rotina'].forEach(pintarAgendadas); if(UI.sel==='lista:rascunhos') renderMain();});
    return;
  }
  if(a==='prontas'){ menuProntas(t, ds.onde); return; }
  if(a==='pr-editar'){ const p=prontas().find(x=>x.id===ds.id); if(!p) return; Object.assign(PRF, {id:p.id, t:nomeAuto(p)?'':p.titulo||'', x:p.texto}); renderAjustes($('#main'), true);
    const x=$('#pr-x'); if(x){ x.focus(); x.scrollIntoView({block:'center'}); } return; }
  if(a==='pr-apagar'){ const id=ds.id; if(armado('prap:'+id)){ UI.armado=null; apagarPronta(id); } else armar('prap:'+id, ()=>renderAjustes($('#main'), true)); return; }
  if(a==='pr-limpar'){ Object.assign(PRF, {id:null, t:'', x:''}); renderAjustes($('#main'), true); return; }
  if(a==='pr-salvar'){ const tt=$('#pr-t'), xx=$('#pr-x'); if(salvarPronta(tt?tt.value:'', xx?xx.value:'', PRF.id)){ Object.assign(PRF, {id:null, t:'', x:''}); renderAjustes($('#main'), true); } return; }
}
document.addEventListener('input', e=>{
  const t=e.target;
  if(t.id==='pr-t') PRF.t=t.value;
  if(t.id==='pr-x') PRF.x=t.value;
});
document.addEventListener('change', e=>{ if(e.target.id==='agp-h' && AGD.picker){ AGD.picker.hora=e.target.value; AGD.picker.auto=false; pintarEscolha(); } });
function resultadoExtra(r){
  if(r.acao==='agendar'){ agendou(r); return; }
  if(r.acao==='desagendar'){ desagendou(r); return; }
  if(r.acao==='abrir_dm'){ abriuDM(r); return; }
}
