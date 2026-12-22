"use strict";
// ======================================================================
// centro: escolhe a tela
// ======================================================================
const ITENS = {};   // chave -> item mostrado agora (para os botões das linhas)
function selecionar(sel,fila){
  salvarCaixas();
  if(sel && sel.startsWith('c:')) return abrirChat(sel.slice(2));
  const trocarFiltro=naFila(sel) && naFila(UI.sel) && sel!==UI.sel && !fila;
  marcarVolta(sel||null, null);
  if(sel!==UI.sel){
    if(!naFila(sel) || !naFila(UI.sel)) UI.buscaFila='';
    // renderAgora recolhe o detalhe se a nova lista deixar de incluir o item.
    if(!trocarFiltro) UI.expandido=null;
    UI.rtab='claude';
  }
  UI.sel=sel||null; UI.thread=null; UI.editando=null; guardar();
  if(naFila(sel) && fila) Object.assign(UI,fila);
  if(UI.rtab==='thread') UI.rtab='claude';
  avisarVivos();
  if(sel==='ajustes'){ chkPedido=true; send({action:'checar'}); }
  if(D){
    renderTop(); renderSide(); renderMain(true); renderRight();
    if(trocarFiltro && UI.itemAgora && (painelVisivel() || UI.expandido)) revelarItem(UI.itemAgora);
  }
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
// Slack aberto do jeito normal, sem a porta do Fio: "Abrir pelo Fio" só traria esse Slack para a frente.
// O núcleo decide (o Slack do Fio ainda subindo, com a porta fechada, não conta)
function slackSemPorta(){ return !D.slack_ok && !!(CHK && CHK.slack && CHK.slack_sem_porta); }
function botaoSlack(cls, texto){
  return slackSemPorta() ? `<button class="btn ${cls}" data-act="reabrir-slack">Fechar e reabrir o Slack</button>`
    : `<button class="btn ${cls}" data-act="slack">${texto}</button>`;
}
function avisoConexao(){
  if(D.slack_ok) return '';
  const sem=slackSemPorta();
  return `<div class="aviso" style="margin:0 0 6px"><span class="dot err"></span><div class="tx"><div class="a">${sem?'O Slack está aberto sem a conexão do Fio':'O Slack não está conectado ao Fio'}</div>
    <div class="b">${sem?'Para conectar sua conta, o Fio precisa fechar o Slack e abrir de novo.':'O Fio usa o Slack aberto no seu computador. Abra o Slack pelo Fio para ver as conversas e responder a elas.'}</div></div>
    <div class="acts">${botaoSlack('sm primary','Abrir o Slack pelo Fio')}<button class="btn sm ghost" data-sel="ajustes">Ajuda</button></div></div>`;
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
  return 'Esperando '+(i.quem||'resposta em '+i.onde);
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
  if(acao==='fazendo'){ marcarFazendo(i); return; }
  if(acao==='respondido' && i.pedido){ resolver(i.pedido.ok, i.pedido.de+' em '+i.onde, 'Marcado como respondido'); return; }
  if(acao==='abrir'){ if(i.alvo&&i.alvo.channel) abrirChat(i.alvo.channel, {thread:i.alvo.thread, msg:i.alvo.msg}); return; }
  if(acao==='resolver' && i.oks){ resolverVarios(i.oks, tituloItem(it), 'Marcado como entregue'); return; }
  if(acao==='desfazer' && i.oks){ for(const k of i.oks) desfazer(k); return; }
  if(acao==='resolver'){ resolver(i.ok||i.key, tituloItem(it), ['entrega','pprom'].includes(it.tipo)?'Marcado como entregue':null); return; }
  if(acao==='adiar') menuAdiar(el,{...i,tituloAdiar:tituloItem(it)});
}
function resolver(key, titulo, msg, lembrete){
  send({action:'dispensar',key,titulo,lembrete}); D.feitos=D.feitos||{}; D.feitos[key]=agora();
  const d=D.dia||(D.dia={}); (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora(),lembrete});
  toast(msg||'Marcado como resolvido', [{t:'Desfazer', fn:()=>{desfazer(key); if(lembrete) restaurarCobranca(lembrete);}}]); render(D);
}
// a mesma entrega pode ter mais de uma chave (a tarefa do caderno e a promessa que a pessoa escreveu)
function resolverVarios(keys, titulo, msg){
  D.feitos=D.feitos||{}; const d=D.dia||(D.dia={});
  for(const [n,key] of keys.entries()){   // "O que você fechou" mostra a entrega uma vez
    send({action:'dispensar',key,titulo:n?undefined:titulo}); D.feitos[key]=agora();
    if(!n) (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora()});
  }
  toast(msg||'Marcado como resolvido', [{t:'Desfazer', fn:()=>{ for(const key of keys) desfazer(key); }}]); render(D);
}
function desfazer(key){
  send({action:'dispensar',key,desfazer:true}); if(D.feitos) delete D.feitos[key];
  // O item volta com o lembrete que tinha ao ser resolvido.
  const lembrete=D.dia?.resolvidas?.find(r=>r.key===key)?.lembrete;
  if(D.dia&&D.dia.resolvidas) D.dia.resolvidas=D.dia.resolvidas.filter(r=>r.key!==key);
  if(lembrete) restaurarCobranca(lembrete);
  render(D);
}
// ======================================================================
// início
// ======================================================================
function passosIniciais(){
  const e=D.estilo;
  return [
    {feito:!!D.slack_ok, t:'Conectar o Slack', d:'Use a conta aberta neste computador.', bt:D.slack_ok?'':botaoSlack('sm','Abrir pelo Fio')},
    {feito:!!(e&&(e.guia||e.desligado)), t:'Personalizar as respostas', d:'Se quiser, ensine o Claude a escrever no seu tom.', bt:`<button class="btn sm" data-sel="estilo">${ICON.pen} Seu jeito</button>`},
    {feito:seguidas().length>0, t:'Acompanhar uma conversa', d:'O Claude reúne pedidos, decisões e prazos das conversas que você escolher.', bt:`<button class="btn sm" data-act="pal">${ICON.plus} Escolher</button>`},
    {feito:localStorage.getItem('fio.enviou')==='1', t:'Responder pelo Fio', d:'Abra uma conversa na lateral e escreva sua resposta.', bt:''},
    {feito:(D.favoritos||[]).length>0, t:'Fixar uma conversa em Favoritas', d:'Clique na estrela no topo da conversa.', bt:''},
  ];
}

// Fechar o dia
function paraFechar(fila){
  return fila.filter(i=>i.tipo!=='outros' && (i.prioridade||pedeResposta(i)||paraHoje(i.pi.grupo)));
}
// A seleção só existe nesta tela. Uma cobrança nova exige uma escolha nova,
// mesmo quando a conversa continua com a mesma chave.
function versaoDoDia(i){ return JSON.stringify([i.key,ultimaCobranca(i),i.prazo]); }
function selecaoDoDia(){
  if(!$('#fechamento .para-amanha')) return null;
  return new Set($$('#fechamento .para-amanha:checked').map(el=>el.value));
}
function escolherAdiamentos(acao){
  const selecao=acao==='sair'?null:new Set(acao==='todas'?$$('.para-amanha').map(el=>el.value):[]);
  renderDia($('#main'),selecao);
  const foco=selecao?$('.para-amanha'):$('[data-lote="escolher"]');
  foco?.focus({preventScroll:true});
}
function loteDoDia(fila,selecao){
  const abertas=paraFechar(fila), ate=proximoRetorno();
  const itens=selecao?abertas.filter(i=>selecao.has(versaoDoDia(i))):abertas;
  const vencidas=itens.filter(i=>i.pi.cls==='late').length;
  const aVencer=itens.filter(i=>riscoAdiamento(i,ate)).length;
  // A confirmação só vale para o texto e o horário vistos na revisão.
  const chave=JSON.stringify([ate,!!selecao,itens.map(i=>[versaoDoDia(i),i.texto,i.quem,i.onde])]);
  return {abertas,itens,ate,vencidas,aVencer,chave};
}
function revisarAdiamento(alvo){
  const botao=$('#main .adiar-lote');
  if(!botao || UI.sel!=='dia') return;
  const lote=loteDoDia(filaAgora(),selecaoDoDia());
  if(alvo?.hasAttribute('data-cancelar')) delete botao.dataset.confirmar;
  else if(botao._lote!==lote.chave){
    toast('A lista mudou. Confira as pendências antes de adiar.');
  }else if((!lote.vencidas && !lote.aVencer) || botao.hasAttribute('data-confirmar')){
    adiarAcoes(lote.itens,lote.ate);
    return;
  }else botao.dataset.confirmar='';
  renderDia($('#main'));
  $('#main .adiar-lote')?.focus();
}
function linhaDoFechamento(i,selecao){
  const canal=i.onde?.replace(/^@/,'')===i.quem?'':i.onde;
  const detalhe=[i.quem,canal].filter(Boolean).join(' · ');
  const texto=`<span>${esc(i.tituloFila||i.texto)}${detalhe?`<small>${esc(detalhe)}</small>`:''}</span>
    <span class="quando ${i.pi.cls}">${esc(i.rotulo)}</span>`;
  if(!selecao) return `<button class="pendencia-dia" data-ir-item="${esc(i.key)}">${forma(i.tipo)}${texto}</button>`;
  const valor=versaoDoDia(i);
  return `<label class="pendencia-dia"><input type="checkbox" class="para-amanha" value="${esc(valor)}"
    ${selecao.has(valor)?'checked':''}>${texto}</label>`;
}
function renderDia(M,selecao=selecaoDoDia()){
  const foco=document.activeElement?.matches('.para-amanha')?document.activeElement.value:null;
  for(const k in ITENS) delete ITENS[k];
  const d=D.dia?.data && D.dia.data!==diaLocal()?{}:D.dia||{}, h0=hoje0();
  const enviadas=P().atualizado && P().atualizado<h0?null:P().minhas_hoje;
  const resp=d.respondidas||[], resol=d.resolvidas||[];
  const tarFeitas=todasTarefas().filter(t=>feito(t.key) && D.feitos[t.key]>=h0 && !resol.some(r=>r.key===t.key));
  const fila=filaAgora(), outros=fila.filter(i=>i.tipo==='outros');
  const {abertas,itens,ate,vencidas,aVencer,chave}=loteDoDia(fila,selecao);
  const confirmar=M.querySelector('.adiar-lote[data-confirmar]')?._lote===chave;
  const fechados=[...resp.map(r=>({t:r.t,txt:r.titulo,tipo:'Resposta'})),
    ...resol.map(r=>({t:r.t,txt:r.titulo,tipo:'Resolvida',key:r.key})),
    ...tarFeitas.map(t=>({t:D.feitos[t.key],txt:t.texto,tipo:'Tarefa concluída',key:t.key}))].sort((a,b)=>b.t-a.t);
  const n=abertas.length, ras=listaRascunhos().length;
  const quantidade=(v,s,p)=>v+' '+(v===1?s:p);
  const balanco=[];
  if(resp.length) balanco.push(quantidade(resp.length,'resposta','respostas'));
  const resolvidas=resol.length+tarFeitas.length;
  if(resolvidas) balanco.push(quantidade(resolvidas,'pendência resolvida','pendências resolvidas'));
  if(enviadas) balanco.push(quantidade(enviadas,'mensagem enviada','mensagens enviadas'));
  const avisos=[];
  if(vencidas) avisos.push(quantidade(vencidas,'prazo já venceu','prazos já venceram'));
  if(aVencer) avisos.push(quantidade(aVencer,'prazo vence até o retorno','prazos vencem até o retorno'));
  const qtd=quantidade(itens.length,'item','itens'), depois=diaDoRetorno(ate), volta=quandoFuturo(ate);
  const acao=!itens.length?'Adiar para '+depois:confirmar?`Adiar ${qtd} mesmo assim`:`Adiar ${qtd} para ${depois}`;
  const opcao=(modo,t)=>`<button class="btn sm ghost" data-act="escolher-lote" data-lote="${modo}">${t}</button>`;
  const comandos=selecao && n?(itens.length===n?opcao('limpar','Desmarcar todas'):opcao('todas','Marcar todas'))+
    opcao('sair','Sair da seleção'):n>1?opcao('escolher','Escolher itens'):'';
  const titulo=selecao && n?`Adiar para ${depois} <span>${itens.length} de ${n}</span>`:`Pendências de hoje <span>${n}</span>`;
  const html=`<div class="head cab-preferencias"><div class="tx"><h1>Fechar o dia</h1><div class="sub">${dataLonga()}</div></div>
      <button class="btn ghost sm" data-sel="">${ICON.home} Meu dia</button></div>
      <div class="home"><div class="fechamento" id="fechamento">
        <section><div class="row titulo-lote"><h2>${titulo}</h2>${comandos}</div>
          ${n?`${abertas.map(i=>linhaDoFechamento(i,selecao)).join('')}
            <div class="revisar-lote">
              <div id="resumo-lote" aria-live="polite">
                ${avisos.length?`<strong class="warn">${avisos.join(' · ')}.</strong>`:''}
                ${!itens.length?`Escolha o que volta ${volta}.`:confirmar?`Adiar ${qtd} até ${volta}?`:`Retorno ${volta}.`} Os prazos continuam os mesmos.
              </div>
              <div class="row">
                <button class="btn primary adiar-lote" aria-describedby="resumo-lote" data-act="adiar-tudo" ${itens.length?'':'disabled'} ${confirmar?'data-confirmar':''}>${ICON.clock} ${acao}</button>
                ${confirmar?'<button class="btn ghost" data-act="adiar-tudo" data-cancelar>Cancelar</button>':''}
              </div>
            </div>`:'<p class="muted">Nenhuma pendência para hoje.</p>'}
          ${avisoAdiados(adiadosTodos())}
          ${ras?`<button class="aviso-adiados btn sm ghost" data-sel="lista:rascunhos">${ICON.pen} ${quantidade(ras,'rascunho','rascunhos')} para revisar ${ICON.chev}</button>`:''}
        </section>
        ${outros.length?`<section><h2>Aguardando retorno <span>${outros.length}</span></h2>${outros.map(i=>linhaDoFechamento(i)).join('')}</section>`:''}
        <section><h2>O que você fechou <span>${fechados.length}</span></h2>
          <p class="muted">${balanco.join(' · ')||'Suas respostas e tarefas concluídas hoje aparecem aqui.'}</p>
          ${fechados.map(f=>`<div class="feito-dia"><time>${hhmm(f.t)}</time>
            <div><small>${f.tipo}</small>${esc(f.txt)}</div>
            ${f.key?`<button class="btn ghost sm" data-desfazer="${esc(f.key)}" aria-label="Desfazer conclusão de ${esc(f.txt)}">Desfazer</button>`:''}</div>`).join('')}
        </section>
      </div></div>`;
  atualizarCentro(M,html,'fechamento');
  const botao=M.querySelector('.adiar-lote');
  if(botao) botao._lote=chave;
  if(foco) $$('.para-amanha').find(el=>el.value===foco)?.focus({preventScroll:true});
}

// Seu jeito de escrever
let ultimoEstilo='';
function metaGuia(e){
  const desde=e.desde?' desde '+new Date(e.desde*1000).toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'}):'';
  return [e.n_mensagens?`${e.n_mensagens} mensagens${desde}`:'',e.atualizado?'Atualizado '+haQuanto(e.atualizado):'',e.editado?'Editado por você':''].filter(Boolean).join(' · ');
}
function renderEstilo(M, forcar){
  const e=D.estilo, apr=D.ocupado?.__estilo;
  const ass=[e?.atualizado,e?.desligado,e?.n_mensagens,apr,D.slack_ok,slackSemPorta()].join('|');
  if(!forcar && ass===ultimoEstilo && $('#estilo-view')){
    // Editar o guia muda só esta linha. Refazer a tela apagaria o desfazer do campo.
    const linha=$('#meta-guia'), meta=e?.guia?metaGuia(e):'';
    if(Boolean(linha)===Boolean(meta)){ if(linha) linha.textContent=meta; return; }
  }
  ultimoEstilo=ass;
  const antigo=$('#guia'), restaurar=guardarSelecao(antigo);
  const acaoAtiva=document.activeElement?.closest('#estilo-view [data-estilo]')?.dataset.estilo;
  const exemplosAbertos=$('#exemplos-guia')?.open;
  const privado=`<p class="nota-escrita">Para criar o guia, o Fio lê até 600 mensagens recentes suas no Slack e, em alguns casos, a mensagem anterior. O Claude recebe trechos dessas conversas. O guia e os exemplos ficam neste computador e acompanham os pedidos de escrita ao Claude.</p>`;
  const conectar=D.slack_ok?'':`<p class="muted">Conecte o Slack para ${e?.guia?'atualizar':'criar'} o guia.</p>
    ${botaoSlack(e?.guia?'sm':'primary','Abrir o Slack pelo Fio')}`;
  let corpo;
  if(apr){
    corpo=`<section><h2>Preparando seu guia</h2><p role="status">${cap(esc(apr))}…</p>
      <p class="muted">Leva cerca de um minuto. Você pode continuar trabalhando no Fio.</p></section>`;
  }else if(e?.guia){
    const meta=metaGuia(e);
    const apagar=armado('esquecer'), substituir=e.editado&&armado('reaprender');
    const mesmoGuia=antigo && antigo.dataset.versao===String(e.atualizado||'');
    const texto=mesmoGuia?antigo.value:e.guia;
    corpo=`<section>
        <h2><label for="guia">Guia de escrita</label></h2>
        <p id="uso-guia" class="muted">Edite as orientações que o Claude usa para escrever seus rascunhos. O Fio salva as mudanças automaticamente.</p>
        <textarea id="guia" aria-describedby="uso-guia" aria-invalid="${!texto.trim()}" aria-errormessage="erro-guia" data-versao="${esc(e.atualizado||'')}" spellcheck="false">${esc(texto)}</textarea>
        <p id="erro-guia" class="err" role="alert">O guia em branco não será salvo. Escreva uma orientação ou use “Apagar guia” abaixo.</p>
        ${meta?`<small id="meta-guia">${esc(meta)}</small>`:''}
      </section>
      ${e.idiomas?`<section><h2>Idiomas</h2><p>${esc(e.idiomas)}</p></section>`:''}
      ${e.frases?.length?`<section><h2>Expressões frequentes</h2><div class="frases">${e.frases.map(f=>`<span>${esc(f)}</span>`).join('')}</div></section>`:''}
      ${e.exemplos?.length?`<details id="exemplos-guia" ${exemplosAbertos?'open':''}>
        <summary>Exemplos das suas conversas <span>${e.exemplos.length}</span></summary>
        ${e.exemplos.map(x=>`<div class="pair">${x.contexto?`<div class="q"><b>${esc(x.de||'Mensagem')}</b> ${esc(x.contexto)}</div>`:''}
          <div class="a"><b>Você</b> ${esc(x.resposta)}</div></div>`).join('')}
      </details>`:''}
      <section><h2>Gerenciar o guia</h2>
        <p id="uso-reaprender" ${substituir?'class="warn" role="alert"':'class="muted"'}>${substituir?'Você vai perder as alterações que fez no guia.':'Ao reaprender, o Claude substitui o guia atual por um novo texto.'}</p>
        <div class="row">
          <button class="btn sm ${substituir?'confirm':''}" data-estilo="aprender" aria-describedby="uso-reaprender" ${D.slack_ok?'':'disabled'}>${ICON.refresh} ${substituir?'Substituir guia':'Reaprender'}</button>
          <button class="btn sm ${apagar?'danger':'ghost apagar-guia'}" data-estilo="esquecer">${ICON.trash} ${apagar?'Confirmar exclusão':'Apagar guia'}</button>
        </div>
        ${apagar?'<p class="warn" role="alert">O guia, suas edições e os exemplos serão apagados deste computador.</p>':''}
        ${conectar}
      </section>`;
  }else{
    corpo=`<section><h2>${e?.desligado?'Guia apagado':'Respostas com o seu jeito de escrever'}</h2>
      <p>${e?.desligado?'O Claude voltou a usar o tom padrão. Você pode criar outro guia quando quiser.':'O Claude identifica seu tom, as expressões que você usa e como costuma falar com clientes e colegas. Você pode revisar o guia e ajustar cada sugestão antes de enviar.'}</p>
      ${D.slack_ok?`<button class="btn primary" data-estilo="aprender">${ICON.pen} ${e?.desligado?'Aprender de novo':'Criar guia de escrita'}</button>`:conectar}
    </section>`;
  }
  manterRolagem(M,()=>{
    M.innerHTML=`<div class="head cab-preferencias"><div class="tx"><h1>Seu jeito de escrever</h1></div>
      <button class="btn ghost sm" data-sel="ajustes">${ICON.gear} Ajustes</button></div>
      <div class="home" id="estilo-view"><div class="guia-escrita">${corpo}${privado}</div></div>`;
    const campo=$('#guia');
    if(campo){
      campo.style.height='auto';
      campo.style.height=(campo.scrollHeight+4)+'px';
      restaurar?.(campo);
    }
    if(acaoAtiva) M.querySelector(`[data-estilo="${acaoAtiva}"]`)?.focus({preventScroll:true});
  });
}

// Ajustes
let CHK=null, chkPedido=false;
function linhaChk(estado, titulo, texto, botoes=''){
  const ic=estado==='ok'?ICON.check:estado==='warn'?'!':estado==='err'?ICON.x:'<span class="spin"></span>';
  return `<div class="chk"><div class="ico ${estado}" aria-hidden="true">${ic}</div>
    <div class="tx"><div class="a">${titulo}</div><div class="b">${texto}</div></div>${botoes}</div>`;
}
function assinaturaClaude(negrito){
  if(CHK && !CHK.claude_logado) return 'Entre no Claude para o Fio ler as conversas';
  const pl=CHK?.claude_plano?esc(cap(String(CHK.claude_plano))):'';
  return 'O Fio usa a sua assinatura do Claude'+(pl?' (plano '+(negrito?'<b>'+pl+'</b>':pl)+')':'');
}
function conexoesHTML(){
  const c=CHK;
  if(!c) return linhaChk('', 'Conferindo conexões…', 'Slack, Claude e agenda deste computador.');
  let h='';
  if(D.slack_ok) h+=linhaChk('ok','Slack',`Conectado${c.nome?' como <b>'+esc(c.nome)+'</b>':''}${c.time?' em <b>'+esc(c.time)+'</b>':''}.`);
  else if(!c.slack) h+=linhaChk('err','Slack','Instale o aplicativo do Slack neste computador para conectar sua conta.');
  else if(c.slack_sem_porta) h+=linhaChk('warn','Slack','Para conectar sua conta, o Fio precisa fechar e abrir o Slack.',
    '<button class="btn sm primary" data-act="reabrir-slack">Fechar e reabrir o Slack</button>');
  else if(c.slack_porta && c.slack_sem_login) h+=linhaChk('warn','Slack','Entre na sua conta na janela do Slack.');
  // porta aberta e a ponte ainda sem ler a página, ou o Slack do Fio ainda subindo
  else if(c.slack_porta || c.slack_aberto) h+=linhaChk('','Slack','Conectando ao Slack…');
  else h+=linhaChk('err','Slack','O aplicativo está fechado.','<button class="btn sm primary" data-act="slack">Abrir pelo Fio</button>');
  if(!c.claude) h+=linhaChk('warn','Claude','Instale o Claude Code para usar resumos e sugestões de escrita. O chat funciona sem ele.');
  else if(!c.claude_logado) h+=linhaChk('warn','Claude','Entre na sua conta para usar o Claude Code.','<button class="btn sm primary" data-act="entrar-claude">Entrar no Claude</button>');
  else h+=linhaChk('ok','Claude',`Conectado. ${assinaturaClaude(true)}.`);
  const agenda=c.calendario?situacaoAgenda():'ausente';
  if(agenda==='ok') h+=linhaChk('ok','Agenda','Conectada. Veja as reuniões em Meu dia.');
  else if(agenda==='ausente') h+=linhaChk('warn','Agenda','Opcional. Ative a cópia offline do calendário no Thunderbird para ver suas reuniões.');
  else if(agenda==='consultando') h+=linhaChk('','Agenda',avisoAgenda(agenda));
  else h+=linhaChk('warn','Agenda',avisoAgenda(agenda)+' O Fio tenta de novo automaticamente.');
  return h;
}
function opt(chave, titulo, texto, on){
  return `<div class="opt com-chave">
    <label class="tx" for="aj-${chave}"><span class="a" id="rotulo-${chave}">${titulo}</span><span class="b" id="info-${chave}">${texto}</span></label>
    <button class="sw${on?' on':''}" id="aj-${chave}" data-cfg="${chave}" role="switch" aria-checked="${on}"
      aria-labelledby="rotulo-${chave}" aria-describedby="info-${chave}"></button>
  </div>`;
}
function ajustesJanela(c){
  if(typeof D.bandeja!=='boolean') return '';
  const manter=c.segundo_plano!==false;
  const texto=manter?'Clique no ícone da bandeja para voltar. Para encerrar, clique com o botão direito e escolha “Sair do Fio”.':
    'Fechar a janela também encerra o acompanhamento das tarefas.';
  return `<section class="grupo" id="aj-janela"><h2>Janela</h2>
    ${D.bandeja?opt('segundo_plano','Continuar em segundo plano ao fechar',texto,manter):
      `<p class="nota-ajustes">${D.sistema==='windows'?'No Windows, fechar a janela encerra o Fio e os avisos de tarefas.':
        'A bandeja do sistema está indisponível. Fechar a janela encerra o Fio.'}</p>`}
    </section>`;
}
function ajustesGerais(c){
  return preferenciasVisuais(c)+ajustesJanela(c)+`<section class="grupo"><h2>Equipe</h2>
    ${opt('modo_lider','Modo líder','Veja as entregas da sua equipe nas conversas acompanhadas.', c.modo_lider===true)}
    ${c.modo_lider===true?`<div class="opt"><div class="tx"><div class="a">Sua equipe</div>
      <div class="b">${equipe().length?esc(equipe().map(p=>p.nome).join(', ')):'Escolha os nomes aqui ou arraste um contato para Pessoas na lateral.'}</div></div>
      <button class="btn sm" data-act="pal-pessoas">${ICON.plus} Escolher pessoas</button></div>`:''}
    </section>
    ${D.atualizacao?atualizacoesHTML(D.atualizacao):''}
    <section class="grupo"><h2>Sobre o Fio</h2><div class="opt">
      <div class="tx"><div class="a">${D.versao?'Versão '+esc(D.versao):'Boas-vindas'}</div>
      <div class="b">Conheça a janela e veja como organizar o dia.</div></div>
      <button class="btn sm" data-act="boas-vindas">Rever introdução</button></div>
      <p class="nota-ajustes">O Fio salva os dados neste computador e usa a sua conta do Slack. O Claude recebe o conteúdo das conversas que você escolhe acompanhar e o contexto dos pedidos de escrita e resumo.</p>
    </section>`;
}
function ajustesAvisos(c){
  const ativos=c.avisos!==false;
  return `<section class="grupo"><h2>Área de trabalho</h2>
    ${opt('avisos','Avisos do Fio','O Slack continua cuidando das notificações de mensagens e menções.',ativos)}
    </section>
    ${ativos?`<section class="grupo"><h2>Quando avisar</h2>
      ${opt('avisar_tarefa','Nova tarefa','O Claude identificou um pedido para você em uma conversa acompanhada.',c.avisar_tarefa!==false)}
      ${opt('avisar_promessa','Prazo próximo','Faltam 30 minutos para entregar uma tarefa ou cumprir uma promessa.',c.avisar_promessa!==false)}
      ${opt('avisar_adiado','Retorno de item adiado','Chegou a hora de retomar uma pendência.',c.avisar_adiado!==false)}
      ${opt('avisar_cobrar','Mensagem sem resposta','O prazo do lembrete que você criou terminou e ainda falta uma resposta.',c.avisar_cobrar!==false)}
    </section>`:''}`;
}
function ajustesEscrita(){
  return `<section class="grupo"><h2>Sugestões do Claude</h2>
    <div class="opt"><div class="tx"><div class="a">Seu jeito de escrever</div>
      <div class="b">${D.estilo?.guia?'Revise o guia de escrita e os exemplos que o Claude usa para redigir respostas.':'Crie um guia de escrita com base nas mensagens que você enviou.'}</div></div>
      <button class="btn sm" data-sel="estilo">${ICON.pen} ${D.estilo?.guia?'Revisar guia':'Conhecer o guia'}</button>
    </div></section>
    <section class="grupo" id="aj-prontas"><h2>Respostas prontas</h2>${prontasAjustesHTML()}</section>`;
}
function ajustesConexoes(c){
  return `<section class="grupo" id="aj-conexoes">
    <div class="cab-conexoes"><h2>Neste computador</h2><button class="btn sm ghost" data-act="checar">${ICON.refresh} Conferir de novo</button></div>
    <div aria-live="polite">${conexoesHTML()}</div></section>
    <section class="grupo"><h2>Conversas acompanhadas</h2>
      ${opt('claude_auto','Leitura automática','O Claude Haiku lê as novas mensagens e atualiza o resumo e as tarefas das conversas escolhidas. Se desativar, use “Ler agora”.',c.claude_auto!==false)}
      <p class="nota-ajustes">Na caixa de mensagem, use “Rascunhar” ou “Ajustar” para pedir uma sugestão ao Claude. Você revisa o texto antes de confirmar o envio.</p>
    </section>`;
}
const SECOES_AJUSTES={geral:'Geral',avisos:'Avisos',escrita:'Escrita',conexoes:'Conexões'};
function abrirSecaoAjustes(secao){
  if(UI.sel!=='ajustes' || !Object.hasOwn(SECOES_AJUSTES,secao)) return;
  UI.ajSecao=secao;
  renderAjustes($('#main'),true);
  $('#main .home').scrollTop=0;
  $('#aj-sec-'+secao).focus({preventScroll:true});
}
function renderAjustes(M, forcar){
  const c=cfg(), foco=document.activeElement;
  if(!forcar && foco?.closest('#main .prf,#main .preferencias select')) return;
  const id=foco?.closest('#main .aj') && foco.id;
  const destino=UI.ajFoco;
  UI.ajFoco=null;
  if(destino==='prontas') UI.ajSecao='escrita';
  else if(destino==='horarios') UI.ajSecao='geral';
  else if(destino==='conexoes') UI.ajSecao='conexoes';
  else if(!$('.aj',M)) UI.ajSecao=$('#estilo-view')?'escrita':'geral';
  const secao=UI.ajSecao;
  // O Fio pode abrir direto em Ajustes, sem passar por selecionar().
  if(!CHK && !chkPedido){ chkPedido=true; send({action:'checar'}); }
  const abas=Object.entries(SECOES_AJUSTES).map(([k,nome])=>
    `<button id="aj-sec-${k}" data-act="aj-secao" data-secao="${k}" aria-pressed="${secao===k}">${nome}</button>`).join('');
  const conteudo=({geral:ajustesGerais,avisos:ajustesAvisos,escrita:ajustesEscrita,conexoes:ajustesConexoes})[secao](c);
  manterRolagem(M,()=>{
    M.innerHTML=`<div class="head cab-preferencias"><div class="tx"><h1>Ajustes</h1></div>
      <button class="btn ghost sm" data-sel="">${ICON.home} Meu dia</button></div>
      <div class="home"><div class="aj">
        <div class="categorias-aj" role="group" aria-label="Seção de ajustes">${abas}</div>
        ${conteudo}
      </div></div>`;
  });
  if(destino) $('#aj-'+destino)?.scrollIntoView({block:'start'});
  else if(id) document.getElementById(id)?.focus({preventScroll:true});
}

// Boas-vindas
const BV = {passo:0, escolhidas:new Set(), timer:null, acompanhadas:0};
function abrirBoasVindas(){
  BV.passo=0; BV.escolhidas=new Set(); BV.acompanhadas=0;
  const b=$('#bv');
  b.setAttribute('role','dialog');
  b.setAttribute('aria-modal','true');
  b.setAttribute('aria-labelledby','bv-titulo');
  b.classList.add('on');
  $('#app').inert=true;
  irBV(0);
}
function fecharBoasVindas(){
  $('#bv').classList.remove('on'); clearInterval(BV.timer); BV.timer=null;
  $('#app').inert=false;
  $('#main [data-act="boas-vindas"]')?.focus({preventScroll:true});
  send({action:'config', mudancas:{boas_vindas:true}}); if(D&&D.config) D.config.boas_vindas=true;
}
function irBV(p){ BV.passo=p; pintarBV(); $('#bv').scrollTop=0; $('#bv-titulo')?.focus({preventScroll:true}); }
// O relógio continua contando quando a resposta da checagem chega.
function pintarBV(checar=true){
  const B=$('#bv'); if(!B.classList.contains('on')) return;
  if(checar){ clearInterval(BV.timer); BV.timer=null; }
  const total=5, passo=BV.passo;
  const topo=`<div class="bv-topo"><span>${LOGO} Fio</span><small>${passo+1} de ${total}</small></div>
    <div class="passos-bv" aria-hidden="true">${Array.from({length:total},(_,i)=>`<span class="${i<=passo?'on':''}"></span>`).join('')}</div>`;
  const linha=(ic,titulo,detalhe)=>`<div class="bv-linha">${ic}<span><b>${titulo}</b>${detalhe}</span></div>`;
  let titulo, corpo, acao='Continuar';
  if(passo===0){
    titulo='O que ficou combinado?';
    corpo=`<p class="lead">Organize suas tarefas e acompanhe o que ainda precisa de uma resposta no Slack.</p>
      ${linha(ICON.listaAberta,'Nova tarefa','Anote o próximo passo e o prazo, mesmo sem conexão.')}
      ${linha(ICON.thread,'Conversas','Transforme uma mensagem em tarefa e volte ao pedido original com um clique.')}
      ${linha(ICON.spark,'Acompanhadas','Escolha as conversas em que o Claude pode identificar tarefas, decisões e prazos.')}`;
    acao='Começar';
  }else if(passo===1){
    titulo='Conexões';
    corpo=`<p class="lead">O Fio usa a conta aberta no aplicativo do Slack deste computador.</p>
      ${conexoesHTML()}${D.slack_ok?'':'<p class="muted">O Fio verifica a conexão a cada 3 segundos.</p>'}`;
    if(!D.slack_ok) acao='Continuar sem o Slack';
    BV.slackPintado=!!D.slack_ok;
    // Cada conferência roda o Claude Code (auth status): nada com a janela escondida nem com tudo conectado
    // (e já na tela); com o Slack já conectado, só a cada 15 s.
    if(checar){ send({action:'checar'}); BV.ticks=0; BV.timer=setInterval(()=>{
      BV.ticks++;
      if(document.hidden || D.slack_ok && BV.slackPintado && (CHK?.claude_logado || BV.ticks%5)) return;
      send({action:'checar'});
    },3000); }
  }else if(passo===2){
    const e=D.estilo, apr=D.ocupado?.__estilo;
    titulo='Seu jeito de escrever';
    corpo=`<p class="lead">O Claude pode usar suas mensagens recentes para aprender seu tom e suas expressões. Para editar ou apagar o guia, abra “Seu jeito” na lateral.</p>
      ${apr?`<p role="status">${cap(esc(apr))}… Você pode continuar enquanto o guia fica pronto.</p>`
        :e?.guia?`<p class="ok">${ICON.check} Seu guia de escrita está pronto.</p>`
        :`<p>O Fio lê até 600 mensagens suas e, em alguns casos, a mensagem anterior. O Claude recebe esses trechos para preparar o guia. Nenhuma mensagem é enviada no Slack.</p>
          <button class="btn" data-estilo="aprender" ${D.slack_ok&&!(CHK&&!CHK.claude_logado)?'':'disabled'}>${ICON.pen} Criar guia de escrita</button>
          ${!D.slack_ok?'<p class="muted">Conecte o Slack para criar o guia.</p>'
            :CHK&&!CHK.claude_logado?'<p class="muted">Entre no Claude em Conexões para criar o guia.</p>':''}`}`;
    if(!e?.guia&&!apr) acao='Fazer depois';
  }else if(passo===3){
    const ja=new Set(seguidas().map(c=>c.channel||c.k));
    const recs=(D.recentes||[]).filter(r=>r.latest && !ja.has(r.id)).sort((a,b)=>(b.mentions-a.mentions)||((b.unread?1:0)-(a.unread?1:0))||(b.latest-a.latest)).slice(0,10);
    titulo='Conversas para acompanhar';
    corpo=`<p class="lead">Nas conversas que escolher, o Claude lê as novidades, identifica tarefas e resume as decisões. Você pode mudar a seleção depois.</p>
      ${recs.length?recs.map(r=>`<button class="escolha-bv" data-bvesc="${esc(r.id)}" aria-pressed="${BV.escolhidas.has(r.id)}">
        ${avatar(r.avatar,r.label,'',r.tipo==='dm'?'':r.tipo)}
        <span><b>${esc(r.label)}</b><small>${r.mentions?r.mentions+(r.mentions===1?' menção':' menções')+' · ':r.unread?'Não lida · ':''}Última mensagem ${haQuanto(r.latest)}</small></span>
        <span class="marca-bv">${BV.escolhidas.has(r.id)?ICON.check:''}</span></button>`).join('')
        :`<p class="muted">${D.slack_ok?'Sem outras conversas recentes. Você também pode escolher uma conversa na lateral.':'Conecte o Slack depois para escolher as conversas.'}</p>`}
      <p class="muted">${assinaturaClaude(false)}.</p>`;
    const n=BV.escolhidas.size;
    acao=n?'Acompanhar '+n+(n===1?' conversa':' conversas'):'Fazer depois';
  }else{
    titulo='Como organizar o dia';
    corpo=`${BV.acompanhadas?`<p class="ok" role="status">${ICON.check} Você escolheu ${BV.acompanhadas} ${BV.acompanhadas===1?'conversa':'conversas'} para acompanhar.</p>`:''}
      ${linha(ICON.cal,'Meu dia','Confira sua agenda e escolha as prioridades de hoje.')}
      ${linha(ICON.tasks,'Pendências','Veja suas tarefas, promessas, pedidos de resposta e retornos.')}
      ${linha(ICON.users,'Pessoas','Veja quem espera algo de você e de quem você espera uma entrega.')}
      <p class="muted">Ao usar “Rascunhar”, revise a sugestão e confirme o envio no segundo clique.</p>`;
    acao='Abrir o Fio';
  }
  const foco=document.activeElement?.closest('#bv button,#bv-titulo');
  const atributo=['bv','bvesc','act','estilo'].find(k=>foco?.dataset[k]!==undefined);
  B.innerHTML=`<div class="bvw">${topo}<h1 id="bv-titulo" tabindex="-1">${titulo}</h1>${corpo}
    <div class="bv-acoes">
      ${passo<total-1?`<button class="btn ghost" data-bv="${passo?passo-1:'pular'}">${passo?'Voltar':'Pular introdução'}</button>`:''}
      <button class="btn primary" data-bv="${passo===total-1?'fim':passo+1}">${acao}</button>
    </div></div>`;
  if(foco?.id==='bv-titulo') $('#bv-titulo').focus({preventScroll:true});
  else if(atributo) $$('button',B).find(b=>b.dataset[atributo]===foco.dataset[atributo])?.focus({preventScroll:true});
}
function bvAcao(v){
  if(v==='pular' || v==='fim'){ fecharBoasVindas(); return; }
  const p=+v;
  if(BV.passo===2 && p===3){ const e=D.estilo; if(!(e&&e.guia) && !(D.ocupado||{}).__estilo) send({action:'config', mudancas:{estilo_auto:false}}); }
  if(BV.passo===3 && p===4 && BV.escolhidas.size){
    for(const id of BV.escolhidas){ const r=conversa(id); send({action:'seguir', channel:id, name:r?r.label:id, silencioso:true}); }
    BV.acompanhadas=BV.escolhidas.size;
    BV.escolhidas=new Set();
  }
  irBV(p);
}
