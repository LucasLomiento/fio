"use strict";
// ======================================================================
// centro: escolhe a tela
// ======================================================================
const ITENS = {};   // chave -> item mostrado agora (para os botões das linhas)
function selecionar(sel,fila){
  salvarCaixas();
  if(sel && sel.startsWith('c:')) return abrirChat(sel.slice(2));
  marcarVolta(sel||null, null);
  if(sel!==UI.sel){
    if(!naFila(sel) || !naFila(UI.sel)) UI.buscaFila='';
    UI.expandido=null;
    UI.rtab='claude';
  }
  UI.sel=sel||null; UI.thread=null; UI.editando=null; guardar();
  if(naFila(sel) && fila) Object.assign(UI,fila);
  if(UI.rtab==='thread') UI.rtab='claude';
  avisarVivos();
  if(sel==='ajustes') send({action:'checar'});
  if(D){ renderTop(); renderSide(); renderMain(true); renderRight(); }
}
function renderMain(forcar){
  if(arrastando('main', [forcar])) return;
  const M=$('#main'), sel=UI.sel;
  if(sel && sel.startsWith('c:')) return renderChat(M, sel.slice(2), forcar);
  chatMontado=null;
  if(sel==='estilo') return renderEstilo(M, forcar);
  if(sel==='ajustes') return renderAjustes(M, forcar);
  if(sel==='dia') return renderDia(M);
  if(sel==='busca') return renderBusca(M);
  if(sel==='pessoas') return renderPessoas(M);
  if(sel==='lista:rascunhos') return renderRascunhos(M);
  if(sel==='lista:adiados') return renderAdiados(M);
  if(naFila(sel)) return renderAgora(M);
  if(sel && sel.startsWith('p:')) return renderPessoa(M, sel.slice(2));
  renderInicio(M);
}
function manterRolagem(M, fn){
  const v=M.querySelector('.home'), st=v && M.dataset.tela===(UI.sel||'') ? v.scrollTop : 0;
  M.dataset.tela=UI.sel||'';
  fn();
  const n=M.querySelector('.home'); if(n) n.scrollTop=st;
}
function avisoConexao(){
  if(D.slack_ok) return '';
  return `<div class="aviso" style="margin:0 0 6px"><span class="dot err"></span><div class="tx"><div class="a">O Slack não está conectado ao Fio</div>
    <div class="b">O Fio usa o Slack aberto no seu computador. Abra o Slack pelo Fio para ver e responder as conversas.</div></div>
    <div class="acts"><button class="btn sm primary" data-act="slack">Abrir o Slack pelo Fio</button><button class="btn sm ghost" data-sel="ajustes">Ajuda</button></div></div>`;
}

// Ações compartilhadas pela fila, pelo fechamento do dia e pela página de uma pessoa.
function registrar(tipo, item){ ITENS[item.key]={tipo, item}; return item.key; }
function tituloItem(it){
  const i=it.item;
  if(it.tipo==='precisa') return i.de+(i.kind==='aw'&&i.x.tipo==='dm'?'':' em '+i.onde);
  if(it.tipo==='promessa') return 'Promessa: '+i.texto;
  if(it.tipo==='tarefa') return i.texto;
  if(it.tipo==='cobrar') return 'Lembrete: '+i.texto;
  if(it.tipo==='entrega') return (i.dono&&i.dono!=='eu'?primeiroNome(i.dono)+': ':'')+i.texto;
  if(it.tipo==='frente') return i.texto;
  return 'Esperando '+(i.quem||i.onde);
}
function acaoItem(key, acao, el){
  const it=ITENS[key]; if(!it) return;
  const i=it.item;
  if(acao==='foco'){ send({action:'priorizar',key:i.ok||key,prioridade:!noFoco(i)}); return; }
  if(acao==='anotar'){ tarefaDoPedido(i); return; }
  if(acao==='conferir'){
    menuCobrar({m:{ts:i.alvo.msg,text:i.o?.texto||i.texto},ch:i.alvo.channel,th:i.alvo.thread},el); return;
  }
  if(acao==='tirar-lembrete'){ descobrar(i.ck); return; }
  if(acao==='editar-tarefa'){ abrirEditorTarefa(i); return; }
  if(acao==='escolher'){ escolherItem(key); return; }
  if(acao==='concluir'){ concluirItem(key, it); return; }
  if(acao==='abrir'){ if(i.alvo&&i.alvo.channel) abrirChat(i.alvo.channel, {thread:i.alvo.thread, msg:i.alvo.msg}); return; }
  if(acao==='resolver' && i.oks){ resolverVarios(i.oks, tituloItem(it), 'Marcado como entregue'); return; }
  if(acao==='desfazer' && i.oks){ for(const k of i.oks) desfazer(k); return; }
  if(acao==='resolver'){ resolver(i.ok||i.key, tituloItem(it), ['entrega','pprom'].includes(it.tipo)?'Marcado como entregue':null); return; }
  if(acao==='adiar') menuAdiar(el,{...i,tituloAdiar:tituloItem(it)});
}
function resolver(key, titulo, msg, lembrete){
  send({action:'dispensar',key,titulo}); D.feitos=D.feitos||{}; D.feitos[key]=agora();
  const d=D.dia||(D.dia={}); (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora()});
  toast(msg||'Marcado como resolvido', [{t:'Desfazer', fn:()=>{desfazer(key); if(lembrete) restaurarCobranca(lembrete);}}]); render(D);
}
// a mesma entrega pode ter mais de uma chave (a tarefa do caderno e a promessa que a pessoa escreveu)
function resolverVarios(keys, titulo, msg){
  D.feitos=D.feitos||{}; const d=D.dia||(D.dia={});
  for(const key of keys){ send({action:'dispensar',key,titulo}); D.feitos[key]=agora(); (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora()}); }
  toast(msg||'Marcado como resolvido', [{t:'Desfazer', fn:()=>{ for(const key of keys) desfazer(key); }}]); render(D);
}
function desfazer(key){
  send({action:'dispensar',key,desfazer:true}); if(D.feitos) delete D.feitos[key];
  if(D.dia&&D.dia.resolvidas) D.dia.resolvidas=D.dia.resolvidas.filter(r=>r.key!==key); render(D);
}
// ======================================================================
// início
// ======================================================================
function passosIniciais(){
  const e=D.estilo;
  return [
    {feito:!!D.slack_ok, t:'Conectar o Slack', d:'O Fio usa o Slack aberto no seu computador.', bt:D.slack_ok?'':'<button class="btn sm" data-act="slack">Abrir o Slack pelo Fio</button>'},
    {feito:!!(e&&(e.guia||e.desligado)), t:'Ensinar o seu jeito de escrever', d:'Assim o “Escrever pra mim” sai com a sua cara.', bt:`<button class="btn sm" data-sel="estilo">${ICON.pen} Ver</button>`},
    {feito:seguidas().length>0, t:'Acompanhar uma conversa com o Claude', d:'Ele resume, separa suas tarefas e avisa quando precisam de você.', bt:`<button class="btn sm" data-act="pal">${ICON.spark} Escolher</button>`},
    {feito:localStorage.getItem('fio.enviou')==='1', t:'Responder uma conversa pelo Fio', d:'Abra qualquer conversa na lateral, escreva e arraste arquivos.', bt:''},
    {feito:(D.favoritos||[]).length>0, t:'Fixar uma conversa nos favoritos', d:'Clique na estrela ★ no topo de uma conversa.', bt:''},
  ];
}
// ======================================================================
// fechar o dia
// ======================================================================
function paraFechar(fila){
  return fila.filter(i=>i.tipo!=='outros' && (i.prioridade||i.tipo==='precisa'||paraHoje(i.pi.grupo)));
}
function renderDia(M){
  manterRolagem(M, ()=>{
  for(const k in ITENS) delete ITENS[k];
  const d=D.dia?.data && D.dia.data!==diaLocal()?{}:D.dia||{}, h0=hoje0();
  const enviadas=P().atualizado && P().atualizado<h0?'—':P().minhas_hoje??'—';
  const resp=d.respondidas||[], resol=d.resolvidas||[];
  const tarFeitas=todasTarefas().filter(t=>feito(t.key) && D.feitos[t.key]>=h0 && !resol.some(r=>r.key===t.key));
  const fila=filaAgora(), outros=fila.filter(i=>i.tipo==='outros');
  const abertas=paraFechar(fila);
  const fica=abertas.length;
  const card=(k,v,dd)=>`<div class="card" style="cursor:default"><div class="k">${k}</div><div class="v">${v}</div><div class="d">${dd}</div></div>`;
  const fechados=[...resp.map(r=>({t:r.t,txt:r.titulo,tipo:'respondida'})),
    ...resol.map(r=>({t:r.t,txt:r.titulo,tipo:'resolvida',key:r.key})),
    ...tarFeitas.map(t=>({t:D.feitos[t.key],txt:t.texto,tipo:'tarefa feita',key:t.key}))].sort((a,b)=>b.t-a.t);
  let x=`<div class="head"><div class="av lg">${ICON.moon}</div><div class="tx"><h1>Fechar o dia</h1><div class="sub">${dataLonga()}</div></div>
      <button class="btn ghost sm" data-sel="">${ICON.home} Início</button></div><div class="home">
    <div class="cards" style="margin-top:0">${card('Respondidas',resp.length,'no Slack ou no Fio')}${card('Resolvidas',resol.length+tarFeitas.length,'marcadas por você')}${card('Mensagens suas',enviadas,'mandadas hoje')}${card('Para amanhã',fica,fica?'adie tudo de uma vez':'dia limpo')}</div>`;
  x+=`<div class="sec-t">Fica para amanhã <span class="n">${fica}</span></div>`;
  if(fica){
    x+=abertas.map(linkFila).join('');
    const riscos=abertas.filter(i=>riscoAdiamento(i,retornoEm())).length;
    if(riscos) x+=`<p class="warn">${riscos===1?'Um prazo vence':riscos+' prazos vencem'} antes da volta. Adiar só muda quando o item reaparece.</p>`;
    x+=`<div style="margin-top:12px"><button class="btn primary" data-act="adiar-tudo">${ICON.clock} Adiar tudo para amanhã às ${hhmm(retornoEm())}</button></div>`;
  } else x+=`<div class="vazio">Nada pendente para hoje. Bom descanso.</div>`;
  x+=avisoAdiados(adiadosTodos());
  const ras=listaRascunhos().length;
  if(ras) x+=`<button class="aviso-adiados btn sm ghost" data-sel="lista:rascunhos">${ICON.pen} ${ras} ${ras===1?'rascunho para revisar':'rascunhos para revisar'} ${ICON.chev}</button>`;
  if(outros.length) x+=`<div class="sec-t">Ainda esperando dos outros <span class="n">${outros.length}</span></div>`+outros.map(linkFila).join('');
  x+=`<div class="sec-t">O que você fechou hoje <span class="n">${fechados.length}</span></div>`;
  x+= fechados.length ? fechados.map(f=>`<div class="lin longa" style="cursor:default"><div class="av" style="color:var(--ok)">${ICON.check}</div><div class="tx"><div class="a">${esc(f.txt)}</div><div class="b">${f.tipo} · ${hhmm(f.t)}</div></div>${f.key?`<div class="acts"><button class="btn sm ghost" data-desfazer="${esc(f.key)}">Desfazer</button></div>`:''}</div>`).join('')
    : `<div class="vazio">Ainda nada registrado hoje. O que você responde (no Slack ou aqui) e o que marca como resolvido aparece aqui.</div>`;
  M.innerHTML=x+'</div>';
  });
}

// ======================================================================
// seu jeito de escrever
// ======================================================================
let ultimoEstilo='';
function renderEstilo(M, forcar){
  const e=D.estilo||null, apr=(D.ocupado||{}).__estilo;
  const ass=[e&&e.atualizado, e&&e.desligado, e&&e.n_mensagens, apr, D.slack_ok].join('|');
  if(!forcar && ass===ultimoEstilo && $('#estilo-view')) return;
  ultimoEstilo=ass;
  const sobre=`<div class="sec-d" style="margin-top:22px">O Fio lê só as <b>suas</b> mensagens (as ~600 mais recentes) e, em algumas respostas, a mensagem que você respondia.
    Nada é enviado no Slack. O que ele aprendeu fica no seu computador e vai junto para o Claude quando ele escreve uma resposta por você.</div>`;
  let sub, corpo;
  if(apr){
    sub=`<span class="state"><span class="spin"></span>${esc(apr)}…</span>`;
    corpo=`<div class="busy-line" style="padding:20px 0"><span class="spin"></span>Aprendendo: ${esc(apr)}. Leva cerca de um minuto, pode continuar usando o Fio.</div>`+sobre;
  } else if(e && e.guia){
    sub=`aprendido de ${e.n_mensagens} mensagens suas${e.desde?' desde '+new Date(e.desde*1000).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'}):''} · ${haQuanto(e.atualizado)}${e.editado?' · <span class="warn">editado por você</span>':''}`;
    corpo=`<div class="sec-t" style="margin-top:4px">O que o Claude aprendeu</div>
      <div class="sec-d">Vai junto quando você clica em “Escrever pra mim”. Corrija o que não for você: salva sozinho.</div>
      <textarea id="guia" spellcheck="false">${esc(e.guia)}</textarea>
      ${e.idiomas?`<div class="sec-t">Idiomas</div><div>${esc(e.idiomas)}</div>`:''}
      ${(e.frases||[]).length?`<div class="sec-t">Expressões suas</div><div class="frases">${e.frases.map(f=>`<span>${esc(f)}</span>`).join('')}</div>`:''}
      ${(e.exemplos||[]).length?`<div class="sec-t">Exemplos reais que ele usa de referência <span class="n">${e.exemplos.length}</span></div>`+
        e.exemplos.map(x=>`<div class="pair">${x.contexto?`<div class="q">${esc(x.de||'alguém')}: ${esc(x.contexto)}</div>`:''}<div class="a">${esc(x.resposta)}</div></div>`).join(''):''}`+sobre;
  } else if(e && e.desligado){
    sub='apagado por você';
    corpo=`<div class="center-msg" style="padding:40px 0"><div class="big">Você apagou o que o Fio tinha aprendido</div>
      <div>O que o Claude escrever por você volta a ter o tom padrão dele. Ele não reaprende sozinho.</div>
      <div style="margin-top:14px"><button class="btn primary" data-estilo="aprender">${ICON.pen} Aprender de novo</button></div></div>`+sobre;
  } else {
    sub='ainda não aprendido';
    corpo=`<div class="center-msg" style="padding:40px 0"><div class="big">O Fio ainda não conhece o seu jeito de escrever</div>
      <div>Ele lê as suas mensagens do Slack, e o Claude estuda como você escreve: tamanho, emojis, expressões, como fala com a equipe e com cliente.<br>
      Daí em diante, o “Escrever pra mim” sai como se fosse você.</div>
      <div style="margin-top:14px"><button class="btn primary lg" data-estilo="aprender" ${D.slack_ok?'':'disabled'}>${ICON.pen} Aprender agora</button></div>
      ${D.slack_ok?'':'<div style="margin-top:8px">Precisa do Slack conectado ao Fio.</div>'}</div>`+sobre;
  }
  const acoes = apr ? '' : e && e.guia ? `<button class="btn ghost sm" data-estilo="aprender" title="Lê de novo as suas mensagens mais recentes">${ICON.refresh} Reaprender</button>
      ${armado('esquecer')?`<button class="btn ghost sm" data-estilo="esquecer" style="color:var(--warn)">${ICON.trash} Clique de novo para apagar</button>`
        :`<button class="btn ghost sm" data-estilo="esquecer" title="Apaga o que o Claude aprendeu do seu jeito de escrever">${ICON.trash} Apagar</button>`}` : '';
  const st=$('#estilo-view')?$('#estilo-view').scrollTop:0;
  M.innerHTML=`<div class="head"><div class="av lg">${ICON.pen}</div><div class="tx"><h1>Seu jeito de escrever</h1><div class="sub">${sub}</div></div>${acoes}</div>
    <div class="home" id="estilo-view">${corpo}</div>`;
  $('#estilo-view').scrollTop=st;
  const g=$('#guia'); if(g){ g.style.height='auto'; g.style.height=Math.max(260,g.scrollHeight+4)+'px'; }
}

// ======================================================================
// ajustes
// ======================================================================
let CHK=null;   // última checagem de conexões
function linhaChk(estado, titulo, texto, botoes){
  const ic = estado==='ok' ? ICON.check : estado==='warn' ? '!' : estado==='err' ? ICON.x : '<span class="spin"></span>';
  return `<div class="chk"><div class="ico ${estado}">${ic}</div><div class="tx"><div class="a">${titulo}</div><div class="b">${texto}</div></div>${botoes||''}</div>`;
}
// "Usa a sua assinatura do Claude (plano Team), sem custo extra" (o plano vem da checagem)
function assinaturaClaude(negrito){
  const pl=CHK&&CHK.claude_plano ? esc(cap(String(CHK.claude_plano))) : '';
  return 'Usa a sua assinatura do Claude'+(pl?' (plano '+(negrito?'<b>'+pl+'</b>':pl)+')':'')+', sem custo extra';
}
function conexoesHTML(){
  const c=CHK;
  if(!c) return linhaChk('', 'Conferindo…', 'Olhando o Slack, o Claude e a agenda deste computador.');
  let h='';
  if(D.slack_ok) h+=linhaChk('ok', 'Slack', `Conectado${c.nome?' como <b>'+esc(c.nome)+'</b>':''}${c.time?' em <b>'+esc(c.time)+'</b>':''}.`);
  else if(!c.slack) h+=linhaChk('err', 'Slack', 'O app do Slack não está instalado neste computador. Instale o Slack para Linux e volte aqui.');
  else if(c.slack_aberto && !c.slack_porta) h+=linhaChk('warn', 'Slack', 'O Slack está aberto do jeito normal. O Fio precisa que ele seja aberto por ele (é o mesmo Slack, com a sua conta).',
    `<button class="btn sm primary" data-act="reabrir-slack">Fechar e abrir pelo Fio</button>`);
  else if(c.slack_porta) h+=linhaChk('warn', 'Slack', 'O Slack está aberto pelo Fio, mas ainda sem login. Entre na sua conta na janela do Slack.');
  else h+=linhaChk('err', 'Slack', 'O Slack está fechado.', `<button class="btn sm primary" data-act="slack">Abrir o Slack pelo Fio</button>`);
  if(!c.claude) h+=linhaChk('err', 'Claude', 'O Claude Code não está instalado. Ele é usado para resumir e escrever respostas (o chat funciona sem ele).');
  else if(!c.claude_logado) h+=linhaChk('warn', 'Claude', 'O Claude Code está instalado, mas sem login.', `<button class="btn sm primary" data-act="entrar-claude">Entrar no Claude</button>`);
  else h+=linhaChk('ok', 'Claude', `Pronto. ${assinaturaClaude(true)}.`);
  const falha=c.calendario && situacaoAgenda()==='erro';
  h+=linhaChk(c.calendario&&!falha?'ok':'warn','Agenda',falha?avisoAgenda('erro')+' O Fio tenta de novo automaticamente.':
    c.calendario?'As reuniões de hoje aparecem no Início e no painel.':'A agenda é opcional. Para ver suas reuniões, ative a cópia offline do calendário no Thunderbird.');
  return h;
}
function sw(chave, on){ return `<button class="sw${on?' on':''}" data-cfg="${chave}" role="switch" aria-checked="${on}"></button>`; }
function opt(chave, titulo, texto, on){ return `<div class="opt"><div class="tx"><div class="a">${titulo}</div><div class="b">${texto}</div></div>${sw(chave,on)}</div>`; }
function renderAjustes(M, forcar){
  const c=cfg();
  // escrevendo uma resposta pronta: a tela espera (o que você digita não some quando o Fio atualiza)
  const ae=document.activeElement;
  if(!forcar && ae && ae.closest && ae.closest('#main .prf,#main .preferencias select')) return;
  manterRolagem(M, ()=>{
  M.innerHTML=`<div class="head"><div class="av lg">${ICON.gear}</div><div class="tx"><h1>Ajustes</h1><div class="sub">Conexões, avisos e como o Claude trabalha</div></div>
    <button class="btn ghost sm" data-sel="">${ICON.home} Início</button></div>
    <div class="home"><div class="aj">
      ${preferenciasVisuais(c)}
      <div class="grupo"><div class="t">Conexões <button class="btn sm ghost" data-act="checar" style="margin-left:6px">${ICON.refresh} Conferir de novo</button></div>${conexoesHTML()}</div>
      <div class="grupo"><div class="t">Claude</div>
        ${opt('claude_auto','Ler as conversas acompanhadas sozinho','O Claude (Haiku, o modelo mais leve) lê as novidades das conversas que você acompanha e atualiza resumo e tarefas. Desligado, ele só lê quando você clica em “Ler agora”.', c.claude_auto!==false)}
        <div class="opt"><div class="tx"><div class="a">Respostas e resumos</div><div class="b">“Escrever pra mim”, “Ajustar” e “Resumir” só rodam quando você clica.</div></div><span class="muted" style="font-size:12.5px">sempre por clique</span></div>
      </div>
      <div class="grupo"><div class="t">Equipe</div>
        ${opt('modo_lider','Modo líder','Acompanhe as entregas da sua equipe nos canais que você vê.', c.modo_lider===true)}
        ${c.modo_lider===true?`<div class="opt"><div class="tx"><div class="a">Sua equipe</div><div class="b">${equipe().length?esc(equipe().map(p=>p.nome).join(', ')):'Ninguém ainda. Arraste pessoas para “Pessoas”, na lateral, ou escolha aqui.'}</div></div>
          <button class="btn sm" data-act="pal-pessoas">${ICON.plus} Escolher pessoas</button></div>`:''}
      </div>
      <div class="grupo"><div class="t">Avisos na área de trabalho</div>
        <div class="opt"><div class="tx"><div class="a">Mensagens e menções</div><div class="b">Quem avisa é o próprio Slack. O Fio só avisa de tarefas, para não repetir o aviso.</div></div><span class="muted" style="font-size:12.5px">pelo Slack</span></div>
        ${opt('avisos','Avisos do Fio','Liga ou desliga todos os avisos do Fio.', c.avisos!==false)}
        ${c.avisos!==false?`${opt('avisar_tarefa','Tarefa nova para você','Quando o Claude vê, numa conversa acompanhada, que alguém te pediu algo.', c.avisar_tarefa!==false)}
        ${opt('avisar_promessa','Prazo chegando','30 minutos antes do prazo de uma tarefa ou de algo que você prometeu.', c.avisar_promessa!==false)}
        ${opt('avisar_adiado','Item adiado de volta','Na hora que você escolheu ao adiar.', c.avisar_adiado!==false)}
        ${opt('avisar_cobrar','Ninguém respondeu','Quando você pediu “Me lembre se ninguém responder” numa mensagem sua e chegou a hora sem resposta.', c.avisar_cobrar!==false)}`:''}
      </div>
      <div class="grupo" id="aj-prontas"><div class="t">Respostas prontas</div>${prontasAjustesHTML()}</div>
      ${D.atualizacao?atualizacoesHTML(D.atualizacao):''}
      <div class="grupo"><div class="t">Ajuda</div>
        <div class="opt"><div class="tx"><div class="a">Rever as boas-vindas</div><div class="b">O passo a passo do começo, com a explicação de cada parte da tela.</div></div><button class="btn sm" data-act="boas-vindas">${ICON.help} Abrir</button></div>
        <div class="opt"><div class="tx"><div class="a">Seu jeito de escrever</div><div class="b">O que o Claude aprendeu das suas mensagens.</div></div><button class="btn sm" data-sel="estilo">${ICON.pen} Abrir</button></div>
      </div>
      <div class="sec-d" style="margin-top:26px">${D.versao?`Fio ${esc(D.versao)}. `:''}Tudo o que o Fio guarda fica neste computador. Ele lê o Slack pela sua própria sessão e nunca envia mensagem sem você clicar em Enviar.</div>
    </div></div>`;
  });
  if(UI.ajFoco==='horarios'){ UI.ajFoco=null; $('#aj-horarios')?.scrollIntoView({block:'start'}); }
  if(UI.ajFoco==='prontas'){ UI.ajFoco=null; const g=$('#aj-prontas'); if(g) g.scrollIntoView({block:'start'}); }
}

// Ajustes > Atualizações: o Fio olha uma pasta (não a internet) e oferece o instalador mais novo, conferido
function atualizacoesHTML(a){
  const nova=a.estado==='nova';
  const quando=a.t?` · olhada ${haQuanto(a.t)}`:'';
  return `<div class="grupo"><div class="t">Atualizações</div>
    <div class="opt"><div class="tx"><div class="a">${nova?`Versão ${esc(a.versao)} disponível`:esc(a.texto||'Procurando…')}</div>
      <div class="b">${nova?'O Fio fecha, instala e abre de novo sozinho. Nada do que ele guarda se perde.':`Você está na versão ${esc(D.versao||'')}${quando}. O Fio olha a pasta ao abrir e a cada 30 minutos; ele não procura na internet.`}</div></div>
      ${nova?`<button class="btn sm" data-act="atu-instalar">Instalar</button>`:`<button class="btn sm ghost" data-act="atu-procurar">${ICON.refresh} Procurar agora</button>`}</div>
    <div class="opt"><div class="tx"><div class="a">Pasta dos instaladores</div>
      <div class="b">${a.pasta?esc(a.pasta):'Nenhuma ainda.'}${a.padrao&&a.pasta?' (a pasta onde o instalador deste Fio foi gerado)':''} Só entra um Fio-&lt;versão&gt;-setup.exe com o .sha256 ao lado, conferido.</div></div>
      <div style="display:flex;gap:6px">${!a.padrao?`<button class="btn sm ghost" data-act="atu-padrao">Voltar à padrão</button>`:''}<button class="btn sm" data-act="atu-pasta">Escolher…</button></div></div>
  </div>`;
}

// ======================================================================
// boas-vindas (primeira vez)
// ======================================================================
const BV = {passo:0, escolhidas:new Set(), timer:null};
function abrirBoasVindas(){ BV.passo=0; BV.escolhidas=new Set(); $('#bv').classList.add('on'); pintarBV(); }
function fecharBoasVindas(){
  $('#bv').classList.remove('on'); clearInterval(BV.timer); BV.timer=null;
  send({action:'config', mudancas:{boas_vindas:true}}); if(D&&D.config) D.config.boas_vindas=true;
}
function irBV(p){ BV.passo=p; pintarBV(); $('#bv').scrollTop=0; }
// checar=false: só redesenha (a resposta do "checar" chegou); o relógio de 3 s continua o mesmo
function pintarBV(checar=true){
  const B=$('#bv'); if(!B.classList.contains('on')) return;
  if(checar){ clearInterval(BV.timer); BV.timer=null; }
  const total=5, barra=`<div class="passos-bv">${Array.from({length:total},(_,i)=>`<span class="${i<=BV.passo?'on':''}"></span>`).join('')}</div>`;
  let h='';
  if(BV.passo===0){
    h=`<div class="brand">${LOGO}<span>Fio</span></div><h1>O seu Slack, com o Claude do lado</h1>
      <p class="lead">O Fio mostra as suas conversas do Slack numa tela só e avisa <b>quem está esperando você</b>. Quando você quiser, o Claude resume conversas longas, separa as suas tarefas e escreve respostas no seu jeito.</p>
      <div class="feats">
        <div class="feat"><div class="ico">${ICON.thread}</div><div class="t">Todas as conversas</div><div class="d">Canais, mensagens diretas e threads, com arquivos, reações e menções. Arraste arquivos para mandar.</div></div>
        <div class="feat"><div class="ico">${ICON.flag}</div><div class="t">Nada esquecido</div><div class="d">Quem espera você, o que você prometeu e o que você espera dos outros, com prazo.</div></div>
        <div class="feat"><div class="ico">${ICON.spark}</div><div class="t">O Claude anota por você</div><div class="d">Nas conversas que você acompanha, o Claude anota tarefas, prazos e decisões. Escreve respostas no seu jeito quando você pede. Nada é enviado sem o seu clique.</div></div>
      </div>
      <div class="rodape"><button class="btn ghost pular" data-bv="pular">Já conheço, pular</button><button class="btn primary lg" data-bv="1">Começar</button></div>`;
  } else if(BV.passo===1){
    const ok=!!D.slack_ok;
    h=`<h1>Conectar</h1><p class="lead">O Fio usa o <b>Slack instalado neste computador</b>, com a sua conta. Ele não precisa de senha nem de nenhum app no espaço de trabalho.</p>
      <div>${conexoesHTML()}</div>
      <div class="rodape"><button class="btn ghost pular" data-bv="0">Voltar</button>
        ${ok?'':'<span class="muted" style="font-size:12.5px">Esperando o Slack… confere a cada 3 segundos</span>'}
        <button class="btn ${ok?'primary':'ghost'} lg" data-bv="2">${ok?'Continuar':'Continuar sem o Slack'}</button></div>`;
    if(checar){ send({action:'checar'}); BV.timer=setInterval(()=>send({action:'checar'}), 3000); }
  } else if(BV.passo===2){
    const e=D.estilo, apr=(D.ocupado||{}).__estilo;
    h=`<h1>Seu jeito de escrever</h1><p class="lead">O Fio pode ler as <b>suas</b> mensagens do Slack para o Claude aprender como você escreve: tamanho, emojis, expressões, o tom com a equipe e com cliente. Assim o <b>“Escrever pra mim”</b> sai com a sua cara.</p>
      <div class="cta" style="margin:0">${apr?`<div class="busy-line"><span class="spin"></span>Aprendendo: ${esc(apr)}… pode continuar, termina sozinho.</div>`
        : e&&e.guia?`<div class="t" style="color:var(--ok)">${ICON.check} Aprendido de ${e.n_mensagens} mensagens</div><p>Você pode ver e corrigir em “Seu jeito”, no topo da janela.</p>`
        : `<div class="t">${ICON.pen} Leva cerca de um minuto</div><p>Fica salvo só neste computador. Nada é enviado no Slack.</p>
           <button class="btn primary" data-estilo="aprender" ${D.slack_ok?'':'disabled'}>Aprender agora</button>${D.slack_ok?'':' <span class="muted" style="font-size:12.5px">precisa do Slack conectado</span>'}`}</div>
      <div class="rodape"><button class="btn ghost pular" data-bv="1">Voltar</button><button class="btn ${e&&e.guia||apr?'primary':'ghost'} lg" data-bv="3">${e&&e.guia||apr?'Continuar':'Fazer depois'}</button></div>`;
  } else if(BV.passo===3){
    const ja=new Set(seguidas().map(c=>c.channel||c.k));
    const recs=(D.recentes||[]).filter(r=>r.latest && !ja.has(r.id)).sort((a,b)=>(b.mentions-a.mentions)||((b.unread?1:0)-(a.unread?1:0))||(b.latest-a.latest)).slice(0,10);
    h=`<h1>O que o Claude deve acompanhar?</h1><p class="lead">Escolha as conversas mais importantes (um cliente, um projeto, seu chefe). O Claude lê as novidades, resume, separa as suas tarefas e avisa quando precisam de você. As outras continuam aparecendo normalmente.</p>
      ${recs.length?recs.map(r=>`<div class="escolha" data-bvesc="${esc(r.id)}">${avatar(r.avatar,r.label,'',r.tipo==='dm'?'':r.tipo)}<div class="tx"><div style="font-weight:600">${esc(r.label)}</div><div class="muted" style="font-size:12.5px">${r.mentions?r.mentions+' menções a você · ':''}${r.unread?'tem novidades · ':''}última mensagem ${haQuanto(r.latest)}</div></div>
        <div class="task${BV.escolhidas.has(r.id)?' done':''}" style="padding:0"><div class="ck">${BV.escolhidas.has(r.id)?ICON.check:''}</div></div></div>`).join('')
        : `<div class="vazio">${D.slack_ok?'Carregando as suas conversas…':'Conecte o Slack para escolher conversas. Dá para fazer depois, pelo botão ✦ em qualquer conversa.'}</div>`}
      <div class="sec-d" style="margin-top:12px">${assinaturaClaude(false)}. Dá para mudar a qualquer momento.</div>
      <div class="rodape"><button class="btn ghost pular" data-bv="2">Voltar</button><button class="btn ${BV.escolhidas.size?'primary':'ghost'} lg" data-bv="4">${BV.escolhidas.size?'Acompanhar '+BV.escolhidas.size+(BV.escolhidas.size>1?' conversas':' conversa'):'Fazer depois'}</button></div>`;
  } else {
    h=`<h1>Pronto!</h1><p class="lead">Um mapa rápido da tela. Tudo tem botão: passe o mouse sobre as coisas para ver o que fazem.</p>
      <div class="mapa">
        <div><div class="t">${ICON.list} Lateral</div><div class="d">Veja o dia no Início, organize suas pendências em Agora e acompanhe combinados em Pessoas. Expanda as seções do Slack para abrir suas conversas.</div></div>
        <div><div class="t">${ICON.thread} Conversa</div><div class="d">Leia e responda. Arraste arquivos, cole imagens, use @ para mencionar. Passe o mouse numa mensagem para reagir, responder na thread, editar ou apagar.</div></div>
        <div><div class="t">${ICON.panel} Painel</div><div class="d">O painel acompanha a tela. Na fila, escolha um item para ver a origem. Na conversa, veja o resumo e as tarefas ou abra uma thread.</div></div>
      </div>
      <div class="cta" style="margin:0"><div class="t">${ICON.spark} Escrever pra mim</div><p style="margin-bottom:0">Na caixa de mensagem, o Claude escreve a resposta e você revisa. Mensagem escrita pelo Claude pede um segundo clique para enviar.</p></div>
      <div class="rodape"><span class="pular"></span><button class="btn primary lg" data-bv="fim">Abrir o Fio</button></div>`;
  }
  B.innerHTML=`<div class="bvw">${barra}${h}</div>`;
}
function bvAcao(v){
  if(v==='pular' || v==='fim'){ fecharBoasVindas(); return; }
  const p=+v;
  if(BV.passo===2 && p===3){ const e=D.estilo; if(!(e&&e.guia) && !(D.ocupado||{}).__estilo) send({action:'config', mudancas:{estilo_auto:false}}); }
  if(BV.passo===3 && p===4 && BV.escolhidas.size){
    for(const id of BV.escolhidas){ const r=conversa(id); send({action:'seguir', channel:id, name:r?r.label:id, silencioso:true}); }
    toast('O Claude está lendo '+(BV.escolhidas.size>1?'as conversas':'a conversa'));
    BV.escolhidas=new Set();
  }
  irBV(p);
}
