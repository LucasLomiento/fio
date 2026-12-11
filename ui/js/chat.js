"use strict";
// ======================================================================
// chat: qualquer conversa do Slack, ao vivo (sem gastar Claude)
// ======================================================================
const ARQ = {};          // id do arquivo -> dados (para baixar / ver)
const ENVIOS = {};       // pedido -> {k, texto, arquivos, onde}  (mensagem "enviando…")
const MAX_ARQ = 50*1048576;
function chaveCH(ch, th){ return th ? ch+':'+th : ch; }
function chaveRasc(ch, th){ return th ? 't:'+ch+':'+th : 'c:'+ch; }
function haQuanto(ts){ const r=rel(ts); return r==='agora'?'agora':/(min|h)$/.test(r)?'há '+r:r; }
function chatAberto(){ return UI.sel && UI.sel.startsWith('c:') ? UI.sel.slice(2) : null; }

function abrirChat(ch, opts={}){
  if(!ch) return;
  marcarVolta('c:'+ch, opts.thread||(UI.sel==='c:'+ch && UI.thread ? UI.thread.ts : null));
  const mudou = UI.sel !== 'c:'+ch;
  UI.sel='c:'+ch; guardar();
  if(mudou){ UI.thread=null; UI.editando=null; if(CH[ch]) CH[ch].lidoAoAbrir=undefined; }
  if(!CH[ch]) CH[ch]={mensagens:[], carregando:true};
  CH[ch].irFim=true;
  // ir até uma mensagem (a origem ou a prova de uma tarefa): rola até ela e destaca
  UI.irMsg = opts.msg ? {ts:String(opts.msg), onde:opts.thread?'thread':'main'} : null;
  send({action:'abrir_chat', channel:ch});
  pedirAgendadas();
  if(opts.thread) abrirThread(ch, opts.thread, false);
  else if(UI.rtab==='hoje' || UI.rtab==='thread') UI.rtab='claude';
  avisarVivos();
  renderTop(); renderSide(); renderMain(true); renderRight();
  if(opts.foco!==false) setTimeout(()=>focarComposer(UI.thread?'thread':'main'), 80);
}
function abrirThread(ch, ts, pintar=true){
  UI.thread={channel:ch, ts}; UI.rtab='thread';
  if(!UI.painel){ UI.painel=true; localStorage.setItem('fio.painel','1'); }
  const k=chaveCH(ch,ts);
  if(!CH[k]) CH[k]={mensagens:[], carregando:true};
  CH[k].irFim=true;
  send({action:'abrir_chat', channel:ch, thread_ts:ts});
  avisarVivos();
  if(pintar){ renderTop(); renderSide(); renderRight(); setTimeout(()=>focarComposer('thread'), 80); }
}
function fecharThread(){
  UI.thread=null; if(UI.rtab==='thread') UI.rtab='claude';
  avisarVivos(); renderSide(); renderRight();
}
function avisarVivos(){
  const ab=[]; const ch=chatAberto();
  if(ch) ab.push({channel:ch});
  if(UI.thread) ab.push({channel:UI.thread.channel, thread_ts:UI.thread.ts});
  send({action:'chat_vivo', abertos:ab});
}
function focarComposer(onde){ const t=$('#resp-'+onde); if(t){ t.focus(); const n=t.value.length; t.setSelectionRange(n,n); } }

// ---------- montar o centro ----------
let chatMontado=null;
function renderChat(M, ch, forcar){
  if(chatMontado!==ch || !$('#msgs')){
    M.innerHTML=`<div class="head" id="chead"></div><div id="cav"></div><div id="msgs"></div>${composerHTML('main')}
      <div class="solta" id="solta-main">${ICON.upload}<div class="big">Solte para anexar</div><div class="muted">Os arquivos vão junto com a próxima mensagem</div></div>`;
    chatMontado=ch;
    prepararComposer('main', ch, null);
    $('#msgs').addEventListener('scroll', ()=>rolouChat(ch));
    pintarMensagens('main', true);
  } else if(forcar) pintarMensagens('main');
  pintarCabecalho(ch); pintarAviso(ch); pintarComposer('main');
}
function rolouChat(ch){
  const P=$('#msgs'), c=CH[ch]; if(!P||!c) return;
  if(P.scrollTop<80 && c.mais && !c.antigas && c.mensagens.length) carregarAntigas(ch);
  if(P.scrollHeight-P.scrollTop-P.clientHeight<40) talvezMarcarLida(ch, c);
}
function carregarAntigas(ch){
  const c=CH[ch]; if(!c||c.antigas) return;
  c.antigas=true; send({action:'chat_antigas', channel:ch, antes:c.mensagens[0].ts});
  const t=$('#mais-topo'); if(t) t.innerHTML='<span class="spin"></span>Carregando mensagens anteriores…';
}
let _lidaT=null;
function talvezMarcarLida(ch, c){
  if(!c||!c.mensagens.length||!c.sobre) return;
  const ult=c.mensagens[c.mensagens.length-1];
  if(Number(ult.ts)<=Number(c.sobre.lido||0)) return;
  clearTimeout(_lidaT);
  _lidaT=setTimeout(()=>{ if(chatAberto()!==ch) return; c.sobre.lido=ult.ts; send({action:'marcar_lida', channel:ch, ts:ult.ts});
    const r=conversa(ch); if(r){ r.unread=false; r.mentions=0; renderSide(); } }, 1500);
}

function pintarCabecalho(ch){
  const el=$('#chead'); if(!el) return;
  const r=conversa(ch) || {label:nomeConversa(ch), tipo:tipoDe(nomeConversa(ch))};
  const c=CH[ch]||{}, so=c.sobre||{};
  const fav=(D.favoritos||[]).includes(ch);
  const seg=(D.seguidas||{})[ch], segTh=seg?[]:threadsSeguidas(ch);
  const av = r.tipo==='dm' ? avatar(r.avatar||(so.pessoa&&so.pessoa.avatar), r.label, 'lg') : avatar(null, r.label, 'lg', r.tipo);
  const tema=(so.tema||so.descricao||'').replace(/\n+/g,' ');
  const sub=[so.dm?'mensagem direta':r.tipo==='grupo'?'conversa em grupo':'', tema?fmtSlack(tema):'', so.membros&&!so.dm?so.membros+' pessoas':''].filter(Boolean).join(' · ');
  el.innerHTML=`${av}<div class="tx"><h1>${esc(r.label)}</h1><div class="sub">${sub||'&nbsp;'}</div></div><div class="acts">
    ${seg?`<button class="btn sm" data-rtab="claude" title="O Claude acompanha esta conversa: veja o resumo e as tarefas no painel">${ICON.spark} Acompanhando</button>`
      : segTh.length===1 ? `<button class="btn sm" data-thread="${esc(segTh[0].thread_ts)}" title="O Claude acompanha uma thread desta conversa: clique para abrir">${ICON.spark} Acompanhando uma thread</button>`
      : segTh.length ? `<button class="btn sm" data-x="threads-seg" data-ch="${esc(ch)}" title="O Claude acompanha ${segTh.length} threads desta conversa: escolha qual abrir">${ICON.spark} Acompanhando ${segTh.length} threads</button>`
      :`<button class="btn sm" data-seguir="${esc(ch)}" title="O Claude lê as novidades, resume e separa suas tarefas">${ICON.spark} Acompanhar com o Claude</button>`}
    <button class="btn ghost sm" data-fav="${esc(ch)}" title="${fav?'Tirar dos favoritos':'Fixar nos favoritos do Fio'}">${fav?`<span style="color:var(--warn);display:flex">${ICON.starOn}</span>`:ICON.star}</button>
    <button class="btn ghost sm" data-noslack="${esc(ch)}" title="Abrir esta conversa no app do Slack">${ICON.ext} Slack</button></div>`;
}
// threads desta conversa que o Claude acompanha (a mais recente primeiro)
function threadsSeguidas(ch){
  return seguidas().filter(c=>c.thread_ts && (c.channel||c.k.split(':')[0])===ch).sort((a,b)=>ultimaAtividade(b)-ultimaAtividade(a));
}
function tituloThread(c){ return (c.analise&&c.analise.titulo)||c.titulo||'thread'; }
function pintarAviso(ch){
  const el=$('#cav'); if(!el) return;
  if(!D.slack_ok){
    el.innerHTML=`<div class="aviso"><span class="dot err"></span><div class="tx"><div class="a">O Slack não está conectado ao Fio</div><div class="b">As mensagens podem estar desatualizadas e não dá para enviar.</div></div><div class="acts"><button class="btn sm" data-sel="ajustes">Como conectar</button></div></div>`;
    return;
  }
  const i=pendenciaDoChat(ch, null);
  if(!i){ el.innerHTML=''; return; }
  UI.avisoItem=i;
  const cl=calor(i.desde,i.n), cb=cobrou(i);
  const naThread = i.alvo.thread && !(UI.thread && UI.thread.ts===i.alvo.thread);
  const qe=quemEspera(i);
  el.innerHTML=`<div class="aviso">${avatar(i.avatar,i.de,'sm')}<div class="tx"><div class="a">${esc(qe.nome)} ${qe.plural?'esperam':'espera'} sua resposta <span class="${cl||'warn'}">${espera(i.desde)}</span>${cb?` · <span class="${cl}">${cb}</span>`:''}</div>
    <div class="b">${i.alvo.thread?'Numa thread: ':''}${esc(i.texto).slice(0,160)}</div></div>
    <div class="acts">${naThread?`<button class="btn sm" data-thread="${esc(i.alvo.thread)}">${ICON.thread} Abrir a thread</button>`:''}
      <button class="btn sm" data-av="escrever">${ICON.spark} Escrever pra mim</button>
      <button class="btn sm ghost" data-av="resolvido" title="Já respondi ou não precisa de resposta">${ICON.check} Já resolvi</button>
      <button class="btn sm ghost" data-av="adiar">${ICON.clock} Adiar</button></div></div>`;
}

// ---------- mensagens ----------
function pintarMensagens(onde, irFim){
  const isMain = onde==='main';
  const ch = isMain ? chatAberto() : (UI.thread&&UI.thread.channel);
  if(!ch) return;
  const th = isMain ? null : UI.thread.ts;
  const k=chaveCH(ch,th), c=CH[k]||{mensagens:[],carregando:true};
  const P = isMain ? $('#msgs') : $('#tmsgs'); if(!P) return;
  const noFim = P.scrollHeight-P.scrollTop-P.clientHeight<80;
  const alturaAntes=P.scrollHeight, topoAntes=P.scrollTop;
  let h='';
  if(c.erro && !c.mensagens.length){
    h=`<div class="center-msg"><div class="big">Não consegui abrir esta conversa</div><div>${c.erro==='slack'?'O Slack não está conectado ao Fio.':'O Slack respondeu: '+esc(c.erro)}</div>
      <div style="margin-top:12px"><button class="btn" data-recarregar="${esc(k)}">${ICON.refresh} Tentar de novo</button></div></div>`;
  } else if(c.carregando && !c.mensagens.length){
    h='<div class="carregando" style="padding-top:40px"><span class="spin"></span>Carregando a conversa…</div>';
  } else {
    if(isMain) h+= c.mais ? `<div class="carregando" id="mais-topo">${c.antigas?'<span class="spin"></span>Carregando mensagens anteriores…':`<a class="lk" data-antigas="${esc(ch)}">Ver mensagens anteriores</a>`}</div>` : topoChat(ch, c);
    h+=mensagensHTML(c.mensagens, {ch, th, onde, lido: isMain ? c.lidoAoAbrir : null});
  }
  for(const [pid,e] of Object.entries(ENVIOS)) if(e.k===k) h+=envioHTML(e);
  P.innerHTML=h;
  if(c.prepend){ P.scrollTop = P.scrollHeight - alturaAntes + topoAntes; c.prepend=false; }
  else if(irFim||noFim||c.irFim){ P.scrollTop=P.scrollHeight; if(c.mensagens.length) c.irFim=false; }
  else P.scrollTop=topoAntes;
  irParaMensagem(P, onde, c, ch);
  pedirImagens(P);
  if(isMain) talvezMarcarLida(ch, c);
}
function irParaMensagem(P, onde, c, ch){
  const ir=UI.irMsg; if(!ir || ir.onde!==onde || !c.mensagens.length) return;
  const el=P.querySelector(`.msg[data-ts="${CSS.escape(ir.ts)}"]`);
  if(el){
    UI.irMsg=null; UI.flash={ts:ir.ts, ate:Date.now()+2400};
    el.classList.add('flash'); el.scrollIntoView({block:'center'});
    setTimeout(()=>{ UI.flash=null; $$('.msg.flash').forEach(x=>x.classList.remove('flash')); }, 2400);
  } else if(!c.carregando && !c.antigas){
    // mensagem mais antiga do que o carregado: busca as anteriores (até 8 vezes, 400 mensagens)
    if(onde==='main' && c.mais && Number(ir.ts)<Number(c.mensagens[0].ts) && (ir.voltas||0)<8){ ir.voltas=(ir.voltas||0)+1; carregarAntigas(ch); return; }
    UI.irMsg=null;
    if(ir.voltas) toast('A mensagem é antiga demais para o Fio carregar aqui', [{t:'Abrir no Slack', fn:()=>send({action:'abrir_conversa', channel:ch, ts:ir.ts})}]);
  }
}
function topoChat(ch, c){
  const r=conversa(ch)||{label:nomeConversa(ch), tipo:tipoDe(nomeConversa(ch))}, so=c.sobre||{};
  const av = r.tipo==='dm' ? avatar(r.avatar, r.label, 'xl') : avatar(null, r.label, 'xl', r.tipo);
  const quem = so.dm||r.tipo==='dm' ? `Este é o começo da sua conversa com <b>${esc(r.label.replace(/^@/,''))}</b>.` :
    `Este é o começo de <b>${esc(r.label)}</b>${so.criado?', criado em '+new Date(so.criado*1000).toLocaleDateString('pt-BR'):''}.`;
  return `<div class="topo-chat">${av}<h2>${esc(r.label)}</h2><p>${quem}${so.descricao?' '+fmtSlack(so.descricao):''}</p></div>`;
}
function mensagensHTML(ms, ctx){
  let h='', dia='', ant=null, sep=false;
  const lido=Number(ctx.lido||0);
  for(const m of ms){
    const dr=diaRotulo(m.ts);
    if(dr!==dia && !ctx.th){ h+=`<div class="day">${dr}</div>`; dia=dr; ant=null; }
    if(lido && !sep && Number(m.ts)>lido && !m.eu){ h+=`<div class="newsep">Novas mensagens</div>`; sep=true; ant=null; }
    const cont = ant && !ant.sistema && !m.sistema && ant.user===m.user && ant.userName===m.userName && Number(m.ts)-Number(ant.ts)<300 && !ant.respostas;
    h+=msgHTML(m, ctx, cont);
    if(ctx.th && m.ts===ctx.th) h+=`<div class="day">${ms.length>1?(ms.length-1)+' resposta'+(ms.length>2?'s':''):'Ainda sem respostas'}</div>`;
    ant=m;
  }
  return h;
}
function msgHTML(m, ctx, cont){
  const onde=ctx.onde;
  if(m.sistema) return `<div class="msg sis" data-ts="${esc(m.ts)}" data-onde="${onde}">${esc(m.userName||'')} ${esc(m.sistema)} · ${hhmm(m.ts)}${m.respostas&&!ctx.th?` · <a class="lk" data-thread="${esc(m.ts)}">${m.respostas} respostas</a>`:''}</div>`;
  const ed = UI.editando && UI.editando.ts===m.ts && UI.editando.onde===onde;
  let corpo;
  if(ed) corpo=`<div class="editbox"><div class="cbox"><textarea id="edit-${onde}" class="edt" data-onde="${onde}">${esc(UI.editando.texto)}</textarea></div>
      <div class="row"><button class="btn sm primary" data-edsalvar="${onde}">Salvar</button><button class="btn sm ghost" data-edcancelar="1">Cancelar</button><span class="muted" style="font-size:12px">Enter salva · Esc cancela</span></div></div>`;
  else corpo=(m.text?`<div class="body${soEmoji(m.text)?' so-emoji':''}">${fmtSlack(m.text)}${m.editada?'<span class="editada">(editada)</span>':''}</div>`:'')
    +anexosHTML(m)+arquivosHTML(m)+reacoesHTML(m)+respostasHTML(m, ctx)+marcaCobrar(ctx.ch, m);
  const who = cont ? `<span class="htm">${hhmm(m.ts)}</span>` : '';
  // quem escreveu: dá para arrastar para "Minha equipe" (modo líder)
  const arr = m.bot ? '' : attrPessoa(m.user, m.userName, m.avatar);
  const cab = cont ? '' : `<div class="who"><b ${arr}>${esc(m.userName||'?')}</b>${m.bot?'<span class="app">APP</span>':''}<span class="tm" title="${new Date(m.ts*1000).toLocaleString('pt-BR')}">${hhmm(m.ts)}</span>${m.broadcast?'<span class="th">também mandada no canal</span>':''}</div>`;
  const barra = ed ? '' : `<div class="mbar"><button data-mact="reagir" title="Reagir">${ICON.smilePlus}</button>${ctx.th?'':`<button data-mact="thread" title="Responder na thread">${ICON.thread}</button>`}<button data-mact="copiar" title="Copiar o texto">${ICON.copy}</button><button data-mact="mais" title="Mais opções">${ICON.dots}</button></div>`;
  const fl = UI.flash && UI.flash.ts===m.ts && Date.now()<UI.flash.ate ? ' flash' : '';
  return `<div class="msg${cont?' cont':''}${fl}" data-ts="${esc(m.ts)}" data-onde="${onde}">${who}${avatar(m.avatar,m.userName,'',null,cont?'':arr)}<div class="tx">${cab}${corpo}</div>${barra}</div>`;
}
function envioHTML(e){
  const me=D.me||{};
  return `<div class="msg pend">${avatar(me.avatar,me.nomeCompleto||'você')}<div class="tx"><div class="who"><b>${esc(me.nomeCompleto||'Você')}</b><span class="tm"><span class="spin" style="width:10px;height:10px"></span> enviando…</span></div>
    ${e.texto?`<div class="body">${esc(e.texto)}</div>`:''}${e.arquivos.length?`<div class="muted" style="font-size:12.5px">📎 ${esc(e.arquivos.join(', '))}</div>`:''}</div></div>`;
}
function anexosHTML(m){
  return (m.anexos||[]).slice(0,3).map(a=>`<div class="anexo">${a.imagem?`<img src="${esc(a.imagem)}" alt="" onerror="this.remove()">`:''}<div class="tx">
    ${a.servico?`<div class="s">${esc(a.servico)}</div>`:''}${a.titulo?`<div class="t">${a.link?`<a data-url="${esc(a.link)}" style="color:var(--fg)">${esc(a.titulo)}</a>`:esc(a.titulo)}</div>`:''}
    ${a.texto?`<div class="x">${fmtSlack(a.texto.length>400?a.texto.slice(0,400)+'…':a.texto)}</div>`:''}</div></div>`).join('');
}
function extDe(nome, tipo){
  const t=String(tipo||nome||'').toLowerCase().split('.').pop();
  return (t||'arq').slice(0,4).toUpperCase();
}
function extClasse(f){
  const t=String(f.tipo||'').toLowerCase(), m=f.mime||'';
  if(t==='pdf') return 'pdf';
  if(/^(docx?|odt|rtf|gdoc|pages)$/.test(t)) return 'doc';
  if(/^(xlsx?|csv|ods|gsheet|numbers)$/.test(t)) return 'xls';
  if(/^(pptx?|odp|key|gpres)$/.test(t)) return 'ppt';
  if(/^(zip|rar|7z|tar|gz|tgz)$/.test(t)) return 'zip';
  if(/^(video|audio)\//.test(m)) return 'media';
  if(/^(js|ts|py|json|html|css|sql|sh|ya?ml|xml|md|markdown|text|txt|go|rs|java|c|cpp|rb|php)$/.test(t)) return 'code';
  return '';
}
function arquivosHTML(m){
  const fs=m.arquivos||[]; if(!fs.length) return '';
  fs.forEach(f=>{ if(f.id) ARQ[f.id]={...f, channel:null, ts:m.ts}; });
  const imgs=fs.filter(f=>f.imagem && !f.oculto), outros=fs.filter(f=>!(f.imagem && !f.oculto));
  let h='';
  if(imgs.length) h+='<div class="imgs">'+imgs.map(f=>{
    const w=f.largura||360, hh=f.altura||240, k=Math.min(1, (imgs.length>1?220:360)/w, (imgs.length>1?180:260)/hh);
    return `<div class="img" data-ver="${esc(f.id)}" data-fid="${esc(f.id)}" data-thumb="${esc(f.thumb)}" style="width:${Math.max(60,Math.round(w*k))}px;height:${Math.max(48,Math.round(hh*k))}px" title="${esc(f.nome)}">${IMG[f.id]?`<img src="${IMG[f.id]}" alt="">`:`<div class="ph">${ICON.img}</div>`}</div>`;
  }).join('')+'</div>';
  if(outros.length) h+='<div class="arqs">'+outros.map(f=> f.oculto
    ? `<div class="arq"><div class="ext">—</div><div class="tx"><div class="t muted">Arquivo indisponível</div><div class="s">apagado ou fora do limite do plano</div></div></div>`
    : `<div class="arq"><div class="ext ${extClasse(f)}">${esc(extDe(f.arquivo||f.nome, f.tipo))}</div><div class="tx"><div class="t" title="${esc(f.nome)}">${esc(f.nome)}</div><div class="s">${[tamanho(f.tamanho), f.tipo?f.tipo.toUpperCase():''].filter(Boolean).join(' · ')}</div></div>
       <button class="ia" data-baixar="${esc(f.id)}" title="Baixar para a pasta Downloads">${ICON.down}</button><button class="ia" data-arqslack="${esc(f.id)}" title="Abrir no Slack">${ICON.ext}</button></div>`).join('')+'</div>';
  return h;
}
function reacoesHTML(m){
  const rs=m.reacoes||[]; if(!rs.length) return '';
  return '<div class="reacoes">'+rs.map(r=>{
    const quem=(r.quem||[]).join(', ');
    return `<button class="rc${r.eu?' eu':''}" data-reacao="${esc(r.nome)}" title="${esc(quem?quem+' · :'+r.nome+':':':'+r.nome+':')}">${emojiHTML(r.nome)||`<span>:${esc(r.nome)}:</span>`}<span>${r.n}</span></button>`;
  }).join('')+`<button class="rc add" data-mact="reagir" title="Adicionar reação">${ICON.smilePlus}</button></div>`;
}
function respostasHTML(m, ctx){
  if(ctx.th || !m.respostas) return '';
  return `<div class="resp" data-thread="${esc(m.ts)}"><span class="avs">${(m.quemRespondeu||[]).map(p=>avatar(p.avatar,p.nome,'xs')).join('')}</span><b>${m.respostas} resposta${m.respostas>1?'s':''}</b><span class="q">${m.ultimaResposta?'última '+haQuanto(m.ultimaResposta):''}</span></div>`;
}
// miniaturas: pede as que ainda não chegaram
function pedirImagens(P){
  const itens=$$('.img[data-fid]', P).filter(el=>!IMG[el.dataset.fid]).map(el=>({id:el.dataset.fid, url:el.dataset.thumb})).filter(x=>x.url);
  if(itens.length) send({action:'imagens', itens});
}
function acharMsg(el){
  const m=el.closest('.msg'); if(!m||!m.dataset.ts) return null;
  const onde=m.dataset.onde;
  const ch = onde==='thread' ? UI.thread&&UI.thread.channel : chatAberto();
  const th = onde==='thread' ? UI.thread&&UI.thread.ts : null;
  const c=CH[chaveCH(ch,th)]; if(!c) return null;
  const msg=c.mensagens.find(x=>x.ts===m.dataset.ts); if(!msg) return null;
  return {m:msg, ch, th, onde, el:m};
}
function repintarOnde(onde){ pintarMensagens(onde); }

// ---------- reações, editar, apagar ----------
function alternarReacao(alvo, nome){
  const {m, ch, th, onde}=alvo;
  const r=(m.reacoes||(m.reacoes=[])).find(x=>emojiNome(x.nome)===emojiNome(nome));
  const tirar = !!(r && r.eu);
  if(r){ r.eu=!tirar; r.n+=tirar?-1:1; if(r.n<=0) m.reacoes=m.reacoes.filter(x=>x!==r); }
  else m.reacoes.push({nome, n:1, eu:true, quem:[(D.me&&D.me.nomeCompleto)||'você']});
  repintarOnde(onde);
  send({action:'reagir', channel:ch, ts:m.ts, nome:emojiNome(nome), tirar, thread_ts:th});
}
function textoEditavel(t){
  const mapa={};
  const s=decodeEnt(String(t||'').replace(/<@([UW][A-Z0-9]+)\|([^>]*)>/g,(_,id,n)=>{ mapa[n]=id; return '@'+n; }));
  return {texto:s, mapa};
}
function comecarEdicao(alvo){
  const {texto, mapa}=textoEditavel(alvo.m.text);
  UI.editando={onde:alvo.onde, ts:alvo.m.ts, ch:alvo.ch, th:alvo.th, texto, mapa};
  repintarOnde(alvo.onde);
  setTimeout(()=>{ const t=$('#edit-'+alvo.onde); if(t){ t.focus(); t.setSelectionRange(t.value.length,t.value.length); autoAltura(t); } },30);
}
function salvarEdicao(){
  const e=UI.editando; if(!e) return;
  const t=$('#edit-'+e.onde); const novo=(t?t.value:e.texto).trim();
  if(!novo){ toast('A mensagem não pode ficar vazia (use Apagar)'); return; }
  const texto=converterMencoes(novo, e.mapa);
  const c=CH[chaveCH(e.ch,e.th)], m=c&&c.mensagens.find(x=>x.ts===e.ts);
  if(m){ m.text=texto.replace(/<@([UW][A-Z0-9]+)>/g,(x,id)=>{ const n=Object.keys(e.mapa).find(k=>e.mapa[k]===id); return n?`<@${id}|${n}>`:x; }); m.editada=true; }
  UI.editando=null; repintarOnde(e.onde);
  send({action:'editar_msg', channel:e.ch, ts:e.ts, texto, thread_ts:e.th});
}
function cancelarEdicao(){ const e=UI.editando; UI.editando=null; if(e) repintarOnde(e.onde); }
function menuMensagem(alvo, el){
  const {m, ch, th, onde}=alvo;
  const itens=[
    {t:'Copiar o texto', ic:ICON.copy, fn:()=>{ send({action:'copiar', texto:decodeEnt(textoEditavel(m.text).texto)}); toast('Texto copiado'); }},
    {t:'Abrir no Slack', ic:ICON.ext, fn:()=>send({action:'abrir_conversa', channel:ch, ts:m.ts, thread_ts:th||m.thread_ts||null})},
  ];
  if(!th) itens.push({t:'Responder na thread', ic:ICON.thread, fn:()=>abrirThread(ch, m.ts)});
  if(!seguidaDoChat(ch, th||m.ts) && (th || m.respostas)) itens.push({t:'Acompanhar esta thread com o Claude', ic:ICON.spark, fn:()=>{ send({action:'seguir', channel:ch, ts:m.ts, thread_ts:th||m.ts}); toast('O Claude vai ler esta thread'); }});
  if(m.eu){
    itens.push('-');
    const cb=cobrancaDe(ch, m.ts);
    if(cb) itens.push({t:cb.avisado||Number(cb.ate)<=agora()?'Tirar o lembrete':'Cancelar o lembrete', d:cb.avisado?'':hhmm(Number(cb.ate)), ic:ICON.clock, fn:()=>descobrar(ch+':'+m.ts)});
    else itens.push({t:'Me lembre se ninguém responder', ic:ICON.clock, fn:()=>menuCobrar(alvo)});
    itens.push({t:'Editar mensagem', ic:ICON.pen, fn:()=>comecarEdicao(alvo)});
    itens.push({t:'Apagar mensagem', ic:ICON.trash, perigo:true, confirmar:'Clique de novo para apagar', fn:()=>{
      const c=CH[chaveCH(ch,th)]; if(c) c.mensagens=c.mensagens.filter(x=>x.ts!==m.ts); repintarOnde(onde);
      send({action:'apagar_msg', channel:ch, ts:m.ts, thread_ts:th}); toast('Mensagem apagada'); }});
  }
  abrirMenu(el, itens);
}

// ======================================================================
// caixa de escrever (a do centro e a da thread)
// ======================================================================
// "Enviar mais tarde" com espaço; "Mais tarde" na caixa estreita (o CSS escolhe)
const ROT_TARDE='<span class="rot-l">Enviar mais tarde</span><span class="rot-c">Mais tarde</span>';
function composerHTML(onde){
  return `<div class="composer" id="comp-${onde}">
    <div class="agds" id="agd-${onde}"></div>
    <div class="cbox" id="cbox-${onde}">
      <div class="anexos" id="anx-${onde}" style="display:none"></div>
      <textarea id="resp-${onde}" class="resp" data-onde="${onde}" rows="1" spellcheck="true"></textarea>
      <div class="cfer">
        <button class="fb" data-fer="anexar" data-onde="${onde}" title="Anexar arquivos (ou arraste para cá)">${ICON.clip}</button>
        <button class="fb" data-fer="emoji" data-onde="${onde}" title="Emoji">${ICON.smile}</button>
        <button class="fb" data-fer="mencao" data-onde="${onde}" title="Mencionar alguém">${ICON.at}</button>
        <button class="fb" data-x="prontas" data-onde="${onde}" title="Respostas prontas: textos que você manda sempre">${ICON.pronta}<span>Prontas</span></button>
        ${onde==='main'?`<span class="div fmt"></span>
        <button class="fb" data-fer="b" data-onde="${onde}" title="Negrito"><b>B</b></button>
        <button class="fb" data-fer="i" data-onde="${onde}" title="Itálico"><i>I</i></button>
        <button class="fb" data-fer="s" data-onde="${onde}" title="Riscado"><s>S</s></button>
        <button class="fb" data-fer="code" data-onde="${onde}" title="Código">${ICON.code}</button>
        <button class="fb" data-fer="lista" data-onde="${onde}" title="Lista">${ICON.list}</button>
        <button class="fb" data-fer="cit" data-onde="${onde}" title="Citação">${ICON.quote}</button>`:''}
        <span class="div"></span>
        <span id="cl-${onde}" style="display:flex"></span>
        <button class="fb tarde" data-x="mais-tarde" data-onde="${onde}" title="Enviar mais tarde: escolha quando a mensagem vai (o Slack manda na hora marcada)">${ICON.clock}${ROT_TARDE}</button>
        <button class="btn primary sm enviar" id="env-${onde}" data-enviar="${onde}">${ICON.send} Enviar</button>
      </div>
    </div>
    <div class="cnota" id="nota-${onde}"></div>
    <input type="file" multiple hidden id="file-${onde}" data-onde="${onde}">
  </div>`;
}
const COMP = {};   // estado de cada caixa por conversa: os anexos ficam se você trocar de conversa e voltar
function prepararComposer(onde, ch, th){
  const key=chaveRasc(ch,th);
  const c = COMP[key] || (COMP[key]={ch, th, arquivos:[], mencoes:{}, servidor:undefined, armado:false, enviando:false});
  UI.comp[onde]=c;
  const ta=$('#resp-'+onde); if(!ta) return;
  const rs=(D.rascunhos||{})[chaveRasc(ch,th)];
  ta.value=(rs&&rs.texto)||''; c.servidor=ta.value;
  const nome = th ? 'na thread' : nomeConversa(ch);
  ta.placeholder = th ? 'Responder na thread…' : `Mensagem para ${nome}`;
  autoAltura(ta); pintarAnexos(onde);
}
function pintarComposer(onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  const k=chaveRasc(c.ch,c.th), rs=(D.rascunhos||{})[k], serv=(rs&&rs.texto)||'';
  if(c.servidor!==serv){ if(!ta.value || ta.value===(c.servidor||'')){ ta.value=serv; autoAltura(ta); } c.servidor=serv; }
  c.doClaude = !!(rs && rs.do_claude && serv && ta.value===serv);
  const oc=(D.ocupado||{})[k];
  const cl=$('#cl-'+onde);
  if(cl) cl.innerHTML = oc==='escrevendo' ? `<span class="fb claude" style="cursor:default"><span class="spin"></span>Escrevendo…</span>`
    : ta.value.trim() ? `<button class="fb claude" data-claude="ajustar" data-onde="${onde}" title="Pedir ao Claude para mudar o texto">${ICON.spark} Ajustar</button>`
    : `<button class="fb claude" data-claude="escrever" data-onde="${onde}" title="O Claude escreve a resposta${D.estilo&&D.estilo.guia?' no seu jeito':''} (só quando você clica)">${ICON.spark} ${onde==='main'?'Escrever pra mim':'Escrever'}</button>`;
  const b=$('#env-'+onde);
  if(b){
    b.disabled = c.enviando || (!ta.value.trim() && !c.arquivos.length) || !D.slack_ok;
    b.className = 'btn sm enviar '+(c.armado?'confirm':'primary');
    b.innerHTML = c.enviando ? '<span class="spin"></span> Enviando' : c.armado ? `${ICON.check} Revisei, enviar` : `${ICON.send} Enviar`;
  }
  const tb=$('#comp-'+onde+' [data-x="mais-tarde"]');
  if(tb){ tb.disabled=!!c.agendando || c.enviando; tb.innerHTML=c.agendando?'<span class="spin"></span><span>Agendando</span>':`${ICON.clock}${ROT_TARDE}`; }
  pintarAgendadas(onde);
  const nota=$('#nota-'+onde);
  if(nota) nota.innerHTML = !D.slack_ok ? '<span class="err">Slack desconectado: não dá para enviar agora</span>'
    : c.agendando ? `<span class="st"><span class="spin"></span>Agendando para ${esc(quandoFuturo(c.agendando.quando))}…</span>`
    : oc==='escrevendo' ? '<span class="st"><span class="spin"></span>O Claude está escrevendo a resposta…</span>'
    : c.armado ? '<span class="warn">Texto escrito pelo Claude: clique de novo para enviar</span>'
    : c.doClaude ? `<span>${ICON.spark.replace('class="ic"','class="ic" style="width:12px;height:12px"')} Escrita pelo Claude${D.estilo&&D.estilo.guia?' no seu jeito':''}. Revise antes de enviar.</span>`
    : onde==='main' ? '<span>Enter envia · Shift+Enter quebra a linha · arraste arquivos para cá</span>' : '<span>Enter envia · arraste arquivos para cá</span>';
}
function autoAltura(t){ if(!t) return; t.style.height='auto'; t.style.height=Math.min(240,Math.max(44,t.scrollHeight+2))+'px'; }
let _rascT={};
function digitou(onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  autoAltura(ta); c.armado=false;
  clearTimeout(_rascT[onde]);
  _rascT[onde]=setTimeout(()=>{ c.servidor=ta.value; D.rascunhos=D.rascunhos||{}; D.rascunhos[chaveRasc(c.ch,c.th)]={texto:ta.value, do_claude:false};
    send({action:'rascunho_chat', channel:c.ch, thread_ts:c.th, texto:ta.value}); }, 700);
  pintarComposer(onde);
  sugerirMencao(onde);
}
function formatar(onde, f){
  const ta=$('#resp-'+onde); if(!ta) return;
  const a=ta.selectionStart, b=ta.selectionEnd, v=ta.value, sel=v.slice(a,b);
  const w={b:'*',i:'_',s:'~',code:'`'}[f];
  if(w){
    const novo = f==='code' && sel.includes('\n') ? '```\n'+sel+'\n```' : w+sel+w;
    ta.setRangeText(novo, a, b, 'end');
    if(!sel){ ta.selectionStart=ta.selectionEnd=a+w.length; }
  } else {
    const p = f==='lista' ? '• ' : '> ';
    const ini=v.lastIndexOf('\n', a-1)+1;
    ta.setRangeText(v.slice(ini,b).split('\n').map(l=>p+l).join('\n'), ini, b, 'end');
  }
  ta.focus(); digitou(onde);
}
function inserir(onde, txt){
  const ta=$('#resp-'+onde); if(!ta) return;
  const a=ta.selectionStart, b=ta.selectionEnd;
  ta.setRangeText(txt, a, b, 'end'); ta.focus(); digitou(onde);
}
function converterMencoes(txt, mapa){
  let s=txt;
  for(const nome of Object.keys(mapa||{}).sort((x,y)=>y.length-x.length)) s=s.split('@'+nome).join('<@'+mapa[nome]+'>');
  return s.replace(/(^|\s)@(here|channel|everyone)\b/g,'$1<!$2>');
}

// ---------- anexos ----------
function adicionarArquivos(onde, files){
  const c=UI.comp[onde]; if(!c){ toast('Abra uma conversa para mandar arquivos'); return; }
  for(const f of files){
    if(f.size>MAX_ARQ){ toast(`${f.name} passa de 50 MB: mande pelo Slack`); continue; }
    if(c.arquivos.length>=10){ toast('No máximo 10 arquivos por mensagem'); break; }
    const nome=f.name || ('imagem colada '+new Date().toLocaleTimeString('pt-BR').replace(/:/g,'-')+'.png');
    c.arquivos.push({id:'a'+Math.random().toString(36).slice(2), file:f, nome, mime:f.type||'application/octet-stream', tamanho:f.size,
      url:/^image\//.test(f.type)?URL.createObjectURL(f):null});
  }
  pintarAnexos(onde); pintarComposer(onde); focarComposer(onde);
}
function pintarAnexos(onde){
  const c=UI.comp[onde], el=$('#anx-'+onde); if(!c||!el) return;
  el.style.display=c.arquivos.length?'flex':'none';
  el.innerHTML=c.arquivos.map(a=>`<div class="anx">${a.url?`<img class="thumb" src="${a.url}" alt="">`:`<div class="ext">${esc(extDe(a.nome))}</div>`}
    <div class="tx"><div class="t" title="${esc(a.nome)}">${esc(a.nome)}</div><div class="s">${tamanho(a.tamanho)}</div></div>
    <button class="rm" data-rmanx="${a.id}" data-onde="${onde}" title="Tirar este arquivo">×</button></div>`).join('');
}
function lerArquivo(a){
  return new Promise((ok, erro)=>{ const fr=new FileReader(); fr.onload=()=>ok({nome:a.nome, mime:a.mime, b64:String(fr.result).split(',')[1]||''}); fr.onerror=erro; fr.readAsDataURL(a.file); });
}
async function enviar(onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta||c.enviando) return;
  const txt=ta.value.trim();
  if(!txt && !c.arquivos.length){ toast('Escreva algo ou anexe um arquivo'); return; }
  if(!D.slack_ok){ toast('O Slack não está conectado ao Fio'); return; }
  if(c.doClaude && !c.armado){
    c.armado=true; pintarComposer(onde); clearTimeout(c._t);
    c._t=setTimeout(()=>{ c.armado=false; pintarComposer(onde); }, 6000); return;
  }
  c.armado=false; c.enviando=true; pintarComposer(onde);
  let arquivos=[];
  try{ arquivos=await Promise.all(c.arquivos.map(lerArquivo)); }
  catch(e){ c.enviando=false; pintarComposer(onde); toast('Não consegui ler um dos arquivos'); return; }
  const pedido='p'+Date.now();
  c.pedido=pedido;
  ENVIOS[pedido]={k:chaveCH(c.ch,c.th), texto:txt, arquivos:c.arquivos.map(a=>a.nome), onde};
  pintarMensagens(onde, true);
  send({action:'enviar_chat', pedido, channel:c.ch, thread_ts:c.th, texto:converterMencoes(txt, c.mencoes), arquivos});
}
function enviou(r){
  const e=ENVIOS[r.pedido]; delete ENVIOS[r.pedido];
  const c=Object.values(COMP).find(x=>x.pedido===r.pedido);
  const onde=Object.keys(UI.comp).find(o=>UI.comp[o]===c);
  if(c){
    c.enviando=false; c.pedido=null;
    if(r.ok){
      const ta=onde&&$('#resp-'+onde); if(ta){ ta.value=''; autoAltura(ta); }
      localStorage.setItem('fio.enviou','1');
      c.arquivos.forEach(a=>a.url&&URL.revokeObjectURL(a.url)); c.arquivos=[]; c.mencoes={}; c.servidor='';
      if(D.rascunhos) delete D.rascunhos[chaveRasc(c.ch,c.th)];
      if(onde) pintarAnexos(onde);
    }
    if(onde) pintarComposer(onde);
  }
  if(e) pintarMensagens(e.onde);
  if(!r.ok) toast('Não foi enviada: '+(r.error||'erro')+'. O texto continua na caixa.', onde?[{t:'Tentar de novo', fn:()=>enviar(onde)}]:[]);
}

// ---------- @menção ----------
function semAcento(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
function sugerirMencao(onde){
  const ta=$('#resp-'+onde); if(!ta) return fecharPop('#men');
  const antes=ta.value.slice(0, ta.selectionStart);
  const m=antes.match(/(^|\s)@([^\s@]{0,30})$/);
  if(!m) return fecharPop('#men');
  if(!ESC.usuarios.length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
  const q=semAcento(m[2]);
  let lista=ESC.usuarios.filter(u=>!q || semAcento(u.nome).split(/\s+/).some(p=>p.startsWith(q)) || semAcento(u.apelido).startsWith(q) || semAcento(u.nome).startsWith(q)).slice(0,7);
  const esp=['here','channel'].filter(x=>x.startsWith(q)).map(x=>({id:'!'+x, nome:x, apelido:x==='here'?'avisa quem está online':'avisa todo mundo do canal', esp:true}));
  lista=lista.concat(onde==='main'&&q.length?esp:[]);
  const M=$('#men');
  if(!lista.length){ M.innerHTML=`<div class="t">${ESC.usuarios.length?'Ninguém com esse nome':'Carregando as pessoas do Slack…'}</div>`; }
  else M.innerHTML=lista.map((u,i)=>`<button class="it${i===0?' cur':''}" data-mencao="${esc(u.id)}" data-nome="${esc(u.nome)}" data-onde="${onde}">${u.esp?`<div class="av">@</div>`:avatar(u.avatar,u.nome)}<span>${esc(u.esp?'@'+u.nome:u.nome)}</span><span class="d">${esc(u.esp?u.apelido:'@'+u.apelido)}</span></button>`).join('');
  M._onde=onde; M._q=m[2];
  posicionarAcima(M, ta);
}
function escolherMencao(onde, id, nome){
  const ta=$('#resp-'+onde), c=UI.comp[onde]; if(!ta||!c) return;
  const pos=ta.selectionStart, antes=ta.value.slice(0,pos);
  const m=antes.match(/@([^\s@]{0,30})$/); if(!m) return;
  const ini=pos-m[0].length;
  const ins = id.startsWith('!') ? '@'+nome+' ' : '@'+nome+' ';
  ta.setRangeText(ins, ini, pos, 'end');
  if(!id.startsWith('!')) c.mencoes[nome]=id;
  fecharPop('#men'); ta.focus(); digitou(onde); fecharPop('#men');
}

// ---------- emojis ----------
let emoAlvo=null;   // {tipo:'inserir', onde} | {tipo:'reagir', alvo}
function abrirEmojis(el, alvo){
  emoAlvo=alvo;
  if(!Object.keys(ESC.emojis).length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
  const E=$('#emo');
  E.innerHTML=`<input id="emo-q" placeholder="Buscar emoji" autocomplete="off"><div class="grade" id="emo-g"></div><div class="nome" id="emo-n">&nbsp;</div>`;
  pintarEmojis('');
  E.classList.add('on'); posicionar(E, el);
  setTimeout(()=>$('#emo-q').focus(), 20);
}
function pintarEmojis(q){
  q=semAcento(q).replace(/:/g,'');
  const b=(n,html)=>`<button data-emoji="${esc(n)}" title=":${esc(n)}:">${html}</button>`;
  const proprios=Object.keys(ESC.emojis).filter(n=>typeof ESC.emojis[n]==='string' && /^https?:/.test(ESC.emojis[n]));
  let h='';
  if(q){
    const a=Object.keys(EMOJI).filter(n=>n.includes(q)).slice(0,80).map(n=>b(n,EMOJI[n]));
    const c=proprios.filter(n=>n.includes(q)).slice(0,80).map(n=>b(n,`<img src="${esc(ESC.emojis[n])}" alt="">`));
    h=a.concat(c).join('') || '<div class="gt">Nenhum emoji com esse nome</div>';
  } else {
    h='<div class="gt">Mais usados</div>'+EMOJI_FREQ.filter(n=>EMOJI[n]).map(n=>b(n,EMOJI[n])).join('');
    if(proprios.length) h+='<div class="gt">Do seu Slack</div>'+proprios.slice(0,96).map(n=>b(n,`<img src="${esc(ESC.emojis[n])}" alt="" loading="lazy">`)).join('');
    const vistos=new Set(EMOJI_FREQ), unicos=new Set();
    h+='<div class="gt">Todos</div>'+Object.keys(EMOJI).filter(n=>!vistos.has(n) && !unicos.has(EMOJI[n]) && unicos.add(EMOJI[n])).map(n=>b(n,EMOJI[n])).join('');
  }
  $('#emo-g').innerHTML=h;
}
function escolherEmoji(nome){
  const a=emoAlvo; fecharPop('#emo'); if(!a) return;
  if(a.tipo==='reagir') alternarReacao(a.alvo, nome);
  else inserir(a.onde, EMOJI[nome] ? EMOJI[nome] : ':'+nome+':');
}

// ---------- menus e popovers ----------
function posicionar(P, el){
  const r=el.getBoundingClientRect(), w=P.offsetWidth, h=P.offsetHeight;
  let x=Math.min(r.left, innerWidth-w-8), y=r.bottom+6;
  if(y+h>innerHeight-8) y=r.top-h-6;
  P.style.left=Math.max(8,x)+'px'; P.style.top=Math.max(8,y)+'px';
}
function posicionarAcima(P, el){
  P.classList.add('on');
  const r=el.getBoundingClientRect(), h=P.offsetHeight;
  P.style.left=Math.max(8,Math.min(r.left+8, innerWidth-P.offsetWidth-8))+'px';
  P.style.top=Math.max(8, r.top-h-6)+'px';
}
function fecharPop(sel){ const p=$(sel); if(p) p.classList.remove('on'); }
function abrirMenu(el, itens, titulo){
  const M=$('#menu');
  M._itens=itens; M.classList.remove('largo'); AGD.picker=null;
  // item: {t, ic, d (à direita), perigo, confirmar, desab, tt (dica), cls}; '-' = linha; {nota} = texto explicativo
  M.innerHTML=(titulo?`<div class="t">${esc(titulo)}</div>`:'')+itens.map((it,i)=> it==='-' ? '<div class="ln"></div>'
    : it.nota ? `<div class="mn">${esc(it.nota)}</div>`
    : `<button class="it${it.perigo?' perigo':''}${it.cls?' '+it.cls:''}" data-mi="${i}"${it.desab?' disabled':''}${it.tt?` title="${esc(it.tt)}"`:''}>${it.ic||''}<span>${esc(it.t)}</span>${it.d?`<span class="d">${esc(it.d)}</span>`:''}</button>`).join('');
  M.classList.add('on'); posicionar(M, el);
}
function escolherMenu(i, btn){
  const M=$('#menu'), it=(M._itens||[])[i]; if(!it || it.desab || it.nota) return;
  if(it.confirmar && !btn.dataset.armado){ btn.dataset.armado='1'; btn.querySelector('span').textContent=it.confirmar; return; }
  fecharPop('#menu'); it.fn && it.fn();
}

// ---------- foto em tela cheia ----------
function verImagem(fid){
  const f=ARQ[fid]; if(!f) return;
  UI.lb=fid;
  $('#lb').innerHTML=`<div class="lbtop"><div class="t">${esc(f.nome)}</div>
    <button class="btn sm" data-baixar="${esc(fid)}">${ICON.down} Baixar</button>
    <button class="btn sm ghost" data-arqslack="${esc(fid)}">${ICON.ext} Abrir no Slack</button>
    <button class="btn sm ghost" data-fecharlb="1">${ICON.x} Fechar</button></div>
    <div class="lbimg">${IMG[fid]?`<img src="${IMG[fid]}" alt="">`:'<span class="spin"></span>'}</div>`;
  $('#lb').classList.add('on');
}
function fecharLb(){ $('#lb').classList.remove('on'); UI.lb=null; }
