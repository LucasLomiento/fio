"use strict";
// ======================================================================
// painel da direita: Thread · Claude · Detalhes · Hoje
// ======================================================================
let threadMontada=null;
function renderRight(){
  const ch=chatAberto();
  const tabs=[];
  if(UI.thread) tabs.push(['thread', ICON.thread+' Thread']);
  if(ch){ tabs.push(['claude', ICON.spark+' Claude']); tabs.push(['detalhes', ICON.list+' Detalhes']); }
  const tar=tarefasAbertas().length+promessasItens().length;
  tabs.push(['hoje', ICON.cal+' Hoje'+(tar?` <span class="n">${tar}</span>`:'')]);
  let tab=UI.rtab; if(!tabs.some(t=>t[0]===tab)) tab = ch ? 'claude' : 'hoje';
  $('#tabs').classList.toggle('compacta', tabs.length>=4);
  $('#tabs').innerHTML=tabs.map(([k,t])=>`<button class="tab ${tab===k?'on':''}" data-rtab="${k}">${t}</button>`).join('')+
    `<button class="tbtn icon fechar" data-act="painel" title="Esconder o painel">${ICON.x}</button>`;
  const R=$('#rbody');
  if(tab==='thread'){ R.classList.add('thread'); return renderThread(R); }
  R.classList.remove('thread'); threadMontada=null;
  const st=R.scrollTop;
  const inp=$('#askin'), val=inp?inp.value:'', foco=inp&&document.activeElement===inp;
  R.innerHTML = tab==='claude' ? painelClaude(ch) : tab==='detalhes' ? painelDetalhes(ch) : painelHoje();
  R.scrollTop=st;
  const ni=$('#askin'); if(ni){ ni.value=val; if(foco) ni.focus(); }
  pedirImagens(R);
}

// ---------- thread ----------
function renderThread(R){
  const {channel:ch, ts}=UI.thread, k=chaveCH(ch,ts);
  if(threadMontada!==k || !$('#tmsgs')){
    R.innerHTML=`<div class="tthead" id="tthead"></div><div class="tmsgs" id="tmsgs"></div>${composerHTML('thread')}
      <div class="solta" id="solta-thread">${ICON.upload}<div class="big">Solte para anexar</div><div class="muted">Vai junto com a resposta na thread</div></div>`;
    threadMontada=k;
    prepararComposer('thread', ch, ts);
    pintarMensagens('thread', true);
  } else pintarMensagens('thread');
  const seg=seguidaDoChat(ch, ts) && (D.seguidas||{})[ch+':'+ts];
  $('#tthead').innerHTML=`<div class="row" style="justify-content:space-between"><span>Thread em <b style="color:var(--fg)">${esc(nomeConversa(ch))}</b></span>
    <span class="row">${seg?`<span class="muted" title="O Claude acompanha esta thread">${ICON.spark} acompanhando</span>`:`<button class="btn sm ghost" data-seguir-thread="1" title="O Claude lê esta thread e avisa quando precisarem de você">${ICON.spark} Acompanhar</button>`}
    <button class="btn sm ghost" data-act="fechar-thread" title="Fechar a thread">${ICON.x}</button></span></div>`;
  pintarComposer('thread');
}

// ---------- o que o Claude sabe desta conversa ----------
function linhaTarefa(t, mostrarConv){
  const pi=prazoInfo(t.prazo), done=feito(t.key);
  const al=mostrarConv && D.seguidas[t.chave] ? alvoSeg({...D.seguidas[t.chave], k:t.chave}) : null;
  return `<div class="task${done?' done':''}"><div class="ck" data-tar="${esc(t.key)}" title="${done?'Desmarcar':'Marcar como feita'}">${done?ICON.check:''}</div>
    <div class="tx"><div class="tt">${esc(t.texto)}</div><div class="meta">
    ${pi.txt&&!done?`<span class="${pi.cls}">${pi.txt}</span>`:''}${t.bloqueante&&!done?'<span class="warn">bloqueante</span>':''}
    ${al?`<a data-abrir="${esc(al.channel)}" ${al.thread?`data-thread="${esc(al.thread)}"`:''}>${esc(label(t.conv))}</a>`:''}
    ${t.prazo&&!done?`<a data-lembrar="${esc(t.key)}" title="Criar um lembrete no sino da barra">lembrar</a>`:''}</div></div></div>`;
}
function linhaPromessaP(p){
  const ct=contagem(p.prazo);
  return `<div class="task"><div class="ck" data-tar="${esc(p.key)}" title="Feito"></div><div class="tx"><div class="tt">${esc(p.texto)}</div>
    <div class="meta"><span class="${ct.cls==='fervendo'?'late':ct.cls==='quente'?'today':''}">${esc(ct.txt)}</span><a data-abrir="${esc(p.alvo.channel)}" ${p.alvo.thread?`data-thread="${esc(p.alvo.thread)}"`:''}>${esc(p.onde)}</a></div></div></div>`;
}
function painelClaude(ch){
  const th=UI.thread&&UI.thread.channel===ch?UI.thread.ts:null;
  const c=seguidaDoChat(ch, th);
  const rk=chaveRasc(ch, null), rs=RESUMO[rk], ocR=(D.ocupado||{})[rk];
  const blocoResumo = ocR==='resumindo' ? `<div class="busy-line"><span class="spin"></span>O Claude está lendo as últimas mensagens…</div>`
    : rs ? `<div class="rs"><h3>Resumo rápido <span class="r">${haQuanto(rs.t)}</span></h3>${rs.erro?`<p class="err">${esc(rs.erro)}</p>`:`<div class="body" style="white-space:pre-wrap">${fmtSlack(rs.texto)}</div>`}
        <div class="row" style="margin-top:8px"><button class="btn sm ghost" data-resumir="${esc(ch)}">${ICON.refresh} Resumir de novo</button></div></div>` : '';
  if(!c){
    return `<div class="cta">
      <div class="t">${ICON.spark} Acompanhar com o Claude</div>
      <p>O Claude passa a ler as novidades desta conversa (usando o modelo mais leve) e:</p>
      <ul><li>resume o que está acontecendo</li><li>separa as suas tarefas, com prazo</li><li>avisa quando alguém espera você</li></ul>
      <button class="btn primary" data-seguir="${esc(ch)}">${ICON.spark} Acompanhar esta conversa</button></div>
      <div class="rs" style="margin-top:6px"><h3>Só uma vez</h3><p class="muted" style="font-size:12.5px">Um resumo das últimas mensagens, sem acompanhar.</p>
        ${ocR==='resumindo'||rs?'':`<button class="btn sm" data-resumir="${esc(ch)}">${ICON.spark} Resumir agora</button>`}</div>${blocoResumo}`;
  }
  const a=c.analise, oc=(D.ocupado||{})[c.k];
  let h='';
  if(c.thread_ts && !th) h+=`<div class="rs"><p class="muted" style="font-size:12.5px">O Claude acompanha uma thread desta conversa. <a class="lk" data-thread="${esc(c.thread_ts)}">Abrir a thread</a></p></div>`;
  if(!a){
    h+=`<div class="rs">${oc?'<div class="busy-line"><span class="spin"></span>O Claude está lendo a conversa…</div>'
      : c.analise_pendente?`<p>Tem mensagens novas que o Claude ainda não leu.</p><button class="btn sm primary" data-analisar="${esc(c.k)}">${ICON.spark} Ler agora</button>`
      :'<div class="busy-line">Esperando o Claude ler a conversa…</div>'}</div>`;
    return h+pararHTML(c);
  }
  if(c.analise_pendente && !oc) h+=`<div class="aviso" style="margin:12px 0 0"><div class="tx"><div class="a">Mensagens novas</div><div class="b">O Claude ainda não leu.</div></div><button class="btn sm" data-analisar="${esc(c.k)}">${ICON.spark} Ler agora</button></div>`;
  if(oc==='lendo') h+=`<div class="busy-line" style="padding-top:12px"><span class="spin"></span>Lendo as novidades…</div>`;
  h+=`<div class="rs"><h3>Resumo <span class="r">${a.prioridade==='alta'?'<span class="prio alta">PRIORIDADE ALTA</span> · ':''}${haQuanto(c.atualizado)}</span></h3><p>${esc(a.resumo)}</p></div>`;
  if(pendente(c) && a.pergunta){
    h+=`<div class="rs"><h3>Esperam de você</h3><p class="ask">${esc(a.pergunta)}</p>
      <div class="row"><button class="btn sm" data-claude="escrever" data-onde="${c.thread_ts&&th?'thread':'main'}">${ICON.spark} Escrever a resposta</button><button class="btn sm ghost" data-pend="${esc(chavePend(c))}">Já resolvi</button></div></div>`;
  }
  const ts=tarefasDe(c);
  h+=`<div class="rs"><h3>Suas tarefas aqui <span class="n">${ts.filter(t=>!feito(t.key)).length}</span></h3>`+
     (ts.length ? ts.map(t=>linhaTarefa(t,false)).join('') : `<p class="muted">Nenhuma tarefa sua nesta conversa.</p>`)+`</div>`;
  const ag=a.aguardando_de||[];
  if(ag.length) h+=`<div class="rs"><h3>Você espera de outros <span class="n">${ag.length}</span></h3>${ag.map(x=>`<div class="qa"><div class="q">${esc(x.quem)}</div><div class="a">${esc(x.o_que)}</div></div>`).join('')}</div>`;
  const chat=c.chat||[];
  h+=`<div class="rs"><h3>Perguntar ao Claude</h3>`;
  for(let i=0;i<chat.length;i++){
    const m=chat[i]; if(m.papel!=='eu') continue;
    const r=chat[i+1]&&chat[i+1].papel==='claude'?chat[i+1]:null;
    h+=`<div class="qa"><div class="q">${esc(m.texto)}</div>${r?`<div class="a${r.erro?' err':''}">${esc(r.texto)}</div>`:''}</div>`;
  }
  if(oc==='pensando') h+=`<div class="busy-line"><span class="spin"></span>pensando…</div>`;
  h+=`<div class="row" style="margin-top:${chat.length?6:0}px">
      <button class="btn sm ghost" data-ask="O que exatamente eu preciso fazer aqui, e até quando?">O que eu preciso fazer?</button>
      <button class="btn sm ghost" data-ask="Quem está esperando o quê de quem nesta conversa?">Quem espera o quê?</button>
      <button class="btn sm ghost" data-ask="Resuma a conversa inteira em tópicos curtos.">Resumo em tópicos</button></div>`;
  h+=`<div class="askbox"><input id="askin" placeholder="Pergunte sobre esta conversa…" autocomplete="off"><button class="btn" data-act="perguntar">${ICON.send}</button></div></div>`;
  return h+pararHTML(c);
}
function pararHTML(c){
  return `<div class="rs"><button class="btn sm ghost" data-parar="${esc(c.k)}" style="margin-left:-12px">${ICON.stop} Parar de acompanhar</button></div>`;
}

// ---------- detalhes da conversa ----------
function painelDetalhes(ch){
  const c=CH[ch]||{}, so=c.sobre||{}, r=conversa(ch)||{label:nomeConversa(ch)};
  let h=`<div class="rs"><h3>${esc(r.label)}</h3>`;
  const det=(k,v)=>v?`<div class="det"><span class="k">${k}</span><span class="v">${v}</span></div>`:'';
  h+=det('Tipo', so.dm?'mensagem direta':so.grupo?'conversa em grupo':so.privado?'canal privado':'canal');
  if(so.tema) h+=det('Tema', fmtSlack(so.tema));
  if(so.descricao) h+=det('Descrição', fmtSlack(so.descricao));
  if(so.membros && !so.dm) h+=det('Pessoas', so.membros);
  if(so.criado) h+=det('Criado em', new Date(so.criado*1000).toLocaleDateString('pt-BR'));
  if(so.arquivado) h+=det('Situação', '<span class="warn">arquivado</span>');
  h+=`<div class="row" style="margin-top:10px"><button class="btn sm" data-noslack="${esc(ch)}">${ICON.ext} Abrir no Slack</button>
    <button class="btn sm ghost" data-fav="${esc(ch)}">${(D.favoritos||[]).includes(ch)?ICON.starOn+' Tirar dos favoritos':ICON.star+' Favoritar'}</button></div></div>`;
  const fs=[]; for(const m of (c.mensagens||[]).slice().reverse()) for(const f of (m.arquivos||[])) if(!f.oculto) fs.push({...f, quem:m.userName, ts:m.ts});
  h+=`<div class="rs"><h3>Arquivos recentes <span class="n">${fs.length}</span></h3>`;
  if(!fs.length) h+=`<p class="muted" style="font-size:12.5px">Nenhum arquivo nas mensagens carregadas.</p>`;
  else h+='<div class="flist">'+fs.slice(0,20).map(f=>`<div class="arq">${f.imagem?`<div class="img" data-ver="${esc(f.id)}" data-fid="${esc(f.id)}" data-thumb="${esc(f.thumb)}" style="width:36px;height:36px;border-radius:8px;flex:none">${IMG[f.id]?`<img src="${IMG[f.id]}" alt="">`:''}</div>`:`<div class="ext ${extClasse(f)}">${esc(extDe(f.arquivo||f.nome,f.tipo))}</div>`}
      <div class="tx"><div class="t" title="${esc(f.nome)}">${esc(f.nome)}</div><div class="s">${esc(f.quem||'')} · ${rel(f.ts)}${f.tamanho?' · '+tamanho(f.tamanho):''}</div></div>
      <button class="ia" data-baixar="${esc(f.id)}" title="Baixar para a pasta Downloads">${ICON.down}</button></div>`).join('')+'</div>';
  return h+'</div>';
}

// ---------- hoje ----------
function painelHoje(){
  let h=`<div class="rs"><h3>${dataLonga()}</h3></div>`;
  const reun=(D.reunioes||[]).map(r=>({...r,t:new Date(r.inicio_iso||0).getTime()/1000}));
  h+=`<div class="rs"><h3>Reuniões <span class="n">${reun.length}</span></h3>`;
  if(!reun.length) h+=`<p class="muted">Nenhuma reunião hoje.</p>`;
  for(const r of reun){
    const now=agora(), ja = r.t && now>=r.t-600 && now<r.t+3600, passou = r.t && now>=r.t+3600;
    const falta = r.t && r.t>now ? (r.t-now<3600?`em ${Math.max(1,Math.round((r.t-now)/60))} min`:'') : (ja?'agora':'');
    h+=`<div class="meet${ja?' now':''}${passou?' past':''}"><span class="h">${esc(r.inicio)}</span><span class="tx">${esc(r.titulo)}</span>
      ${falta?`<span class="tag">${falta}</span>`:''}${r.url&&!passou?`<button class="btn sm ${ja?'primary':'ghost'}" data-url="${esc(r.url)}">Entrar</button>`:''}</div>`;
  }
  h+=`</div>`;
  const proms=promessasItens();
  if(proms.length) h+=`<div class="rs"><h3>Você prometeu <span class="n">${proms.length}</span></h3>${proms.map(linhaPromessaP).join('')}</div>`;
  const todas=todasTarefas().filter(t=>t.tipo!=='prometi');
  const tar=todas.map(t=>({...t,pi:prazoInfo(t.prazo)})).filter(t=>!feito(t.key)&&!adiado(t.key,0)).sort((a,b)=>a.pi.ord-b.pi.ord);
  const feitas=todas.filter(t=>feito(t.key) && (agora()-D.feitos[t.key])<86400);
  h+=`<div class="rs"><h3>Tarefas <span class="n">${tar.length}</span></h3>`;
  if(!tar.length) h+=`<p class="muted">${seguidas().length?'Nenhuma tarefa sua nas conversas acompanhadas.':'As suas tarefas aparecem aqui quando o Claude acompanha conversas: ele separa o que é seu, com prazo.'}</p>`;
  let g='';
  for(const t of tar){ if(t.pi.grupo!==g){ g=t.pi.grupo; h+=`<div class="tgrp">${g}</div>`; } h+=linhaTarefa(t,true); }
  if(feitas.length) h+=`<div class="tgrp">Feitas</div>`+feitas.map(t=>linhaTarefa(t,true)).join('');
  return h+`</div>`;
}

// ======================================================================
// paleta "Acompanhar com o Claude" (e ir para qualquer conversa)
// ======================================================================
const LINK_RE=/https?:\/\/[\w.-]+\.slack\.com\/archives\/([CDG][A-Z0-9]+)\/p(\d{10})(\d{6})(?:\S*?[?&]thread_ts=(\d+\.\d+))?/;
function abrirPal(){ $('#pal').classList.add('on'); $('#pq').value=''; UI.palIdx=0; renderPal(); setTimeout(()=>$('#pq').focus(),10); send({action:'recentes'}); }
function fecharPal(){ $('#pal').classList.remove('on'); }
function palItens(){
  const q=$('#pq').value.trim(); const lk=q.match(LINK_RE);
  if(lk) return [{link:true, channel:lk[1], ts:lk[2]+'.'+lk[3], thread_ts:lk[4]||null}];
  const segIds=new Set(seguidas().filter(c=>!c.thread_ts).map(c=>c.channel||c.k));
  const ql=semAcento(q);
  return (D.recentes||[]).filter(r=>!ql||semAcento(r.label).includes(ql)).sort((a,b)=>(b.latest||0)-(a.latest||0)).slice(0,60).map(r=>({...r,ja:segIds.has(r.id)}));
}
function renderPal(){
  const it=palItens(); UI.palIdx=Math.max(0,Math.min(UI.palIdx, it.length-1));
  $('#plist').innerHTML = it.length ? it.map((r,i)=> r.link
    ? `<div class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}"><div class="av sm">${ICON.thread}</div><div class="tx">Acompanhar a mensagem deste link <span class="muted">· ${r.thread_ts?'resposta numa thread':'mensagem'}</span></div></div>`
    : `<div class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}">${avatar(r.tipo==='dm'?r.avatar:null,r.label,'sm',r.tipo==='dm'?'':r.tipo)}<div class="tx" style="font-weight:${r.unread?600:400}">${esc(r.label)}</div>
       ${r.ja?'<span class="tag">acompanhando</span>':`<span class="tag">${rel(r.latest)}</span>`}</div>`).join('')
    : `<div class="side-empty">${(D.recentes||[]).length?'Nada encontrado. Também dá para colar o link de uma mensagem do Slack.':'Carregando as suas conversas do Slack…'}</div>`;
  const s=$('#plist .pi.sel'); if(s) s.scrollIntoView({block:'nearest'});
}
function escolherPal(i){
  const r=palItens()[i]; if(!r) return;
  fecharPal();
  if(r.link){ send({action:'seguir',channel:r.channel,ts:r.ts,thread_ts:r.thread_ts}); toast('O Claude está lendo a conversa'); return; }
  if(!r.ja){ send({action:'seguir',channel:r.id,name:r.label}); toast('O Claude está lendo '+r.label); }
  abrirChat(r.id);
}
