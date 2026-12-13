"use strict";
// ======================================================================
// barra de cima
// ======================================================================
function renderTop(){
  $('#team').innerHTML = `<span class="dot ${D.slack_ok?'ok':'err'}"></span><span>${esc(D.teamName||'Slack')}</span><span class="muted">${D.slack_ok?'conectado':'desconectado'}</span>`;
  $('#team').title = D.slack_ok ? 'Slack conectado ao Fio' : 'O Slack não está conectado: clique para ver como resolver';
  const est=D.estilo, apr=(D.ocupado||{}).__estilo;
  $('#btn-estilo').innerHTML = (apr?'<span class="spin"></span>':ICON.pen)+' Seu jeito'+(apr||(est&&est.guia)?'':' <span class="dot warn" title="ainda não aprendido"></span>');
  $('#btn-estilo').classList.toggle('on', UI.sel==='estilo');
  $('#btn-ajustes').classList.toggle('on', UI.sel==='ajustes');
  $('#btn-painel').classList.toggle('on', UI.painel);
  // Voltar e Avançar sempre no mesmo lugar; apagados quando não há para onde ir
  const bv=$('#btn-voltar'), ba=$('#btn-avancar'), ult=UI.hist[UI.hist.length-1], prox=UI.frente[UI.frente.length-1];
  if(!bv.innerHTML){ bv.innerHTML=ICON.voltar; ba.innerHTML=ICON.avancar; }
  bv.disabled=!ult; bv.title=ult?'Voltar para '+lugarNome(ult):'Voltar';
  ba.disabled=!prox; ba.title=prox?'Avançar para '+lugarNome(prox):'Avançar';
  $('#app').classList.toggle('sem-painel', !UI.painel);
  // texto grande: zoom na página toda; a altura da janela é dividida pelo zoom para a barra de baixo não sair da tela
  const z = cfg().texto==='grande' ? 1.12 : 1;
  document.body.style.zoom = z===1 ? '' : String(z);
  $('#app').style.height = z===1 ? '' : `calc(100vh / ${z})`;
}

// ======================================================================
// lateral: atalhos do Fio + as seções do seu Slack
// ======================================================================
function casa(txt){ return !UI.q || String(txt||'').toLowerCase().includes(UI.q); }
function iconeConversa(r){
  if(r.tipo==='dm') return r.avatar ? `<span class="ci"><img src="${esc(r.avatar)}" alt="" draggable="false" onerror="this.parentNode.textContent='${esc(iniciais(r.label))}'"></span>` : `<span class="ci">${esc(iniciais(r.label))}</span>`;
  if(r.tipo==='grupo') return `<span class="ci">${ICON.users}</span>`;
  if(r.tipo==='privado') return `<span class="ci">${ICON.lock}</span>`;
  return `<span class="ci">${ICON.hash}</span>`;
}
function nomeCurto(r){ return r.tipo==='dm'||r.tipo==='canal'||r.tipo==='privado' ? String(r.label||'').replace(/^[#@]/,'') : r.label; }
function itemConversa(r, pend){
  const sel = UI.sel==='c:'+r.id ? ' sel' : '';
  const seg = !!(D.seguidas||{})[r.id];
  const marcas = (seg?`<span class="marca" title="O Claude acompanha esta conversa">${ICON.spark}</span>`:'')+
    (pend?`<span class="tag" title="Alguém espera sua resposta aqui">●</span>`:'');
  const fim = r.mentions ? `<span class="badge">${r.mentions}</span>` : '';
  // mensagem direta: dá para arrastar a pessoa para "Minha equipe" (modo líder)
  const arr = r.tipo==='dm' && liderOn() ? attrPessoa(uidDaDM(r), nomeCurto(r), r.avatar) : '';
  return `<div class="conv${sel}${r.unread?' unread':''}" data-abrir="${esc(r.id)}" title="${esc(r.label)}" ${arr}>${iconeConversa(r)}<span class="nm">${esc(nomeCurto(r))}</span>${marcas}${fim}</div>`;
}
function itemSeguida(c){
  const ch=c.channel||c.k.split(':')[0], th=c.thread_ts||null;
  const sel = UI.sel==='c:'+ch && ((UI.thread&&UI.thread.ts)||null)===th && (th || !UI.thread) ? ' sel' : '';
  const av=avatarConversa(c), a=c.analise, oc=(D.ocupado||{})[c.k];
  let st;
  if(oc) st=`<span class="state"><span class="spin"></span>${{lendo:'o Claude está lendo',escrevendo:'escrevendo',pensando:'pensando',enviando:'enviando'}[oc]||oc}</span>`;
  else if(!a) st=c.ritmo&&c.ritmo.motivo==='parou'?'o Claude não conseguiu ler':c.analise_pendente?'novidades para o Claude ler':'aguardando o Claude';
  else if(pendente(c)) st=`<span class="warn">● precisa de você</span> · ${esc(a.pergunta||a.resumo||'')}`;
  else st=`<span class="ok">● em dia</span> · ${esc(a.resumo||'')}`;
  const titulo=(a&&a.titulo)||c.titulo;
  const ci = av.url ? `<span class="ci"><img src="${esc(av.url)}" alt=""></span>` : `<span class="ci">${av.tipo==='grupo'?ICON.users:av.tipo==='dm'?esc(iniciais(c.name)):ICON.hash}</span>`;
  return `<div class="conv seg${sel}" data-abrir="${esc(ch)}" ${th?`data-thread="${esc(th)}"`:''}>${ci}
    <div class="tx"><div class="t1">${esc(label(c.name).replace(/^#/,''))}${th||titulo?` <span class="muted" style="font-weight:500">› ${esc(titulo||'thread')}</span>`:''}</div><div class="t2">${st}</div></div></div>`;
}
function navItem(sel, icone, txt, n, pill){
  const on = (UI.sel||null)===sel ? ' sel' : '';
  const fim = pill ? `<span class="pill${pill==='err'?' err':''}">${n}</span>` : (n?`<span class="n">${n}</span>`:'');
  return `<div class="nav${on}" data-sel="${sel||''}">${icone}<span>${txt}</span>${fim}</div>`;
}
function secao(id, titulo, n, corpo, extra='', emoji=''){
  const fechada = !!UI.fechadas[id] && !UI.q;
  return `<div class="sec${fechada?' fechada':''}" data-sec="${esc(id)}">${ICON.chev}${emoji?`<span class="emo">${emoji}</span>`:''}<span>${titulo}</span>${n!=null?`<span class="n">${n}</span>`:''}${extra}</div>`+(fechada?'':corpo);
}
function lista(id, itens, lim){
  if(UI.q || UI.todas[id] || itens.length<=lim) return itens.join('');
  return itens.slice(0,lim).join('')+`<div class="more" data-todas="${esc(id)}">Mostrar todas (${itens.length})</div>`;
}
function renderSide(){
  if(arrastando('side', [])) return;
  const L=$('#list'); const st=L.scrollTop;
  const prec=precisaItens(), proms=promessasItens(), outros=outrosItens(), tar=tarefasAbertas(), adi=adiadosTodos();
  const quente=prec.some(i=>calor(i.desde,i.n)==='fervendo');
  const pendCh=new Set(prec.map(i=>i.alvo.channel));
  let h='';
  if(!UI.q){
    h+=navItem(null, ICON.home, 'Início');
    h+=navItem('lista:precisa', ICON.flag, 'Precisa de você', prec.length, prec.length?(quente?'err':'warn'):'');
    h+=navItem('lista:prometeu', ICON.diamond, 'Você prometeu', proms.length);
    h+=navItem('lista:outros', ICON.hourglass, 'Esperando dos outros', outros.length);
    h+=navItem('lista:tarefas', ICON.tasks, 'Tarefas', tar.length);
    if(adi.length) h+=navItem('lista:adiados', ICON.clock, 'Adiados', adi.length);
    h+='<div class="sep"></div>';
  }
  // buscando: primeiro, a busca em todas as mensagens
  if(UI.q){ const qq=($('#q').value||'').trim();
    h+=`<div class="conv busca${UI.sel==='busca'&&BUSCA.q===qq?' sel':''}" data-x="buscar-q" title="Procurar “${esc(qq)}” em todas as mensagens das suas conversas">${`<span class="ci">${ICON.search}</span>`}<span class="nm">Buscar nas mensagens: <b>“${esc(qq)}”</b></span></div><div class="sep"></div>`; }
  const rec=D.recentes||[], porId={}; rec.forEach(r=>porId[r.id]=r);
  // favoritos do Fio
  const fav=(D.favoritos||[]).map(id=>porId[id]).filter(Boolean).filter(r=>casa(r.label));
  if(fav.length) h+=secao('fav','Favoritos',null,fav.map(r=>itemConversa(r,pendCh.has(r.id))).join(''),'',`<span style="color:var(--warn)">★</span>`);
  // modo líder: a sua equipe (e onde se soltam as pessoas arrastadas)
  h+=secaoEquipe();
  // acompanhando com o Claude
  const segs=seguidas().sort((a,b)=>ultimaAtividade(b)-ultimaAtividade(a)).filter(c=>casa(c.name+' '+(c.titulo||'')+' '+((c.analise||{}).titulo||'')));
  const addBtn=`<button class="add" data-act="pal" title="Escolher uma conversa para o Claude acompanhar">${ICON.plus}</button>`;
  h+=secao('seg','Claude acompanha',segs.length||null,
    segs.length ? segs.map(itemSeguida).join('') : (UI.q?'':`<div class="side-empty">O Claude resume, separa suas tarefas e avisa quando precisam de você. Clique no <b>+</b> ou em <b>✦ Acompanhar</b> numa conversa.</div>`),
    addBtn, `<span style="color:var(--fg)">✦</span>`);
  // as seções do seu Slack (na mesma ordem); sem elas, o padrão: canais e mensagens diretas
  const usados=new Set();
  const secs=(D.secoes||[]).filter(s=>['standard','stars','channels','direct_messages','slack_connect'].includes(s.tipo));
  const blocos=[];
  for(const s of secs){
    if(s.tipo==='standard'||s.tipo==='stars'){
      const it=s.ids.map(id=>porId[id]).filter(Boolean); it.forEach(r=>usados.add(r.id));
      blocos.push({id:s.id, nome:s.nome||(s.tipo==='stars'?'Com estrela':'Seção'), emoji:s.emoji, itens:it, ordem:'fixa'});
    } else blocos.push({id:s.id, tipo:s.tipo, nome:{channels:'Canais',direct_messages:'Mensagens diretas',slack_connect:'Conexões externas'}[s.tipo], emoji:null, itens:null});
  }
  if(!blocos.some(b=>b.tipo==='channels')) blocos.push({id:'canais', tipo:'channels', nome:'Canais', itens:null});
  if(!blocos.some(b=>b.tipo==='direct_messages')) blocos.push({id:'dms', tipo:'direct_messages', nome:'Mensagens diretas', itens:null});
  for(const b of blocos){
    if(b.tipo==='channels') b.itens=rec.filter(r=>(r.tipo==='canal'||r.tipo==='privado') && !usados.has(r.id)).sort((x,y)=>String(x.label).localeCompare(String(y.label)));
    if(b.tipo==='direct_messages') b.itens=rec.filter(r=>(r.tipo==='dm'||r.tipo==='grupo') && !usados.has(r.id) && r.latest).slice(0,60);
    if(b.tipo==='slack_connect') b.itens=[];
    const it=(b.itens||[]).filter(r=>casa(r.label));
    if(!it.length && (UI.q || b.tipo==='slack_connect' || b.ordem==='fixa')) continue;
    const emo = b.emoji ? (emojiHTML(b.emoji)||'') : '';
    const naoLidas=it.filter(r=>r.unread).length;
    // seções longas: não lidas primeiro (sem perder a ordem do Slack nas fixas)
    const ord = b.tipo==='channels' ? [...it.filter(r=>r.unread||r.mentions), ...it.filter(r=>!(r.unread||r.mentions))] : it;
    h+=secao(b.id, esc(b.nome), naoLidas?naoLidas+' novas':null,
      ord.length ? lista(b.id, ord.map(r=>itemConversa(r,pendCh.has(r.id))), b.tipo==='direct_messages'?12:14)
        : `<div class="side-empty">${D.slack_ok?'Carregando…':'Conecte o Slack para ver suas conversas.'}</div>`, '', emo);
  }
  if(UI.q && !/class="conv(?! busca)/.test(h)) h+=`<div class="side-empty">Nenhuma conversa com “${esc(UI.q)}” no nome. Clique acima para procurar nas mensagens.</div>`;
  L.innerHTML=h; L.scrollTop=st;
}

// ======================================================================
// barra de baixo
// ======================================================================
function renderStatus(){
  const ev=(D.eventos||[]).slice(-1)[0];
  const ult=D.ultimo_ciclo?rel(D.ultimo_ciclo):'';
  const apr=(D.ocupado||{}).__estilo;
  const atu=D.atualizacao, nova=atu && atu.estado==='nova' && !atu.depois;
  $('#status').innerHTML=`<b>Atividade</b><span class="ev">${apr?`<span>Aprendendo o seu jeito de escrever: ${esc(apr)}…</span>`:ev?`<span>${esc(ev.texto)}</span> · ${rel(ev.t)}`:'nada ainda'}</span>
    <span class="r">${nova?`<span class="atu" title="${esc(atu.pasta||'')}"><span class="dot ok"></span>Versão ${esc(atu.versao)} disponível
      <button class="btn sm" data-act="atu-instalar">Instalar</button><button class="btn sm ghost" data-act="atu-depois">Depois</button></span>`:''}
    ${D.slack_ok?`<span title="O Slack está conectado ao Fio"><span class="dot ok"></span>${ult?'Slack lido '+haQuanto(D.ultimo_ciclo):'Slack conectado'}</span>`
      :`<span><span class="dot err"></span>Slack desconectado</span><a data-sel="ajustes">Como conectar</a>`}
    ${pausaClaude()?`<span class="warn" title="O Claude recusou por limite do plano. Até lá, “Ler agora” ainda tenta.">Claude no limite do plano até ${hhmm(pausaClaude().ate)}</span>`
      :cfg().claude_auto===false?`<span title="O Claude só lê as conversas quando você clica em “Ler agora”. Mude em Ajustes.">Claude só por clique</span>`
      :`<span title="O Claude lê sozinho as novidades das conversas que você acompanha (Haiku; Sonnet ao escrever). Mude em Ajustes.">Claude lendo sozinho</span>`}</span>`;
}
