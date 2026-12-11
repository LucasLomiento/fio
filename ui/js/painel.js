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
  // o número da aba Hoje: só o que vence hoje ou já atrasou
  const tar=tarefasAbertas().filter(t=>paraHoje(t.pi.grupo)).length+promessasItens().filter(p=>paraHoje(p.pi.grupo)).length;
  tabs.push(['hoje', ICON.cal+' Hoje'+(tar?` <span class="n" title="Vencem hoje ou estão atrasadas">${tar}</span>`:'')]);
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
  const pi=prazoInfo(t.prazo), done=feito(t.key), sc=D.seguidas[t.chave];
  const al=mostrarConv && sc ? alvoSeg({...sc, k:t.chave}) : null;
  const ao=t.origem && sc ? alvoOrigem({...sc, k:t.chave}, t.origem) : null;
  return `<div class="task${done?' done':''}"><div class="ck" data-tar="${esc(t.key)}" title="${done?'Desmarcar':'Marcar como feita'}">${done?ICON.check:''}</div>
    <div class="tx"><div class="tt">${esc(t.texto)}</div><div class="meta">
    ${pi.txt&&!done?`<span class="${pi.cls}">${pi.txt}</span>`:''}${t.bloqueante&&!done?'<span class="warn">bloqueante</span>':''}
    ${al?`<a ${attrAlvo(al)}>${esc(label(t.conv))}</a>`:''}
    ${t.prazo&&!done&&D.tem_lembrete?`<a data-lembrar="${esc(t.key)}" title="Criar um lembrete no sino da barra">lembrar</a>`:''}
    ${ao?`<a ${attrAlvo(ao)} title="Ver a mensagem: ${esc(curto(textoPlano(t.origem.texto),140))}">${esc(origemTxt(t))}</a>`:''}</div></div></div>`;
}
// de onde saiu a tarefa: "pedido de Rui · ontem 23:50", "você prometeu · 14:32"
function origemTxt(t){
  const o=t.origem||{}, q=quandoCurto(o.ts), eu=ehEu(o.de);
  const quem = t.tipo==='pediram' && !eu ? 'pedido de '+primeiroNome(o.de) : t.tipo==='prometi' || eu ? 'você '+(t.tipo==='prometi'?'prometeu':'escreveu') : 'de '+primeiroNome(o.de);
  return quem+(q?' · '+q:'');
}
// "8 mensagens novas · o Claude lê quando a conversa acalmar (no máximo às 14:32)"
// o Claude falhou 3 vezes seguidas nesta conversa: o Fio parou de tentar sozinho
function parou(c){ return !!(c.ritmo && c.ritmo.motivo==='parou'); }
function parouHTML(c){
  const r=c.ritmo||{}, n=r.n>1 ? r.n+' mensagens novas' : r.n ? '1 mensagem nova' : 'Mensagens novas', f=Number(c.falhas||3);
  return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="O Claude tenta ler de novo agora">${ICON.spark} Ler agora</button></div>
    <div class="l2">O Claude não conseguiu ler esta conversa ${f} vezes; o Fio parou de tentar sozinho. Clique em Ler agora para tentar de novo.</div></div>`;
}
function ritmoHTML(c, oc){
  const r=c.ritmo, pausa=pausaClaude();
  if(oc) return '';
  if(parou(c)) return parouHTML(c);
  if(c.analise_pendente) return '';
  // limite do plano sem mensagem nova: só a frase, no mesmo lugar
  if(!r || !r.n) return pausa ? `<div class="ritmo"><div class="l2">${frasePausa(Number(pausa.ate))}</div></div>` : '';
  const n=r.n>1 ? r.n+' mensagens novas' : '1 mensagem nova';
  const ate=Number(r.ate||0);
  if(r.motivo==='limite' || pausa) return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="O Claude tenta ler agora (pode recusar de novo até o limite voltar)">${ICON.spark} Ler agora</button></div><div class="l2">${frasePausa(Number((pausa&&pausa.ate)||ate))}</div></div>`;
  const quando = r.motivo==='falhou' ? (ate && ate>agora()+60 ? 'o Claude não conseguiu ler; tenta de novo às '+hhmm(ate) : 'o Claude tenta de novo em instantes')
    : ate && ate<=agora()+30 ? 'o Claude lê em instantes'
    : 'o Claude lê quando a conversa acalmar'+(ate?` (no máximo às ${hhmm(ate)})`:'');
  return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="O Claude lê as mensagens novas agora, sem esperar">${ICON.spark} Ler agora</button></div><div class="l2">${cap(quando)}.</div></div>`;
}
// o que você pediu a alguém: marque quando receber
function linhaAguardo(c, x){
  const key=chaveAg(c.k, x), done=feito(key), pi=prazoInfo(x.prazo);
  const ao=x.origem ? alvoOrigem(c, x.origem) : null;
  return `<div class="task${done?' done':''}"><div class="ck" data-tar="${esc(key)}" title="${done?'Desmarcar':'Já recebi'}">${done?ICON.check:''}</div>
    <div class="tx"><div class="tt">${esc(x.o_que)}</div><div class="meta"><span class="fg">${esc(x.quem||'?')}</span>
    ${pi.txt&&!done?`<span class="${pi.cls}">${pi.txt}</span>`:''}
    ${ao?`<a ${attrAlvo(ao)} title="Ver a mensagem em que você pediu">pedido ${esc(quandoCurto(x.origem.ts))}</a>`:x.desde?`<span>pedido ${esc(quandoCurto(x.desde))}</span>`:''}</div></div></div>`;
}
// tarefa de outra pessoa na conversa ("Caio · entregar a migração · 15/12"): quem é da sua equipe aparece marcado
function linhaOutro(c, x){
  const key=chaveTar(c.k, x), done=feito(key), pi=prazoInfo(x.prazo);
  const ao=x.origem ? alvoOrigem(c, x.origem) : null, eq=liderOn() && x.quem_id && naEquipe(x.quem_id);
  const o=x.origem||{}, propria=o.de && semAcento(primeiroNome(o.de))===semAcento(primeiroNome(x.quem));
  const de=o.de ? (propria?'disse ':'pedido de '+nomeCurtoDe(o.de)+' ')+quandoCurto(o.ts) : '';
  return `<div class="task${done?' done':''}"><div class="ck" data-tar="${esc(key)}" title="${done?'Desmarcar':'Marcar como feita'}">${done?ICON.check:''}</div>
    <div class="tx"><div class="tt">${esc(x.texto)}</div><div class="meta"><span class="fg"${eq?` data-sel="p:${esc(x.quem_id)}" style="cursor:pointer" title="Da sua equipe: ver a página"`:''}>${esc(nomeCurtoDe(x.quem,true)||'?')}${eq?' · sua equipe':''}</span>
    ${x.para?`<span>para ${esc(nomeCurtoDe(x.para))}</span>`:''}${pi.txt&&!done?`<span class="${pi.cls}">${pi.txt}</span>`:''}${x.bloqueante&&!done?'<span class="warn">bloqueante</span>':''}
    ${ao&&de?`<a ${attrAlvo(ao)} title="Ver a mensagem: ${esc(curto(textoPlano(o.texto),140))}">${esc(de)}</a>`:''}</div></div></div>`;
}
// concluída pelo Claude, com a mensagem que mostrou (e "Desfazer" se ele se enganou)
function linhaFeitaClaude(c, f){
  const p=f.prova, ap=p ? alvoOrigem(c, p) : null;
  const dono=f.dono&&f.dono!=='eu'&&!(p&&semAcento(p.de)===semAcento(f.dono)) ? 'de '+primeiroNome(f.dono)+' · ' : '';
  return `<div class="task done feita-claude"><div class="ck fixo" title="Concluída pelo Claude">${ICON.check}</div>
    <div class="tx"><div class="tt">${esc(f.texto)}</div><div class="meta uma">
    ${ap?`<a class="prova" ${attrAlvo(ap)} title="${esc(provaTxt(p))}">${esc(dono+provaTxt(p))}</a>`:dono?`<span class="prova">${esc(dono.slice(0,-3))}</span>`:'<span class="prova"></span>'}
    <a data-reabrir="${esc(c.k)}" data-id="${esc(f.id)}" title="Não foi feita: a tarefa volta para a lista e o Claude não conta mais essa mensagem">Desfazer</a></div></div></div>`;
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
    const segTh=th?[]:threadsSeguidas(ch);
    const jaTh=segTh.length ? `<div class="rs"><p class="muted" style="font-size:12.5px;margin-bottom:4px">O Claude já acompanha ${segTh.length>1?segTh.length+' threads':'uma thread'} desta conversa.</p>
      <div class="row" style="margin-left:-9px">${segTh.map(t=>`<button class="btn sm ghost" data-thread="${esc(t.thread_ts)}">${ICON.thread} ${segTh.length>1?esc(curto(tituloThread(t),36)):'Abrir a thread'}</button>`).join('')}</div></div>` : '';
    return jaTh+`<div class="cta">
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
      : parou(c) ? parouHTML(c)
      : c.analise_pendente?`<p>Tem mensagens novas que o Claude ainda não leu.</p><button class="btn sm primary" data-analisar="${esc(c.k)}">${ICON.spark} Ler agora</button>`
      : ritmoHTML(c, oc) || '<div class="busy-line">Esperando o Claude ler a conversa…</div>'}</div>`;
    return h+pararHTML(c);
  }
  if(c.analise_pendente && !oc && !parou(c)) h+=`<div class="aviso" style="margin:12px 0 0"><div class="tx"><div class="a">Mensagens novas</div><div class="b">O Claude ainda não leu.</div></div><button class="btn sm" data-analisar="${esc(c.k)}">${ICON.spark} Ler agora</button></div>`;
  if(oc==='lendo') h+=`<div class="busy-line" style="padding-top:12px"><span class="spin"></span>Lendo as novidades…</div>`;
  h+=`<div class="rs"><h3>Resumo <span class="r">${a.prioridade==='alta'?'<span class="prio alta">PRIORIDADE ALTA</span> · ':''}${haQuanto(c.lido_claude_em||c.atualizado)}</span></h3><p>${esc(a.resumo)}</p>${ritmoHTML(c, oc)}</div>`;
  if(pendente(c) && a.pergunta){
    h+=`<div class="rs"><h3>Esperam de você</h3><p class="ask">${esc(a.pergunta)}</p>
      <div class="row"><button class="btn sm" data-claude="escrever" data-onde="${c.thread_ts&&th?'thread':'main'}">${ICON.spark} Escrever pra mim</button><button class="btn sm ghost" data-pend="${esc(chavePend(c))}">${ICON.check} Já resolvi</button></div></div>`;
  }
  if(a.assunto && a.assunto.trim()!==String(a.resumo||'').trim()) h+=`<div class="rs"><h3>Do que se trata</h3><p>${esc(a.assunto)}</p></div>`;
  const dec=a.decisoes||[];
  if(dec.length) h+=`<div class="rs"><h3>Decisões <span class="n">${dec.length}</span></h3>${dec.map(d=>`<div class="dec"><span class="d">${esc(d.data||(d.ts?quandoCurto(d.ts):''))}</span><span class="t">${esc(d.texto)}</span></div>`).join('')}</div>`;
  const ts=tarefasDe(c);
  h+=`<div class="rs"><h3>Suas tarefas aqui <span class="n">${ts.filter(t=>!feito(t.key)).length}</span></h3>`+
     (ts.length ? ts.map(t=>linhaTarefa(t,false)).join('') : `<p class="muted">Nenhuma tarefa sua nesta conversa.</p>`)+`</div>`;
  const ag=a.aguardando_de||[];
  if(ag.length) h+=`<div class="rs"><h3>Esperando dos outros <span class="n">${ag.filter(x=>!feito(chaveAg(c.k,x))).length}</span></h3>${ag.map(x=>linhaAguardo(c,x)).join('')}</div>`;
  // as de quem é da sua equipe primeiro; depois por prazo
  const ou=(a.outros||[]).slice().sort((x,y)=>(liderOn()&&naEquipe(y.quem_id)?1:0)-(liderOn()&&naEquipe(x.quem_id)?1:0) || prazoInfo(x.prazo).ord-prazoInfo(y.prazo).ord);
  if(ou.length) h+=`<div class="rs"><h3>Tarefas de outras pessoas <span class="n">${ou.filter(x=>!feito(chaveTar(c.k,x))).length}</span></h3>${ou.map(x=>linhaOutro(c,x)).join('')}</div>`;
  const fs=a.feitas||[];
  if(fs.length){
    const todas=!!UI.todas['feitas:'+c.k], lim=3;
    h+=`<div class="rs"><h3>Concluídas pelo Claude <span class="n">${fs.length}</span></h3>${(todas?fs:fs.slice(0,lim)).map(f=>linhaFeitaClaude(c,f)).join('')}
      ${fs.length>lim&&!todas?`<a class="lk mais-p" data-todas="feitas:${esc(c.k)}">Mostrar as outras ${fs.length-lim}</a>`:''}</div>`;
  }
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
  const arm=armado('reler:'+c.k);
  const reler = !c.analise ? '' : arm ? `<button class="btn sm ghost" data-reler="${esc(c.k)}" style="color:var(--warn)">${ICON.refresh} Clique de novo para reler</button>`
    : `<button class="btn sm ghost" data-reler="${esc(c.k)}" title="O Claude lê de novo as últimas mensagens, refaz o resumo, o assunto e as decisões e anota as tarefas que faltarem. As que já estão continuam.">${ICON.refresh} Reler do zero</button>`;
  const parar = armado('parar:'+c.k) ? `<button class="btn sm ghost" data-parar="${esc(c.k)}" style="color:var(--warn)">${ICON.stop} Clique de novo para parar</button>`
    : `<button class="btn sm ghost" data-parar="${esc(c.k)}" title="O Claude deixa de ler esta conversa. O resumo e as tarefas somem do Fio.">${ICON.stop} Parar de acompanhar</button>`;
  return `<div class="rs"><div class="row" style="margin-left:-9px">${reler}${parar}</div>
    ${arm?'<p class="nota">Lê as últimas mensagens de novo: refaz o resumo, o assunto e as decisões e anota as tarefas que faltarem. As que já estão continuam.</p>':''}</div>`;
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
  // agenda: a sua; com o modo líder e agendas da equipe no Thunderbird, filtros Eu · Equipe · pessoa
  const agenda=(D.reunioes||[]).map(r=>({...r,t:new Date(r.inicio_iso||0).getTime()/1000}));
  const deles=liderOn() ? [...new Set(agenda.filter(r=>r.pessoa && naEquipe(r.pessoa)).map(r=>r.pessoa))] : [];
  let f=deles.length ? (UI.agenda||'eu') : 'eu';
  if(f!=='eu' && f!=='equipe' && !deles.includes(f)) f='eu';
  const reun=agenda.filter(r=> f==='eu' ? !r.pessoa : f==='equipe' ? deles.includes(r.pessoa) : r.pessoa===f).sort((a,b)=>a.t-b.t);
  h+=`<div class="rs"><h3>Reuniões <span class="n">${reun.length}</span></h3>`;
  if(deles.length){
    const chip=(v,t,av)=>`<button class="pchip${av===undefined?' so':''}${f===v?' on':''}" data-agenda="${esc(v)}">${av!==undefined?avatar(av,t):''}${esc(t)}</button>`;
    h+=`<div class="pchips">${chip('eu','Eu')}${chip('equipe','Equipe')}${deles.map(uid=>{ const i=infoPessoa(uid); return chip(uid, primeiroNome(i.nome)||i.nome, i.avatar||null); }).join('')}</div>`;
  }
  if(!reun.length) h+=`<p class="muted">${f==='eu'?'Nenhuma reunião sua hoje.':f==='equipe'?'Ninguém da equipe tem reunião hoje.':'Nenhuma reunião hoje.'}</p>`;
  for(const r of reun){
    const now=agora(), ja = r.t && now>=r.t-600 && now<r.t+3600, passou = r.t && now>=r.t+3600;
    const falta = r.t && r.t>now ? (r.t-now<3600?`em ${Math.max(1,Math.round((r.t-now)/60))} min`:'') : (ja?'agora':'');
    const quem = r.pessoa && f==='equipe' ? primeiroNome(infoPessoa(r.pessoa).nome) : '';
    h+=`<div class="meet${ja?' now':''}${passou?' past':''}"><span class="h">${esc(r.inicio)}</span><span class="tx">${esc(r.titulo)}${quem?`<span class="muted"> · ${esc(quem)}</span>`:''}</span>
      ${falta?`<span class="tag">${falta}</span>`:''}${r.url&&!passou&&!r.pessoa?`<button class="btn sm ${ja?'primary':'ghost'}" data-url="${esc(r.url)}">Entrar</button>`:''}</div>`;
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
// a mesma paleta escolhe conversas (para o Claude acompanhar) ou pessoas (para a sua equipe)
const PAL_TXT = {
  conversas:{ph:'Qual conversa o Claude deve acompanhar?', ic:ICON.spark,
    foot:'O Claude lê as novidades, resume e separa as suas tarefas. Também dá para colar o link de uma mensagem do Slack para acompanhar só aquela thread.'},
  pessoas:{ph:'Quem faz parte da sua equipe?', ic:ICON.users,
    foot:'Clique numa pessoa para pôr na sua equipe no Fio. Ninguém é avisado. O Fio acompanha as entregas dela nos canais em que você está.'},
};
function abrirPal(modo){
  UI.palModo = modo==='pessoas' ? 'pessoas' : 'conversas';
  const T=PAL_TXT[UI.palModo];
  $('#pq').placeholder=T.ph; $('#pic').innerHTML=T.ic; $('#pfoot').textContent=T.foot;
  $('#pal').classList.add('on'); $('#pq').value=''; UI.palIdx=0; renderPal(); setTimeout(()=>$('#pq').focus(),10);
  if(UI.palModo==='pessoas'){ if(!ESC.usuarios.length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); } }
  else send({action:'recentes'});
}
function fecharPal(){ $('#pal').classList.remove('on'); }
function palPessoas(q){
  const ql=semAcento(q), me=meId(), naEq=new Set(equipe().map(p=>p.id));
  // primeiro quem você conversa mais recentemente
  const rec={}; for(const r of D.recentes||[]) if(r.tipo==='dm' && r.user) rec[r.user]=Math.max(rec[r.user]||0, Number(r.latest||0));
  return ESC.usuarios.filter(u=>u.id!==me && (!ql || semAcento(u.nome).includes(ql) || semAcento(u.apelido).includes(ql)))
    .sort((a,b)=>(rec[b.id]||0)-(rec[a.id]||0) || String(a.nome).localeCompare(String(b.nome)))
    .slice(0,60).map(u=>({...u, pessoa:true, ja:naEq.has(u.id)}));
}
function palItens(){
  const q=$('#pq').value.trim();
  if(UI.palModo==='pessoas') return palPessoas(q);
  const lk=q.match(LINK_RE);
  if(lk) return [{link:true, channel:lk[1], ts:lk[2]+'.'+lk[3], thread_ts:lk[4]||null}];
  const segIds=new Set(seguidas().filter(c=>!c.thread_ts).map(c=>c.channel||c.k));
  const ql=semAcento(q);
  return (D.recentes||[]).filter(r=>!ql||semAcento(r.label).includes(ql)).sort((a,b)=>(b.latest||0)-(a.latest||0)).slice(0,60).map(r=>({...r,ja:segIds.has(r.id)}));
}
function renderPal(){
  const it=palItens(); UI.palIdx=Math.max(0,Math.min(UI.palIdx, it.length-1));
  if(UI.palModo==='pessoas'){
    $('#plist').innerHTML = it.length ? it.map((u,i)=>`<div class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}">${avatar(u.avatar,u.nome,'sm')}
        <div class="tx">${esc(u.nome)}${u.apelido&&semAcento(u.apelido)!==semAcento(u.nome)?` <span class="muted">@${esc(u.apelido)}</span>`:''}</div>
        ${u.ja?`<span class="tag ok">${ICON.check} na equipe</span>`:`<span class="tag add">pôr na equipe</span>`}</div>`).join('')
      : `<div class="side-empty">${ESC.usuarios.length?'Ninguém com esse nome. Tente outra parte do nome.':D.slack_ok?'Carregando as pessoas do Slack…':'Conecte o Slack para escolher pessoas.'}</div>`;
    const s=$('#plist .pi.sel'); if(s) s.scrollIntoView({block:'nearest'});
    return;
  }
  $('#plist').innerHTML = it.length ? it.map((r,i)=> r.link
    ? `<div class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}"><div class="av sm">${ICON.thread}</div><div class="tx">Acompanhar a mensagem deste link <span class="muted">· ${r.thread_ts?'resposta numa thread':'mensagem'}</span></div></div>`
    : `<div class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}">${avatar(r.tipo==='dm'?r.avatar:null,r.label,'sm',r.tipo==='dm'?'':r.tipo)}<div class="tx" style="font-weight:${r.unread?600:400}">${esc(r.label)}</div>
       ${r.ja?'<span class="tag">acompanhando</span>':`<span class="tag">${rel(r.latest)}</span>`}</div>`).join('')
    : `<div class="side-empty">${(D.recentes||[]).length?'Nada encontrado. Também dá para colar o link de uma mensagem do Slack.':'Carregando as suas conversas do Slack…'}</div>`;
  const s=$('#plist .pi.sel'); if(s) s.scrollIntoView({block:'nearest'});
}
function escolherPal(i){
  const r=palItens()[i]; if(!r) return;
  if(r.pessoa){
    // a paleta fica aberta para escolher mais gente; quem já está na equipe abre a página dela
    if(r.ja){ fecharPal(); selecionar('p:'+r.id); }
    else { UI.palIdx=i; addEquipe({id:r.id, nome:r.nome, avatar:r.avatar}); }
    return;
  }
  fecharPal();
  if(r.link){ send({action:'seguir',channel:r.channel,ts:r.ts,thread_ts:r.thread_ts}); toast('O Claude está lendo a conversa'); return; }
  if(!r.ja){ send({action:'seguir',channel:r.id,name:r.label}); toast('O Claude está lendo '+r.label); }
  // a conversa abre já com o painel do Claude à vista
  UI.rtab='claude'; if(!UI.painel){ UI.painel=true; localStorage.setItem('fio.painel','1'); }
  abrirChat(r.id);
}
