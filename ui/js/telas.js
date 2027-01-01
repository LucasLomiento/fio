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
    UI.rtab='claude'; UI.itensNovos=null;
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
  if(movendo) return;   // um item no meio de um arrasto (itens.js)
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
  if(sel==='lista:rotinas') return renderRotinas(M);
  if(sel?.startsWith('rotina:')) return renderRotina(M,sel.slice(7));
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
  return slackSemPorta() ? `<button class="btn ${cls}" data-act="reabrir-slack">${T`Fechar e reabrir o Slack`}</button>`
    : `<button class="btn ${cls}" data-act="slack">${texto}</button>`;
}
// O que termina fora do Fio (abrir o Slack, instalar o Claude, entrar na conta): confere sozinho até dar certo ou cansar.
const ESPERA={}; let vigia=null;
function aguardando(quem){ return Date.now()<(ESPERA[quem]||0); }
function aguardar(quem,minutos){
  ESPERA[quem]=Date.now()+minutos*60e3;
  vigia??=setInterval(()=>{
    if(D.slack_ok) delete ESPERA.slack;
    if(CHK?.claude) delete ESPERA.instalar;
    if(CHK?.claude_logado) delete ESPERA.login;
    if(Object.keys(ESPERA).some(aguardando)){ if(!document.hidden) send({action:'checar'}); return; }
    clearInterval(vigia); vigia=null; for(const k in ESPERA) delete ESPERA[k];
    if(D) render(D);
  },4000);
}
// Antes da primeira resposta do Slack, uma lista vazia não quer dizer "tudo em dia".
function conferindo(){
  if(D.slack_ok) return D.ultimo_ciclo===0?'busca':'';
  return D.slack_fase!=='login' && !slackSemPorta() && (D.slack_fase==='conferindo' || aguardando('slack')) ? 'slack' : '';
}
function conferindoHTML(){
  return conferindo()==='busca'?trabalhando(T`Procurando suas pendências no Slack…`,T`Na primeira vez, pode levar alguns minutos. A lista aparece aqui sozinha.`)
    :trabalhando(T`Conferindo o Slack…`,T`Suas pendências aparecem aqui assim que ele responder.`);
}
// O login do Slack volta do navegador para o Slack normal do Windows, não para o do Fio: oferece trazer a conta.
function loginSlack(){
  const fora=CHK?.slack_login_fora||'';
  if(fora==='espera') return {estado:'',texto:T`Encontrei a sua conta em outra janela do Slack. Só um instante…`,botao:''};
  if(fora) return {estado:'warn',texto:T`A sua conta entrou em outra janela do Slack. Para usar a mesma conta, o Fio precisa fechar e abrir o Slack.`,
    botao:`<button class="btn sm primary" data-act="trazer-login">${T`Usar essa conta`}</button>`};
  return {estado:'warn',texto:LOGIN_SLACK(),botao:`<button class="btn sm primary" data-act="slack">${T`Mostrar o Slack`}</button>`};
}
const LOGIN_SLACK=()=>T`Entre na sua conta na janela do Slack. É só na primeira vez, mesmo que você já use o Slack neste computador.`;
// Ao abrir o Fio (ou quando o computador acorda), ele lê o que chegou no Slack enquanto isso. Diz o que está lendo e de quando
// é o que ainda está na tela: sem isso, a lista de antes parece a de agora.
const PASSOS_VOLTA={seguidas:T`Conversas que você acompanha`,mencoes:T`Suas menções`,recentes:T`Conversas recentes`,pendencias:T`Mensagens diretas e pedidos`};
function voltaSlack(){ return D.slack_ok && !slackSemResposta() && D.volta || null; }
function voltaHTML(){
  const v=voltaSlack();
  if(!v) return '';
  const velha=v.lista && agora()-v.lista>120?T`o que você vê é de ${quandoCurto(v.lista)}`:'';
  return `<div class="volta-slack" role="status"><span class="spin"></span><span class="tx"><b>${T`Lendo o que chegou no Slack…`}</b>
    <small>${esc([PASSOS_VOLTA[v.passo],velha].filter(Boolean).join(' · '))}</small></span><small>${T`${v.n} de ${v.de}`}</small><i style="width:${Math.round(v.n/v.de*100)}%"></i></div>`;
}
// a conversa que o Claude está lendo agora, sozinho ou porque você pediu
function claudeLendo(){
  const k=Object.keys(D.ocupado||{}).find(k=>D.ocupado[k]==='lendo' && D.seguidas?.[k]), c=k && D.seguidas[k];
  if(!c && D.ocupado?.projetos && UI.quadros===POR_PROJETO && naFila(UI.sel)) return T`O Claude está separando por projeto`;
  return !c?'':c.notas?T`O Claude está lendo as suas notas`:T`O Claude está lendo ${curto(label(c.name||''),28)}`;
}
function avisoConexao(){
  if(D.slack_ok) return voltaHTML();
  if(conferindo()) return conferindoHTML();
  if(D.slack_fase==='login'){
    const l=loginSlack();
    return `<div class="aviso" style="margin:0 0 6px"><span class="dot warn"></span><div class="tx"><div class="a">${T`Falta entrar no Slack`}</div>
      <div class="b">${l.texto}</div></div><div class="acts">${l.botao}</div></div>`;
  }
  const sem=slackSemPorta();
  return `<div class="aviso" style="margin:0 0 6px"><span class="dot err"></span><div class="tx"><div class="a">${sem?T`O Slack está aberto sem a conexão do Fio`:T`O Slack não está conectado ao Fio`}</div>
    <div class="b">${sem?T`Para conectar sua conta, o Fio precisa fechar o Slack e abrir de novo.`:T`O Fio usa o Slack aberto no seu computador. Abra o Slack pelo Fio para ver as conversas e responder a elas.`}</div></div>
    <div class="acts">${botaoSlack('sm primary',T`Abrir o Slack pelo Fio`)}<button class="btn sm ghost" data-sel="ajustes">${T`Ajuda`}</button></div></div>`;
}

// Ações compartilhadas pela fila, pelo fechamento do dia e pela página de uma pessoa.
function registrar(tipo, item){ ITENS[item.key]={tipo, item}; return item.key; }
function tituloItem(it){
  const i=it.item;
  if(it.tipo==='precisa') return i.de+(i.kind==='aw'&&i.x.tipo==='dm'?'':T` em ${i.onde}`);
  if(it.tipo==='promessa') return T`Promessa: ${i.texto}`;
  if(it.tipo==='tarefa') return i.texto;
  if(it.tipo==='cobrar') return T`Lembrete: ${i.texto}`;
  if(it.tipo==='entrega') return (i.dono&&i.dono!=='eu'?primeiroNome(i.dono)+': ':'')+i.texto;
  if(it.tipo==='frente') return i.texto;
  return T`Esperando ${i.quem||T`resposta em ${i.onde}`}`;
}
function acaoItem(key, acao, el){
  const it=ITENS[key]; if(!it) return;
  const i=it.item;
  if(acao==='foco'){
    const foco=prioridade=>send({action:'priorizar',key:i.ok||key,prioridade}), antes=!!noFoco(i);
    foco(!antes); guardarVolta(i.texto,()=>foco(antes)); return;
  }
  if(acao==='anotar'){ tarefaDoPedido(i); return; }
  if(acao==='conferir'){
    menuCobrar({m:{ts:i.alvo.msg,text:i.o?.texto||i.texto},ch:i.alvo.channel,th:i.alvo.thread},el); return;
  }
  if(acao==='tirar-lembrete'){ descobrar(i.ck); return; }
  if(acao==='editar-tarefa'){ abrirEditorTarefa(i); return; }
  if(acao==='certa'){ confirmarTarefa(i); return; }
  if(acao==='menu'){ abrirMenu(el,itensPendencia(key),curto(i.texto,60)); return; }
  if(acao==='escolher'){ escolherItem(key); return; }
  if(acao==='concluir'){ concluirItem(key, it); return; }
  if(acao==='fazendo'){ marcarFazendo(i); return; }
  if(acao==='item'){ acaoDoItem(key,el); return; }
  if(acao==='mudar-projeto'){ abrirMenu(el,menuProjetos(i),T`De que projeto é?`); return; }
  if(acao==='projeto'){
    const projeto=el.dataset.projeto;
    send({action:'projeto_da_nota',chave:i.chave,id:i.id,projeto});
    const {duvida}=i, trocar=x=>{ const t=D.seguidas?.[i.chave]?.analise?.tarefas?.find(t=>t.id===i.id); if(t) Object.assign(t,{duvida:null,projeto:null},x); render(D); };
    trocar({projeto:projeto||null});
    guardarVolta(i.texto,()=>{ send({action:'projeto_da_nota',chave:i.chave,id:i.id,duvida}); trocar({duvida}); }); return;
  }
  if(acao==='respondido' && i.pedido){ resolver(i.pedido.ok, T`${i.pedido.de} em ${i.onde}`, T`Marcado como respondido`); return; }
  if(acao==='abrir'){ if(i.alvo&&i.alvo.channel) abrirChat(i.alvo.channel, {thread:i.alvo.thread, msg:i.alvo.msg}); return; }
  if(acao==='resolver' && i.oks){ resolverVarios(i.oks, tituloItem(it), i.aviso||T`Marcado como entregue`); return; }
  if(acao==='desfazer' && i.oks){ for(const k of i.oks) desfazer(k); return; }
  if(acao==='resolver'){ resolver(i.ok||i.key, tituloItem(it), ['entrega','pprom'].includes(it.tipo)?T`Marcado como entregue`:null); return; }
  if(acao==='adiar') menuAdiar(el,{...i,tituloAdiar:tituloItem(it)});
}
function resolver(key, titulo, msg, lembrete){
  send({action:'dispensar',key,titulo,lembrete}); D.feitos=D.feitos||{}; D.feitos[key]=agora();
  const d=D.dia||(D.dia={}); (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora(),lembrete});
  toast(msg||T`Marcado como resolvido`, [{t:T`Desfazer`, nome:titulo, vale:()=>feito(key), fn:()=>{desfazer(key); if(lembrete) restaurarCobranca(lembrete);}},...verConcluidas()]); render(D);
}
// a mesma entrega pode ter mais de uma chave (a tarefa do caderno e a promessa que a pessoa escreveu)
function resolverVarios(keys, titulo, msg){
  D.feitos=D.feitos||{}; const d=D.dia||(D.dia={});
  for(const [n,key] of keys.entries()){   // "O que você fechou" mostra a entrega uma vez
    send({action:'dispensar',key,titulo:n?undefined:titulo}); D.feitos[key]=agora();
    if(!n) (d.resolvidas||(d.resolvidas=[])).push({key,titulo,t:agora()});
  }
  toast(msg||T`Marcado como resolvido`, [{t:T`Desfazer`, nome:titulo, vale:()=>keys.some(k=>feito(k)), fn:()=>{ for(const key of keys) desfazer(key); }},...verConcluidas()]); render(D);
}
// onde o item foi parar: as concluídas ficam no pé de Pendências, em Tudo
function verConcluidas(){
  if(naFila(UI.sel) && $('.item-fila.fechada')) return [];
  return [{t:T`Ver concluídas`,fn:()=>{
    selecionar('lista:agora',{buscaFila:'',verConcluidas:true});
    $('.concluidas-fila')?.scrollIntoView({block:'start'});
  }}];
}
function desfazer(key){
  send({action:'dispensar',key,desfazer:true}); if(D.feitos) delete D.feitos[key];
  if(D.historico?.[key]) D.historico[key].reaberta=agora();   // o que te passaram volta a ser oferta na próxima busca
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
    {feito:!!D.slack_ok, t:T`Conectar o Slack`, d:T`Use a conta aberta neste computador.`, bt:D.slack_ok?'':botaoSlack('sm',T`Abrir pelo Fio`)},
    {feito:!!(e&&(e.guia||e.desligado)), t:T`Personalizar as respostas`, d:T`Se quiser, ensine o Claude a escrever no seu tom.`, bt:`<button class="btn sm" data-sel="estilo">${ICON.pen} ${T`Seu jeito`}</button>`},
    {feito:seguidas().length>0, t:T`Acompanhar uma conversa`, d:T`O Claude reúne pedidos, decisões e prazos das conversas que você escolher.`, bt:`<button class="btn sm" data-act="pal">${ICON.plus} ${T`Escolher`}</button>`},
    {feito:localStorage.getItem('fio.enviou')==='1', t:T`Responder pelo Fio`, d:T`Abra uma conversa na lateral e escreva sua resposta.`, bt:''},
    {feito:(D.favoritos||[]).length>0, t:T`Fixar uma conversa em Favoritas`, d:T`Clique na estrela no topo da conversa.`, bt:''},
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
    toast(T`A lista mudou. Confira as pendências antes de adiar.`);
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
  const entregues=Object.values(D.historico||{}).filter(h=>h.key.startsWith('as:') && !h.reaberta && h.feito_em>=h0);
  const fila=filaAgora(), outros=fila.filter(i=>i.tipo==='outros');
  const {abertas,itens,ate,vencidas,aVencer,chave}=loteDoDia(fila,selecao);
  const confirmar=M.querySelector('.adiar-lote[data-confirmar]')?._lote===chave;
  const fechados=[...resp.map(r=>({t:r.t,txt:r.titulo,tipo:T`Resposta`})),
    ...resol.map(r=>({t:r.t,txt:r.titulo,tipo:T`Resolvida`,key:r.key})),
    ...entregues.map(h=>({t:h.feito_em,txt:curto(textoPlano(h.texto),120),tipo:T`Tarefa concluída`,key:h.key})),
    ...tarFeitas.map(t=>({t:D.feitos[t.key],txt:t.texto,tipo:T`Tarefa concluída`,key:t.key}))].sort((a,b)=>b.t-a.t);
  const n=abertas.length, ras=listaRascunhos().length, rotinasPendentes=rotinasDoDia(), adiados=avisoAdiados(adiadosTodos());
  const quantidade=(v,s,p)=>v+' '+(v===1?s:p);
  const balanco=[];
  if(resp.length) balanco.push(quantidade(resp.length,T`resposta`,T`respostas`));
  const resolvidas=resol.length+tarFeitas.length+entregues.length;
  if(resolvidas) balanco.push(quantidade(resolvidas,T`pendência resolvida`,T`pendências resolvidas`));
  if(enviadas) balanco.push(quantidade(enviadas,T`mensagem enviada`,T`mensagens enviadas`));
  const avisos=[];
  if(vencidas) avisos.push(quantidade(vencidas,T`prazo já venceu`,T`prazos já venceram`));
  if(aVencer) avisos.push(quantidade(aVencer,T`prazo vence até o retorno`,T`prazos vencem até o retorno`));
  const qtd=quantidade(itens.length,T`item`,T`itens`), depois=diaDoRetorno(ate), volta=quandoFuturo(ate);
  const acao=!itens.length?T`Adiar para ${depois}`:confirmar?T`Adiar ${qtd} mesmo assim`:T`Adiar ${qtd} para ${depois}`;
  const opcao=(modo,t)=>`<button class="btn sm ghost" data-act="escolher-lote" data-lote="${modo}">${t}</button>`;
  const comandos=selecao && n?(itens.length===n?opcao('limpar',T`Desmarcar todas`):opcao('todas',T`Marcar todas`))+
    opcao('sair',T`Sair da seleção`):n>1?opcao('escolher',T`Escolher itens`):'';
  const titulo=selecao && n?`${T`Adiar para ${depois}`} <span>${T`${itens.length} de ${n}`}</span>`:`${T`Pendências de hoje`} <span>${n}</span>`;
  const html=`<div class="head cab-preferencias"><div class="tx"><h1>${T`Fechar o dia`}</h1><div class="sub">${dataLonga()}</div></div>
      <button class="btn ghost sm" data-sel="">${ICON.home} ${T`Meu dia`}</button></div>
      <div class="home"><div class="fechamento" id="fechamento">
        ${n || !rotinasPendentes || ras || adiados?`<section><div class="row titulo-lote"><h2>${titulo}</h2>${comandos}</div>
          ${n?`${abertas.map(i=>linhaDoFechamento(i,selecao)).join('')}
            <div class="revisar-lote">
              <div id="resumo-lote" aria-live="polite">
                ${avisos.length?`<strong class="warn">${avisos.join(' · ')}.</strong>`:''}
                ${T`${!itens.length?T`Escolha o que volta ${volta}.`:confirmar?T`Adiar ${qtd} até ${volta}?`:T`Retorno ${volta}.`} Os prazos continuam os mesmos.`}
              </div>
              <div class="row">
                <button class="btn primary adiar-lote" aria-describedby="resumo-lote" data-act="adiar-tudo" ${itens.length?'':'disabled'} ${confirmar?'data-confirmar':''}>${ICON.clock} ${acao}</button>
                ${confirmar?`<button class="btn ghost" data-act="adiar-tudo" data-cancelar>${T`Cancelar`}</button>`:''}
              </div>
            </div>`:rotinasPendentes?'':`<p class="muted">${T`Nenhuma pendência para hoje.`}</p>`}
          ${adiados}
          ${ras?`<button class="aviso-adiados btn sm ghost" data-sel="lista:rascunhos">${ICON.pen} ${ras===1?T`1 rascunho para revisar`:T`${ras} rascunhos para revisar`} ${ICON.chev}</button>`:''}
        </section>`:''}
        ${rotinasPendentes}
        ${outros.length?`<section><h2>${T`Aguardando retorno`} <span>${outros.length}</span></h2>${outros.map(i=>linhaDoFechamento(i)).join('')}</section>`:''}
        <section><h2>${T`O que você fechou`} <span>${fechados.length}</span></h2>
          <p class="muted">${balanco.join(' · ')||T`Suas respostas e tarefas concluídas hoje aparecem aqui.`}</p>
          ${fechados.map(f=>`<div class="feito-dia"><time>${hhmm(f.t)}</time>
            <div><small>${f.tipo}</small>${esc(f.txt)}</div>
            ${f.key?`<button class="btn ghost sm" data-desfazer="${esc(f.key)}" aria-label="${T`Desfazer conclusão de ${esc(f.txt)}`}">${T`Desfazer`}</button>`:''}</div>`).join('')}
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
  const desde=e.desde?T` desde ${diaMes(new Date(e.desde*1000))}`:'';
  return [e.n_mensagens?T`${e.n_mensagens} mensagens${desde}`:'',e.atualizado?T`Atualizado ${haQuanto(e.atualizado)}`:'',e.editado?T`Editado por você`:''].filter(Boolean).join(' · ');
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
  const privado=`<p class="nota-escrita">${T`Para criar o guia, o Fio lê até 600 mensagens recentes suas no Slack e, em alguns casos, a mensagem anterior. O Claude recebe trechos dessas conversas. O guia e os exemplos ficam neste computador e acompanham os pedidos de escrita ao Claude.`}</p>`;
  const conectar=D.slack_ok?'':`<p class="muted">${e?.guia?T`Conecte o Slack para atualizar o guia.`:T`Conecte o Slack para criar o guia.`}</p>
    ${botaoSlack(e?.guia?'sm':'primary',T`Abrir o Slack pelo Fio`)}`;
  let corpo;
  if(apr){
    corpo=`<section><h2>${T`Preparando seu guia`}</h2><p role="status">${cap(esc(apr))}…</p>
      <p class="muted">${T`Leva cerca de um minuto. Você pode continuar trabalhando no Fio.`}</p></section>`;
  }else if(e?.guia){
    const meta=metaGuia(e);
    const apagar=armado('esquecer'), substituir=e.editado&&armado('reaprender');
    const mesmoGuia=antigo && antigo.dataset.versao===String(e.atualizado||'');
    const texto=mesmoGuia?antigo.value:e.guia;
    corpo=`<section>
        <h2><label for="guia">${T`Guia de escrita`}</label></h2>
        <p id="uso-guia" class="muted">${T`Edite as orientações que o Claude usa para escrever seus rascunhos. O Fio salva as mudanças automaticamente.`}</p>
        <textarea id="guia" aria-describedby="uso-guia" aria-invalid="${!texto.trim()}" aria-errormessage="erro-guia" data-versao="${esc(e.atualizado||'')}" spellcheck="false">${esc(texto)}</textarea>
        <p id="erro-guia" class="err" role="alert">${T`O guia em branco não será salvo. Escreva uma orientação ou use “Apagar guia” abaixo.`}</p>
        ${meta?`<small id="meta-guia">${esc(meta)}</small>`:''}
      </section>
      ${e.idiomas?`<section><h2>${T`Idiomas`}</h2><p>${esc(e.idiomas)}</p></section>`:''}
      ${e.frases?.length?`<section><h2>${T`Expressões frequentes`}</h2><div class="frases">${e.frases.map(f=>`<span>${esc(f)}</span>`).join('')}</div></section>`:''}
      ${e.exemplos?.length?`<details id="exemplos-guia" ${exemplosAbertos?'open':''}>
        <summary>${T`Exemplos das suas conversas`} <span>${e.exemplos.length}</span></summary>
        ${e.exemplos.map(x=>`<div class="pair">${x.contexto?`<div class="q"><b>${esc(x.de||T`Mensagem`)}</b> ${esc(x.contexto)}</div>`:''}
          <div class="a"><b>${T`Você`}</b> ${esc(x.resposta)}</div></div>`).join('')}
      </details>`:''}
      <section><h2>${T`Gerenciar o guia`}</h2>
        <p id="uso-reaprender" ${substituir?'class="warn" role="alert"':'class="muted"'}>${substituir?T`Você vai perder as alterações que fez no guia.`:T`Ao reaprender, o Claude substitui o guia atual por um novo texto.`}</p>
        <div class="row">
          <button class="btn sm ${substituir?'confirm':''}" data-estilo="aprender" aria-describedby="uso-reaprender" ${D.slack_ok?'':'disabled'}>${ICON.refresh} ${substituir?T`Substituir guia`:T`Reaprender`}</button>
          <button class="btn sm ${apagar?'danger':'ghost apagar-guia'}" data-estilo="esquecer">${ICON.trash} ${apagar?T`Confirmar exclusão`:T`Apagar guia`}</button>
        </div>
        ${apagar?`<p class="warn" role="alert">${T`O guia, suas edições e os exemplos serão apagados deste computador.`}</p>`:''}
        ${conectar}
      </section>`;
  }else{
    corpo=`<section><h2>${e?.desligado?T`Guia apagado`:T`Respostas com o seu jeito de escrever`}</h2>
      <p>${e?.desligado?T`O Claude voltou a usar o tom padrão. Você pode criar outro guia quando quiser.`:T`O Claude identifica seu tom, as expressões que você usa e como costuma falar com clientes e colegas. Você pode revisar o guia e ajustar cada sugestão antes de enviar.`}</p>
      ${D.slack_ok?`<button class="btn primary" data-estilo="aprender">${ICON.pen} ${e?.desligado?T`Aprender de novo`:T`Criar guia de escrita`}</button>`:conectar}
    </section>`;
  }
  manterRolagem(M,()=>{
    M.innerHTML=`<div class="head cab-preferencias"><div class="tx"><h1>${T`Seu jeito de escrever`}</h1></div>
      <button class="btn ghost sm" data-sel="ajustes">${ICON.gear} ${T`Ajustes`}</button></div>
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
  if(tipoAgente!=='claude') return T`O Fio usa ${NOMES_AGENTES[tipoAgente]} para ler as conversas escolhidas`;
  if(CHK && !CHK.claude_logado) return T`Entre no Claude para o Fio ler as conversas`;
  const pl=CHK?.claude_plano?esc(cap(String(CHK.claude_plano))):'';
  return T`O Fio usa a sua assinatura do Claude${pl?T` (plano ${negrito?'<b>'+pl+'</b>':pl})`:''}`;
}
// O mesmo comando da página oficial, para quem prefere instalar à mão ou não pode abrir o terminal pelo Fio.
function comoInstalarHTML(){
  const win=D.sistema==='windows', comando=win?'irm https://claude.ai/install.ps1 | iex':'curl -fsSL https://claude.ai/install.sh | bash';
  return `<div class="como-claude"><button class="btn sm ghost" data-act="como-claude" aria-expanded="${!!UI.comoClaude}">${ICON.chev} ${T`Instalar por conta própria`}</button>
    ${!UI.comoClaude?'':`<ol><li>${win?T`Abra o menu Iniciar, digite PowerShell e aperte Enter.`:T`Abra o terminal.`}</li>
      <li>${T`Cole este comando e aperte Enter:`}<div class="comando"><code>${esc(comando)}</code><button class="btn sm" data-act="copiar-comando" data-comando="${esc(comando)}">${T`Copiar`}</button></div></li>
      <li>${T`Quando terminar, volte aqui e clique em Entrar no Claude.`}</li></ol>
      <button class="btn sm ghost" data-url="https://code.claude.com/docs/en/setup">${T`Página oficial de instalação`} ${ICON.ext}</button>`}</div>`;
}
function conexoesHTML(){
  const c=CHK;
  if(!c) return linhaChk('', T`Conferindo conexões…`, T`Slack, Claude e agenda.`);
  let h='';
  if(D.slack_ok) h+=linhaChk('ok','Slack',T`Conectado${c.nome?` ${T`como`} <b>${esc(c.nome)}</b>`:''}${c.time?` ${T`em`} <b>${esc(c.time)}</b>`:''}.`);
  else if(!c.slack) h+=linhaChk('err','Slack',T`Instale o aplicativo do Slack neste computador para conectar sua conta.`,
    `<button class="btn sm primary" data-url="https://slack.com/downloads/${D.sistema==='windows'?'windows':'linux'}">${T`Baixar o Slack`} ${ICON.ext}</button>`);
  else if(c.slack_sem_porta) h+=linhaChk('warn','Slack',T`Para conectar sua conta, o Fio precisa fechar e abrir o Slack.`,
    `<button class="btn sm primary" data-act="reabrir-slack">${T`Fechar e reabrir o Slack`}</button>`);
  else if(c.slack_porta && c.slack_sem_login){ const l=loginSlack(); h+=linhaChk(l.estado,'Slack',l.texto,l.botao); }
  // porta aberta e a ponte ainda sem ler a página, ou o Slack do Fio ainda subindo
  else if(c.slack_porta || c.slack_aberto || aguardando('slack')) h+=linhaChk('','Slack',T`Conectando ao Slack…`);
  else h+=linhaChk('err','Slack',T`O aplicativo está fechado.`,`<button class="btn sm primary" data-act="slack">${T`Abrir pelo Fio`}</button>`);
  if(tipoAgente!=='claude') h+=estadoAgenteHTML(c);
  else if(!c.claude) h+=aguardando('instalar')?linhaChk('','Claude',T`Instalando na janela que abriu. Pode levar alguns minutos. No fim, ela pede para entrar na sua conta, e esta tela percebe sozinha.`,comoInstalarHTML())
    :linhaChk('warn','Claude',T`Falta o Claude Code, o programa que lê as conversas e escreve os textos. Ele usa a sua assinatura do Claude (Pro, Max ou da empresa). O resto do Fio funciona sem ele.`,
      `<button class="btn sm primary" data-act="instalar-claude">${T`Instalar o Claude Code`}</button>${comoInstalarHTML()}`);
  else if(!c.claude_logado) h+=aguardando('login')?linhaChk('','Claude',T`Esperando você entrar na sua conta pelo navegador…`,`<button class="btn sm" data-act="entrar-claude">${T`Abrir de novo`}</button>`)
    :linhaChk('warn','Claude',T`Instalado. Falta entrar na sua conta do Claude.`,`<button class="btn sm primary" data-act="entrar-claude">${T`Entrar no Claude`}</button>`);
  else h+=linhaChk('ok','Claude',T`Conectado. ${assinaturaClaude(true)}.`);
  const agenda=situacaoAgenda();
  if(agenda==='ok') h+=linhaChk('ok',T`Agenda`,T`Conectada pelo Google Calendar do Slack. Veja as reuniões em Meu dia.`);
  else if(agenda==='ausente') h+=linhaChk('warn',T`Agenda`,T`Opcional. No Slack, abra o app Google Calendar e conecte sua conta para ver suas reuniões em Meu dia.`);
  else if(agenda==='consultando') h+=linhaChk('',T`Agenda`,avisoAgenda(agenda));
  else h+=linhaChk('warn',T`Agenda`,T`${avisoAgenda(agenda)} O Fio tenta de novo automaticamente.`);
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
  if(typeof D.bandeja!=='boolean' && !DENTRO) return '';
  const manter=c.segundo_plano!==false;
  const texto=manter?T`Clique no ícone da bandeja para voltar. Para encerrar, clique com o botão direito e escolha “Sair do Fio”.`:
    T`Fechar a janela também encerra o acompanhamento das tarefas.`;
  return `<section class="grupo" id="aj-janela"><h2>${T`Janela`}</h2>
    ${DENTRO?`<div class="opt"><div class="tx"><div class="a">${T`Janela do Fio`}</div>
      <div class="b">${T`Nela ficam as conversas que o Claude acompanha, com o resumo de cada uma.`}</div></div>
      <button class="btn sm" data-act="janela">${ICON.ext} ${T`Abrir a janela`}</button></div>`:''}
    ${D.bandeja?opt('segundo_plano',T`Continuar em segundo plano ao fechar`,texto,manter)+
      (D.sistema!=='windows'&&manter&&c.mostrar_no_slack!==false?opt('janela_ao_iniciar',T`Abrir a janela ao iniciar`,T`Desligado, o Fio começa só dentro do Slack. Se o Slack não estiver conectado, a janela abre assim mesmo.`,c.janela_ao_iniciar===true):''):
      `<p class="nota-ajustes">${D.sistema==='windows'?T`No Windows, fechar a janela encerra o Fio e os avisos de tarefas.`:
        T`A bandeja do sistema está indisponível. Fechar a janela encerra o Fio.`}</p>`}
    </section>`;
}
const dialogoPrevia=$('#previa-dialogo');
$('#previa-fechar').innerHTML=ICON.x;
$('#previa-fechar').onclick=$('#previa-cancelar').onclick=()=>dialogoPrevia.close();
$('#previa-confirmar').onclick=()=>{
  if(!dialogoPrevia.open) return;
  dialogoPrevia.close();
  if(D?.previa_temporaria===true) send({action:'reiniciar_previa'});
};
dialogoPrevia.onclose=()=>{
  // Uma sincronização pode ter substituído o botão que abriu o diálogo.
  if(document.activeElement===document.body) $('#previa-reiniciar')?.focus({preventScroll:true});
};
function ajustesPrevia(){
  if(D.previa_temporaria!==true) return '';
  return `<section class="grupo" id="aj-previa"><div class="opt">
    <div class="tx"><h2>${ICON.hourglass} ${T`Prévia temporária`}</h2>
      <div class="b" id="previa-aviso">${T`Ao fechar a janela da prévia, o Fio apaga os dados do teste.`}</div></div>
    <button class="btn sm" id="previa-reiniciar" data-act="reiniciar-previa" aria-haspopup="dialog" aria-describedby="previa-aviso">
      ${ICON.refresh} ${T`Reiniciar teste`}</button></div></section>`;
}
function ajustesGerais(c){
  return `${ajustesPrevia()+preferenciasVisuais(c)+ajustesJanela(c)}<section class="grupo"><h2>${T`Equipe`}</h2>
    ${opt('modo_lider',T`Modo líder`,T`Veja as entregas da sua equipe nas conversas acompanhadas.`, c.modo_lider===true)}
    ${c.modo_lider===true?`<div class="opt"><div class="tx"><div class="a">${T`Sua equipe`}</div>
      <div class="b">${equipe().length?esc(equipe().map(p=>p.nome).join(', ')):DENTRO?T`Escolha de quem você quer ver as entregas.`:T`Escolha os nomes aqui ou arraste um contato para Pessoas na lateral.`}</div></div>
      <button class="btn sm" data-act="pal-pessoas">${ICON.plus} ${T`Escolher pessoas`}</button></div>`:''}
    </section>
    ${D.atualizacao?atualizacoesHTML(D.atualizacao):''}
    <section class="grupo"><h2>${T`Sobre o Fio`}</h2><div class="opt">
      <div class="tx"><div class="a">${D.versao?T`Versão ${esc(D.versao)}`:T`Boas-vindas`}</div>
      ${DENTRO?'':`<div class="b">${T`Conheça a janela e veja como organizar o dia.`}</div>`}</div>
      ${DENTRO?'':`<button class="btn sm" data-act="boas-vindas">${T`Rever introdução`}</button>`}</div>
      <p class="nota-ajustes">${T`O Fio salva os dados neste computador e usa a sua conta do Slack. O Claude recebe o conteúdo das conversas que você escolhe acompanhar e o contexto dos pedidos de escrita e resumo.`}</p>
    </section>`;
}
function ajustesAvisos(c){
  const ativos=c.avisos!==false;
  return `<section class="grupo"><h2>${T`Área de trabalho`}</h2>
    ${opt('avisos',T`Avisos do Fio`,T`O Slack continua cuidando das notificações de mensagens e menções.`,ativos)}
    </section>
    ${ativos?`<section class="grupo"><h2>${T`Quando avisar`}</h2>
      ${opt('avisar_tarefa',T`Nova tarefa`,T`O Claude identificou um pedido para você em uma conversa acompanhada.`,c.avisar_tarefa!==false)}
      ${opt('avisar_promessa',T`Prazo próximo`,T`Faltam 30 minutos para entregar uma tarefa ou cumprir uma promessa.`,c.avisar_promessa!==false)}
      ${opt('avisar_adiado',T`Retorno de item adiado`,T`Chegou a hora de retomar uma pendência.`,c.avisar_adiado!==false)}
      ${opt('avisar_rotina',T`Rotina do dia`,T`Chegou a hora de uma mensagem que você manda de tempos em tempos.`,c.avisar_rotina!==false)}
      ${opt('avisar_cobrar',T`Mensagem sem resposta`,T`O prazo do lembrete que você criou terminou e ainda falta uma resposta.`,c.avisar_cobrar!==false)}
    </section>`:''}
    <section class="grupo"><h2>${T`Dentro do Slack`}</h2>
      ${opt('mostrar_no_slack',T`Fio dentro do Slack`,T`Põe o botão Fio na barra da esquerda do Slack, com o seu dia, as pendências e as rotinas, e mostra no topo o que espera você.`,c.mostrar_no_slack!==false)}
    </section>`;
}
function ajustesEscrita(){
  return `<section class="grupo"><h2>${T`Sugestões do Claude`}</h2>
    <div class="opt"><div class="tx"><div class="a">${T`Seu jeito de escrever`}</div>
      <div class="b">${D.estilo?.guia?T`Revise o guia de escrita e os exemplos que o Claude usa para redigir respostas.`:T`Crie um guia de escrita com base nas mensagens que você enviou.`}</div></div>
      <button class="btn sm" data-sel="estilo">${ICON.pen} ${D.estilo?.guia?T`Revisar guia`:T`Conhecer o guia`}</button>
    </div></section>
    <section class="grupo" id="aj-prontas"><h2>${T`Respostas prontas`}</h2>${prontasAjustesHTML()}</section>`;
}
function ajustesConexoes(c){
  return `<section class="grupo" id="aj-conexoes">
    ${ajustarAgenteHTML()}
    <div class="cab-conexoes"><h2>${T`Neste computador`}</h2><button class="btn sm ghost" data-act="checar">${ICON.refresh} ${T`Conferir de novo`}</button></div>
    <div aria-live="polite">${conexoesHTML()}</div>
    ${D.sistema==='windows'?opt('slack_sozinho',T`Abrir o Slack já conectado`,T`Ao abrir o Fio, o Slack abre junto. Se ele já estiver aberto sem a conexão, o Fio fecha e abre de novo, menos durante uma chamada.`,c.slack_sozinho!==false):''}</section>
    <section class="grupo"><h2>${T`Conversas acompanhadas`}</h2>
      ${opt('claude_auto',T`Leitura automática`,T`O Claude lê as novas mensagens e atualiza o resumo e as tarefas das conversas escolhidas. Se desativar, use “Ler agora”.`,c.claude_auto!==false)}
      ${opt('cruzar_tarefas',T`Concluir tarefas entre conversas`,T`O agente relaciona confirmações de entrega a tarefas da mesma pessoa ou a pedidos citados por link ou encaminhamento. Só compara conversas acompanhadas.`,c.cruzar_tarefas!==false)}
      ${opt('notas',T`Suas notas viram tarefas`,T`O Claude lê o que você escreve para si no Slack e anota as tarefas, um minuto depois que você para de escrever. Se desativar, as tarefas que vieram das notas saem da lista.`,c.notas!==false)}
      <p class="nota-ajustes">${T`Na caixa de mensagem, use “Rascunhar” ou “Ajustar” para pedir uma sugestão ao Claude. Você revisa o texto antes de confirmar o envio.`}</p>
    </section>`;
}
const SECOES_AJUSTES={geral:T`Geral`,avisos:T`Avisos`,escrita:T`Escrita`,conexoes:T`Conexões`};
function abrirSecaoAjustes(secao){
  if(UI.sel!=='ajustes' || !Object.hasOwn(SECOES_AJUSTES,secao)) return;
  marcarVolta('ajustes',null,secao);
  UI.ajSecao=secao; renderTop();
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
    M.innerHTML=`<div class="head cab-preferencias"><div class="tx"><h1>${T`Ajustes`}</h1></div>
      <button class="btn ghost sm" data-sel="">${ICON.home} ${T`Meu dia`}</button></div>
      <div class="home"><div class="aj">
        <div class="categorias-aj" role="group" aria-label="${T`Seção de ajustes`}">${abas}</div>
        ${conteudo}
      </div></div>`;
  });
  if(destino) $('#aj-'+destino)?.scrollIntoView({block:'start'});
  else if(id) document.getElementById(id)?.focus({preventScroll:true});
}

// as conexões aparecem nos Ajustes e nas boas-vindas
function pintarConexoes(){
  if(UI.sel==='ajustes') renderAjustes($('#main'));
  if($('#bv').classList.contains('on') && BV.passo===1) pintarBV(false);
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
  const topo=`<div class="bv-topo"><span>${LOGO} Fio</span><small>${T`${passo+1} de ${total}`}</small></div>
    <div class="passos-bv" aria-hidden="true">${Array.from({length:total},(_,i)=>`<span class="${i<=passo?'on':''}"></span>`).join('')}</div>`;
  const linha=(ic,titulo,detalhe)=>`<div class="bv-linha">${ic}<span><b>${titulo}</b>${detalhe}</span></div>`;
  let titulo, corpo, acao=T`Continuar`;
  if(passo===0){
    titulo=T`O que ficou combinado?`;
    corpo=`<div class="idioma-bv">${escolherIdioma()}</div>
      <p class="lead">${T`Organize suas tarefas e acompanhe o que ainda precisa de uma resposta no Slack.`}</p>
      ${linha(ICON.listaAberta,T`Nova tarefa`,T`Anote o próximo passo e o prazo, mesmo sem conexão.`)}
      ${linha(ICON.thread,T`Conversas`,T`Transforme uma mensagem em tarefa e volte ao pedido original com um clique.`)}
      ${linha(ICON.spark,T`Acompanhadas`,T`Escolha as conversas em que o Claude pode identificar tarefas, decisões e prazos.`)}`;
    acao=T`Começar`;
  }else if(passo===1){
    titulo=T`Conexões`;
    corpo=`<p class="lead">${T`O Fio trabalha junto com o aplicativo do Slack deste computador.`}</p>
      ${ajustarAgenteHTML()}${conexoesHTML()}${D.slack_ok?'':`<p class="muted">${T`O Fio verifica a conexão a cada 3 segundos.`}</p>`}`;
    if(!D.slack_ok) acao=T`Continuar sem o Slack`;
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
    titulo=T`Seu jeito de escrever`;
    corpo=`<p class="lead">${T`O Claude pode usar suas mensagens recentes para aprender seu tom e suas expressões. Para editar ou apagar o guia, abra “Seu jeito” na lateral.`}</p>
      ${apr?`<p role="status">${T`${cap(esc(apr))}… Você pode continuar enquanto o guia fica pronto.`}</p>`
        :e?.guia?`<p class="ok">${ICON.check} ${T`Seu guia de escrita está pronto.`}</p>`
        :`<p>${T`O Fio lê até 600 mensagens suas e, em alguns casos, a mensagem anterior. O Claude recebe esses trechos para preparar o guia. Nenhuma mensagem é enviada no Slack.`}</p>
          <button class="btn" data-estilo="aprender" ${D.slack_ok&&!(CHK&&!CHK.claude_logado)?'':'disabled'}>${ICON.pen} ${T`Criar guia de escrita`}</button>
          ${!D.slack_ok?`<p class="muted">${T`Conecte o Slack para criar o guia.`}</p>`
            :CHK&&!CHK.claude_logado?`<p class="muted">${tipoAgente==='claude'?T`Entre no Claude em Conexões para criar o guia.`:T`Confira a configuração do agente em Conexões para criar o guia.`}</p>`:''}`}`;
    if(!e?.guia&&!apr) acao=T`Fazer depois`;
  }else if(passo===3){
    const ja=new Set(seguidas().map(c=>c.channel||c.k));
    const recs=(D.recentes||[]).filter(r=>r.latest && !ja.has(r.id)).sort((a,b)=>(b.mentions-a.mentions)||((b.unread?1:0)-(a.unread?1:0))||(b.latest-a.latest)).slice(0,10);
    titulo=T`Conversas para acompanhar`;
    corpo=`<p class="lead">${T`Nas conversas que escolher, o Claude lê as novidades, identifica tarefas e resume as decisões. Você pode mudar a seleção depois.`}</p>
      ${recs.length?recs.map(r=>`<button class="escolha-bv" data-bvesc="${esc(r.id)}" aria-pressed="${BV.escolhidas.has(r.id)}">
        ${avatar(r.avatar,r.label,'',r.tipo==='dm'?'':r.tipo)}
        <span><b>${esc(r.label)}</b><small>${T`${r.mentions?r.mentions+(r.mentions===1?T` menção`:T` menções`)+' · ':r.unread?T`Não lida · `:''}Última mensagem ${haQuanto(r.latest)}`}</small></span>
        <span class="marca-bv">${BV.escolhidas.has(r.id)?ICON.check:''}</span></button>`).join('')
        :`<p class="muted">${D.slack_ok?T`Sem outras conversas recentes. Você também pode escolher uma conversa na lateral.`:T`Conecte o Slack depois para escolher as conversas.`}</p>`}
      <p class="muted">${assinaturaClaude(false)}.</p>`;
    const n=BV.escolhidas.size;
    acao=n>1?T`Acompanhar ${n} conversas`:n?T`Acompanhar 1 conversa`:T`Fazer depois`;
  }else{
    titulo=T`Como organizar o dia`;
    corpo=`${BV.acompanhadas?`<p class="ok" role="status">${ICON.check} ${BV.acompanhadas===1?T`Você escolheu 1 conversa para acompanhar.`:T`Você escolheu ${BV.acompanhadas} conversas para acompanhar.`}</p>`:''}
      ${linha(ICON.cal,T`Meu dia`,T`Confira sua agenda e escolha as prioridades de hoje.`)}
      ${linha(ICON.tasks,T`Pendências`,T`Veja suas tarefas, promessas, pedidos de resposta e retornos.`)}
      ${linha(ICON.repetir,T`Rotinas`,T`O Fio lembra do que você sempre manda, e o Claude escreve quando você pede.`)}
      ${linha(ICON.users,T`Pessoas`,T`Veja quem espera algo de você e de quem você espera uma entrega.`)}
      ${linha('<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17.5C6 9.5 18 14.5 18 6.5"/><circle cx="6" cy="18" r="1.6"/><circle cx="18" cy="6" r="1.6"/></svg>',T`Dentro do Slack`,T`O botão Fio, na barra da esquerda do Slack, abre tudo isso sem trocar de janela.`)}
      <p class="muted">${T`Ao usar “Rascunhar”, revise a sugestão e confirme o envio no segundo clique.`}</p>`;
    acao=T`Abrir o Fio`;
  }
  const foco=document.activeElement?.closest('#bv button,#bv-titulo');
  const atributo=['bv','bvesc','act','estilo'].find(k=>foco?.dataset[k]!==undefined);
  B.innerHTML=`<div class="bvw">${topo}<h1 id="bv-titulo" tabindex="-1">${titulo}</h1>${corpo}
    <div class="bv-acoes">
      ${passo<total-1?`<button class="btn ghost" data-bv="${passo?passo-1:'pular'}">${passo?T`Voltar`:T`Pular introdução`}</button>`:''}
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
