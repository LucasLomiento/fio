"use strict";
// O contexto escolhe o conteúdo. Detalhes e agenda ficam acessíveis por clique.
let threadMontada=null;
function renderRight(){
  if(!usaPainel()) return;
  const ch=chatAberto(), pessoa=UI.sel?.startsWith('p:')?UI.sel.slice(2):null;
  const fila=naFila(UI.sel);
  const item=fila?filaVisivel.find(i=>i.key===UI.itemAgora):null;
  const R=$('#rbody'), tabs=$('#tabs'), th=UI.thread && UI.rtab==='thread';
  let titulo=T`Hoje`, acao='', corpo;
  const trocar=(id,txt)=>`<button class="btn sm ghost" data-rtab="${id}">${txt}</button>`;
  if(ch){
    pintarAviso(ch);
    const det=UI.rtab==='detalhes';
    titulo=th?T`Thread`:det?T`Detalhes`:UI.thread?T`Nesta thread`:T`Nesta conversa`;
    acao=(UI.thread&&!th?trocar('thread',T`Thread`):'')+(det||th?trocar('claude','Claude'):trocar('detalhes',T`Detalhes`));
    if(!th) corpo=det?painelDetalhes(ch):painelClaude(ch);
  } else if(item){
    titulo=forma(item.tipo)+TIPOS[item.tipo];
    corpo=detalheFila(item);
  } else if(pessoa){
    titulo=T`Com ${esc(infoPessoa(pessoa).nome)}`;
    corpo=painelPessoa(pessoa);
  } else if(UI.sel==='pessoas'){
    titulo=T`Pendências por pessoa`;
    corpo=painelPessoas();
  } else if(!UI.sel && UI.rtab!=='hoje'){
    const dia=agendaDoDia(), guia=passosNoPainel(dia)?guiaInicial():'';
    titulo=guia?T`Comece por aqui`:T`Pendências`;
    acao=trocar('hoje',T`Resumo do dia`);
    corpo=guia||focoDia(dia);
  } else {
    if(!UI.sel) acao=trocar('claude',T`Pendências`);
    corpo=painelHoje();
  }
  const fechar=th?T`Fechar a thread`:T`Esconder o painel`;
  const cabecalho=`<div class="nome-painel">${titulo}</div>${acao}
    <button class="tbtn icon fechar" data-act="${th?'fechar-thread':'painel'}" title="${fechar}" aria-label="${fechar}">${ICON.x}</button>`;
  if(tabs._html!==cabecalho){ tabs.innerHTML=cabecalho; tabs._html=cabecalho; }
  // Na fila, o mesmo item ou a mesma agenda pode continuar visível em outro filtro.
  const chave=[fila?'fila':UI.sel,UI.thread?.ts,UI.rtab,item?.key].join('|');
  const mudou=R._contexto!==chave;
  R._contexto=chave;
  if(th){ R._html=null; R.classList.add('thread'); return renderThread(R); }
  R.classList.remove('thread'); threadMontada=null;
  if(!mudou && R._html===corpo) return;
  const st=mudou?0:R.scrollTop;
  const inp=!mudou && $('#askin'), restaurar=guardarSelecao(inp);
  R.innerHTML=corpo; R._html=corpo; R.scrollTop=st;
  const ni=$('#askin'); if(inp && ni){ ni.value=inp.value; restaurar?.(ni); }
  pedirImagens(R);
}

// ---------- thread ----------
function renderThread(R){
  const {channel:ch, ts}=UI.thread, k=chaveCH(ch,ts);
  const nova=threadMontada!==k || !$('#tmsgs');
  if(nova){
    R.innerHTML=`<div class="tthead" id="tthead"></div><div class="tmsgs" id="tmsgs"></div>${barraNovas('thread')}${composerHTML('thread')}
      <div class="solta" id="solta-thread">${ICON.upload}<div class="big">${T`Solte para anexar`}</div><div class="muted">${T`Vai junto com a resposta na thread`}</div></div>`;
    threadMontada=k;
    $('#tmsgs').addEventListener('scroll',rolouThread,{passive:true});
    prepararComposer('thread', ch, ts);
  }
  const seg=seguidaDoChat(ch, ts) && (D.seguidas||{})[ch+':'+ts];
  $('#tthead').innerHTML=`<div class="row" style="justify-content:space-between"><span title="${esc(nomeConversa(ch))}">${esc(nomeConversa(ch))}</span>
    <span class="row">${seg?`<span class="muted" title="${T`O Claude acompanha esta thread`}">${ICON.spark} ${T`acompanhando`}</span>`:`<button class="btn sm ghost" data-seguir-thread="1" title="${T`O Claude lê esta thread e avisa quando precisarem de você`}">${ICON.spark} ${T`Acompanhar`}</button>`}
    </span></div>`;
  pintarComposer('thread');
  pintarMensagens('thread',nova);
}

// ---------- o que o Claude sabe desta conversa ----------
function botaoConclusao(key,titulo,acao=T`Marcar como feita`){
  const done=feito(key), texto=done?T`Reabrir`:acao;
  return `<button class="ck" data-tar="${esc(key)}" aria-pressed="${done}" aria-label="${texto} · ${esc(titulo)}" title="${texto}">${ICON.check}</button>`;
}
function linhaTarefa(t, mostrarConv){
  const pi=prazoInfo(t.prazo), done=feito(t.key), sc=D.seguidas[t.chave];
  const al=mostrarConv && sc ? alvoSeg({...sc, k:t.chave}) : null;
  const ao=t.origem ? alvoTarefa(t) : null;
  return `<div class="task${done?' done':''}">${botaoConclusao(t.key,t.texto)}
    <div class="tx"><div class="tt">${!done?`<button class="ver-pessoal" data-ir-item="${esc(t.key)}">${esc(t.texto)}</button>`:esc(t.texto)}</div><div class="meta">
    ${pi.txt&&!done?`<span class="${pi.cls}">${esc(pi.txt)}</span>`:''}${t.bloqueante&&!done?`<span class="warn">${T`bloqueante`}</span>`:''}
    ${al?`<button ${attrAlvo(al)}>${esc(label(t.conv))}</button>`:''}
    ${t.prazo&&!done&&D.tem_lembrete?`<button data-lembrar="${esc(t.key)}" title="${T`Criar um lembrete no sino da barra`}">${T`Lembrar`}</button>`:''}
    ${ao?`<button ${attrAlvo(ao)} title="${T`Ver a mensagem: ${esc(curto(textoPlano(t.origem.texto),140))}`}">${esc(origemTxt(t))}</button>`:''}</div></div></div>`;
}
// de onde saiu a tarefa: "pedido de Rui · ontem 23:50", "você prometeu · 14:32"
function origemTxt(t){
  const o=t.origem||{}, q=quandoCurto(o.ts), eu=ehEu(o.de);
  const quem = t.tipo==='pediram' && !eu ? T`pedido de ${primeiroNome(o.de)}` : t.tipo==='prometi' || eu ? (t.tipo==='prometi'?T`você prometeu`:T`você escreveu`) : T`de ${primeiroNome(o.de)}`;
  return quem+(q?' · '+q:'');
}
// "8 mensagens novas · o Claude lê quando a conversa acalmar (no máximo às 14:32)"
// o Claude falhou 3 vezes seguidas nesta conversa: o Fio parou de tentar sozinho
function parou(c){ return !!(c.ritmo && c.ritmo.motivo==='parou'); }
function parouHTML(c){
  const r=c.ritmo||{}, n=r.n>1 ? T`${r.n} mensagens novas` : r.n ? T`1 mensagem nova` : T`Mensagens novas`, f=Number(c.falhas||3);
  return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="${T`O Claude tenta ler de novo agora`}">${ICON.spark} ${T`Ler agora`}</button></div>
    <div class="l2">${T`O Claude não conseguiu ler esta conversa ${f} vezes; o Fio parou de tentar sozinho. Clique em Ler agora para tentar de novo.`}</div></div>`;
}
function ritmoHTML(c, oc){
  const r=c.ritmo, pausa=pausaClaude();
  // sem login no Claude, a pausa não tem hora para acabar: volta quando você entrar
  const frase=(ate)=>pausa?.instalar ? T`O Claude Code não está instalado. Instale (veja em Ajustes) e o Fio volta a ler sozinho.`
    : pausa?.conta ? T`O Claude pediu login. Entre na sua conta do Claude e o Fio volta a ler sozinho.` : frasePausa(ate);
  if(oc) return '';
  if(parou(c)) return parouHTML(c);
  if(c.analise_pendente) return '';
  // limite do plano sem mensagem nova: só a frase, no mesmo lugar
  if(!r || !r.n) return pausa ? `<div class="ritmo"><div class="l2">${frase(Number(pausa.ate))}</div></div>` : '';
  const n=r.n>1 ? T`${r.n} mensagens novas` : T`1 mensagem nova`;
  const ate=Number(r.ate||0);
  if(r.motivo==='limite' || pausa) return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="${T`O Claude tenta ler agora (pode recusar de novo até o limite voltar)`}">${ICON.spark} ${T`Ler agora`}</button></div><div class="l2">${frase(Number((pausa&&pausa.ate)||ate))}</div></div>`;
  const quando = r.motivo==='falhou' ? (ate && ate>agora()+60 ? T`o Claude não conseguiu ler; tenta de novo às ${hhmm(ate)}` : T`o Claude tenta de novo em instantes`)
    : ate && ate<=agora()+30 ? T`o Claude lê em instantes`
    : T`o Claude lê quando a conversa acalmar${ate?T` (no máximo às ${hhmm(ate)})`:''}`;
  return `<div class="ritmo"><div class="l1"><b>${n}</b><button class="btn sm ghost" data-analisar="${esc(c.k)}" title="${T`O Claude lê as mensagens novas agora, sem esperar`}">${ICON.spark} ${T`Ler agora`}</button></div><div class="l2">${cap(quando)}.</div></div>`;
}
// o que você pediu a alguém: marque quando receber
function linhaAguardo(c, x){
  const key=chaveAg(c.k, x), done=feito(key), pi=prazoInfo(x.prazo);
  const ao=x.origem ? alvoOrigem(c, x.origem) : null;
  return `<div class="task${done?' done':''}">${botaoConclusao(key,x.o_que,T`Já recebi`)}
    <div class="tx"><div class="tt">${esc(x.o_que)}</div><div class="meta"><span class="fg">${esc(x.quem||'?')}</span>
    ${pi.txt&&!done?`<span class="${pi.cls}">${esc(pi.txt)}</span>`:''}
    ${ao?`<button ${attrAlvo(ao)} title="${T`Ver a mensagem em que você pediu`}">${T`pedido ${esc(quandoCurto(x.origem.ts))}`}</button>`:x.desde?`<span>${T`pedido ${esc(quandoCurto(x.desde))}`}</span>`:''}</div></div></div>`;
}
// tarefa de outra pessoa na conversa ("Caio · entregar a migração · 15/12"): quem é da sua equipe aparece marcado
function linhaOutro(c, x){
  const key=chaveTar(c.k, x), done=feito(key), pi=prazoInfo(x.prazo);
  const ao=x.origem ? alvoOrigem(c, x.origem) : null, eq=liderOn() && x.quem_id && naEquipe(x.quem_id);
  const o=x.origem||{}, propria=o.de && semAcento(primeiroNome(o.de))===semAcento(primeiroNome(x.quem));
  const de=o.de ? (propria?T`disse `:T`pedido de ${nomeCurtoDe(o.de)} `)+quandoCurto(o.ts) : '';
  return `<div class="task${done?' done':''}">${botaoConclusao(key,x.texto)}
    <div class="tx"><div class="tt">${esc(x.texto)}</div><div class="meta">${eq?`<button class="fg" data-sel="p:${esc(x.quem_id)}" title="${T`Da sua equipe: ver a página`}">`:'<span class="fg">'}${esc(nomeCurtoDe(x.quem,true)||'?')}${eq?` ${T`· sua equipe`}</button>`:'</span>'}
    ${x.para?`<span>${T`para ${esc(nomeCurtoDe(x.para))}`}</span>`:''}${pi.txt&&!done?`<span class="${pi.cls}">${esc(pi.txt)}</span>`:''}${x.bloqueante&&!done?`<span class="warn">${T`bloqueante`}</span>`:''}
    ${ao&&de?`<button ${attrAlvo(ao)} title="${T`Ver a mensagem: ${esc(curto(textoPlano(o.texto),140))}`}">${esc(de)}</button>`:''}</div></div></div>`;
}
// concluída pelo Claude, com a mensagem que mostrou (e "Desfazer" se ele se enganou)
function linhaFeitaClaude(c, f){
  const p=f.prova, ap=p ? alvoOrigem(c, p) : null;
  const dono=f.dono&&f.dono!=='eu'&&!(p&&semAcento(p.de)===semAcento(f.dono)) ? T`de ${primeiroNome(f.dono)} · ` : '';
  return `<div class="task done feita-claude"><div class="ck fixo" title="${T`Concluída pelo Claude`}">${ICON.check}</div>
    <div class="tx"><div class="tt">${esc(f.texto)}</div><div class="meta uma">
    ${ap?`<button class="prova" ${attrAlvo(ap)} title="${esc(provaTxt(p))}">${esc(dono+provaTxt(p))}</button>`:dono?`<span class="prova">${esc(dono.slice(0,-3))}</span>`:'<span class="prova"></span>'}
    <button data-reabrir="${esc(c.k)}" data-id="${esc(f.id)}" title="${T`Não foi feita: a tarefa volta para a lista e o Claude não conta mais essa mensagem`}">${T`Desfazer`}</button></div></div></div>`;
}
function linhaPromessaP(p){
  const ct=contagem(p.prazo);
  return `<div class="task">${botaoConclusao(p.key,p.texto,T`Marcar como entregue`)}<div class="tx"><div class="tt">${esc(p.texto)}</div>
    <div class="meta"><span class="${ct.cls==='fervendo'?'late':ct.cls==='quente'?'today':''}">${esc(ct.txt)}</span><button data-abrir="${esc(p.alvo.channel)}" ${p.alvo.thread?`data-thread="${esc(p.alvo.thread)}"`:''}>${esc(p.onde)}</button></div></div></div>`;
}
function pendenciasLocais(ch,th,c){
  const daqui=i=>i.alvo.channel===ch && (!th || i.alvo.thread===th || i.alvo.msg===th);
  // O caderno abaixo já mostra as tarefas da conversa acompanhada.
  const abertas=filaAgora().filter(i=>daqui(i) && i.key!==UI.avisoItem?.key &&
    (!c?.analise || i.c?.k!==c.k || ['pessoal','msg','ao','aw','cobrar'].includes(i.kind)));
  const adiadas=adiadosTodos().filter(daqui);
  if(!abertas.length && !adiadas.length) return '';
  const atalho=(i,atributos,meta)=>`<button class="atalho-fila" ${atributos} title="${esc(i.texto)}">${forma(i.tipo)}
    <span>${esc(curto(i.tituloFila||i.texto,125))}</span><span class="quando ${i.pi.cls}">${esc(meta)}</span></button>`;
  const linhas=abertas.map(i=>atalho(i,`data-ir-item="${esc(i.key)}"`,(i.kind==='pessoal'?T`Tarefa pessoal`:FILTROS[i.tipo])+' · '+i.rotulo));
  for(const i of adiadas) linhas.push(atalho(i,`data-act="achar-adiado" data-key="${esc(i.key)}"`,T`Adiado · ${voltaQuando(i.retorno)}`));
  return `<div class="rs pendencias-locais"><h3>${T`Pendências no Fio`} <span class="n">${linhas.length}</span></h3>${linhas.join('')}</div>`;
}
function painelClaude(ch){
  const th=UI.thread&&UI.thread.channel===ch?UI.thread.ts:null;
  const seguida=seguidaDoChat(ch,th), c=th && seguida?.thread_ts!==th?null:seguida;
  const locais=pendenciasLocais(ch,th,c);
  const rk=chaveRasc(ch,th), rs=RESUMO[rk], ocR=(D.ocupado||{})[rk];
  const resumir=`data-resumir="${esc(ch)}"${th?' data-raiz="'+esc(th)+'"':''}`;
  const blocoResumo = ocR==='resumindo' ? `<div class="busy-line"><span class="spin"></span>${T`O Claude está lendo as últimas mensagens…`}</div>`
    : rs ? `<div class="rs"><h3>${T`Resumo rápido`} <span class="r">${haQuanto(rs.t)}</span></h3>${rs.erro?`<p class="err">${esc(rs.erro)}</p>`:`<div class="body" style="white-space:pre-wrap">${fmtSlack(rs.texto)}</div>`}
        <div class="row" style="margin-top:8px"><button class="btn sm ghost" ${resumir}>${ICON.refresh} ${T`Resumir de novo`}</button></div></div>` : '';
  if(!c){
    const segTh=th?[]:threadsSeguidas(ch);
    const jaTh=segTh.length ? `<div class="rs"><p class="muted" style="font-size:12.5px;margin-bottom:4px">${T`O Claude já acompanha ${segTh.length>1?T`${segTh.length} threads`:T`uma thread`} desta conversa.`}</p>
      <div class="row" style="margin-left:-9px">${segTh.map(t=>`<button class="btn sm ghost" data-thread="${esc(t.thread_ts)}">${ICON.thread} ${segTh.length>1?esc(curto(tituloThread(t),36)):T`Abrir a thread`}</button>`).join('')}</div></div>` : '';
    const acompanhar=th?'data-seguir-thread="1"':`data-seguir="${esc(ch)}"`;
    const resumo=blocoResumo||`<div class="rs"><h3>${T`Resumo rápido`}</h3>
      <p class="muted">${T`Leia um resumo das últimas mensagens ${th?T`desta thread`:T`desta conversa`}.`}</p>
      <button class="btn sm" ${resumir}>${ICON.spark} ${T`Resumir agora`}</button></div>`;
    return `${locais+jaTh+resumo}<div class="rs"><h3>${T`Acompanhar com o Claude`}</h3>
      <p class="muted">${cfg().claude_auto===false?T`Clique em Ler agora para atualizar as tarefas e os pedidos de resposta.`:T`O Claude lê as novidades para identificar tarefas, prazos e pedidos de resposta.`}</p>
      <button class="btn sm" ${acompanhar}>${ICON.spark} ${th?T`Acompanhar esta thread`:T`Acompanhar esta conversa`}</button></div>`;
  }
  const a=c.analise, oc=(D.ocupado||{})[c.k];
  let h=locais;
  if(c.thread_ts && !th) h+=`<div class="rs"><p class="muted" style="font-size:12.5px">${T`O Claude acompanha uma thread desta conversa.`} <button class="lk" data-thread="${esc(c.thread_ts)}">${T`Abrir a thread`}</button></p></div>`;
  if(!a){
    h+=`<div class="rs">${oc?`<div class="busy-line"><span class="spin"></span>${T`O Claude está lendo a conversa…`}</div>`
      : parou(c) ? parouHTML(c)
      : c.analise_pendente?`<p>${T`Tem mensagens novas que o Claude ainda não leu.`}</p><button class="btn sm primary" data-analisar="${esc(c.k)}">${ICON.spark} ${T`Ler agora`}</button>`
      : ritmoHTML(c, oc) || `<div class="busy-line">${T`Esperando o Claude ler a conversa…`}</div>`}</div>`;
    return h+pararHTML(c);
  }
  if(c.analise_pendente && !oc && !parou(c)) h+=`<div class="aviso" style="margin:12px 0 0"><div class="tx"><div class="a">${T`Mensagens novas`}</div><div class="b">${T`O Claude ainda não leu.`}</div></div><button class="btn sm" data-analisar="${esc(c.k)}">${ICON.spark} ${T`Ler agora`}</button></div>`;
  if(oc==='lendo') h+=`<div class="busy-line" style="padding-top:12px"><span class="spin"></span>${T`Lendo as novidades…`}</div>`;
  h+=`<div class="rs"><h3>${T`Resumo`} <span class="r">${a.prioridade==='alta'?`<span class="prio alta">${T`PRIORIDADE ALTA`}</span> · `:''}${haQuanto(c.lido_claude_em||c.atualizado)}</span></h3><p>${esc(a.resumo)}</p>${ritmoHTML(c, oc)}</div>`;
  const pedido=c.esperando?textoPlano(c.esperando.texto):a.pergunta;
  if(pendente(c) && !pedidoAdiado({key:chavePend(c),...esperaSeguida(c)}) && pedido){
    h+=`<div class="rs"><h3>${T`Esperam de você`}</h3><p class="ask">${esc(pedido)}</p>
      <div class="row"><button class="btn sm" data-claude="escrever" data-onde="${c.thread_ts&&th?'thread':'main'}">${ICON.spark} ${T`Rascunhar resposta`}</button><button class="btn sm ghost" data-pend="${esc(okPend(c))}">${ICON.check} ${T`Já resolvi`}</button></div></div>`;
  }
  if(a.assunto && a.assunto.trim()!==String(a.resumo||'').trim()) h+=`<div class="rs"><h3>${T`Do que se trata`}</h3><p>${esc(a.assunto)}</p></div>`;
  const dec=a.decisoes||[];
  if(dec.length) h+=`<div class="rs"><h3>${T`Decisões`} <span class="n">${dec.length}</span></h3>${dec.map(d=>`<div class="dec"><span class="d">${esc(d.data||(d.ts?quandoCurto(d.ts):''))}</span><span class="t">${esc(d.texto)}</span></div>`).join('')}</div>`;
  const ts=tarefasDe(c).filter(t=>!adiado(t.key,0)).sort((a,b)=>Number(feito(a.key))-Number(feito(b.key))||prazoInfo(a.prazo).ord-prazoInfo(b.prazo).ord);
  h+=`<div class="rs"><h3>${T`Suas tarefas`} <span class="n">${ts.filter(t=>!feito(t.key)).length}</span></h3>${ts.length ? ts.map(t=>linhaTarefa(t,false)).join('') : `<p class="muted">${T`Nenhuma tarefa sua nesta conversa.`}</p>`}</div>`;
  const ag=(a.aguardando_de||[]).filter(x=>!adiado(chaveAg(c.k,x),0));
  if(ag.length) h+=`<div class="rs"><h3>${T`Aguardando retorno`} <span class="n">${ag.filter(x=>!feito(chaveAg(c.k,x))).length}</span></h3>${ag.map(x=>linhaAguardo(c,x)).join('')}</div>`;
  // as de quem é da sua equipe primeiro; depois por prazo
  const ou=(a.outros||[]).slice().sort((x,y)=>(liderOn()&&naEquipe(y.quem_id)?1:0)-(liderOn()&&naEquipe(x.quem_id)?1:0) || prazoInfo(x.prazo).ord-prazoInfo(y.prazo).ord);
  if(ou.length) h+=`<div class="rs"><h3>${T`Tarefas de outras pessoas`} <span class="n">${ou.filter(x=>!feito(chaveTar(c.k,x))).length}</span></h3>${ou.map(x=>linhaOutro(c,x)).join('')}</div>`;
  const fs=a.feitas||[];
  if(fs.length){
    const todas=!!UI.todas['feitas:'+c.k], lim=3;
    h+=`<div class="rs"><h3>${T`Concluídas pelo Claude`} <span class="n">${fs.length}</span></h3>${(todas?fs:fs.slice(0,lim)).map(f=>linhaFeitaClaude(c,f)).join('')}
      ${fs.length>lim&&!todas?`<button class="lk mais-p" data-todas="feitas:${esc(c.k)}">${T`Mostrar as outras ${fs.length-lim}`}</button>`:''}</div>`;
  }
  const chat=c.chat||[];
  h+=`<div class="rs"><h3>${T`Perguntar ao Claude`}</h3>`;
  for(let i=0;i<chat.length;i++){
    const m=chat[i]; if(m.papel!=='eu') continue;
    const r=chat[i+1]&&chat[i+1].papel==='claude'?chat[i+1]:null;
    h+=`<div class="qa"><div class="q">${esc(m.texto)}</div>${r?`<div class="a${r.erro?' err':''}">${esc(r.texto)}</div>`:''}</div>`;
  }
  if(oc==='pensando') h+=`<div class="busy-line"><span class="spin"></span>${T`pensando…`}</div>`;
  h+=`<div class="row" style="margin-top:${chat.length?6:0}px">
      <button class="btn sm ghost" data-ask="O que exatamente eu preciso fazer aqui, e até quando?">${T`O que eu preciso fazer?`}</button>
      <button class="btn sm ghost" data-ask="Quem está esperando o quê de quem nesta conversa?">${T`Quem espera o quê?`}</button>
      <button class="btn sm ghost" data-ask="Resuma a conversa inteira em tópicos curtos.">${T`Resumo em tópicos`}</button></div>`;
  h+=`<div class="askbox"><input id="askin" placeholder="${T`Pergunte sobre esta conversa…`}" aria-label="${T`Pergunta sobre esta conversa`}" autocomplete="off"><button class="btn" data-act="perguntar" aria-label="${T`Perguntar ao Claude`}" title="${T`Perguntar ao Claude`}">${ICON.send}</button></div></div>`;
  return h+pararHTML(c);
}
function pararHTML(c){
  const arm=armado('reler:'+c.k);
  const reler = !c.analise ? '' : arm ? `<button class="btn sm ghost" data-reler="${esc(c.k)}" style="color:var(--warn)">${ICON.refresh} ${T`Clique de novo para reler`}</button>`
    : `<button class="btn sm ghost" data-reler="${esc(c.k)}" title="${T`O Claude lê de novo as últimas mensagens, refaz o resumo, o assunto e as decisões e anota as tarefas que faltarem. As que já estão continuam.`}">${ICON.refresh} ${T`Reler do zero`}</button>`;
  const parar = armado('parar:'+c.k) ? `<button class="btn sm ghost" data-parar="${esc(c.k)}" style="color:var(--warn)">${ICON.stop} ${T`Clique de novo para parar`}</button>`
    : `<button class="btn sm ghost" data-parar="${esc(c.k)}" title="${T`O Claude deixa de ler esta conversa. O resumo e as tarefas somem do Fio.`}">${ICON.stop} ${T`Parar de acompanhar`}</button>`;
  return `<div class="rs"><div class="row" style="margin-left:-9px">${reler}${parar}</div>
    ${arm?`<p class="nota">${T`Lê as últimas mensagens de novo: refaz o resumo, o assunto e as decisões e anota as tarefas que faltarem. As que já estão continuam.`}</p>`:''}</div>`;
}

// ---------- detalhes da conversa ----------
function painelDetalhes(ch){
  const c=CH[ch]||{}, so=c.sobre||{}, r=conversa(ch)||{label:nomeConversa(ch)};
  let h=`<div class="rs"><h3>${esc(r.label)}</h3>`;
  const det=(k,v)=>v?`<div class="det"><span class="k">${k}</span><span class="v">${v}</span></div>`:'';
  h+=det(T`Tipo`, so.dm?T`mensagem direta`:so.grupo?T`conversa em grupo`:so.privado?T`canal privado`:'canal');
  if(so.tema) h+=det(T`Tema`, fmtSlack(so.tema));
  if(so.descricao) h+=det(T`Descrição`, fmtSlack(so.descricao));
  if(so.membros && !so.dm) h+=det(T`Pessoas`, so.membros);
  if(so.criado) h+=det(T`Criado em`, diaMesAno(new Date(so.criado*1000)));
  if(so.arquivado) h+=det(T`Situação`, `<span class="warn">${T`arquivado`}</span>`);
  h+=`<div class="row" style="margin-top:10px"><button class="btn sm" data-noslack="${esc(ch)}">${ICON.ext} ${T`Abrir no Slack`}</button>
    <button class="btn sm ghost" data-fav="${esc(ch)}">${(D.favoritos||[]).includes(ch)?T`${ICON.starOn} Tirar dos favoritos`:T`${ICON.star} Favoritar`}</button></div></div>`;
  const fs=[]; for(const m of (c.mensagens||[]).slice().reverse()) for(const f of (m.arquivos||[])) if(!f.oculto) fs.push({...f, quem:m.userName, ts:m.ts});
  h+=`<div class="rs"><h3>${T`Arquivos recentes`} <span class="n">${fs.length}</span></h3>`;
  if(!fs.length) h+=`<p class="muted" style="font-size:12.5px">${T`Nenhum arquivo nas mensagens carregadas.`}</p>`;
  else h+='<div class="flist">'+fs.slice(0,20).map(f=>`<div class="arq">${f.imagem?`<button class="img" data-ver="${esc(f.id)}" data-fid="${esc(f.id)}" data-thumb="${esc(f.thumb)}" style="width:36px;height:36px;border-radius:8px;flex:none;border:0;padding:0" aria-label="${T`Ampliar ${esc(f.nome)}`}">${IMG[f.id]?`<img src="${IMG[f.id]}" alt="">`:''}</button>`:`<div class="ext ${extClasse(f)}">${esc(extDe(f.arquivo||f.nome,f.tipo))}</div>`}
      <div class="tx"><div class="t" title="${esc(f.nome)}">${esc(f.nome)}</div><div class="s">${esc(f.quem||'')} · ${rel(f.ts)}${f.tamanho?' · '+tamanho(f.tamanho):''}</div></div>
      <button class="ia" data-baixar="${esc(f.id)}" title="${T`Baixar para a pasta Downloads`}">${ICON.down}</button></div>`).join('')+'</div>';
  return h+'</div>';
}

// ---------- hoje ----------
function painelHoje(){
  let h=`<div class="rs"><h3>${dataLonga()}</h3></div>`;
  // agenda: a sua; com o modo líder e agendas da equipe no Thunderbird, filtros Eu · Equipe · pessoa
  const agenda=reunioesLocais();
  const deles=liderOn() ? [...new Set(agenda.filter(r=>r.pessoa && naEquipe(r.pessoa)).map(r=>r.pessoa))] : [];
  let f=deles.length ? (UI.agenda||'eu') : 'eu';
  if(f!=='eu' && f!=='equipe' && !deles.includes(f)) f='eu';
  const reun=agenda.filter(r=> f==='eu' ? !r.pessoa : f==='equipe' ? deles.includes(r.pessoa) : r.pessoa===f).sort((a,b)=>a.t-b.t);
  h+=`<div class="rs"><h3>${T`Reuniões`} <span class="n">${reun.length}</span></h3>`;
  if(deles.length){
    const chip=(v,t,av)=>`<button class="pchip${av===undefined?' so':''}${f===v?' on':''}" aria-pressed="${f===v}" data-agenda="${esc(v)}">${av!==undefined?avatar(av,t):''}${esc(t)}</button>`;
    h+=`<div class="pchips">${chip('eu',T`Eu`)}${chip('equipe',T`Equipe`)}${deles.map(uid=>{ const i=infoPessoa(uid); return chip(uid, primeiroNome(i.nome)||i.nome, i.avatar||null); }).join('')}</div>`;
  }
  const situacao=situacaoAgenda();
  if(situacao!=='ok') h+=`<p class="muted">${esc(avisoAgenda(situacao))}</p>`;
  else if(!reun.length) h+=`<p class="muted">${f==='eu'?T`Nenhuma reunião sua hoje.`:f==='equipe'?T`Ninguém da equipe tem reunião hoje.`:T`Nenhuma reunião hoje.`}</p>`;
  for(const r of reun){
    const now=agora(), ja = r.t && now>=r.t && now<fimReuniao(r), passou = r.t && now>=fimReuniao(r);
    const falta = r.t && r.t>now ? (r.t-now<3600?T`em ${Math.max(1,Math.round((r.t-now)/60))} min`:'') : (ja?T`agora`:'');
    const quem = r.pessoa && f==='equipe' ? primeiroNome(infoPessoa(r.pessoa).nome) : '';
    h+=`<div class="meet${ja?' now':''}${passou?' past':''}"><span class="h" title="${esc(r.t?compararHora(r.t):'')}">${esc(r.inicio)}</span><span class="tx">${esc(r.titulo)}${quem?`<span class="muted"> · ${esc(quem)}</span>`:''}</span>
      ${falta?`<span class="tag">${falta}</span>`:''}${r.url&&!passou&&!r.pessoa?`<button class="btn sm ${ja?'primary':'ghost'}" data-url="${esc(r.url)}">${T`Entrar`}</button>`:''}</div>`;
  }
  h+=`</div>`;
  const proms=promessasItens().filter(p=>paraHoje(p.pi.grupo));
  if(proms.length) h+=`<div class="rs"><h3>${T`Você prometeu`} <span class="n">${proms.length}</span></h3>${proms.map(linhaPromessaP).join('')}</div>`;
  const todas=todasTarefas().filter(t=>t.tipo!=='prometi');
  const tar=todas.map(t=>({...t,pi:prazoInfo(t.prazo)})).filter(t=>!feito(t.key)&&!adiado(t.key,0)&&paraHoje(t.pi.grupo)).sort((a,b)=>a.pi.ord-b.pi.ord);
  const inicio=hoje0();
  const feitas=todas.filter(t=>feito(t.key) && D.feitos[t.key]>=inicio);
  h+=`<div class="rs"><h3>${T`Tarefas`} <span class="n">${tar.length}</span></h3>`;
  if(!tar.length) h+=`<p class="muted">${T`Nenhuma tarefa vencida ou para hoje.`}</p>`;
  let g='';
  for(const t of tar){ if(t.pi.grupo!==g){ g=t.pi.grupo; h+=`<div class="tgrp">${g}</div>`; } h+=linhaTarefa(t,true); }
  if(feitas.length) h+=`<div class="tgrp">${T`Feitas`}</div>${feitas.map(t=>linhaTarefa(t,true)).join('')}`;
  return h+`</div>`;
}

// ======================================================================
// paleta "Acompanhar com o Claude" (e ir para qualquer conversa)
// ======================================================================
const LINK_RE=/https?:\/\/[\w.-]+\.slack\.com\/archives\/([CDG][A-Z0-9]+)\/p(\d{10})(\d{6})(?:\S*?[?&]thread_ts=(\d+\.\d+))?/;
// a mesma paleta escolhe conversas (para o Claude acompanhar) ou pessoas (para a sua equipe)
const PAL_TXT = {
  conversas:{titulo:T`Acompanhar conversa`,ph:T`Buscar conversa ou colar um link do Slack`,
    foot:T`Escolha uma conversa para o Claude acompanhar e separar suas tarefas. Cole o link de uma mensagem para acompanhar só a thread.`},
  pessoas:{titulo:T`Adicionar à equipe`,ph:T`Buscar por nome ou apelido`,
    foot:T`A equipe fica só no seu Fio. Ninguém recebe um aviso quando você adiciona alguém.`},
};
function abrirPal(modo){
  UI.palModo=modo==='pessoas'?'pessoas':'conversas';
  const p=PAL_TXT[UI.palModo], campo=$('#pq'), dialogo=$('#pal');
  $('#titulo-pal').textContent=p.titulo;
  $('#fechar-pal').innerHTML=ICON.x;
  $('#pfoot').textContent=p.foot;
  campo.placeholder=p.ph; campo.setAttribute('aria-label',p.ph);
  campo.value=''; UI.palIdx=0;
  dialogo.classList.add('on');
  dialogo.showModal();
  renderPal(); campo.focus();
  if(UI.palModo==='pessoas'){
    if(!ESC.usuarios.length && !ESC.pedido && D.slack_ok){ ESC.pedido=true; send({action:'escrita'}); }
  }else if(D.slack_ok) send({action:'recentes'});
}
function fecharPal(){
  $('#pal').classList.remove('on');
  $('#pal').close();
}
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
    $('#plist').innerHTML = it.length ? it.map((u,i)=>`<button tabindex="${i===UI.palIdx?0:-1}" class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}">${avatar(u.avatar,u.nome,'sm')}
        <div class="tx">${esc(u.nome)}${u.apelido&&semAcento(u.apelido)!==semAcento(u.nome)?` <span class="muted">@${esc(u.apelido)}</span>`:''}</div>
        ${u.ja?`<span class="tag ok">${ICON.check} ${T`na equipe`}</span>`:`<span class="tag add">${T`Adicionar`}</span>`}</button>`).join('')
      : `<div class="side-empty">${ESC.usuarios.length?T`Ninguém com esse nome. Tente outra parte do nome.`:D.slack_ok?T`Carregando as pessoas do Slack…`:T`Conecte o Slack para escolher pessoas.`}</div>`;
    const s=$('#plist .pi.sel'); if(s) s.scrollIntoView({block:'nearest'});
    return;
  }
  $('#plist').innerHTML = it.length ? it.map((r,i)=> r.link
    ? `<button tabindex="${i===UI.palIdx?0:-1}" class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}"><div class="av sm">${ICON.thread}</div><div class="tx">${T`Acompanhar a mensagem deste link`} <span class="muted">· ${r.thread_ts?T`resposta numa thread`:T`mensagem`}</span></div></button>`
    : `<button tabindex="${i===UI.palIdx?0:-1}" class="pi${i===UI.palIdx?' sel':''}" data-pi="${i}">${avatar(r.tipo==='dm'?r.avatar:null,r.label,'sm',r.tipo==='dm'?'':r.tipo)}<div class="tx" style="font-weight:${r.unread?600:400}">${esc(r.label)}</div>
       ${r.ja?`<span class="tag">${T`acompanhando`}</span>`:`<span class="tag">${rel(r.latest)}</span>`}</button>`).join('')
    : `<div class="side-empty">${(D.recentes||[]).length?T`Nada encontrado. Também dá para colar o link de uma mensagem do Slack.`:D.slack_ok?T`Carregando suas conversas…`:T`Conecte o Slack para escolher conversas.`}</div>`;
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
  if(r.link){ send({action:'seguir',channel:r.channel,ts:r.ts,thread_ts:r.thread_ts}); toast(T`O Claude está lendo a conversa`); return; }
  if(!r.ja){ send({action:'seguir',channel:r.id,name:r.label}); toast(T`O Claude está lendo ${r.label}`); }
  // a conversa abre já com o painel do Claude à vista
  abrirChat(r.id,{painel:true});
}
