"use strict";
// ======================================================================
// chat: qualquer conversa do Slack, ao vivo (sem gastar Claude)
// ======================================================================
const ARQ = {};          // id do arquivo -> dados (para baixar / ver)
const ENVIOS = {};       // pedido -> {k, texto, arquivos, onde}  (mensagem "enviando…")
const MAX_ARQ = 50*1048576;
function chaveCH(ch, th){ return th ? ch+':'+th : ch; }
function chaveRasc(ch, th){ return th ? 't:'+ch+':'+th : 'c:'+ch; }
function chaveCaixa(c){ return c.rotina ? 'r:'+c.rotina : chaveRasc(c.ch,c.th); }   // a rotina tem o rascunho dela
function haQuanto(ts){ const r=rel(ts); return /\d ?(min|h)$/.test(r)?T`há ${r}`:r; }
function chatAberto(){ return UI.sel && UI.sel.startsWith('c:') ? UI.sel.slice(2) : null; }

function abrirChat(ch, opts={}){
  if(!ch) return;
  salvarCaixas();
  marcarVolta('c:'+ch, opts.thread||null);
  const mudou = UI.sel !== 'c:'+ch;
  UI.sel='c:'+ch; guardar();
  if(mudou){ UI.thread=null; UI.editando=null; if(CH[ch]) CH[ch].lidoAoAbrir=undefined; }
  // Mesmo com a conversa guardada, a leitura nova está a caminho: a ida a uma mensagem
  // mais nova que o guardado espera por ela antes de desistir.
  if(!CH[ch]) CH[ch]={mensagens:[], carregando:true};
  else Object.assign(CH[ch], {carregando:true, erro:null});
  CH[ch].irFim=true;
  // ir até uma mensagem (a origem ou a prova de uma tarefa): rola até ela e destaca
  UI.irMsg = opts.msg ? {ts:String(opts.msg), onde:opts.thread?'thread':'main'} : null;
  send({action:'abrir_chat', channel:ch});
  pedirAgendadas();
  if(opts.thread) abrirThread(ch, opts.thread, false);
  else {
    UI.rtab='claude'; UI.thread=null; UI.painelCompacto=false;
    if(opts.painel) mostrarPainel('claude');
  }
  avisarVivos();
  renderTop(); renderSide(); renderMain(true); renderRight();
  if(opts.foco!==false) setTimeout(()=>focarComposer(UI.thread?'thread':'main'), 80);
}
function abrirThread(ch, ts, pintar=true){
  salvarCaixas();
  UI.thread={channel:ch, ts}; mostrarPainel('thread');
  const k=chaveCH(ch,ts);
  if(!CH[k]) CH[k]={mensagens:[], carregando:true};
  else Object.assign(CH[k], {carregando:true, erro:null});
  CH[k].irFim=true;
  send({action:'abrir_chat', channel:ch, thread_ts:ts});
  avisarVivos();
  if(pintar){ renderTop(); renderSide(); renderRight(); setTimeout(()=>focarComposer('thread'), 80); }
}
function fecharThread(){
  salvarRascunho(UI.comp.thread);
  UI.thread=null; if(UI.rtab==='thread') UI.rtab='claude';
  UI.painelCompacto=false;
  avisarVivos(); renderTop(); renderSide(); renderRight();
}
function avisarVivos(){
  const ab=[]; const ch=chatAberto();
  // janela escondida ou minimizada: o Fio para de reler as conversas abertas a cada 6 s (volta ao aparecer)
  if(!document.hidden){
    if(ch) ab.push({channel:ch});
    if(UI.thread) ab.push({channel:UI.thread.channel, thread_ts:UI.thread.ts});
  }
  send({action:'chat_vivo', abertos:ab});
  return ab;
}
// de volta à tela: relê já o que está aberto, sem esperar a próxima volta da ponte
document.addEventListener('visibilitychange',()=>{ for(const a of avisarVivos()) send({action:'abrir_chat', ...a}); });
function focarComposer(onde){ const t=$('#resp-'+onde); if(t){ t.focus(); const n=t.value.length; t.setSelectionRange(n,n); } }

// ---------- montar o centro ----------
let chatMontado=null;
function renderChat(M, ch, forcar){
  const assinatura=assinaturaDaFila(ch), nova=chatMontado!==ch || !$('#msgs');
  if(nova){
    M.innerHTML=`<div class="head" id="chead"></div><div id="cav"></div><div id="msgs" role="region" aria-labelledby="nome-chat"></div>${barraNovas('main')}${composerHTML('main')}
      <div class="solta" id="solta-main">${ICON.upload}<div class="big">${T`Solte para anexar`}</div><div class="muted">${T`Os arquivos vão junto com a próxima mensagem`}</div></div>`;
    chatMontado=ch;
    prepararComposer('main', ch, null);
    $('#msgs').addEventListener('scroll', ()=>rolouChat(ch), {passive:true});
    pintarAviso(ch);
  }
  // O histórico precisa da altura final do cabeçalho, do aviso e do rascunho.
  pintarCabecalho(ch); pintarComposer('main');
  if(nova || forcar || M._pendencias!==assinatura) pintarMensagens('main',nova);
  M._pendencias=assinatura;
}
function atualizarTrecho(el,html){
  if(el && el._html!==html){ el.innerHTML=html; el._html=html; }
}
function rolouChat(ch){
  const P=$('#msgs'), c=CH[ch]; if(!P||!c) return;
  if(P.scrollTop<80 && c.mais && !c.antigas && c.mensagens.length) carregarAntigas(ch);
  if(chegouAoFim(P)){
    esconderNovas(P,'main');
    talvezMarcarLida(ch,c);
  }else cancelarLeitura();
}
function carregarAntigas(ch){
  const c=CH[ch]; if(!c||c.antigas) return;
  c.antigas=true; send({action:'chat_antigas', channel:ch, antes:c.mensagens[0].ts});
  const t=$('#mais-topo');
  if(t){
    t.innerHTML=`<span class="spin"></span>${T`Carregando mensagens anteriores…`}`;
    t._assinatura=null;
  }
}
function chegouAoFim(P){ return P.scrollHeight-P.scrollTop-P.clientHeight<8; }
// A quebra das linhas muda durante o arraste. Guarde o trecho que está no
// topo da leitura, ou acompanhe o fim se a conversa já estava lá.
function preservarLeitura(){
  if(!chatAberto()) return;
  const zoom=parseFloat(document.body.style.zoom)||1;
  const paineis=$$('#msgs,#tmsgs').filter(p=>p.clientWidth && getComputedStyle(p).visibility==='visible').map(p=>{
    const fim=chegouAoFim(p), r=p.getBoundingClientRect();
    const linha=!fim && document.elementFromPoint(r.left+20,r.top+2)?.closest('#msgs > *, #tmsgs > *');
    const recuo=linha && r.top-linha.getBoundingClientRect().top;
    const onde=p.id==='msgs'?'main':'thread';
    return {p,fim,linha,recuo,campo:$('#resp-'+onde),largura:p.clientWidth};
  });
  let quadro;
  return ()=>{
    if(quadro) return;
    quadro=requestAnimationFrame(()=>{
      quadro=null;
      for(const item of paineis){
        const {p,fim,linha,recuo,campo}=item;
        if(!p.isConnected || !p.clientWidth || item.largura===p.clientWidth) continue;
        item.largura=p.clientWidth;
        if(campo?.value) autoAltura(campo);
        if(fim) p.scrollTop=p.scrollHeight;
        else if(linha?.parentNode===p){
          const r=linha.getBoundingClientRect();
          p.scrollTop+=(r.top-p.getBoundingClientRect().top+Math.min(recuo,r.height-12))/zoom;
        }
      }
    });
  };
}
function barraNovas(onde){
  return `<div class="barra-novas" aria-live="polite"><button id="novas-${onde}" class="btn sm primary" data-act="ver-novas" data-onde="${onde}" hidden></button></div>`;
}
function esconderNovas(P,onde){
  if(!P._desdeNova) return;
  P._desdeNova=null;
  $('#novas-'+onde).hidden=true;
}
function rolouThread(){
  const P=$('#tmsgs');
  if(P && chegouAoFim(P)) esconderNovas(P,'thread');
}
function conferirNovas(P,onde,ms,seguirFim){
  const antiga=P._ultimaTs;
  P._ultimaTs=ms.at(-1)?.ts;
  if(seguirFim || chegouAoFim(P)){ esconderNovas(P,onde); return; }
  if(!antiga || Number(P._ultimaTs)<=Number(antiga)) return;
  const desde=P._desdeNova||antiga;
  const novas=ms.filter(m=>!m.eu && Number(m.ts)>Number(desde));
  if(!novas.length) return;
  P._desdeNova=desde;
  const b=$('#novas-'+onde);
  b.dataset.primeira=novas[0].ts;
  b.innerHTML=ICON.chev+(novas.length===1?T`1 nova mensagem`:T`${novas.length} novas mensagens`);
  b.hidden=false;
}
function irAteNovas(b){
  const onde=b.dataset.onde, P=$(onde==='main'?'#msgs':'#tmsgs');
  if(!P) return;
  const el=P._linhas?.get('msg:'+b.dataset.primeira);
  if(el) el.scrollIntoView({block:'start'});
  else P.scrollTop=P.scrollHeight;
  esconderNovas(P,onde);
}
let leituraPendente=null;
function cancelarLeitura(){
  if(!leituraPendente) return;
  clearTimeout(leituraPendente.timer);
  leituraPendente=null;
}
function janelaEmLeitura(onde){
  return !document.hidden && document.hasFocus() && (onde==='thread'||!$('#app').classList.contains('so-painel'))
    && !$('dialog[open],#bv.on,#lb.on,#pal.on');
}
function conversaVisivel(ch,P){
  return ch===chatAberto() && D?.slack_ok && P?.isConnected && P.clientHeight>0 && chegouAoFim(P)
    && janelaEmLeitura('main');
}
function talvezMarcarLida(ch,c){
  const ts=c?.mensagens.at(-1)?.ts, P=$('#msgs');
  if(!ts || !c.sobre || c.lidoAoAbrir===undefined || Number(ts)<=Number(c.sobre.lido||0) || !conversaVisivel(ch,P)) return cancelarLeitura();
  if(leituraPendente?.P===P && leituraPendente.ts===ts) return;
  cancelarLeitura();
  // A pessoa pode ter subido para ler o histórico durante a espera. Confira
  // de novo antes de mudar a leitura, inclusive se chegou outra mensagem.
  const timer=setTimeout(()=>{
    leituraPendente=null;
    if(!conversaVisivel(ch,P) || c.mensagens.at(-1)?.ts!==ts || Number(c.sobre.lido||0)>=Number(ts)) return;
    c.sobre.lido=ts;
    send({action:'marcar_lida',channel:ch,ts});
    // O indicador na lateral só muda quando a ponte confirma a leitura.
  },1500);
  leituraPendente={P,ts,timer};
}
function conferirLeitura(){
  const ch=chatAberto();
  if(ch) talvezMarcarLida(ch,CH[ch]);
  else cancelarLeitura();
}
window.addEventListener('blur',cancelarLeitura);
window.addEventListener('focus',conferirLeitura);
document.addEventListener('visibilitychange',conferirLeitura);
document.addEventListener('close',conferirLeitura,true);

function pintarCabecalho(ch){
  const el=$('#chead'); if(!el) return;
  const r=conversa(ch) || {label:nomeConversa(ch), tipo:tipoDe(nomeConversa(ch))};
  const c=CH[ch]||{}, so=c.sobre||{};
  const fav=(D.favoritos||[]).includes(ch);
  const seg=(D.seguidas||{})[ch], segTh=seg?[]:threadsSeguidas(ch);
  const av = r.tipo==='dm' ? avatar(r.avatar||(so.pessoa&&so.pessoa.avatar), r.label, 'lg') : avatar(null, r.label, 'lg', r.tipo);
  const tema=(so.tema||so.descricao||'').replace(/\n+/g,' ');
  const tipo=so.dm || r.tipo==='dm'?T`Mensagem direta`:r.tipo==='grupo'?T`Conversa em grupo`:r.tipo==='privado'?T`Canal privado`:T`Canal`;
  const sub=[so.membros&&!so.dm?so.membros+(so.membros===1?T` pessoa`:T` pessoas`):'',tema?fmtSlack(tema,true):''].filter(Boolean).join(' · ');
  const titulo=String(r.label||ch).replace(/^[#@]/,'');
  const html=`${av}<div class="tx"><h1 id="nome-chat" title="${esc(r.label)}">${esc(titulo)}</h1>
    <div class="sub" title="${esc(textoPlano(tema)||tipo)}">${sub||tipo}</div></div>
    <div class="acts">
      ${seg?`<button class="btn ghost sm seguido" data-rtab="claude" title="${T`Ver o resumo e as tarefas que o Claude acompanha`}">${ICON.check} ${T`Acompanhando`}</button>`
        : segTh.length===1 ? `<button class="btn ghost sm seguido" data-thread="${esc(segTh[0].thread_ts)}" title="${T`Abrir a thread que o Claude acompanha`}">${ICON.thread} ${T`1 thread`}</button>`
        : segTh.length ? `<button class="btn ghost sm seguido" data-x="threads-seg" data-ch="${esc(ch)}" title="${T`Escolher uma thread que o Claude acompanha`}">${ICON.thread} ${T`${segTh.length} threads`}</button>`
        :`<button class="btn sm" data-seguir="${esc(ch)}" aria-label="${T`Acompanhar com o Claude`}" title="${T`O Claude lê as novidades, resume e separa suas tarefas`}">${ICON.plus}<span>${T`Acompanhar`}<span class="opc"> ${T`com o Claude`}</span></span></button>`}
      <button class="btn ghost sm" data-fav="${esc(ch)}" aria-pressed="${fav}" aria-label="${T`Favorita`}" title="${fav?T`Tirar dos favoritos`:T`Fixar nos favoritos do Fio`}">${fav?ICON.starOn:ICON.star}</button>
      <button class="btn ghost sm" data-noslack="${esc(ch)}" title="${T`Abrir esta conversa no Slack`}" aria-label="${T`Abrir no Slack`}">${ICON.ext}<span>Slack</span></button>
    </div>`;
  atualizarTrecho(el,html);
  indicarDestino('main',ch);
  if(UI.thread) indicarDestino('thread',ch);
}
// threads desta conversa que o Claude acompanha (a mais recente primeiro)
function threadsSeguidas(ch){
  return seguidas().filter(c=>c.thread_ts && (c.channel||c.k.split(':')[0])===ch).sort((a,b)=>ultimaAtividade(b)-ultimaAtividade(a));
}
function tituloThread(c){ return (c.analise&&c.analise.titulo)||c.titulo||'thread'; }
function pintarAviso(ch){
  indicarThread();
  UI.avisoItem=null;
  const el=$('#cav'); if(!el) return;
  if(!D.slack_ok){
    atualizarTrecho(el,`<div class="aviso"><span class="dot err"></span><div class="tx"><div class="a">${T`Slack desconectado`}</div><div class="b">${T`O envio e as atualizações estão pausados.`}</div></div><div class="acts"><button class="btn sm" data-sel="ajustes">${T`Como conectar`}</button></div></div>`);
    return;
  }
  const i=pendenciaDoChat(ch,painelVisivel() && UI.rtab==='thread'?UI.thread?.ts:null);
  if(!i){ atualizarTrecho(el,''); return; }
  UI.avisoItem=i;
  const cl=calor(i.desde,i.n), cb=cobrou(i);
  const naThread = i.alvo.thread && !(painelVisivel() && UI.rtab==='thread' && UI.thread?.ts===i.alvo.thread);
  const qe=quemEspera(i), origem=dadosOrigem(i,i.c);
  const link=origem?.ts?attrAlvo({...i.alvo,thread:i.alvo.thread||origem.thread_ts,msg:origem.ts}):'';
  const previa=(i.alvo.thread?T`Na thread · `:'')+(textoPlano(i.texto)||T`Mensagem sem texto`);
  atualizarTrecho(el,`<div class="aviso pedido-chat"><div class="tx"><div class="a">${qe.plural?T`${esc(qe.nome)} esperam sua resposta`:T`${esc(qe.nome)} espera sua resposta`} <span class="${cl||'warn'}">${espera(i.desde)}</span>${cb?` · <span class="${cl}">${cb}</span>`:''}</div>
    ${link?`<button class="b" ${link} title="${T`Ir à mensagem · ${esc(previa)}`}">${esc(curto(previa,160))}</button>`:`<div class="b" title="${esc(previa)}">${esc(curto(previa,160))}</div>`}</div>
    <div class="acts">${naThread?`<button class="btn sm" data-thread="${esc(i.alvo.thread)}">${ICON.thread} ${T`Abrir thread`}</button>`:''}
      <button class="btn sm ghost" data-av="escrever" title="${T`Pedir ao Claude uma sugestão de resposta`}">${ICON.spark} ${T`Rascunhar`}</button>
      <button class="btn sm ghost" data-av="resolvido" title="${T`Já respondi ou não precisa de resposta`}">${ICON.check} ${T`Já resolvi`}</button>
      <button class="btn sm ghost" data-av="adiar">${ICON.clock} ${T`Adiar`}</button></div></div>`);
}

// Ao mudar de thread a mensagem original continua no lugar, inclusive durante a leitura.
function indicarThread(){
  const p=$('#msgs');
  if(!p) return;
  const raiz=UI.rtab==='thread' && UI.thread && painelVisivel()?p._linhas?.get('msg:'+UI.thread.ts):null;
  if(p._raiz===raiz) return;
  for(const linha of [p._raiz,raiz]) if(linha){
    linha.classList.toggle('em-thread',linha===raiz);
    linha.querySelector('.resumo-thread')?.setAttribute('aria-expanded',String(linha===raiz));
  }
  p._raiz=raiz;
}

// ---------- mensagens ----------
function pintarMensagens(onde, irFim){
  const isMain = onde==='main';
  const ch = isMain ? chatAberto() : (UI.thread&&UI.thread.channel);
  if(!ch) return;
  const th = isMain ? null : UI.thread.ts;
  const k=chaveCH(ch,th), c=CH[k]||{mensagens:[],carregando:true};
  const P = isMain ? $('#msgs') : $('#tmsgs'); if(!P) return;
  const alturaAntes=P.scrollHeight, topoAntes=P.scrollTop;
  const noFimAntes=alturaAntes-topoAntes-P.clientHeight<8;
  const noFim=noFimAntes && (!P._ultimaTs || janelaEmLeitura(onde));
  // Identidade por mensagem. Reaproveitar os nós preserva a seleção, imagens e
  // edição mesmo se a ponte reenviar as últimas 30 mensagens de uma vez.
  const anteriores=P._linhas||new Map(), linhas=new Map();
  const modelo=document.createElement('template');
  function linha(chave, assinatura, montar){
    let el=anteriores.get(chave);
    if(!el || el._assinatura!==assinatura){
      modelo.innerHTML=montar?montar():assinatura;
      el=modelo.content.firstElementChild;
      el._assinatura=assinatura;
    }
    linhas.set(chave,el);
  }
  let h='';
  if(c.erro && !c.mensagens.length){
    h=`<div class="center-msg"><div class="big">${T`Não consegui abrir esta conversa`}</div><div>${c.erro==='slack'?T`O Slack não está conectado ao Fio.`:esc(erroSlack(c.erro))}</div>
      <div style="margin-top:12px"><button class="btn" data-recarregar="${esc(k)}">${ICON.refresh} ${T`Tentar de novo`}</button></div></div>`;
  } else if(c.carregando && !c.mensagens.length){
    h=`<div class="carregando" style="padding-top:40px"><span class="spin"></span>${T`Carregando a conversa…`}</div>`;
  } else {
    if(isMain) h+= c.mais ? `<div class="carregando" id="mais-topo">${c.antigas?`<span class="spin"></span>${T`Carregando mensagens anteriores…`}`:`<button class="btn sm ghost" data-antigas="${esc(ch)}">${T`Ver mensagens anteriores`}</button>`}</div>` : topoChat(ch, c);
  }
  if(h) linha('topo',h);
  if(c.mensagens.length) linhasMensagens(c.mensagens, {ch, th, onde, lido:isMain?c.lidoAoAbrir:null},linha);
  for(const [pid,e] of Object.entries(ENVIOS)) if(e.k===k) linha('envio:'+pid,envioHTML(e));
  for(const [id,el] of anteriores) if(linhas.get(id)!==el) el.remove();
  let proxima=P.firstElementChild;
  for(const el of linhas.values()){
    if(el===proxima) proxima=el.nextElementSibling;
    else P.insertBefore(el,proxima);
  }
  if(!P._linhas) observarAltura(P);
  P._linhas=linhas;
  if(isMain) indicarThread();
  if(c.prepend){ P.scrollTop = P.scrollHeight - alturaAntes + topoAntes; c.prepend=false; }
  else if(irFim||noFim||c.irFim){ P.scrollTop=P.scrollHeight; if(c.mensagens.length) c.irFim=false; }
  // Voltar à conversa leva à primeira não lida uma única vez. Um link
  // explícito para a origem de uma tarefa tem precedência sobre o divisor.
  if(isMain && !P._posicionado && (UI.irMsg || c.lidoAoAbrir!==undefined && c.mensagens.length)){
    P._posicionado=true;
    if(!UI.irMsg && (!P._ultimaTs || noFimAntes)) linhas.get('novas')?.scrollIntoView({block:'start'});
  }
  irParaMensagem(P, onde, c, ch);
  conferirNovas(P,onde,c.mensagens,irFim||noFim);
  pedirImagens(P);
  if(isMain) talvezMarcarLida(ch, c);
}
// Um rascunho ou anexo pode reduzir a área de leitura. Só acompanhe a última
// mensagem se a pessoa já estava no fim antes da mudança de altura.
function observarAltura(P){
  let altura=P.clientHeight;
  new ResizeObserver((_,observador)=>{
    if(!P.isConnected) return observador.disconnect();
    const h=P.clientHeight;
    if(h && h<altura && P.scrollHeight-P.scrollTop-altura<8) P.scrollTop=P.scrollHeight;
    altura=h;
  }).observe(P);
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
    if(ir.voltas) toast(T`A mensagem é antiga demais para o Fio carregar aqui`, [{t:T`Abrir no Slack`, fn:()=>send({action:'abrir_conversa', channel:ch, ts:ir.ts})}]);
  }
}
function topoChat(ch, c){
  const r=conversa(ch)||{label:nomeConversa(ch), tipo:tipoDe(nomeConversa(ch))}, so=c.sobre||{};
  const data=so.criado && !so.dm && r.tipo!=='dm'?' · '+diaMesAno(new Date(so.criado*1000)):'';
  const detalhe=so.tema && so.descricao && so.descricao!==so.tema?`<p>${fmtSlack(so.descricao)}</p>`:'';
  if(c.mensagens.length && !data && !detalhe) return '';
  return `<div class="topo-chat">${T`Início da conversa${data}${detalhe}`}</div>`;
}
// Caminho de volta para a fila. Só associa pelo canal e timestamp de origem.
function pendenciasDaMensagem(ch){
  return filaAgora().filter(i=>i.alvo.channel===ch && i.alvo.msg && i.tipo!=='precisa' && !i.ck);
}
function assinaturaDaFila(ch){
  return JSON.stringify(pendenciasDaMensagem(ch).map(i=>[i.key,i.alvo.msg,i.rotulo,i.texto]));
}
function linhasMensagens(ms, ctx, linha){
  const porMensagem=new Map();
  for(const i of pendenciasDaMensagem(ctx.ch)){
    const ts=String(i.alvo.msg);
    const html=`<button class="ref-fila" data-ir-item="${esc(i.key)}" title="${T`Ver em Pendências · ${esc(i.texto)}`}">${forma(i.tipo)}<span>${esc(curto(i.texto,160))}</span><time class="${i.pi.cls}">${esc(i.rotulo)}</time></button>`;
    porMensagem.set(ts,(porMensagem.get(ts)||'')+html);
  }
  ctx.porMensagem=porMensagem;
  let dia='', ant=null, sep=false;
  const lido=Number(ctx.lido||0);
  const time=liderOn()?new Set(equipe().map(p=>p.id)):null;
  for(const m of ms){
    const dr=ctx.th?'':new Date(m.ts*1000).toDateString();
    if(dr!==dia){ linha('dia:'+dr,`<div class="day">${diaRotulo(m.ts)}</div>`); dia=dr; ant=null; }
    if(lido && !sep && Number(m.ts)>lido && !m.eu){ linha('novas',`<div class="newsep">${T`Novas mensagens`}<button class="btn sm ghost" data-act="fim-chat">${T`Ir ao fim`}</button></div>`); sep=true; ant=null; }
    const cont = ant && !ant.sistema && !m.sistema && ant.user===m.user && ant.userName===m.userName && Number(m.ts)-Number(ant.ts)<300 && !ant.respostas;
    const editando=UI.editando?.onde===ctx.onde && UI.editando.ts===m.ts;
    const assinatura=editando?'editar':JSON.stringify([m,!!cont,meId(),D.me?.nomeCompleto,time?.has(m.user),
      ESC.versao, porMensagem.get(String(m.ts)),marcaCobrar(ctx.ch,m),m.ultimaResposta && haQuanto(m.ultimaResposta)]);
    linha('msg:'+m.ts,assinatura,()=>msgHTML(m,ctx,cont));
    // thread longa: só as últimas 200 respostas vêm, o número é o do Slack
    if(ctx.th && m.ts===ctx.th){ const nr=Math.max(ms.length-1, m.respostas||0);
      linha('respostas',`<div class="day">${nr>1?T`${nr} respostas`:nr?T`1 resposta`:T`Ainda sem respostas`}</div>`); }
    ant=ctx.th && m.ts===ctx.th?null:m;
  }
}
function msgHTML(m, ctx, cont){
  const onde=ctx.onde;
  if(m.sistema) return `<div class="msg sis" data-ts="${esc(m.ts)}" data-onde="${onde}">${esc(m.userName||'')} ${esc(sistemaTxt(m.sistema))} · ${hhmm(m.ts)}${m.respostas&&!ctx.th?` · <a class="lk" tabindex="0" role="link" data-thread="${esc(m.ts)}">${T`${m.respostas} respostas`}</a>`:''}</div>`;
  const ed = UI.editando && UI.editando.ts===m.ts && UI.editando.onde===onde;
  let corpo;
  if(ed) corpo=`<div class="editbox"><div class="cbox"><textarea id="edit-${onde}" class="edt" data-onde="${onde}" aria-label="${T`Editar mensagem`}">${esc(UI.editando.texto)}</textarea></div>
      <div class="row"><button class="btn sm primary" data-edsalvar="${onde}">${T`Salvar`}</button><button class="btn sm ghost" data-edcancelar="1">${T`Cancelar`}</button></div></div>`;
  else corpo=(m.text?`<div class="body${soEmoji(m.text)?' so-emoji':''}">${fmtSlack(m.text)}${m.editada?`<span class="editada">${T`(editada)`}</span>`:''}</div>`:'')
    +anexosHTML(m)+arquivosHTML(m)+reacoesHTML(m)+respostasHTML(m, ctx)+marcaCobrar(ctx.ch, m)+(ctx.porMensagem?.get(String(m.ts))||'');
  const who = cont ? `<span class="htm">${hhmm(m.ts)}</span>` : '';
  // No modo líder, a pessoa pode ser arrastada para a lateral.
  const arr = m.bot ? '' : attrPessoa(m.user, m.userName, m.avatar);
  const cab = cont ? '' : `<div class="who"><b ${arr}>${esc(m.userName||'?')}</b>${m.bot?`<span class="app">${T`APP`}</span>`:''}<span class="tm" title="${new Date(m.ts*1000).toLocaleString(LOCALE,{hourCycle:'h23'})}">${hhmm(m.ts)}</span>${m.broadcast?`<span class="th">${T`também mandada no canal`}</span>`:''}</div>`;
  const barra = ed ? '' : `<div class="acoes-msg"><div class="mbar" role="group" aria-label="${T`Ações da mensagem`}">
    <button data-mact="tarefa" title="${T`Criar ou ver tarefa no Fio`}" aria-label="${T`Criar ou ver tarefa no Fio`}">${ICON.tasks}<span>${T`Tarefa`}</span></button>
    ${ctx.th?'':`<button data-mact="thread" title="${T`Responder na thread`}">${ICON.thread}</button>`}
    <button data-mact="reagir" title="${T`Reagir`}">${ICON.smilePlus}</button>
    <button data-mact="copiar" title="${T`Copiar o texto`}">${ICON.copy}</button>
    <button data-mact="mais" title="${T`Mais opções`}">${ICON.dots}</button></div></div>`;
  const fl = UI.flash && UI.flash.ts===m.ts && Date.now()<UI.flash.ate ? ' flash' : '';
  return `<div class="msg${cont?' cont':''}${fl}" data-ts="${esc(m.ts)}" data-onde="${onde}" tabindex="0" role="group" aria-label="${T`Mensagem de ${esc(m.userName||T`alguém`)}`}">${who}${avatar(m.avatar,m.userName,'',null,cont?'':arr)}<div class="tx">${cab}${corpo}</div>${barra}</div>`;
}
function envioHTML(e){
  const me=D.me||{};
  return `<div class="msg pend">${avatar(me.avatar,me.nomeCompleto||T`você`)}<div class="tx"><div class="who"><b>${esc(me.nomeCompleto||T`Você`)}</b><span class="tm"><span class="spin" style="width:10px;height:10px"></span> ${T`enviando…`}</span></div>
    ${e.texto?`<div class="body">${esc(e.texto)}</div>`:''}${e.arquivos.length?`<div class="muted envio-arq">${ICON.clip} ${esc(e.arquivos.join(', '))}</div>`:''}</div></div>`;
}
// Link de anexo vem de apps do espaço: só endereços da web, e-mail e o próprio Slack abrem.
function linkAnexo(u){ return /^(https?:|mailto:|slack:)/i.test(String(u||'')); }
function anexosHTML(m){
  return (m.anexos||[]).slice(0,3).map(a=>`<div class="anexo">${a.imagem?`<img src="${esc(a.imagem)}" alt="" data-falha-tirar>`:''}<div class="tx">
    ${a.servico?`<div class="s">${esc(a.servico)}</div>`:''}${a.titulo?`<div class="t">${linkAnexo(a.link)?`<a tabindex="0" role="link" data-url="${esc(a.link)}" style="color:var(--fg)">${esc(a.titulo)}</a>`:esc(a.titulo)}</div>`:''}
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
    return `<button class="img" data-ver="${esc(f.id)}" data-fid="${esc(f.id)}" data-thumb="${esc(f.thumb)}" style="width:${Math.max(60,Math.round(w*k))}px;height:${Math.max(48,Math.round(hh*k))}px" title="${esc(f.nome)}" aria-label="${T`Ampliar ${esc(f.nome)}`}">${IMG[f.id]?`<img src="${IMG[f.id]}" alt="">`:`<span class="ph">${ICON.img}</span>`}</button>`;
  }).join('')+'</div>';
  if(outros.length) h+='<div class="arqs">'+outros.map(f=> f.oculto
    ? `<div class="arq"><div class="ext">—</div><div class="tx"><div class="t muted">${T`Arquivo indisponível`}</div><div class="s">${T`apagado ou fora do limite do plano`}</div></div></div>`
    : `<div class="arq"><div class="ext ${extClasse(f)}">${esc(extDe(f.arquivo||f.nome, f.tipo))}</div><div class="tx"><div class="t" title="${esc(f.nome)}">${esc(f.nome)}</div><div class="s">${esc([tamanho(f.tamanho), f.tipo?String(f.tipo).toUpperCase():''].filter(Boolean).join(' · '))}</div></div>
       <button class="ia" data-baixar="${esc(f.id)}" title="${T`Baixar para a pasta Downloads`}">${ICON.down}</button><button class="ia" data-arqslack="${esc(f.id)}" title="${T`Abrir no Slack`}">${ICON.ext}</button></div>`).join('')+'</div>';
  return h;
}
function reacoesHTML(m){
  const rs=m.reacoes||[]; if(!rs.length) return '';
  return `<div class="reacoes">${rs.map(r=>{
    const quem=(r.quem||[]).join(', ');
    return `<button class="rc${r.eu?' eu':''}" data-reacao="${esc(r.nome)}" aria-pressed="${!!r.eu}" title="${esc(quem?quem+' · :'+r.nome+':':':'+r.nome+':')}">${emojiHTML(r.nome)||`<span>:${esc(r.nome)}:</span>`}<span>${r.n}</span></button>`;
  }).join('')}<button class="rc add" data-mact="reagir" title="${T`Adicionar reação`}">${ICON.smilePlus}</button></div>`;
}
// "mudou o tema para “…”": a frase vem pronta do agente (fio/pagejs/agent.js)
function sistemaTxt(s){
  const [,frase,valor]=s.match(/^(.*?)(?: para “([^]*)”)?$/);
  return valor===undefined?T(frase):T`${T(frase)} para “${valor}”`;
}
function respostasHTML(m, ctx){
  if(ctx.th || !m.respostas) return '';
  const pessoas=(m.quemRespondeu||[]).slice(0,3);
  return `<button class="resumo-thread" data-thread="${esc(m.ts)}" aria-expanded="false" title="${T`Ver respostas na thread`}">
    ${pessoas.length?`<span class="avs">${pessoas.map(p=>avatar(p.avatar,p.nome,'xs')).join('')}</span>`:ICON.thread}
    <b>${m.respostas>1?T`${m.respostas} respostas`:T`1 resposta`}</b>${m.ultimaResposta?`<span class="q">${T`última ${haQuanto(m.ultimaResposta)}`}</span>`:''}</button>`;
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
function alternarReacao(alvo, nome, confirmar){
  if(!confirmar) return;
  const {m, ch, th, onde}=alvo;
  // o nome exato (com o tom de pele): 👍🏽 e 👍 são reações diferentes no Slack
  const r=(m.reacoes||(m.reacoes=[])).find(x=>x.nome===nome);
  const tirar = !!(r && r.eu);
  if(r){ r.eu=!tirar; r.n+=tirar?-1:1; if(r.n<=0) m.reacoes=m.reacoes.filter(x=>x!==r); }
  else m.reacoes.push({nome, n:1, eu:true, quem:[(D.me&&D.me.nomeCompleto)||T`você`]});
  repintarOnde(onde);
  confirmar({channel:ch, ts:m.ts, nome:r?r.nome:emojiNome(nome), tirar, thread_ts:th});
}
// a caixa mostra o texto decodificado; seqs guarda as sequências <…> que a mensagem já tinha
// (como aparecem e como eram), para o salvar devolver só essas como sequências
function textoEditavel(t){
  const mapa={};
  const cru=String(t||'').replace(/<@([UW][A-Z0-9]+)\|([^>]*)>/g,(_,id,n)=>{ mapa[n]=id; return '@'+n; });
  const seqs=(cru.match(/<[^<>]+>/g)||[]).map(x=>({mostrado:decodeEnt(x), original:x}));
  return {texto:decodeEnt(cru), mapa, seqs};
}
function comecarEdicao(alvo){
  const {texto, mapa, seqs}=textoEditavel(alvo.m.text);
  UI.editando={onde:alvo.onde, ts:alvo.m.ts, ch:alvo.ch, th:alvo.th, texto, mapa, seqs};
  repintarOnde(alvo.onde);
  setTimeout(()=>{ const t=$('#edit-'+alvo.onde); if(t){ t.focus(); t.setSelectionRange(t.value.length,t.value.length); autoAltura(t); } },30);
}
function salvarEdicao(evento){
  const e=UI.editando; if(!e) return;
  const t=$('#edit-'+e.onde), botao=t?.closest('.editbox')?.querySelector('button[data-edsalvar]');
  const confirmar=escritaSlack.peloBotao(evento,botao,'editar_msg');
  if(!confirmar || botao.closest('.msg')?.dataset.ts!==e.ts) return;
  const novo=emListas(t.value.trim());
  if(!novo){ toast(T`A mensagem não pode ficar vazia (use Apagar)`); return; }
  const texto=paraSlack(novo, e.mapa, e.seqs);
  const c=CH[chaveCH(e.ch,e.th)], m=c&&c.mensagens.find(x=>x.ts===e.ts);
  if(m){ m.text=texto.replace(/<@([UW][A-Z0-9]+)>/g,(x,id)=>{ const n=Object.keys(e.mapa).find(k=>e.mapa[k]===id); return n?`<@${id}|${n}>`:x; }); m.editada=true; }
  UI.editando=null; repintarOnde(e.onde);
  confirmar({channel:e.ch, ts:e.ts, texto, thread_ts:e.th});
}
function cancelarEdicao(){ const e=UI.editando; UI.editando=null; if(e) repintarOnde(e.onde); }
function menuMensagem(alvo, el){
  const {m, ch, th, onde}=alvo;
  const itens=[
    {t:tarefaDaMensagem(ch,m.ts)?T`Ver tarefa no Fio`:T`Criar tarefa no Fio`, ic:ICON.tasks, fn:()=>tarefaDoChat(alvo)},
    {t:T`Copiar o texto`, ic:ICON.copy, fn:()=>{ send({action:'copiar', texto:textoCopiar(m.text)}); toast(T`Texto copiado`); }},
    {t:T`Abrir no Slack`, ic:ICON.ext, fn:()=>send({action:'abrir_conversa', channel:ch, ts:m.ts, thread_ts:th||m.thread_ts||null})},
  ];
  if(!th) itens.push({t:T`Responder na thread`, ic:ICON.thread, fn:()=>abrirThread(ch, m.ts)});
  if(!seguidaDoChat(ch, th||m.ts) && (th || m.respostas)) itens.push({t:T`Acompanhar esta thread com o Claude`, ic:ICON.spark, fn:()=>{ send({action:'seguir', channel:ch, ts:m.ts, thread_ts:th||m.ts}); toast(T`O Claude vai ler esta thread`); }});
  if(m.eu){
    itens.push('-');
    const cb=cobrancaDe(ch, m.ts);
    if(cb) itens.push({t:cb.avisado||Number(cb.ate)<=agora()?T`Tirar o lembrete`:T`Cancelar o lembrete`, d:cb.avisado?'':hhmm(Number(cb.ate)), ic:ICON.clock, fn:()=>descobrar(ch+':'+m.ts)});
    else itens.push({t:T`Lembrar se ninguém responder`, ic:ICON.clock, fn:()=>menuCobrar(alvo)});
    itens.push({t:T`Criar rotina com esta mensagem`, ic:ICON.repetir, fn:()=>rotinaDaMensagem(alvo)});
    itens.push({t:T`Editar mensagem`, ic:ICON.pen, fn:()=>comecarEdicao(alvo)});
    itens.push({t:T`Apagar mensagem`, ic:ICON.trash, perigo:true, confirmar:T`Clique de novo para apagar`, slack:'apagar_msg', fn:confirmar=>{
      if(!confirmar) return;
      const c=CH[chaveCH(ch,th)]; if(c) c.mensagens=c.mensagens.filter(x=>x.ts!==m.ts); repintarOnde(onde);
      confirmar({channel:ch, ts:m.ts, thread_ts:th}); toast(T`Mensagem apagada`); }});
  }
  abrirMenu(el, itens);
}

// ======================================================================
// caixa de escrever (a do centro e a da thread)
// ======================================================================
const FORMATOS=[
  ['b',T`Negrito`,'<b>B</b>'],['i',T`Itálico`,'<i>I</i>'],['s',T`Riscado`,'<s>S</s>'],
  ['code',T`Código`,ICON.code],['lista',T`Lista`,ICON.list],['cit',T`Citação`,ICON.quote]
];
const ROT_TARDE=`${ICON.clock}<span>${T`Mais tarde`}</span>`;
function composerHTML(onde){
  return `<div class="composer" id="comp-${onde}">
    <div class="agds" id="agd-${onde}"></div>
    <div class="cbox" id="cbox-${onde}">
      <div class="anexos" id="anx-${onde}" style="display:none"></div>
      <textarea id="resp-${onde}" class="resp" data-onde="${onde}" aria-describedby="nota-${onde}" rows="1" spellcheck="true"></textarea>
      <div class="cfer">
        <div class="recursos-chat">
          <button class="fb" data-fer="anexar" data-onde="${onde}" title="${T`Anexar arquivos ou arrastar para cá`}">${ICON.clip}</button>
          <button class="fb" data-fer="emoji" data-onde="${onde}" title="${T`Emoji`}">${ICON.smile}</button>
          <button class="fb" data-fer="mencao" data-onde="${onde}" title="${T`Mencionar alguém`}">${ICON.at}</button>
          <button class="fb abrir-formatos" id="fmt-${onde}" title="${T`Formatar texto`}" aria-label="${T`Formatar texto`}">${T`Aa`}</button>
          <span class="formatos">${FORMATOS.map(([f,t,ic])=>`<button class="fb" data-fer="${f}" data-onde="${onde}" title="${t}" aria-label="${t}">${ic}</button>`).join('')}</span>
          <button class="fb" data-x="prontas" data-onde="${onde}" title="${T`Respostas prontas`}">${ICON.pronta}<span>${T`Prontas`}</span></button>
        </div>
        <span id="cl-${onde}"></span>
        <div class="envio-chat">
          <button class="fb tarde" data-x="mais-tarde" data-onde="${onde}" title="${T`Escolher quando enviar pelo Slack`}" aria-label="${T`Enviar mais tarde`}">${ROT_TARDE}</button>
          <button class="btn primary sm enviar" id="env-${onde}" data-enviar="${onde}">${ICON.send} ${T`Enviar`}</button>
        </div>
      </div>
    </div>
    <div class="cnota"><label for="resp-${onde}" id="destino-${onde}"></label><span id="nota-${onde}" role="status"></span></div>
    <input type="file" multiple hidden id="file-${onde}" data-onde="${onde}">
  </div>`;
}
const COMP = {};   // estado de cada caixa por conversa: os anexos ficam se você trocar de conversa e voltar
function composerPara(ch,th){
  const k=chaveRasc(ch,th);
  return COMP[k]??={ch,th,arquivos:[],mencoes:{},armado:false,enviando:false};
}
function prepararComposer(onde, ch, th, c=composerPara(ch,th)){
  UI.comp[onde]=c;
  const ta=$('#resp-'+onde); if(!ta) return;
  const rs=rascunhoDe(c);
  ta.value=rs?.texto||''; c.servidor=ta.value;
  c.armado=false;
  c.mencoes={...rs?.mencoes};
  indicarDestino(onde,ch);
  ta.placeholder=th?T`Responder na thread…`:T`Escreva uma mensagem…`;
  const fmt=$('#fmt-'+onde);
  fmt.onclick=()=>{
    abrirMenu(fmt,FORMATOS.map(([f,t,ic])=>({t,ic:`<span class="simbolo-formato" aria-hidden="true">${ic}</span>`,
      fn:()=>{ if(ta.isConnected) formatar(onde,f); }
    })),T`Formatar texto`);
  };
  autoAltura(ta); pintarAnexos(onde);
}
function indicarDestino(onde,ch){
  const rotulo=$('#destino-'+onde), destino=(onde==='thread'?T`Thread em `:T`Para `)+nomeConversa(ch);
  if(rotulo && rotulo.title!==destino) rotulo.textContent=rotulo.title=destino;
}
function pintarComposer(onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  const k=chaveCaixa(c),rs=rascunhoDe(c),serv=rs?.texto||'';
  if(!c.edicao && c.servidor!==serv){
    if(!ta.value || ta.value===(c.servidor||'')){
      ta.value=serv;
      c.mencoes={...rs?.mencoes};
      c.armado=false;
      autoAltura(ta);
    }
    c.servidor=serv;
  }
  c.doClaude = !!(rs && rs.do_claude && serv && ta.value===serv);
  if(c.armado && c.armado!==revisaoEnvio(c,ta)) c.armado=false;
  const oc=(D.ocupado||{})[k];
  const cl=$('#cl-'+onde);
  const sugestao=oc==='escrevendo'?`<span class="fb claude"><span class="spin"></span><span>${T`Escrevendo…`}</span></span>`
    : c.rotina && !ta.value.trim() ? ''   // o botão grande da rotina já escreve
    : ta.value.trim() ? `<button class="fb claude" data-claude="ajustar" data-onde="${onde}" aria-label="${T`Ajustar com o Claude`}" title="${T`Pedir ao Claude para mudar o texto`}">${ICON.spark}<span>${T`Ajustar`}</span></button>`
    : `<button class="fb claude" data-claude="escrever" data-onde="${onde}" aria-label="${T`Rascunhar com o Claude`}" title="${T`O Claude escreve uma sugestão${D.estilo&&D.estilo.guia?T` no seu jeito`:''}`}">${ICON.spark}<span>${T`Rascunhar`}</span></button>`;
  atualizarTrecho(cl,sugestao);
  const b=$('#env-'+onde);
  if(b){
    b.disabled = c.enviando || !!c.agendando || (!ta.value.trim() && !c.arquivos.length) || !D.slack_ok;
    b.className = 'btn sm enviar '+(c.armado?'confirm':'primary');
    atualizarTrecho(b,c.enviando ? `<span class="spin"></span> ${T`Enviando`}`
      : c.armado ? `${ICON.check}<span>${T`Revisei, enviar`}</span><span class="breve">${T`Confirmar`}</span>`
      : ICON.send+(c.th?T` Responder`:T` Enviar`));
  }
  const tb=$('#comp-'+onde+' [data-x="mais-tarde"]');
  if(tb){ tb.disabled=!!c.agendando || c.enviando; atualizarTrecho(tb,c.agendando?`<span class="spin"></span><span>${T`Agendando`}</span>`:ROT_TARDE); }
  pintarAgendadas(onde);
  const nota=$('#nota-'+onde);
  const status=infoRascunho(c);
  const aviso = !D.slack_ok ? `<span class="err">${T`Slack desconectado`}</span>${status?' · '+status:''}`
    : c.agendando ? `<span class="st"><span class="spin"></span>${T`Agendando para ${esc(quandoFuturo(c.agendando.quando))}…`}</span>`
    : oc==='escrevendo' ? `<span class="st"><span class="spin"></span>${T`O Claude está escrevendo a resposta…`}</span>`
    : c.armado ? `<span class="warn">${T`Revise o texto da IA e confirme o envio.`}</span>`
    : c.doClaude ? `<span>${T`Sugestão da IA. Revise antes de enviar.`}</span>`
    : status;
  atualizarTrecho(nota,aviso);
}
function autoAltura(t){ if(!t) return; t.style.height='auto'; t.style.height=Math.min(240,Math.max(44,t.scrollHeight+2))+'px'; }
function digitou(onde){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  autoAltura(ta); c.armado=false;
  iniciarRascunho(c,ta.value);
  pintarComposer(onde);
  if(c.rotina && D.rotinas?.[c.rotina]) pedirNaRotina(D.rotinas[c.rotina]);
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
    const ini=v.lastIndexOf('\n', a-1)+1, ls=v.slice(ini,b).split('\n');
    // o mesmo botão desfaz a lista
    const tira=f==='lista' && ls.every(l=>ITEM_CAIXA.test(l));
    ta.setRangeText(ls.map(l=>tira?l.replace(ITEM_CAIXA,''):(f==='lista'?'• ':'> ')+l).join('\n'), ini, b, 'end');
  }
  ta.focus(); digitou(onde);
}
// ---------- listas na caixa, como no Slack ----------
// "- " no começo da linha vira "• "; Enter continua a lista e, num item vazio, sai dela; Backspace logo depois do
// marcador tira o marcador; Tab e Shift+Tab mudam o nível.
const ITEM_CAIXA=/^([ \t]*)([•◦▪‣]\ufe0e?|\d{1,3}\.) /;
function comListaNaCaixa(t){ return !!t && t.matches?.('textarea.resp,textarea.edt,#rot-texto'); }
// execCommand mantém o Ctrl+Z da caixa (setRangeText apaga o histórico)
function trocarNaCaixa(ta,de,ate,novo){
  ta.setSelectionRange(de,ate);
  if(!document.execCommand(novo?'insertText':'delete',false,novo)){
    ta.setRangeText(novo,de,ate,'end'); ta.dispatchEvent(new Event('input',{bubbles:true}));
  }
}
function linhaDoCursor(ta){
  const a=ta.selectionStart, ini=ta.value.lastIndexOf('\n',a-1)+1, fim=ta.value.indexOf('\n',a);
  const texto=ta.value.slice(ini,fim<0?undefined:fim), dentro=(ta.value.slice(0,ini).match(/```/g)||[]).length%2;
  return {ini,texto,item:dentro?null:texto.match(ITEM_CAIXA),dentro,cursor:a-ini};
}
function virarLista(ta,e){
  if(e.inputType!=='insertText' || e.data!==' ' || ta.selectionStart!==ta.selectionEnd) return;
  const l=linhaDoCursor(ta), m=!l.dentro && l.texto.slice(0,l.cursor).match(/^([ \t]*)[-*] $/);
  if(m){ const n=Math.min(8,Math.round(m[1].replace(/\t/g,'    ').length/4)); trocarNaCaixa(ta,l.ini,l.ini+l.cursor,'    '.repeat(n)+MARCAS[n%3]+' '); }
}
function mudarNivel(ta,l,mais){
  const n=Math.round(l.item[1].replace(/\t/g,'    ').length/4)+(mais?1:-1), pos=ta.selectionStart;
  if(n<0||n>8) return;
  const marca='    '.repeat(n)+(/\d/.test(l.item[2])?l.item[2]:MARCAS[n%3])+' ';
  trocarNaCaixa(ta,l.ini,l.ini+l.item[0].length,marca);
  ta.setSelectionRange(Math.max(l.ini+marca.length,pos+marca.length-l.item[0].length),Math.max(l.ini+marca.length,pos+marca.length-l.item[0].length));
}
function teclaNaLista(ta,e){
  if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey || ta.selectionStart!==ta.selectionEnd) return false;
  const tab=e.key==='Tab'||e.code==='Tab';
  if(!tab && e.key!=='Enter' && e.key!=='Backspace') return false;
  const l=linhaDoCursor(ta); if(!l.item) return false;
  const marca=l.item[0].length, vazio=!l.texto.slice(marca).trim();
  if(tab){ mudarNivel(ta,l,!e.shiftKey); return true; }
  if(l.cursor<marca || (e.key==='Backspace' && l.cursor!==marca)) return false;
  if(e.key==='Backspace' || vazio){
    if(l.item[1] && vazio) mudarNivel(ta,l,false); else trocarNaCaixa(ta,l.ini,l.ini+marca,'');
    return true;
  }
  trocarNaCaixa(ta,ta.selectionStart,ta.selectionStart,'\n'+l.item[1]+(/\d/.test(l.item[2])?parseInt(l.item[2],10)+1+'.':l.item[2])+' ');
  return true;
}
function inserir(onde, txt){
  const ta=$('#resp-'+onde); if(!ta) return;
  const a=ta.selectionStart, b=ta.selectionEnd;
  ta.setRangeText(txt, a, b, 'end'); ta.focus(); digitou(onde);
}
// Texto da caixa -> texto do Slack (enviar, editar e agendar). O Slack lê <…> como link ou
// menção, então & < > do texto viram &amp; &lt; &gt;. As sequências que já são do Slack
// (<@U…>, <#C…|…>, <!here>, <https://…|…>, que a edição mostra) e as @menções escolhidas
// vão como sequências. Na edição (seqs de textoEditavel), as sequências da mensagem voltam
// iguais e, das outras, só link: um <!here> ou <@U…> citado no texto continua texto.
function paraSlack(txt, mapa, seqs){
  const tok=[], put=x=>{ tok.push(x); return '\u0001'+(tok.length-1)+'\u0002'; };
  let s=String(txt||'').replace(/[\u0001\u0002]/g,'');
  for(const q of (seqs||[]).slice().sort((x,y)=>y.mostrado.length-x.mostrado.length)) s=s.split(q.mostrado).join(put(q.original));
  s=s.replace(seqs ? /<(?:https?|mailto):[^\s|<>]+(?:\|[^<>]*)?>/g
    : /<(?:@[UW][A-Z0-9]+|#[CG][A-Z0-9]+|!(?:here|channel|everyone)|!subteam\^[A-Z0-9]+|!date\^[^|<>]+|(?:https?|mailto):[^\s|<>]+)(?:\|[^<>]*)?>/g,
    x=>put(x.replace(/&(?!amp;|lt;|gt;)/g,'&amp;')));
  for(const nome of Object.keys(mapa||{}).filter(Boolean).sort((x,y)=>y.length-x.length)) s=s.split('@'+nome).join(put('<@'+mapa[nome]+'>'));
  s=s.replace(/(^|\s)@(here|channel|everyone)\b/g,(_,a,n)=>a+put('<!'+n+'>'));
  s=s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return s.replace(/\u0001(\d+)\u0002/g,(_,i)=>tok[+i]);
}

// ---------- anexos ----------
function adicionarArquivos(onde, files){
  const c=UI.comp[onde]; if(!c){ toast(T`Abra uma conversa para mandar arquivos`); return; }
  for(const f of files){
    if(f.size>MAX_ARQ){ toast(T`${f.name} passa de 50 MB: mande pelo Slack`); continue; }
    if(c.arquivos.length>=10){ toast(T`No máximo 10 arquivos por mensagem`); break; }
    const nome=f.name || (T`imagem colada ${new Date().toLocaleTimeString('pt-BR').replace(/:/g,'-')}.png`);
    c.arquivos.push({id:'a'+Math.random().toString(36).slice(2), file:f, nome, mime:f.type||'application/octet-stream', tamanho:f.size,
      url:/^image\//.test(f.type)?URL.createObjectURL(f):null});
  }
  c.anexado=agora(); c.semArquivo=false;
  if(c.rotina) renderMain();
  pintarAnexos(onde); pintarComposer(onde); focarComposer(onde); renderSide();
}
function pintarAnexos(onde){
  const c=UI.comp[onde], el=$('#anx-'+onde); if(!c||!el) return;
  el.style.display=c.arquivos.length?'flex':'none';
  el.innerHTML=c.arquivos.map(a=>`<div class="anx">${a.url?`<img class="thumb" src="${a.url}" alt="">`:`<div class="ext">${esc(extDe(a.nome))}</div>`}
    <div class="tx"><div class="t" title="${esc(a.nome)}">${esc(a.nome)}</div><div class="s">${tamanho(a.tamanho)}</div></div>
    <button class="rm" data-rmanx="${a.id}" data-onde="${onde}" title="${T`Tirar este arquivo`}">×</button></div>`).join('');
}
function lerArquivo(a){
  return new Promise((ok, erro)=>{ const fr=new FileReader(); fr.onload=()=>ok({nome:a.nome, mime:a.mime, b64:String(fr.result).split(',')[1]||''}); fr.onerror=erro; fr.readAsDataURL(a.file); });
}
function revisaoEnvio(c,ta){
  return JSON.stringify([c.ch,c.th,c.data,c.tituloHoje,threadRevisada(c),ta.value,rascunhoDe(c)?.revisao,c.mencoes,c.arquivos.map(a=>a.id)]);
}
async function enviar(onde,evento){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta||c.enviando||c.agendando) return;
  const confirmar=escritaSlack.peloBotao(evento,$('#env-'+onde),'enviar_chat');
  if(!confirmar) return;
  const txt=emListas(ta.value.trim());
  if(!txt && !c.arquivos.length){ toast(T`Escreva algo ou anexe um arquivo`); return; }
  if(!D.slack_ok){ toast(T`O Slack não está conectado ao Fio`); return; }
  if(c.rotina && !conferirRotina(c,txt)) return;
  if(c.doClaude && c.armado!==revisaoEnvio(c,ta)){
    c.armado=revisaoEnvio(c,ta); pintarComposer(onde); clearTimeout(c._t);
    c._t=setTimeout(()=>{ c.armado=false; pintarComposer(onde); }, 6000); return;
  }
  salvarRascunho(c);
  const revisao=rascunhoDe(c)?.revisao||'', texto=paraSlack(txt,c.mencoes);
  const anexos=c.arquivos.slice(), {ch,th,data,tituloHoje}=c, thread_revisada=threadRevisada(c);
  c.armado=false; c.enviando=true; pintarComposer(onde);
  let arquivos=[];
  try{ arquivos=await Promise.all(anexos.map(lerArquivo)); }
  catch(e){ c.enviando=false; pintarComposer(onde); toast(T`Não consegui ler um dos arquivos`); return; }
  if(ch!==c.ch||th!==c.th||data!==c.data||tituloHoje!==c.tituloHoje||thread_revisada!==threadRevisada(c)){
    c.enviando=false; pintarComposer(onde); toast(T`O destino mudou. Revise a mensagem antes de enviar.`); return;
  }
  const pedido='p'+Date.now()+'-'+(++seqRascunho), k=chaveCH(c.ch,c.th);
  // depois: a última mensagem antes do envio (para reconhecer a enviada sem o ts do Slack)
  ENVIOS[pedido]={c,revisao,anexos,k, texto:txt, arquivos:anexos.map(a=>a.nome), onde, depois:CH[k]?.mensagens.at(-1)?.ts||0};
  if(caixaDe(c)) pintarMensagens(onde, true);
  confirmar({pedido,channel:ch,thread_ts:th,texto,arquivos,revisao,...(c.rotina?{rotina:c.rotina,data,titulo_hoje:tituloHoje,thread_revisada,exibicao:txt}:{})});
}
// A mensagem enviada chegou na releitura: pelo ts que o Slack devolveu ou, com arquivos
// (sem ts), por uma mensagem sua mais nova que a última de antes do envio.
function envioChegou(e){
  const c=CH[e.k]; if(!c) return false;
  return c.mensagens.some(m=>e.ts ? m.ts===e.ts : m.eu && Number(m.ts)>Number(e.depois||0));
}
function tirarEnviados(k){
  for(const [pid,e] of Object.entries(ENVIOS)) if(e.k===k && e.enviada && envioChegou(e)) delete ENVIOS[pid];
}
function repintarEnvios(){
  for(const o of ['main','thread']) if(!(UI.editando && UI.editando.onde===o)) pintarMensagens(o);
}
function enviou(r){
  const e=ENVIOS[r.pedido];
  if(!e || e.enviada) return;
  const c=e.c, onde=caixaDe(c);
  c.enviando=false;
  if(r.ok){
    // A bolha "enviando…" fica até a releitura trazer a mensagem (no máximo 15 s): sem ela
    // a mensagem sumiria por um instante entre o envio e a releitura.
    e.enviada=true; e.ts=r.ts||null;
    tirarEnviados(e.k);
    setTimeout(()=>{ if(ENVIOS[r.pedido]){ delete ENVIOS[r.pedido]; repintarEnvios(); } }, 15000);
    limparTextoEnviado(c,e.revisao);
    localStorage.setItem('fio.enviou','1');
    e.anexos.forEach(a=>a.url&&URL.revokeObjectURL(a.url));
    c.arquivos=c.arquivos.filter(a=>!e.anexos.includes(a));
    if(onde) pintarAnexos(onde);
    if(r.aviso_local) toast(r.aviso_local);
    else if(c.rotina) toast(T`Mensagem enviada para ${nomeConversa(c.ch)}`,[{t:T`Ver conversa`,fn:()=>abrirChat(c.ch)}]);
  } else{
    delete ENVIOS[r.pedido];
    if(c.tituloHoje) reverThreadRotina(c);
    const mesmo=(rascunhoDe(c)?.revisao||'')===e.revisao;
    // incerto: o tempo acabou, mas a mensagem pode ter ido (dizer "não foi" levaria a mandar duas vezes)
    toast((r.incerto?'':T`Não foi enviada. `)+erroSlack(r.error),[{t:mesmo&&!r.incerto?T`Revisar rascunho`:T`Ver conversa`,
      fn:()=>c.rotina&&!r.incerto?selecionar('rotina:'+c.rotina):abrirChat(c.ch,{thread:c.th})}]);
  }
  if(onde){ pintarComposer(onde); pintarMensagens(onde); }
  atualizarRascunhos();
}

// ---------- @menção ----------
function semAcento(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
function sugerirMencao(onde){
  const ta=$('#resp-'+onde); if(!ta) return fecharPop('#men');
  const antes=ta.value.slice(0, ta.selectionStart);
  const m=antes.match(/(^|\s)@([^\s@]{0,30})$/);
  if(!m) return fecharPop('#men');
  if(D.slack_ok && !ESC.usuarios.length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
  const q=semAcento(m[2]);
  let lista=ESC.usuarios.filter(u=>!q || semAcento(u.nome).split(/\s+/).some(p=>p.startsWith(q)) || semAcento(u.apelido).startsWith(q) || semAcento(u.nome).startsWith(q)).slice(0,7);
  const esp=['here','channel'].filter(x=>x.startsWith(q)).map(x=>({id:'!'+x, nome:x, apelido:x==='here'?T`avisa quem está online`:T`avisa todo mundo do canal`, esp:true}));
  lista=lista.concat(onde==='main'&&q.length?esp:[]);
  const M=$('#men');
  if(!lista.length){ M.innerHTML=`<div class="t">${ESC.usuarios.length?T`Ninguém com esse nome`:D.slack_ok?T`Carregando as pessoas do Slack…`:T`O Slack não está conectado ao Fio`}</div>`; }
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
  if(D.slack_ok && !Object.keys(ESC.emojis).length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
  const E=$('#emo');
  E.innerHTML=`<input id="emo-q" placeholder="${T`Buscar emoji`}" autocomplete="off"><div class="grade" id="emo-g"></div><div class="nome" id="emo-n">&nbsp;</div>`;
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
    h=a.concat(c).join('') || `<div class="gt">${T`Nenhum emoji com esse nome`}</div>`;
  } else {
    h=`<div class="gt">${T`Mais usados`}</div>${EMOJI_FREQ.filter(n=>EMOJI[n]).map(n=>b(n,EMOJI[n])).join('')}`;
    if(proprios.length) h+=`<div class="gt">${T`Do seu Slack`}</div>${proprios.slice(0,96).map(n=>b(n,`<img src="${esc(ESC.emojis[n])}" alt="" loading="lazy">`)).join('')}`;
    const vistos=new Set(EMOJI_FREQ), unicos=new Set();
    h+=`<div class="gt">${T`Todos`}</div>${Object.keys(EMOJI).filter(n=>!vistos.has(n) && !unicos.has(EMOJI[n]) && unicos.add(EMOJI[n])).map(n=>b(n,EMOJI[n])).join('')}`;
  }
  $('#emo-g').innerHTML=h;
}
function escolherEmoji(nome,confirmar){
  const a=emoAlvo; fecharPop('#emo'); if(!a) return;
  if(a.tipo==='reagir') alternarReacao(a.alvo, nome, confirmar);
  else inserir(a.onde, EMOJI[nome] ? EMOJI[nome] : ':'+nome+':');
}

// ---------- menus e popovers ----------
// Os retângulos estão em pixels da janela. Converta para o zoom do texto
// somente ao definir a posição, mantendo os menus dentro das bordas.
function posicionarPop(P,x,y){
  const z=parseFloat(document.body.style.zoom)||1;
  P.style.maxHeight=`min(90vh, ${(innerHeight-16)/z}px)`;
  const r=P.getBoundingClientRect();
  P.style.left=Math.max(8,Math.min(x,innerWidth-r.width-8))/z+'px';
  P.style.top=Math.max(8,Math.min(y,innerHeight-r.height-8))/z+'px';
}
function posicionar(P, el){
  const r=el.getBoundingClientRect(), h=P.getBoundingClientRect().height;
  posicionarPop(P,r.left,r.bottom+h+14>innerHeight?r.top-h-6:r.bottom+6);
}
function posicionarAcima(P, el){
  P.classList.add('on');
  const r=el.getBoundingClientRect();
  posicionarPop(P,r.left+8,r.top-P.getBoundingClientRect().height-6);
}
function fecharPop(sel){ const p=$(sel); if(p) p.classList.remove('on'); }
// O #menu fica no fim da página: quem usa o teclado entra nele ao abrir e volta ao botão ao fechar.
// Vale a última coisa usada (tecla ou clique): o :focus-visible fica no botão depois do Esc e enganaria o clique seguinte.
document.addEventListener('keydown', e=>{ if(/^(Tab|Enter| |Escape|Arrow)/.test(e.key) || e.code==='Tab') UI.teclado=true; }, true);
document.addEventListener('pointerdown', ()=>{ UI.teclado=false; }, true);
function focoTeclado(M){ const a=document.activeElement; return !!UI.teclado && !!a && (a===M._origem || M.contains(a)); }
function fecharMenu(){
  const M=$('#menu'), teclado=M.contains(document.activeElement) && focoTeclado(M), o=M._origem;   // com o mouse, o foco não volta
  fecharPop('#menu');
  if(!teclado || !o?.isConnected) return;
  // o ⋯ da mensagem fica numa barra que só aparece com o mouse ou o foco na mensagem: ela aparece para receber o foco
  const bar=o.closest('.mbar'); bar?.classList.add('on');
  o.focus({preventScroll:true});
  bar?.classList.remove('on');
}
function abrirMenu(el, itens, titulo){
  const M=$('#menu');
  if(el!==document.body) M._origem=el;   // os passos de um mesmo menu (abrirMenuAqui) mantêm o botão de origem
  const teclado=focoTeclado(M);
  M._itens=itens; M.classList.remove('largo'); AGD.picker=null;
  // item: {t, ic, d (à direita), perigo, confirmar, desab, tt (dica), cls}; '-' = linha; {nota} = texto explicativo
  M.innerHTML=(titulo?`<div class="t">${esc(titulo)}</div>`:'')+itens.map((it,i)=> it==='-' ? '<div class="ln"></div>'
    : it.nota ? `<div class="mn">${esc(it.nota)}</div>`
    : `<button class="it${it.perigo?' perigo':''}${it.cls?' '+it.cls:''}" data-mi="${i}"${it.desab?' disabled':''}${it.tt?` title="${esc(it.tt)}"`:''}>${it.ic||''}<span>${esc(it.t)}</span>${it.d?`<span class="d">${esc(it.d)}</span>`:''}</button>`).join('');
  M.classList.add('on'); posicionar(M, el);
  if(teclado) (M.querySelector('.cur:not([disabled])')||M.querySelector('[data-mi]:not([disabled])'))?.focus();
}
function escolherMenu(i, btn, evento){
  const M=$('#menu'), it=(M._itens||[])[i]; if(!it || it.desab || it.nota) return;
  const confirmar=it.slack && escritaSlack.peloBotao(evento,btn,it.slack);
  if(it.slack && (!confirmar || !M.contains(btn))) return;
  if(it.confirmar && !btn.dataset.armado){
    // Trocar o horário também troca qual botão pode confirmar o agendamento.
    const anterior=M.querySelector('[data-mi][data-armado]');
    if(anterior){
      delete anterior.dataset.armado;
      anterior.querySelector('span').textContent=M._itens[+anterior.dataset.mi].t;
    }
    btn.dataset.armado='1'; btn.querySelector('span').textContent=it.confirmar;
    return;
  }
  const msg=M._origem?.closest?.('.msg[data-ts]'), ts=msg?.dataset.ts, onde=msg?.dataset.onde;
  fecharMenu(); if(it.fn) it.slack?it.fn(confirmar):it.fn();
  // a ação redesenhou a mensagem (lembrete, edição): pelo teclado, o foco vai para a mensagem nova
  if(ts && UI.teclado && document.activeElement===document.body) $(`.msg[data-ts="${CSS.escape(ts)}"][data-onde="${onde}"]`)?.focus({preventScroll:true});
}

// ---------- foto em tela cheia ----------
function verImagem(fid){
  const f=ARQ[fid]; if(!f) return;
  UI.lb=fid;
  const src=IMG[fid+':g']||IMG[fid];   // a versão grande, se já veio; senão a miniatura enquanto ela chega
  const L=$('#lb');
  // aberta pelo teclado, o foco entra no Fechar; com o mouse, fica no próprio diálogo, sem contorno
  // (o Tab circula pelos botões: eventos.js). Fechada pelo teclado, o foco volta à miniatura.
  if(!L.classList.contains('on')) L._origem=document.activeElement;
  L.innerHTML=`<div class="lbtop"><div class="t" id="lb-nome">${esc(f.nome)}</div>
    <button class="btn sm" data-baixar="${esc(fid)}">${ICON.down} ${T`Baixar`}</button>
    <button class="btn sm ghost" data-arqslack="${esc(fid)}">${ICON.ext} ${T`Abrir no Slack`}</button>
    <button class="btn sm ghost" data-fecharlb="1">${ICON.x} ${T`Fechar`}</button></div>
    <div class="lbimg">${src?`<img src="${src}" alt="">`:'<span class="spin"></span>'}</div>`;
  L.classList.add('on'); $('#app').inert=true;
  (UI.teclado ? L.querySelector('[data-fecharlb]') : L).focus({preventScroll:true});
  if(f.grande && !IMG[fid+':g']) send({action:'imagens', itens:[{id:fid+':g', url:f.grande}]});
}
function fecharLb(){
  const L=$('#lb'), aberta=L.classList.contains('on');
  L.classList.remove('on'); UI.lb=null;
  if(!aberta) return;
  $('#app').inert=false;
  if(UI.teclado && L._origem!==document.body && L._origem?.isConnected) L._origem.focus({preventScroll:true});
}
