"use strict";
// ======================================================================
// modo líder: a sua equipe, a página de cada pessoa e arrastar pessoas
// (contrato em docs/caderno-ritmo-lider.md, parte 3)
// ======================================================================
function liderOn(){ return !!(D && cfg().modo_lider); }
function equipe(){ return (D && D.equipe) || []; }
function naEquipe(uid){ return equipe().some(p=>p.id===uid); }
function dadosDe(uid){ return ((D && D.equipe_dados) || {})[uid] || null; }
// "a Bia" / "da Bia" / "dela": o Fio não sabe o gênero; nome terminado em "a" leva o artigo, os outros ficam sem ("Rui")
function ehA(pn){ return /a$/i.test(semAcento(String(pn||'').trim())); }
function aNome(pn){ return (ehA(pn)?'a ':'')+pn; }
function daNome(pn){ return (ehA(pn)?'da ':'de ')+pn; }
function infoPessoa(uid){
  const p=pessoaPorId(uid) || {id:uid, nome:uid, avatar:null};
  const i=(dadosDe(uid)||{}).info||{};
  return {...p, cargo:i.cargo||'', status:i.status||'', emoji:i.status_emoji||'', ate:Number(i.status_ate||0), presenca:i.presenca||null};
}
function pessoaPorNome(nome){
  const n=semAcento(String(nome||'').replace(/^@/,'').trim()); if(!n) return null;
  return equipe().find(p=>semAcento(p.nome)===n) || ESC.usuarios.find(u=>semAcento(u.nome)===n) || null;
}
// a mensagem direta com a pessoa, se ela aparece nas suas conversas
function dmDe(uid){
  const rec=(D.recentes||[]).filter(r=>r.tipo==='dm');
  const r=rec.find(r=>r.user===uid); if(r) return r;
  const p=pessoaPorId(uid); if(!p) return null;
  const n=semAcento(p.nome); return rec.find(r=>semAcento(String(r.label||'').replace(/^@/,''))===n) || null;
}
function uidDaDM(r){
  if(r.user) return r.user;
  const p=pessoaPorNome(r.label); return p ? p.id : null;
}

// ---------- entregas: as tarefas dos cadernos em que a pessoa é a dona ----------
function tarefasCaderno(){
  const out=[];
  for(const c of seguidas()) for(const t of ((c.caderno||{}).tarefas||[])) out.push({c, t});
  return out;
}
function tarefaAberta(k, t){ return t.status!=='feita' && !feito(chaveTar(k,t)) && !(t.tipo==='pedi' && feito(chaveAg(k,t))); }
function entregaItem(c, t){ return {...t, chave:c.k, conv:c.name, key:chaveTar(c.k,t), pi:prazoInfo(t.prazo), alvo:alvoOrigem(c, t.origem)}; }
function entregasDe(uid){
  return tarefasCaderno().filter(({c,t})=>t.dono_id===uid && tarefaAberta(c.k,t)).map(({c,t})=>entregaItem(c,t)).sort((a,b)=>a.pi.ord-b.pi.ord);
}
function concluidasDe(uid){
  const desde=agora()-7*86400, out=[];
  for(const {c,t} of tarefasCaderno()){
    if(t.dono_id!==uid) continue;
    const f=D.feitos||{}, marcada=f[chaveTar(c.k,t)] || (t.tipo==='pedi' && f[chaveAg(c.k,t)]);
    const quando = t.status==='feita' ? Number(t.feita_em||0) : Number(marcada||0);
    if(quando>=desde) out.push({...entregaItem(c,t), quando, porVoce:t.status!=='feita', alvoProva:t.prova?alvoOrigem(c,t.prova):null});
  }
  return out.sort((a,b)=>b.quando-a.quando);
}

// ---------- como a pessoa está: uma palavra e uma cor ----------
function emReuniao(i){ return /reuni|meeting|\bcall\b|chamada|huddle/.test(semAcento(i.status)) || /calendar|date|headphones|telephone|phone/.test(i.emoji||''); }
// evento da agenda dela acontecendo agora (os mesmos horários do painel Hoje)
function reuniaoAgora(uid){
  const now=agora();
  return (D.reunioes||[]).filter(r=>r.pessoa===uid).find(r=>{ const t=new Date(r.inicio_iso||0).getTime()/1000, f=r.fim_iso?new Date(r.fim_iso).getTime()/1000:t+1800; return t && now>=t && now<f; }) || null;
}
function fimReuniao(r){ return r.fim_iso ? new Date(r.fim_iso).getTime()/1000 : new Date(r.inicio_iso).getTime()/1000+1800; }
// o que a varredura achou dela, sem o que você já marcou como feito/resolvido
function varreduraDe(uid){
  const d=dadosDe(uid)||{};
  const proms=(d.promessas||[]).filter(p=>!feito(p.key));
  const esperam=(d.esperam||[]).filter(x=>!feito(x.key) && !feito(okKey(x))).sort((a,b)=>Number(a.desde)-Number(b.desde));
  const espera=(d.espera||[]).filter(x=>!feito(x.key) && !feito('ok:'+x.key+':'+x.ts)).sort((a,b)=>Number(a.ts)-Number(b.ts));
  return {proms, esperam, espera};
}
function statusPessoa(uid){
  const d=dadosDe(uid), ent=entregasDe(uid), i=infoPessoa(uid);
  const atr=ent.filter(t=>t.pi.cls==='late').length;
  if(atr) return {cls:'err', txt:atr+(atr>1?' atrasadas':' atrasada'), peso:3, dica:atr>1?atr+' entregas passaram do prazo':'Uma entrega passou do prazo'};
  const trav=varreduraDe(uid).espera.filter(x=>agora()-Number(x.ts)>4*3600).length;
  if(trav) return {cls:'warn', txt:'travada', peso:2, dica:'Espera resposta de alguém há mais de 4 horas'};
  if(i.status && emReuniao(i)) return {cls:'muted', txt:curto(i.status,16), peso:1, dica:i.status+(i.ate>agora()?' até '+hhmm(i.ate):'')};
  const ra=reuniaoAgora(uid);
  if(ra) return {cls:'muted', txt:'em reunião', peso:1, dica:'Em reunião até '+hhmm(fimReuniao(ra))+': '+(ra.titulo||'')};
  if(!d) return {cls:'muted', txt:'lendo…', peso:0, dica:'O Fio está lendo os canais em que vocês dois estão'};
  return {cls:'ok', txt:'em dia', peso:0, dica:ent.length?(ent.length>1?ent.length+' entregas abertas, nenhuma atrasada':'Uma entrega aberta, no prazo'):'Nenhuma entrega atrasada'};
}
function estHTML(st){ return `<span class="est ${st.cls}" title="${esc(st.dica)}"><span class="dot ${st.cls}"></span>${esc(st.txt)}</span>`; }

// ---------- pôr e tirar da equipe ----------
function addEquipe(p){
  if(!p || !p.id) return;
  if(p.id===meId()){ toast('Você já é quem lidera a equipe'); return; }
  const nome=p.nome || (pessoaPorId(p.id)||{}).nome || 'A pessoa';
  if(naEquipe(p.id)){ toast(nome+' já está na sua equipe', [{t:'Ver', fn:()=>selecionar('p:'+p.id)}]); return; }
  send({action:'equipe_add', id:p.id, nome, avatar:p.avatar||null});
  D.equipe=equipe().concat([{id:p.id, nome, avatar:p.avatar||null}]);
  UI.fechadas.equipe=false;
  toast(nome+' entrou na sua equipe', [{t:'Ver', fn:()=>selecionar('p:'+p.id)}]);
  renderSide(); if(!UI.sel || UI.sel==='ajustes' || UI.sel==='p:'+p.id) renderMain();
  if($('#pal').classList.contains('on')) renderPal();
}
function tirarEquipe(uid){
  const p=equipe().find(x=>x.id===uid); if(!p) return;
  send({action:'equipe_remover', id:uid});
  D.equipe=equipe().filter(x=>x.id!==uid);
  const nome=p.nome;
  toast(nome+' saiu da sua equipe no Fio', [{t:'Desfazer', fn:()=>addEquipe(p)}]);
  if(UI.sel==='p:'+uid) selecionar(null); else render(D);
}
function abrirDM(uid){
  const r=dmDe(uid), nome=infoPessoa(uid).nome;
  if(r){ abrirChat(r.id); return; }
  if(!D.slack_ok){ toast('O Slack não está conectado ao Fio'); return; }
  send({action:'abrir_dm', id:uid});
  toast('Abrindo a conversa com '+primeiroNome(nome)+'…');
}
function abriuDM(r){
  const nome=infoPessoa(r.uid).nome;
  if(r.ok && r.channel){
    DMNOME[r.channel]='@'+nome;
    abrirChat(r.channel); send({action:'recentes'});
    return;
  }
  // não deu para abrir aqui: abre no app do Slack
  const t=D.me && D.me.teamId;
  if(t){ send({action:'abrir', url:`slack://user?team=${encodeURIComponent(t)}&id=${encodeURIComponent(r.uid)}`}); toast('Não consegui abrir aqui ('+(r.error||'erro')+'). Abrindo a conversa com '+primeiroNome(nome)+' no Slack'); }
  else toast('Não consegui abrir a conversa com '+nome+': '+(r.error||'erro'));
}

// ---------- lateral: "Minha equipe" (também é onde se soltam as pessoas) ----------
function itemPessoa(p){
  const i=infoPessoa(p.id), st=statusPessoa(p.id), sel=UI.sel==='p:'+p.id?' sel':'';
  const av=i.avatar||p.avatar;
  const ci=av ? `<span class="ci"><img src="${esc(av)}" alt="" draggable="false" onerror="this.parentNode.textContent='${esc(iniciais(i.nome))}'"></span>` : `<span class="ci">${esc(iniciais(i.nome))}</span>`;
  return `<div class="conv pes${sel}" data-sel="p:${esc(p.id)}" title="${esc(i.nome)}${i.cargo?' · '+esc(i.cargo):''}" ${attrPessoa(p.id,i.nome,av)}>${ci}<span class="nm">${esc(i.nome)}</span>${estHTML(st)}</div>`;
}
function secaoEquipe(){
  if(!liderOn()) return '';
  const eq=equipe().filter(p=>casa(p.nome));
  if(UI.q && !eq.length) return '';
  const add=`<button class="add" data-act="pal-pessoas" title="Escolher quem faz parte da sua equipe">${ICON.plus}</button>`;
  const corpo = eq.length ? eq.map(itemPessoa).join('')
    : `<div class="side-empty">Arraste uma pessoa para cá ou clique no <b>+</b>. Dá para arrastar o nome de quem escreveu uma mensagem ou uma conversa da lateral.</div>`;
  return `<div class="zona${UI.zona?' sobre':''}" data-zona="equipe">`+secao('equipe','Minha equipe', eq.length||null, corpo, add, ICON.users)+
    `<div class="zona-dica">${ICON.plus}<span>Solte para pôr na equipe</span></div></div>`;
}

// ---------- início: "Sua equipe" ----------
function blocoEquipeInicio(){
  if(!liderOn() || !equipe().length) return '';
  const linhas=equipe().map((p,ord)=>({p, ord, st:statusPessoa(p.id)})).sort((a,b)=>b.st.peso-a.st.peso || a.ord-b.ord);
  return `<div class="sec-t">Sua equipe <span class="n">${linhas.length}</span></div>`+linhas.map(({p,st})=>{
    const i=infoPessoa(p.id), ent=entregasDe(p.id), d=dadosDe(p.id)||{};
    const partes=[];
    if(ent.length) partes.push(ent.length>1?ent.length+' entregas abertas':'1 entrega aberta');
    const prox=ent.find(t=>t.prazo && t.pi.cls!=='late'); if(prox) partes.push('próxima: '+prox.pi.txt);
    const esp=varreduraDe(p.id).esperam.length; if(esp) partes.push(esp>1?esp+' pedidos sem resposta':'1 pedido sem resposta');
    if(!partes.length) partes.push(d.ultima&&d.ultima.ts ? 'última mensagem '+haQuanto(d.ultima.ts) : dadosDe(p.id) ? 'nada aberto' : 'o Fio está lendo os canais');
    return `<div class="lin" data-sel="p:${esc(p.id)}">${avatar(i.avatar,i.nome)}<div class="tx"><div class="a"><b>${esc(i.nome)}</b>${i.cargo?` <span class="muted">· ${esc(i.cargo)}</span>`:''}</div>
      <div class="b">${esc(partes.join(' · '))}</div></div><div class="w">${estHTML(st)}</div></div>`;
  }).join('');
}

// ======================================================================
// página da pessoa
// ======================================================================
function linhaEntrega(t){
  const k=registrar('entrega', {...t, ok:t.key, key:'ent:'+t.key}), ct=contagem(t.prazo);
  // de onde saiu: "pedido por você · ontem 20:43", ou "mensagem de Bia · 14:32" quando foi ela mesma que disse
  const o=t.origem, propria=o && o.de && t.dono && semAcento(primeiroNome(o.de))===semAcento(primeiroNome(t.dono));
  const de=o&&o.de ? (propria?'mensagem de ':'pedido por ')+[nomeCurtoDe(o.de), quandoCurto(o.ts)].filter(Boolean).join(' · ') : '';
  return `<div class="lin" data-item="${esc(k)}" data-it="abrir"${o&&o.texto?` title="${esc(curto(textoPlano(o.texto),200))}"`:''}><div class="av"><span class="pzi ${ct.cls}" style="border-radius:50%;transform:none"></span></div>
    <div class="tx"><div class="a">${esc(t.texto)}</div><div class="b">${esc(label(t.conv))}${de?' · '+esc(de):''}${t.bloqueante?' · <span class="warn">bloqueante</span>':''}</div></div>
    <div class="w"><span class="${ct.cls}">${esc(ct.txt)}</span></div>
    <div class="acts"><button class="btn sm" data-it="abrir">Ver conversa</button><button class="btn sm ghost" data-it="resolver" title="Marcar como entregue">${ICON.check} Entregue</button></div></div>`;
}
function linhaPromDela(p){
  const k=registrar('pprom', {...p, ok:p.key, key:'pp:'+p.key, alvo:{channel:p.channel, thread:p.thread_ts||null, msg:p.ts||null}}), ct=contagem(p.prazo);
  return `<div class="lin" data-item="${esc(k)}" data-it="abrir" ${p.mensagem?`title="${esc(textoPlano(p.mensagem))}"`:''}><div class="av"><span class="pzi ${ct.cls}"></span></div>
    <div class="tx"><div class="a">${esc(p.texto)}</div><div class="b">disse em ${esc(label(p.label))}${p.ts?' · '+esc(quandoCurto(p.ts)):''}</div></div>
    <div class="w"><span class="${ct.cls}">${esc(ct.txt)}</span></div>
    <div class="acts"><button class="btn sm" data-it="abrir">Ver conversa</button><button class="btn sm ghost" data-it="resolver" title="Marcar como entregue">${ICON.check} Entregue</button></div></div>`;
}
function linhaEsperamDela(x){
  const eu=x.de_id && x.de_id===meId();
  const i={desde:Number(x.desde||x.ultima_ts||agora()), n:x.n||1, pessoas:x.pessoas||[], de:eu?'Você':(x.de||'Alguém')};
  const k=registrar('pesp', {key:'pe:'+x.key, alvo:{channel:x.channel, thread:x.thread_ts||null, msg:x.ultima_ts||null}});
  const cl=calor(i.desde,i.n), cb=cobrou(i), onde=x.tipo==='dm'?'mensagem direta':label(x.label);
  return `<div class="lin" data-item="${esc(k)}" data-it="abrir">${avatar(x.avatar,i.de,'',null,eu?'':attrPessoa(x.de_id,x.de,x.avatar))}
    <div class="tx"><div class="a"><b>${esc(eu?'Você':quemEspera(i).nome)}</b> <span class="muted">· ${esc(onde)}${x.titulo?' › '+esc(x.titulo):''}</span></div><div class="b">${esc(textoPlano(x.texto))}</div></div>
    <div class="w"><span class="${cl}">${espera(i.desde)}</span>${cb?`<span class="c ${cl}">${cb}</span>`:''}</div>
    <div class="acts"><button class="btn sm" data-it="abrir">Ver conversa</button></div></div>`;
}
function linhaEsperaDela(x, pn){
  const k=registrar('pesd', {key:'pd:'+x.key, alvo:{channel:x.channel, thread:x.thread_ts||null, msg:x.ts||null}});
  const desde=Number(x.ts||agora()), cl=agora()-desde>4*3600?'quente':'', u=pessoaPorNome(x.quem);
  const onde=x.tipo==='dm'?'mensagem direta':label(x.label);
  return `<div class="lin" data-item="${esc(k)}" data-it="abrir">${avatar(u&&u.avatar, x.quem||onde, '', x.quem?null:'canal')}
    <div class="tx"><div class="a"><b>${esc(x.quem||'Ninguém respondeu')}</b> <span class="muted">· ${esc(onde)}</span></div><div class="b">${esc(pn)}: ${esc(textoPlano(x.texto))}</div></div>
    <div class="w"><span class="${cl}">${espera(desde)}</span><span class="c">sem resposta</span></div>
    <div class="acts"><button class="btn sm" data-it="abrir">Ver conversa</button></div></div>`;
}
function linhaConcluida(t){
  const al=t.alvoProva||t.alvo;
  return `<div class="lin" ${attrAlvo(al)}><div class="av" style="color:var(--ok)">${ICON.check}</div>
    <div class="tx"><div class="a">${esc(t.texto)}</div><div class="b">${t.prova?esc(provaTxt(t.prova)):'marcada por você'} · ${esc(label(t.conv))}</div></div>
    <div class="w">${esc(rel(t.quando))}</div></div>`;
}
function renderPessoa(M, uid){
  if(!liderOn()){ UI.sel=null; guardar(); return renderInicio(M); }
  manterRolagem(M, ()=>{
  for(const k in ITENS) delete ITENS[k];
  const i=infoPessoa(uid), d=dadosDe(uid), pn=primeiroNome(i.nome)||i.nome, membro=naEquipe(uid);
  const oc=(D.ocupado||{})['p:'+uid];
  const pres = i.presenca==='active' ? '<span class="ok">● online</span>' : i.presenca==='away' ? 'ausente' : '';
  const sub=[i.cargo?esc(i.cargo):'', pres].filter(Boolean).join(' · ') || (membro?'na sua equipe':'fora da sua equipe');
  let x=`<div class="head">${avatar(i.avatar,i.nome,'lg')}<div class="tx"><h1>${esc(i.nome)}</h1><div class="sub">${sub}</div></div><div class="acts">
      <button class="btn sm" data-dm="${esc(uid)}" title="Abrir a conversa direta com ${esc(pn)}">${ICON.thread} Mensagem direta</button>
      ${oc==='resumindo'?`<button class="btn sm" disabled><span class="spin"></span> Resumindo</button>`
        :`<button class="btn sm" data-resumo-pessoa="${esc(uid)}" title="O Claude lê a semana ${esc(daNome(pn))} nos canais que você vê e resume (usa a sua assinatura do Claude)">${ICON.spark} Resumo da semana</button>`}
    </div></div><div class="home pessoa">${avisoConexao()}`;
  // status do Slack: emoji, texto e até quando
  if(i.status || i.emoji){
    const em=i.emoji ? (emojiHTML(i.emoji.replace(/:/g,''))||'') : '';
    x+=`<div class="pst">${em}<span>${esc(i.status||'')}</span>${i.ate>agora()?`<span class="muted">até ${hhmm(i.ate)}</span>`:''}</div>`;
  }
  const ra=reuniaoAgora(uid);
  if(ra && !(i.status && emReuniao(i))) x+=`<div class="pst">${ICON.cal}<span>Em reunião: ${esc(ra.titulo||'')}</span><span class="muted">até ${hhmm(fimReuniao(ra))}</span></div>`;
  if(!d) x+=`<div class="busy-line"><span class="spin"></span>O Fio está lendo os canais em que vocês dois estão. Leva alguns minutos.</div>`;
  // resumo da semana (Claude por clique)
  const rs=d&&d.resumo;
  if(oc==='resumindo') x+=`<div class="sec-t">Resumo da semana</div><div class="busy-line"><span class="spin"></span>O Claude está lendo a semana ${esc(daNome(pn))}…</div>`;
  else if(rs && (rs.texto||rs.erro)) x+=`<div class="sec-t">Resumo da semana <span class="n">${rs.t?haQuanto(rs.t):''}</span></div>`+
    (rs.erro?`<div class="vazio err">${esc(rs.erro)}</div>`:`<div class="body pres">${fmtSlack(rs.texto)}</div>`);
  // agenda
  const reun=(D.reunioes||[]).filter(r=>r.pessoa===uid).map(r=>({...r,t:new Date(r.inicio_iso||0).getTime()/1000})).sort((a,b)=>a.t-b.t);
  x+=`<div class="sec-t">Hoje na agenda <span class="n">${reun.length||''}</span></div>`;
  x+= reun.length ? reun.map(r=>{ const now=agora(), fim=r.fim_iso?new Date(r.fim_iso).getTime()/1000:r.t+1800;
      const ja=r.t && now>=r.t && now<fim, passou=now>=fim;
      return `<div class="meet${ja?' now':''}${passou?' past':''}"><span class="h">${esc(r.inicio||hhmm(r.t))}</span><span class="tx">${esc(r.titulo)}</span>${ja?'<span class="tag">agora</span>':''}</div>`; }).join('')
    : `<div class="vazio">Nada na agenda ${esc(daNome(pn))} hoje. Para ver a agenda ${esc(daNome(pn))} aqui, adicione o calendário ${ehA(pn)?'dela':esc(daNome(pn))} no Thunderbird.</div>`;
  // entregas
  const ent=entregasDe(uid);
  x+=`<div class="sec-t">Entregas <span class="n">${ent.length||''}</span></div>`;
  if(!ent.length) x+=`<div class="vazio">Nenhuma entrega aberta. Quando alguém pede algo para ${esc(aNome(pn))} numa conversa que o Claude acompanha, a entrega aparece aqui com o prazo.</div>`;
  let g='';
  for(const t of ent){ if(t.pi.grupo!==g){ g=t.pi.grupo; x+=`<div class="tgrp">${g}</div>`; } x+=linhaEntrega(t); }
  // o que ela prometeu, quem espera dela, de quem ela espera
  const {proms, esperam, espera}=varreduraDe(uid);
  x+=`<div class="sec-t">Prometeu <span class="n">${proms.length||''}</span></div>`;
  x+= proms.length ? proms.slice().sort((a,b)=>prazoInfo(a.prazo).ord-prazoInfo(b.prazo).ord).map(linhaPromDela).join('')
    : `<div class="vazio">Nada prometido com prazo${d?'':' até agora'}. Quando ${esc(aNome(pn))} escreve algo como “te mando até as 17h”, aparece aqui.</div>`;
  x+=`<div class="sec-t">Pedem para ${esc(aNome(pn))} <span class="n">${esperam.length||''}</span></div>`;
  x+= esperam.length ? esperam.map(linhaEsperamDela).join('') : `<div class="vazio">Ninguém esperando resposta ${esc(daNome(pn))} nos canais que você vê.</div>`;
  x+=`<div class="sec-t">${esc(pn)} está esperando <span class="n">${espera.length||''}</span></div>`;
  x+= espera.length ? espera.map(e=>linhaEsperaDela(e,pn)).join('') : `<div class="vazio">Nenhuma pergunta ${esc(daNome(pn))} sem resposta.</div>`;
  // concluídas nos últimos 7 dias
  const feitas=concluidasDe(uid);
  if(feitas.length) x+=`<div class="sec-t">Concluídas nos últimos 7 dias <span class="n">${feitas.length}</span></div>`+feitas.slice(0,8).map(linhaConcluida).join('');
  // rodapé
  const u=d&&d.ultima;
  const linhaUlt=[u&&u.ts?`Última mensagem ${haQuanto(u.ts)}${u.label?' em '+esc(label(u.label)):''}`:'', d&&d.msgs_hoje!=null?d.msgs_hoje+(d.msgs_hoje===1?' mensagem hoje':' mensagens hoje'):'',
    d&&d.atualizado?'atualizado '+haQuanto(d.atualizado):''].filter(Boolean).join(' · ');
  x+=`<div class="pfim">${linhaUlt?`<div>${linhaUlt}</div>`:''}
    <div>O Fio só vê os canais e grupos em que você está. Conversas ${esc(daNome(pn))} com outras pessoas fora deles não aparecem aqui.</div>
    <div class="row">${membro?(armado('tirar:'+uid)?`<button class="btn sm ghost" data-tirar="${esc(uid)}" style="color:var(--warn)">${ICON.x} Clique de novo para tirar</button>`
      :`<button class="btn sm ghost" data-tirar="${esc(uid)}" title="${esc(pn)} sai da sua equipe no Fio. Ninguém é avisado.">${ICON.x} Tirar da equipe</button>`)
      :`<button class="btn sm" data-pequipe="${esc(uid)}">${ICON.plus} Pôr na equipe</button>`}</div></div>`;
  M.innerHTML=x+'</div>';
  });
}

// ======================================================================
// arrastar pessoas para "Minha equipe"
// ======================================================================
const ARR = {p:null, t:0, adiado:{}};
function zonaDe(e){ return e.target && e.target.closest ? e.target.closest('[data-zona="equipe"]') : null; }
function marcarZona(z){ UI.zona=!!z; $$('[data-zona="equipe"]').forEach(x=>x.classList.toggle('sobre', x===z)); }
// redesenhar a lateral ou a tela no meio de um arrasto troca o elemento arrastado e o WebKit cancela o arrasto:
// o redesenho espera a pessoa soltar (ou 10 s sem notícia do arrasto, por segurança)
function arrastando(qual, args){
  if(!ARR.p) return false;
  if(Date.now()-ARR.t>10000){ fimArrasto(); return false; }
  ARR.adiado[qual]=args; return true;
}
function fimArrasto(){
  ARR.p=null; document.body.classList.remove('arr-pessoa'); marcarZona(null);
  const a=ARR.adiado; ARR.adiado={};
  if(a.side) renderSide();
  if(a.main) renderMain(...a.main);
}
document.addEventListener('dragstart', e=>{
  const el=e.target && e.target.closest && e.target.closest('[data-arr-id]');
  if(!el || !liderOn()) return;
  const p={id:el.dataset.arrId, nome:el.dataset.arrNome||'', avatar:el.dataset.arrAv||null};
  ARR.p=p; ARR.t=Date.now();
  try{ e.dataTransfer.setData('text/x-fio-pessoa', JSON.stringify(p)); e.dataTransfer.setData('text/plain', p.nome); e.dataTransfer.effectAllowed='copy'; }catch(_){}
  const g=$('#arrimg');
  if(g){ g.innerHTML=avatar(p.avatar,p.nome,'xs')+`<span>${esc(p.nome)}</span>`; try{ e.dataTransfer.setDragImage(g, 14, 14); }catch(_){} }
  // só depois do dragstart: a dica muda a altura da lateral, e mexer no layout durante o dragstart faz o WebKit cancelar o arrasto
  setTimeout(()=>{ if(ARR.p===p) document.body.classList.add('arr-pessoa'); }, 0);
});
document.addEventListener('dragend', fimArrasto);
// se o elemento arrastado sumiu da tela no meio do caminho, o "dragend" não chega: o primeiro movimento do mouse limpa
document.addEventListener('mousemove', e=>{ if(ARR.p && !e.buttons && Date.now()-ARR.t>500) fimArrasto(); });
document.addEventListener('dragenter', e=>{ if(!ARR.p) return; ARR.t=Date.now(); const z=zonaDe(e); if(z) e.preventDefault(); marcarZona(z); });
document.addEventListener('dragover', e=>{ if(!ARR.p) return; ARR.t=Date.now(); const z=zonaDe(e); if(z){ e.preventDefault(); e.dataTransfer.dropEffect='copy'; } marcarZona(z); });
document.addEventListener('drop', e=>{
  if(!ARR.p) return;
  const z=zonaDe(e), p=ARR.p;
  // limpa depois dos outros "drop" (o de arquivos, em eventos.js, ainda vê que era uma pessoa)
  setTimeout(fimArrasto, 0);
  if(z){ e.preventDefault(); addEquipe(p); }
});
