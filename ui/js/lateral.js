"use strict";
// ======================================================================
// barra de cima
// ======================================================================
// Em janelas estreitas a conversa e o painel se alternam no mesmo espaço.
// A preferência para janelas grandes permanece independente.
function compacta(){ return innerWidth < (cfg().texto==='grande'?1120:1000); }
// As páginas de revisão e preferências já ocupam a largura útil.
function usaPainel(){ return !['ajustes','estilo','dia','busca','lista:rotinas'].includes(UI.sel) && !UI.sel?.startsWith('rotina:'); }
function painelVisivel(){ return usaPainel() && (compacta()?!!chatAberto() && UI.painelCompacto:UI.painel); }
function mostrarPainel(aba){
  UI.rtab=aba;
  UI.painelCompacto=true;
  if(!compacta() && !UI.painel){ UI.painel=true; localStorage.setItem('fio.painel','1'); }
}
function renderTop(){
  // o mesmo estado da barra de baixo: conectado, mas sem resposta (sem rede, VPN caída), fica amarelo
  const semResposta=slackSemResposta();
  $('#team').innerHTML = `<span class="dot ${semResposta?'warn':D.slack_ok?'ok':'err'}"></span><span class="nome-team">${esc(D.teamName||'Slack')}</span>${ICON.chev}`;
  $('#team').title = semResposta ? T`O Slack não responde desde ${D.ultimo_ciclo>agora()-86400?hhmm(D.ultimo_ciclo):rel(D.ultimo_ciclo)}. Confira a internet ou a VPN.`
    : D.slack_ok ? T`${D.teamName||'Slack'} conectado ao Fio. Ver conexões` : T`O Slack não está conectado: clique para ver como resolver`;
  const est=D.estilo, apr=(D.ocupado||{}).__estilo;
  $('#btn-estilo').innerHTML = T`${apr?'<span class="spin"></span>':ICON.pen} Seu jeito${apr||est?.guia||est?.desligado?'':` <span class="dot warn" title="${T`ainda não aprendido`}"></span>`}`;   // guia apagado de propósito: sem alerta
  $('#btn-estilo').classList.toggle('on', UI.sel==='estilo');
  $('#btn-ajustes').classList.toggle('on', UI.sel==='ajustes');
  const painel=painelVisivel(), compacto=compacta();
  $('#btn-painel').classList.toggle('on',painel);
  $('#btn-painel').setAttribute('aria-expanded',String(painel));
  $('#btn-painel').hidden=!chatAberto() && compacto;
  $('#btn-painel').style.visibility=usaPainel()?'':'hidden';
  $('#btn-painel').title=painel?(compacto?T`Voltar à conversa`:T`Esconder painel`):T`Mostrar painel`;
  // Voltar e Avançar sempre no mesmo lugar; apagados quando não há para onde ir
  const bv=$('#btn-voltar'), ba=$('#btn-avancar'), ult=UI.hist[UI.hist.length-1], prox=UI.frente[UI.frente.length-1];
  if(!bv.innerHTML){ bv.innerHTML=ICON.voltar; ba.innerHTML=ICON.avancar; }
  bv.disabled=!ult; bv.title=ult?T`Voltar para ${lugarNome(ult)}`:T`Voltar`;
  ba.disabled=!prox; ba.title=prox?T`Avançar para ${lugarNome(prox)}`:T`Avançar`;
  $('#app').classList.toggle('sem-painel',!painel);
  $('#app').classList.toggle('so-painel',compacto && painel);
  // texto grande: zoom na página toda; a altura da janela é dividida pelo zoom para a barra de baixo não sair da tela
  const z = cfg().texto==='grande' ? 1.12 : 1;
  document.body.style.zoom = z===1 ? '' : String(z);
  $('#app').style.height = z===1 ? '' : `calc(100vh / ${z})`;
}

// Os divisores ficam fora do conteúdo que a sincronização substitui.
// Arrastar só altera a grade. A preferência é gravada uma vez, ao soltar.
function instalarDivisores(){
  const app=$('#app'), centro=$('#main');
  let arrasto=null;
  for(const nome of ['lado','detalhes']){
    const barra=$('#divisor-'+nome), coluna=document.getElementById(barra.getAttribute('aria-controls'));
    const sinal=nome==='lado'?1:-1, chave='fio.largura.'+nome, css='--'+nome+'-salvo';
    const salva=Number(localStorage.getItem(chave));
    if(Number.isFinite(salva) && salva>0) app.style.setProperty(css,salva+'px');
    barra.title=T`Arraste para ajustar a largura. Clique duas vezes para restaurar.`;

    function medidas(){
      const estilo=getComputedStyle(app), atual=coluna.offsetWidth;
      const min=parseInt(estilo.getPropertyValue('--min-'+nome),10);
      const livre=centro.offsetWidth-parseInt(estilo.getPropertyValue('--min-centro'),10);
      return {atual,min,max:Math.max(min,atual+livre)};
    }
    const observar=new ResizeObserver(()=>{
      if(!barra.offsetWidth) return terminar(false);
      const {atual,min,max}=medidas();
      barra.setAttribute('aria-valuemin',min);
      barra.setAttribute('aria-valuemax',max);
      barra.setAttribute('aria-valuenow',atual);
      barra.setAttribute('aria-valuetext',atual+' pixels');
    });
    observar.observe(coluna);
    observar.observe(centro);

    function definir(valor,{min,max,leitura}){
      const largura=Math.max(min,Math.min(max,valor));
      app.style.setProperty(css,largura+'px');
      leitura?.();
      return largura;
    }
    function restaurar(){
      const leitura=preservarLeitura();
      app.style.removeProperty(css);
      localStorage.removeItem(chave);
      leitura?.();
    }
    barra.addEventListener('dblclick',restaurar);
    barra.addEventListener('keydown',e=>{
      if(arrasto || e.altKey || e.ctrlKey || e.metaKey) return;
      const {atual,min,max}=medidas(), passo=sinal*(e.shiftKey?1:10);
      const valor={ArrowLeft:atual-passo,ArrowRight:atual+passo,Home:min,End:max}[e.key];
      if(e.key==='Enter') restaurar();
      else if(valor!==undefined) localStorage.setItem(chave,definir(valor,{min,max,leitura:preservarLeitura()}));
      else return;
      e.preventDefault();
    });
    barra.addEventListener('pointerdown',e=>{
      if(arrasto || e.button!==0 || !e.isPrimary) return;
      e.preventDefault();
      barra.setPointerCapture(e.pointerId);
      arrasto={barra,id:e.pointerId,x:e.clientX,zoom:parseFloat(document.body.style.zoom)||1,
        anterior:app.style.getPropertyValue(css),leitura:preservarLeitura(),...medidas()};
      barra.classList.add('movendo');
      app.classList.add('redimensionando');
    });
    function mover(e){
      if(arrasto?.barra!==barra || arrasto.id!==e.pointerId) return;
      const delta=Math.round((e.clientX-arrasto.x)*sinal/arrasto.zoom);
      arrasto.largura=definir(arrasto.atual+delta,arrasto);
    }
    function terminar(confirmar){
      if(arrasto?.barra!==barra) return;
      const {id,anterior,atual,largura,leitura}=arrasto;
      arrasto=null;
      if(barra.hasPointerCapture(id)) barra.releasePointerCapture(id);
      barra.classList.remove('movendo');
      app.classList.remove('redimensionando');
      if(confirmar && largura!==atual) localStorage.setItem(chave,largura);
      else { app.style.setProperty(css,anterior); leitura?.(); }
    }
    barra.addEventListener('pointermove',mover);
    barra.addEventListener('pointerup',e=>{
      if(arrasto?.id!==e.pointerId) return;
      mover(e);
      terminar(true);
    });
    for(const tipo of ['pointercancel','lostpointercapture']){
      barra.addEventListener(tipo,e=>{ if(arrasto?.id===e.pointerId) terminar(false); });
    }
    window.addEventListener('blur',()=>terminar(false));
    window.addEventListener('keydown',e=>{
      if(e.key!=='Escape' || arrasto?.barra!==barra) return;
      e.preventDefault(); e.stopPropagation();
      terminar(false);
    },true);
  }
}
instalarDivisores();

// ======================================================================
// lateral: atalhos do Fio + as seções do seu Slack
// ======================================================================
function casa(txt){ return !UI.q || combinarBusca(UI.q,txt); }
// A consulta no Slack é uma ação separada. Digitar só filtra o que já está no Fio.
function buscarNoFio(fila){
  const q=UI.q, resultados=[];
  function incluir(titulo,meta,atributos){
    resultados.push({titulo,meta,atributos,direto:casa(titulo)});
  }
  if(q.length>=2){
    for(const i of fila) if(correspondeItem(i,q)){
      incluir(i.tituloFila||i.texto,[FILTROS[i.tipo],i.quem||i.onde,i.rotulo].filter(Boolean).join(' · '),`data-ir-item="${esc(i.key)}"`);
    }
    for(const i of adiadosTodos()) if(correspondeItem(i,q)){
      incluir(i.tituloFila||i.texto,T`Adiado · ${voltaQuando(i.retorno)}`,`data-act="achar-adiado" data-key="${esc(i.key)}"`);
    }
    for(const i of listaRascunhos()) if(casa(i.nome+' '+i.texto)){
      incluir(i.texto||T`Anexo`,T`Rascunho · ${i.thread?T`Thread em `:''}${i.nome}`,attrAlvo(i));
    }
    for(const x of listaAgendadas()){
      const nome=nomeConversa(x.channel), texto=textoPlano(x.text);
      if(casa(nome+' '+texto)) incluir(texto,T`Agendada · ${nome} · ${quandoFuturo(+x.post_at)}`,attrAlvo({channel:x.channel,thread:x.thread_ts}));
    }
    for(const r of rotinas()) if(casa(r.nome+' '+r.destino.nome)){
      incluir(r.nome,T`Rotina · ${r.destino.nome} · ${quandoRotina(r)}`,`data-sel="rotina:${esc(r.id)}"`);
    }
    for(const t of tarefasConcluidas(q)){
      incluir(t.texto,T`Concluída · ${quandoCurto(D.feitos[t.key])}`,`data-act="achar-concluida" data-key="${esc(t.key)}"`);
    }
  }
  resultados.sort((a,b)=>Number(b.direto)-Number(a.direto));
  const linhas=resultados.slice(0,UI.maisBusca?undefined:6).map(({titulo,meta,atributos})=>
    `<button class="achado" ${atributos} title="${esc(titulo+' · '+meta)}"><span>${esc(titulo)}</span><small>${esc(meta)}</small></button>`).join('');
  const local=linhas?`<div class="rotulo-fio">${T`No Fio`} <span>${resultados.length}</span></div>${linhas}
    ${resultados.length>6?`<button class="btn ghost sm" data-act="mais-busca" aria-expanded="${!!UI.maisBusca}">${UI.maisBusca?T`Mostrar menos`:T`Ver todos os resultados`}</button>`:''}`:'';
  const slack=D.slack_ok?`<button class="conv busca" data-x="buscar-q" title="${T`Buscar nas mensagens do Slack`}"><span class="ci">${ICON.search}</span><span class="nm">${T`Buscar no Slack ·`} <b>${esc($('#q').value.trim())}</b></span></button>`:
    `<div class="side-empty">${T`Slack desconectado. A busca local continua disponível.`}</div>`;
  const claude=q.length>=2?`<button class="conv busca" data-x="consulta-q" title="${T`O Claude procura no Slack e responde`}"><span class="ci">${ICON.spark}</span><span class="nm">${T`Perguntar ao Claude ·`} <b>${esc($('#q').value.trim())}</b></span></button>`:'';
  return {html:local+slack+claude,quantidade:resultados.length};
}
function irAoResultado(tipo,key){
  const q=UI.q;
  limparFiltro();
  const concluida=tipo==='achar-concluida';
  if(concluida) selecionar('lista:tarefas',{buscaFila:q,verConcluidas:true});
  else selecionar('lista:adiados');
  const botao=$$(concluida?'.concluida-fila [data-desfazer]':'.linha-adiado [data-readiar]')
    .find(el=>(el.dataset.desfazer||el.dataset.readiar)===key);
  const linha=botao?.closest('.concluida-fila,.linha-adiado');
  if(!linha){toast(T`O item mudou. Confira a lista atualizada.`);return;}
  linha.scrollIntoView({block:'nearest'});
  linha.classList.add('achado-ativo');
  setTimeout(()=>linha.classList.remove('achado-ativo'),2500);
}
function iconeConversa(r){
  if(r.tipo==='dm') return r.avatar ? `<span class="ci"><img src="${esc(r.avatar)}" alt="" draggable="false" data-falha-ini="${esc(iniciais(r.label))}"></span>` : `<span class="ci">${esc(iniciais(r.label))}</span>`;
  if(r.tipo==='grupo') return `<span class="ci">${ICON.users}</span>`;
  if(r.tipo==='privado') return `<span class="ci">${ICON.lock}</span>`;
  return `<span class="ci">${ICON.hash}</span>`;
}
function nomeCurto(r){ return r.tipo==='dm'||r.tipo==='canal'||r.tipo==='privado' ? String(r.label||'').replace(/^[#@]/,'') : r.label; }
function itemConversa(r, pend){
  const sel = UI.sel==='c:'+r.id ? ' sel' : '';
  const seg = !!(D.seguidas||{})[r.id];
  const marcas = (seg?`<span class="marca" role="img" title="${T`O Claude acompanha esta conversa`}" aria-label="${T`O Claude acompanha esta conversa`}">${ICON.spark}</span>`:'')+
    (pend?`<span class="tag" role="img" title="${T`Alguém espera sua resposta aqui`}" aria-label="${T`Alguém espera sua resposta`}">●</span>`:'');
  const fim = r.mentions ? `<span class="badge" role="img" aria-label="${r.mentions>1?T`${r.mentions} menções`:T`1 menção`}">${r.mentions}</span>` : '';
  // mensagem direta: dá para arrastar o nome para Pessoas (modo líder)
  const arr = r.tipo==='dm' && liderOn() ? attrPessoa(uidDaDM(r), nomeCurto(r), r.avatar) : '';
  return `<button class="conv${sel}${r.unread?' unread':''}" data-abrir="${esc(r.id)}"${sel?' aria-current="true"':''} title="${esc(r.label)}" ${arr}>${iconeConversa(r)}<span class="nm">${esc(nomeCurto(r))}</span>${marcas}${fim}</button>`;
}
function estadoSeguida(c, fila){
  const a=c.analise, oc=D.ocupado?.[c.k];
  const itens=fila.filter(i=>i.c?.k===c.k);
  const pedido=itens.find(pedeResposta), prazo=itens.find(i=>i.tipo!=='outros'&&i.pi.cls);
  let cor='', estado;
  if(oc) estado={lendo:T`O Claude está lendo…`,escrevendo:T`Escrevendo…`,pensando:T`Pensando…`,enviando:T`Enviando…`,resumindo:T`Resumindo…`}[oc]||oc;
  else if(parou(c)){ estado=T`O Claude não conseguiu ler`; cor='err'; }
  else if(prazo?.pi.cls==='late'){ estado=T`Atrasada · ${prazo.texto}`; cor='err'; }
  else if(pedido){ estado=T`Responder · ${(pedido.pedido||pedido).texto}`; cor='warn'; }
  else if(prazo){ estado=cap(prazo.rotulo)+' · '+prazo.texto; cor='warn'; }
  else if(c.analise_pendente||c.ritmo?.n) estado=T`Novas mensagens para ler`;
  else if(!a) estado=T`Aguardando o Claude`;
  else { estado=T`Em dia${a.resumo?' · '+a.resumo:''}`; cor='ok'; }
  return {cor,estado};
}
// Na thread, o assunto vem primeiro: três threads do mesmo canal, cortadas, ficavam com o mesmo nome.
// o nome dela na lateral: o assunto da thread, ou a conversa
function nomeSeguida(c){
  const canal=label(c.name);
  return !c.thread_ts?canal:c.analise?.titulo||c.titulo||T`Thread em ${canal}`;
}
function itemSeguida(c, {cor,estado}){
  const {channel:ch,thread:th}=alvoSeg(c), canal=label(c.name), titulo=nomeSeguida(c);
  const sel=UI.sel==='c:'+ch && (UI.thread?.ts||null)===th;
  return `<button class="conv seg${sel?' sel':''}" data-seguida="${esc(c.k)}"${sel?' aria-current="true"':''} ${attrAlvo({channel:ch,thread:th})}
    title="${esc([th && (c.analise?.titulo||c.titulo)?canal+' › '+titulo:titulo,estado].join(' · '))}">
    <span class="dot ${cor}"></span><span class="tx"><span class="t1">${esc(titulo)}</span><span class="t2">${esc(estado)}</span></span></button>`;
}
function secao(id,titulo,conversas,corpo,padrao=true){
  const fechada=!UI.q && (UI.fechadas[id]??padrao);
  const novas=new Set(conversas.filter(r=>r.unread||r.mentions).map(r=>r.id)).size;
  return `<button class="sec${fechada?' fechada':''}" data-sec="${esc(id)}" aria-expanded="${!fechada}">${ICON.chev}<span>${esc(titulo)}</span>
    <span class="n${novas?' warn':''}">${novas?novas+(novas===1?T` nova`:T` novas`):conversas.length}</span></button>
    <div class="sec-corpo" ${fechada?'inert':''}><div>${corpo}</div></div>`;
}
// As conversas acompanhadas: recolhe pelo título e, passando de cinco, rola dentro do próprio espaço
// (senão uma lista longa empurra as conversas do Slack para longe). As que pedem algo de você vêm primeiro.
function secaoSeguidas(segs, fila){
  const itens=segs.map(c=>({c,...estadoSeguida(c,fila)})), pede=i=>['warn','err'].includes(i.cor);
  const pedem=itens.filter(pede), fechada=!UI.q && !!UI.fechadas.acompanhadas;
  const conta=fechada && pedem.length?`<span class="n warn">${pedem.length===1?T`1 pendente`:T`${pedem.length} pendentes`}</span>`:
    itens.length?`<span class="n">${itens.length}</span>`:'';
  return `<div class="rotulo-fio seg-titulo"><button class="recolher${fechada?' fechada':''}" data-sec="acompanhadas" aria-expanded="${!fechada}"
      title="${fechada?T`Mostrar as conversas acompanhadas`:T`Recolher as conversas acompanhadas`}">${T`Acompanhadas`}${ICON.chev}</button>${conta}
      <button class="tbtn icon" id="btn-follow" data-act="pal" title="${T`Acompanhar uma conversa com o Claude`}" aria-label="${T`Acompanhar uma conversa com o Claude`}">${ICON.plus}</button></div>
    <div class="sec-corpo${UI.q?'':' rola'}" id="seguidas" ${fechada?'inert':''}>${[...pedem,...itens.filter(i=>!pede(i))].map(i=>itemSeguida(i.c,i)).join('')||
      `<div class="side-empty">${T`Use o + para acompanhar uma conversa e ver as tarefas dela.`}</div>`}</div>`;
}
// some aos poucos na borda em que ainda há conversas para rolar
function bordaSeguidas(){
  const el=$('#seguidas'); if(!el) return;
  el.classList.toggle('acima',el.scrollTop>4);
  el.classList.toggle('abaixo',el.scrollHeight-el.clientHeight-el.scrollTop>4);
}
$('#list').addEventListener('scroll',e=>{ if(e.target.id==='seguidas') bordaSeguidas(); },true);
function alternarSecao(el){
  const fechada=el.getAttribute('aria-expanded')==='true';
  UI.fechadas[el.dataset.sec]=fechada;
  localStorage.setItem('fio.fechadas',JSON.stringify(UI.fechadas));
  el.classList.toggle('fechada',fechada);
  el.setAttribute('aria-expanded',String(!fechada));
  (el.closest('.seg-titulo')||el).nextElementSibling.inert=fechada;
  $('#list')._html=null;
  if(el.dataset.sec==='acompanhadas') renderSide();   // o total do título muda junto
}
function lista(id,itens,lim){
  if(UI.q || UI.todas[id] || itens.length<=lim) return itens.join('');
  return `${itens.slice(0,lim).join('')}<button class="more" data-todas="${esc(id)}">${T`Mostrar todas (${itens.length})`}</button>`;
}
function navegacao(fila){
  const {minhas,atrasadas}=totaisFila(fila), adi=adiadosTodos();
  const nav=(sel,icone,txt,ativa,fim='')=>`<button class="nav${ativa?' sel':''}" data-sel="${sel}" ${ativa?'aria-current="page"':''}>${icone}<span>${txt}</span>${fim}</button>`;
  const ras=listaRascunhos().length, ags=listaAgendadas().length;
  const pessoas=nav('pessoas',ICON.users,T`Pessoas`,UI.sel==='pessoas'||UI.sel?.startsWith('p:'));
  const n=(valor)=>valor?`<span class="n">${valor}</span>`:'';
  return `${nav('',ICON.cal,T`Meu dia`,!UI.sel)}
    ${nav('lista:agora',ICON.tasks,T`Pendências`,naFila(UI.sel),
      `<span class="n ${atrasadas?'err':''}" title="${esc(resumoFila(fila))}">${minhas.length}</span>`)}
    ${nav('lista:rotinas',ICON.repetir,T`Rotinas`,UI.sel==='lista:rotinas'||UI.sel?.startsWith('rotina:'),n(rotinasEsperando().length))}
    ${nav('lista:adiados',ICON.clock,T`Adiados`,UI.sel==='lista:adiados',n(adi.length))}
    ${liderOn()?`<div class="zona" data-zona="equipe">${pessoas}<div class="zona-dica">${ICON.plus} ${T`Solte para pôr na equipe`}</div></div>`:pessoas}
    ${nav('lista:rascunhos',ICON.pen,ags&&!ras?T`Agendadas`:T`Rascunhos`,UI.sel==='lista:rascunhos',n(ras+ags))}`;
}
function secoesSlack(fila){
  const rec=D.recentes||[], porId=new Map(rec.map(r=>[r.id,r]));
  const pend=new Set(fila.filter(pedeResposta).map(i=>i.alvo.channel));
  const linhas=(id,rs)=>lista(id,rs.map(r=>itemConversa(r,pend.has(r.id))),14);
  const filtrar=rs=>rs.filter(r=>r && casa(r.label));
  const novas=r=>!!(r.unread||r.mentions);
  const ordenar=rs=>rs.sort((a,b)=>Number(novas(b))-Number(novas(a))||Number(b.latest||0)-Number(a.latest||0));
  if(UI.q){
    const todos=ordenar(filtrar(rec).filter(r=>!D.seguidas?.[r.id]));
    return todos.length?`<div class="rotulo-fio">${T`Conversas`}</div>${linhas('busca',todos)}`:'';
  }
  if(!rec.length && !D.slack_ok) return `<div class="rotulo-fio">Slack</div><div class="side-empty">${T`Suas conversas aparecem aqui quando o Slack estiver conectado.`}</div>`;
  // Uma conversa parada pode ficar fora das recentes. Se o Fio souber o nome, ela continua na lateral.
  const achar=id=>{ const r=porId.get(id), nome=r?'':nomeConversa(id); return r||(nome!==id?{id,label:nome,tipo:tipoDe(nome)}:null); };
  const fav=filtrar((D.favoritos||[]).map(achar));
  const diretas=ordenar(rec.filter(r=>['dm','grupo'].includes(r.tipo)&&(r.latest||novas(r))));
  const usadas=new Set(), projetos=[];
  let grupos='';
  for(const s of D.secoes||[]){
    if(!['standard','stars'].includes(s.tipo)) continue;
    const rs=filtrar((s.ids||[]).map(achar));
    if(!rs.length) continue;
    for(const r of rs) usadas.add(r.id);
    projetos.push(...rs);
    grupos+=secao(s.id,s.nome||T`Com estrela`,rs,linhas(s.id,rs),false);
  }
  const canais=ordenar(rec.filter(r=>['canal','privado'].includes(r.tipo)&&!usadas.has(r.id)));
  projetos.push(...canais);
  if(canais.length) grupos+=grupos?secao('canais',T`Outros canais`,canais,linhas('canais',canais),false):linhas('canais',canais);
  const vazio=t=>`<div class="side-empty">${esc(t)}</div>`;
  return '<div class="rotulo-fio">Slack</div>'+
    secao('favoritas',T`Favoritas`,fav,linhas('favoritas',fav)||vazio(T`Clique na estrela de uma conversa para fixá-la aqui.`))+
    secao('diretas',T`Diretas`,diretas,linhas('diretas',diretas)||vazio(T`Nenhuma conversa direta recente.`))+
    secao('projetos',T`Canais e projetos`,projetos,grupos||vazio(D.slack_ok?T`Nenhum canal disponível.`:T`Conecte o Slack para ver seus canais.`));
}
const ultimasSeguidas=new Map();
function renderSide(){
  if(arrastando('side', [])) return;
  const L=$('#list'), st=L.scrollTop, fila=filaAgora();
  enviarPlacar(fila);
  const busca=UI.q?buscarNoFio(fila):null;
  let h=busca?busca.html:navegacao(fila);
  const segs=seguidas().sort((a,b)=>ultimaAtividade(b)-ultimaAtividade(a));
  const visiveis=segs.filter(c=>casa([c.name,c.titulo,c.analise?.titulo].join(' ')));
  if(visiveis.length||!UI.q) h+=secaoSeguidas(visiveis,fila);
  const slack=secoesSlack(fila);
  h+=slack;
  if(busca && !slack && !visiveis.length && !busca.quantidade)
    h+=`<div class="side-empty">${UI.q.length<2?T`Digite mais uma letra para incluir as tarefas e os rascunhos.`:T`Nenhum resultado no Fio.`}</div>`;
  if(L._html!==h){
    const foco=L.contains(document.activeElement) && document.activeElement.matches('.recolher'), dentro=$('#seguidas')?.scrollTop||0;
    L.innerHTML=h; L._html=h; L.scrollTop=L._busca===UI.q?st:0; L._busca=UI.q;
    if($('#seguidas')) $('#seguidas').scrollTop=dentro;
    if(foco) $('.recolher',L)?.focus({preventScroll:true});
    bordaSeguidas();
  }
  // Compara o timestamp da mensagem, nunca a hora da sincronização.
  for(const c of segs){
    const m=c.mensagens?.at(-1), ts=Number(m?.ts||0), anterior=ultimasSeguidas.get(c.k);
    if(anterior && ts>anterior && !m.eu){
      const el=$$('[data-seguida]',L).find(n=>n.dataset.seguida===c.k);
      if(el){ el.classList.remove('novidade'); void el.offsetWidth; el.classList.add('novidade'); }
    }
    if(ts) ultimasSeguidas.set(c.k,Math.max(ts,anterior||0));
  }
}

// ======================================================================
// barra de baixo
// ======================================================================
// a última resposta boa do Slack ficou para trás (sem rede, VPN caída): a lista pode estar parada
function slackSemResposta(){ return !!(D.slack_ok && D.ultimo_ciclo && agora()-D.ultimo_ciclo>180); }
function renderStatus(){
  const ev=(D.eventos||[]).slice(-1)[0];
  const ult=D.ultimo_ciclo?rel(D.ultimo_ciclo):'';
  const semResposta=slackSemResposta();
  const apr=(D.ocupado||{}).__estilo;
  // a barra repinta a cada leitura e a cada 30 s: o link ou botão dela com o foco continua com ele
  const S=$('#status'), a=document.activeElement, foco=S.contains(a) && a.matches('[data-act],[data-sel],[data-x]') ? a : null;
  const h=`<b>${T`Atividade`}</b><span class="ev">${apr?`<span>${T`Aprendendo o seu jeito de escrever: ${esc(apr)}…`}</span>`:ev?`<span>${esc(ev.texto)}</span> · ${rel(ev.t)}`:T`Nenhuma atividade recente`}</span>
    ${botaoConsulta()}
    <span class="r">${avisoAtualizacao(D.atualizacao)}
    ${semResposta?`<span title="${T`O Fio não está conseguindo ler o Slack. Confira a internet ou a VPN.`}"><span class="dot warn"></span>${T`Slack sem resposta desde ${D.ultimo_ciclo>agora()-86400?hhmm(D.ultimo_ciclo):rel(D.ultimo_ciclo)}`}</span>`
      :D.slack_ok?`<span title="${T`O Slack está conectado ao Fio`}"><span class="dot ok"></span>${ult?T`Slack lido ${haQuanto(D.ultimo_ciclo)}`:T`Slack conectado`}</span>`
      :`<span><span class="dot err"></span>${T`Slack desconectado`}</span><a tabindex="0" role="link" data-sel="ajustes">${T`Como conectar`}</a>`}
    ${pausaClaude()?.instalar?`<span class="warn" title="${T`O Claude Code não está instalado neste computador. A leitura automática volta depois que você instalar.`}">${T`Instale o Claude Code`}</span><a tabindex="0" role="link" data-sel="ajustes">${T`Como instalar`}</a>`
      :pausaClaude()?.conta?`<span class="warn" title="${T`O Claude pediu login. A leitura automática volta depois que você entrar.`}">${T`Entre na sua conta do Claude`}</span><a tabindex="0" role="link" data-act="entrar-claude">${T`Entrar no Claude`}</a>`
      :pausaClaude()?`<span class="warn" title="${T`O Claude recusou por limite do plano. Até lá, “Ler agora” ainda tenta.`}">${T`Claude no limite do plano até ${hhmm(pausaClaude().ate)}`}</span>`
      :cfg().claude_auto===false?`<span title="${T`O Claude só lê as conversas quando você clica em “Ler agora”. Mude em Ajustes.`}">${T`Leitura manual`}</span>`
      :`<span title="${T`O Claude lê sozinho as novidades das conversas que você acompanha (Haiku; Sonnet ao escrever). Mude em Ajustes.`}">${T`Leitura automática`}</span>`}</span>`;
  if(S._html===h) return;   // sem mudança, o clique que está no meio do caminho não perde o botão
  S.innerHTML=S._html=h;
  if(foco) (foco.dataset.x?$(`[data-x="${foco.dataset.x}"]`,S):$$('[data-act],[data-sel]',S).find(x=>x.outerHTML===foco.outerHTML))?.focus({preventScroll:true});
}
