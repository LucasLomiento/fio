"use strict";
// Só na tela do Fio dentro do Slack (fio/tela.py): o que muda em relação à janela.
// As páginas são as mesmas, numa coluna só, com a faixa de cima no lugar da lateral. As conversas abrem no próprio Slack.
DENTRO=true;
document.documentElement.classList.add('dentro');
UI.focoVisto=Infinity;   // "Acompanhar" não troca a tela: a conversa já está no Slack
{ // a conta da barra do Slack e o que o Fio confere sozinho são da janela (o fio/tela.py também recusa)
  const manda=send, daJanela=new Set(['placar','chat_vivo','pronto']);
  send=m=>{
    if(m.action==='copiar') copiarAqui(m.texto);
    else if(!daJanela.has(m.action) && (m.action!=='checar' || UI.sel==='ajustes')) manda(m);
  };
}
// a janela pode estar escondida, e aí o sistema não aceita a cópia dela: quem copia é esta página, no clique
function copiarAqui(texto){
  const ta=document.createElement('textarea'), foco=document.activeElement;
  ta.value=texto; ta.style.cssText='position:fixed;opacity:0';
  ($('dialog[open]')||document.body).append(ta);
  ta.select(); document.execCommand('copy'); ta.remove();
  foco?.focus?.({preventScroll:true});
}
// uma coluna só: os detalhes abrem embaixo da linha
compacta=()=>true;
renderRight=()=>{};
renderSide=renderStatus=()=>pintarFaixa();
abrirBoasVindas=()=>{};
idiomaMudou=()=>false;   // o app monta a tela de novo no outro idioma
guiaInicial=avisoConexao=()=>'';

abrirChat=(ch,{thread,msg}={})=>{ if(ch) send({action:'abrir_conversa',channel:ch,ts:msg||thread||null,thread_ts:thread||null}); };
abrirThread=(ch,ts)=>abrirChat(ch,{thread:ts});
{ // "Abrir a conversa" já é no Slack
  const itens=itensPendencia, fora=T`Abrir no Slack`;
  itensPendencia=key=>itens(key).filter((i,n,todos)=>i.t!==fora && !(i==='-' && (!n || todos.slice(n+1).every(x=>x.t===fora))));
}
// A caixa da conversa é a do Slack: o rascunho vai copiado, e é só colar.
{
  const botao=botaoAcao;
  botaoAcao=a=>a.tipo==='rascunho'?T`Copiar e abrir a conversa`:botao(a);
  FEITO.rascunho=()=>T`Rascunho copiado`;
  FAZER.rascunho=async a=>{
    const ch=await canalDaAcao(a);
    a.ver=()=>{ copiarAqui(emListas(a.texto)); abrirChat(ch,{thread:a.thread_ts}); };
    a.ver();
  };
}
document.addEventListener('click',e=>{
  if(e.target.closest('[data-act="janela"]')) send({action:'janela'});
  const b=e.target.closest('.rascunhos .texto-fila'), r=b && listaRascunhos().find(x=>x.channel===b.dataset.abrir && (x.thread||'')===(b.dataset.thread||''));
  if(r && !b.querySelector('.agendada')) copiarAqui(r.texto);
},true);

// ---------- voltar e avançar ----------
// As setas do Slack perguntam aqui primeiro (passoDentro, no agente): dentro da tela, cada aba, rotina, pessoa ou seção dos
// Ajustes é um passo, e só quando eles acabam a seta sai da tela. Cada vez que ela abre é uma visita, com o caminho dela.
{
  const raiz=document.documentElement, visitas=new Map(), ir=window.__ir;
  let visita='', veioNumItem=false;
  const chegar=()=>{
    const {fioVisita:n='',fioPasso:passo,fioItem}=raiz.dataset;
    if(n===visita) return;
    if(visita) visitas.set(visita,{hist:UI.hist,frente:UI.frente,lugar:aqui()});
    const v=visitas.get(n);
    visita=n; veioNumItem=!!fioItem;
    UI.hist=v?.hist||[]; UI.frente=passo==='1'&&v?.frente||[];
    if(v) irPara(v.lugar);
  };
  const passo=(pilha,andar)=>e=>{
    const d=$('dialog[open]');
    if(!d && !UI[pilha].length) return;
    e.preventDefault();
    if(!d) andar();
    else if(d.dispatchEvent(new Event('cancel',{cancelable:true}))) d.close();   // um editor aberto fecha, como no Esc
  };
  // a tela aberta já numa pendência ou rotina: voltar sai dela, não vai para onde a tela estava antes
  window.__ir=json=>{ ir(json); if(veioNumItem) UI.hist=[]; veioNumItem=false; };
  document.addEventListener('fio-visita',chegar);
  document.addEventListener('fio-voltar',passo('hist',voltar));
  document.addEventListener('fio-avancar',passo('frente',avancar));
  document.addEventListener('fio-desfazer',e=>{ e.preventDefault(); if(!$('dialog[open]')) desfazerUltima(); });
  chegar();
}

// ---------- o visual ----------
// Um cartão por grupo, uma cor por tipo e a foto de quem pediu. Em Meu dia, o que fazer de um lado e a agenda do outro.
UI.quadros=({'1':true,'2':'projeto'})[localStorage.getItem('fio.quadros')]||false;   // aqui a lista começa por urgência
colunasQuadros=n=>Math.max(1,Math.min(2,n,Math.floor(($('.home')?.clientWidth||$('#main').clientWidth)/760)));
const NADA_SEU=T`Você`;
// quem aparece na linha: quem pediu ou, no que você aguarda, de quem é a vez
function quemDaLinha(i){
  if(i.tipo==='outros') return i.quem||'';
  const o=i.o, eu=!o?.de || o.de===NADA_SEU || ehEu(o.de) || (!!o.uid && o.uid===meId());
  return !eu?o.de:i.tipo==='precisa'?(i.pessoas||[]).find(Boolean)||i.quem||'':'';
}
function fotoDe(i,nome){
  if(!nome) return null;
  const o=i.o||{}, dela=m=>m.avatar && mesmoNome(nome,m.userName||m.label);
  return (mesmoNome(nome,o.de) && (o.avatar||pessoaPorId(o.uid)?.avatar)) || (mesmoNome(nome,i.de) && i.avatar) || pessoaPorNome(nome)?.avatar
    || (i.c?.mensagens||[]).filter(dela).at(-1)?.avatar || (D.recentes||[]).find(r=>r.tipo==='dm' && dela(r))?.avatar || null;
}
function peca(i){ return `<span class="peca ${i.tipo}">${forma(i.tipo)}</span>`; }
// Quem pediu, o que você está fazendo e a entrega, ligados por um pontilhado. Os passos são botões: clicar muda a etapa.
function trilha(i){
  const [inicio,...passos]=etapasDe(i), quem=quemDaLinha(i), foto=quem?avatar(fotoDe(i,quem),quem,'xs'):'', espero=i.tipo==='outros';
  const passo=e=>{
    const cor=e.agora==='warn'?' warn':e.agora?' agora':'', dentro=(e.agora&&espero?foto:`<span class="dot${e.agora?' cheio':''}"></span>`)+esc(e.t);
    return `<span class="ln"></span>`+(e.it?`<button class="etapa${cor}" data-it="${e.it}" title="${esc(e.dica)}"${e.marcada===undefined?'':` aria-pressed="${e.marcada}"`}>${dentro}</button>`
      :`<span class="etapa${cor}">${dentro}</span>`);
  };
  return `<span class="trilha" role="group" aria-label="${T`Etapas`}"><span class="quem-fila">${espero?'':foto}${esc(inicio.t)}</span>${passos.map(passo).join('')}</span>`;
}
function metaLinha(i,canal=true,passos=false){
  const quem=quemDaLinha(i), espero=i.tipo==='outros', foto=quem?avatar(fotoDe(i,quem),quem,'xs'):'', direta=i.x?.tipo==='dm' || i.alvo.channel?.startsWith('D') || i.onde?.startsWith('@');
  const onde=i.lugar!==undefined?i.lugar:i.kind==='pessoal'?(i.origem?.conv && i.onde)||T`Tarefa pessoal`:i.c?.notas?(canal?i.onde:i.projetoNoTitulo?'':i.projeto):canal && !direta?i.onde:i.x?.sobre?T`sobre ${lugarSobre(i.x.sobre)}`:'';
  const selo=(t,cor='',av='')=>`<span class="selo ${cor}">${av}${esc(t)}</span>`;
  const selos=i.fechado?[]:[fazendoDesde(i)?selo(T`Fazendo`,'tarefas'):'', i.pedido?selo(T`Falta responder`,'precisa'):'',
    !espero?'':i.avisado?selo(T`Hora de conferir`,'warn',foto):selo(quem?T`Aguardando ${primeiroNome(quem)}`:T`Aguardando`,'',foto)];
  const trabalho=ehTrabalho(i)||!!i.fechado, notas=(i.notas||[]).filter(n=>n && !(passos && i.duvida && n===T`de qual projeto?`)).map(n=>`<span${n===T`bloqueante`?' class="warn"':''}>${esc(n)}</span>`);
  // o trabalho mostra o andamento; os passos dele são os itens, no cartão aberto
  if(trabalho) return `<span class="meta-fila"><span class="quem-fila">${foto}${esc(etapasDe(i)[0].t)}</span>${onde?`<span class="canal-fila">${esc(onde)}</span>`:''}${miniProgresso(i)}${selos.join('')}${notas.join('')}${passos?escolhaProjeto(i):''}</span>`;
  return `<span class="meta-fila">${passos?'':selos.join('')}${onde?`<b>${esc(onde)}</b>`:''}${passos?trilha(i):`<span class="quem-fila">${espero?'':foto}${esc(etapasDe(i)[0].t)}</span>`}${notas.join('')}</span>`;
}
// "@você consegue ver isso?": a marcação no começo é sempre você
function semMeuNome(t){
  const eu=[D.me?.nomeCompleto,D.me?.userName].filter(Boolean).find(n=>semAcento(t).startsWith('@'+semAcento(n)));
  return eu && cap(t.slice(eu.length+1).replace(/^[\s,:.!-]+/,'')) || t;
}
function linhaCartao(i,{quadro=false,ir=false}={}){
  const k=registrar(i.kind==='cobrar'?'cobrar':TIPO_ITEM[i.tipo],i), ativa=!ir && UI.expandido===k;
  const marca=i.fechado?bolinhaFeita(i):ehTrabalho(i)?bolinha(i):peca(i);
  const comPrazo=i.pi.cls && i.rotulo===i.pi.txt, quando=comPrazo?i.pi.curto||i.rotulo:i.rotulo===T`sem prazo`?'':i.rotulo;
  const foco=i.prioridade?`<span class="foco-marca" role="img" title="${T`Foco de hoje`}" aria-label="${T`Foco de hoje`}">${ICON.flag}</span>`:'';
  return `<div class="item-fila${ativa?' ativa':''}${i.fechado?' fechada':''}" data-item="${esc(k)}">
    <div class="linha-fila" ${ir?`data-ir-item="${esc(k)}"`:'data-it="escolher"'}>${marca}<div class="corpo-fila">
      <button class="texto-fila" ${ir?'':`aria-expanded="${ativa}"`}><span>${esc(semMeuNome(i.tituloFila||i.texto))}${seloNovos(i)}</span>${
        i.topico?`<span class="previa-fila">${esc(semAssunto(i.texto,i.topico))}</span>`:''}</button>${metaLinha(i,!quadro,!ir)}</div>
    <span class="prazo-fila">${foco}${quando?`<span class="quando ${i.pi.cls}" title="${esc(i.rotulo)}">${esc(quando)}</span>`:''}${!ir && ehTrabalho(i)?entregaTrabalho(i):''}</span></div>
    ${ir?'':`<div class="abre-fila" ${ativa?'':'inert'}><div>${ativa?detalheFila(i,true):''}</div></div>`}</div>`;
}
linhaFila=(i,quadro=false)=>linhaCartao(i,{quadro});
{
  const linha=linhaDoFechamento;
  linhaDoFechamento=(i,selecao)=>linha({...i,tituloFila:semMeuNome(i.tituloFila||i.texto)},selecao);
}
// O mesmo pedido (ou a mesma thread) que virou várias tarefas é um assunto só: um cartão, com as partes embaixo do título.
// Fica onde está a parte mais urgente; cada uma mostra o próprio prazo. O que você pôs no foco continua sozinho lá.
function chaveAssunto(i){
  const {channel,thread,msg}=i.alvo;
  return channel && (thread||msg) && !i.prioridade ? (i.tipo==='outros'?'outros ':'')+channel+':'+(thread||msg) : '';
}
{
  const porUrgencia=gruposFila;
  gruposFila=(itens,filtro)=>{
    const assuntos=new Map();
    return porUrgencia(itens,filtro).map(g=>{
      const blocos=[];
      for(const i of g.itens){
        const k=chaveAssunto(i), ja=k && assuntos.get(k);
        if(ja){ ja.itens.push(i); continue; }
        const b={k:k.split(' ').at(-1),itens:[i]};
        if(k) assuntos.set(k,b);
        blocos.push(b);
      }
      return {...g,n:g.itens.length,blocos};
    }).filter(g=>g.blocos.length).map(g=>({...g,itens:g.blocos.flatMap(b=>b.itens)}));
  };
  mesmoCartao=(a,b)=>UI.quadros || (!!chaveAssunto(a) && chaveAssunto(a)===chaveAssunto(b));
  cartaoFila=({blocos})=>{
    let h='', soltas=[];
    const fechar=()=>{ if(soltas.length) h+=`<div class="cartao">${soltas.join('')}</div>`; soltas=[]; };
    for(const b of blocos){
      if(b.itens.length>1){ fechar(); h+=quadroHTML(b,false); continue; }
      const trabalho=ehTrabalho(b.itens[0]);   // cada trabalho é um cartão; os pedidos curtos seguem juntos num só
      if(trabalho) fechar();
      soltas.push(linhaFila(b.itens[0]));
      if(trabalho) fechar();
    }
    fechar();
    return h;
  };
}
// a rotina aberta: à esquerda o que se faz agora, um cartão por passo; à direita o que serve de consulta
autoAltura=t=>{ if(!t) return; const max=t.id==='resp-rotina'?Math.max(240,innerHeight*.5):240; t.style.height='auto'; t.style.height=Math.min(max,Math.max(44,t.scrollHeight+2))+'px'; };
cabRotina=r=>{
  const [titulo,,cls]=estadoRotina(r), nome=esc(r.destino.nome);
  return `<div class="titulo-fila cab-rotina">${r.destino.tipo==='dm'?avatarRotina(r.destino,'lg'):`<span class="peca rotina">${ICON.repetir}</span>`}
    <div class="tx"><h2>${esc(r.nome)}${cls==='today'?` <span class="selo warn">${esc(titulo)}</span>`:''}</h2>
      <p class="meta-fila">${r.destino.channel?`<button class="btn sm ghost" data-abrir="${esc(r.destino.channel)}" title="${T`Abrir a conversa`}">${nome} ${ICON.ext}</button>`:`<b>${nome}</b>`}<span>${esc(quandoRotina(r))}</span></p></div>
    <div class="row"><button class="btn sm" data-x="rotina-editar">${ICON.pen} ${T`Editar`}</button>
      <button class="btn sm" data-x="rotina-pausar">${r.pausada?T`${ICON.refresh} Retomar`:T`${ICON.pausa} Pausar`}</button></div></div>`;
};
{ // "Hoje, às 13:00" já está ao lado do nome
  const vez=vezRotina;
  vezRotina=r=>{ const [titulo,texto,cls]=estadoRotina(r); return !titulo||cls==='today'&&!texto?'':vez(r); };
}
campoDesde=ts=>`<label class="btn sm ghost campo-desde">${ICON.cal} ${cap(T`desde ${esc(quandoCurto(ts))}`)}<input type="date" id="rot-desde" value="${diaLocal(new Date(ts*1000))}" max="${diaLocal()}" aria-label="${T`desde`}"></label>`;
baseRotina=r=>{
  const secao=(nome,itens,n='')=>!itens.length?'':`<section><h3 class="rotulo-fio">${nome}${n?` <span>${n}</span>`:''}</h3><div class="cartao">${itens.join('')}</div></section>`;
  // o link encurtado já basta: o endereço inteiro entre parênteses é repetição
  const limpo=t=>String(t||'').replace(/(\S)(?:…|\.\.\.) \(https?:[^)\s]+\)/g,'$1…');
  const negrito=t=>esc(t).replace(/(^|\s)\*([^*\n]+)\*(?=\s|$)/g,'$1<b>$2</b>');
  const modelos=(r.modelos||[]).map(m=>`<details class="modelo-cartao"><summary><span class="tx"><b>${esc(quandoCurto(m.ts))}</b>
      <small>${esc(curto(limpo(m.texto).replace(/\*/g,'').replace(/\s*\n\s*/g,' · '),120))}</small></span>${ICON.chev}</summary>
    <p class="texto-rotina">${negrito(curto(limpo(m.texto),2000))}</p>${m.arquivos?.length?`<small class="arquivos-modelo">${ICON.clip}${esc(m.arquivos.join(', '))}</small>`:''}</details>`);
  const vezes=vezesRotina(r).map(([dia,v])=>{
    const dentro=`<span class="tx"><b>${esc(cap(diaRotina(dia)))}</b>${v.texto?`<small>${esc(curto(textoPlano(v.texto).replace(/\*/g,''),120))}</small>`:''}</span>
      <span class="selo${{enviada:' ok',agendada:' tarefas'}[v.como]||''}">${comoFoi(v)}</span>`;
    return v.ts&&r.destino.channel?`<button class="vez-cartao" ${attrAlvo({channel:r.destino.channel,thread:v.th,msg:v.ts})} title="${T`Ver a mensagem`}">${dentro}${ICON.ext}</button>`:`<div class="vez-cartao">${dentro}</div>`;
  });
  return secao(T`Contexto`,r.contexto?[`<p class="texto-rotina">${esc(r.contexto)}</p>`]:[])+secao(T`Últimas vezes`,vezes)+secao(T`Modelos`,modelos,modelos.length);
};
contagemFila=itens=>{
  if(!itens.length) return '';
  const {minhas,atrasadas,hoje}=totaisFila(itens), aguardando=itens.length-minhas.length;
  return [atrasadas?`<b class="err">${atrasadas}${atrasadas===1?T` atrasada`:T` atrasadas`}</b>`:'', hoje?`<b class="warn">${T`${hoje} para hoje`}</b>`:'',
    T`${minhas.length} com você · ${aguardando} aguardando`].filter(Boolean).join(' · ');
};
linhaRotina=r=>{
  const quando=r.vez?`<span class="quando ${r.atrasada?'late':'today'}">${esc(r.atrasada?diaRotina(r.vez):r.hora)}</span>`
    :r.pausada||!r.proxima?'':`<span class="quando">${esc(diaRotina(r.proxima))}</span>`;
  const rascunho=D.rascunhos?.['r:'+r.id]?.texto?`<span class="selo">${T`Rascunho salvo`}</span>`:'';
  return `<button class="linha-rotina" data-sel="rotina:${esc(r.id)}">${r.destino.tipo==='dm'?avatarRotina(r.destino):`<span class="peca rotina">${ICON.repetir}</span>`}
    <span class="tx"><b>${esc(r.nome)}</b><small class="meta-fila">${rascunho}<b>${esc(r.destino.nome)}</b> ${esc(r.vez && !r.atrasada?quandoRotina(r).replace(' · '+r.hora,''):quandoRotina(r))}</small></span>${quando}</button>`;
};
{
  const passo=proximoPasso;
  proximoPasso=(d,f)=>{
    const i=f.item, quem=i?quemDaLinha(i):'';
    const cara=quem?avatar(fotoDe(i,quem),quem,'lg'):i?peca(i):`<span class="peca">${f.reuniao?ICON.cal:f.titulo===T`Tudo em dia`?ICON.check:ICON.clock}</span>`;
    let html=passo(d,f).replace('<section class="proximo-passo">',`<section class="proximo-passo cartao"${i?` data-item="${esc(registrar(i.kind==='cobrar'?'cobrar':TIPO_ITEM[i.tipo],i))}"`:''}>${cara}`);
    // o pedido abre direto na conversa, que já é aqui
    if(i?.tipo==='precisa' && i.alvo.channel) html=html.replace(/<button class="btn primary"[^]*?<\/button>/,`<button class="btn primary" data-it="abrir">${ICON.thread} ${T`Responder`}</button>`);
    return html;
  };
}
renderInicio=M=>{
  if(saindo?.isConnected && M.dataset.tela==='') return;
  const d=agendaDoDia(), sugestao=sugestaoDia(d), LIM=4;
  const cartao=(titulo,itens,sel,cls='')=>!itens.length?'':`<section class="grupo-fila"><h3 class="rotulo-fio ${cls}">${titulo} <span>${itens.length}</span></h3>
    <div class="cartao">${itens.slice(0,LIM).map(i=>linhaCartao(i,{ir:true})).join('')}${
      itens.length>LIM?`<button class="mais-cartao" data-sel="${sel}">${T`Mostrar mais ${itens.length-LIM}`} ${ICON.avancar}</button>`:''}</div></section>`;
  const outros=[
    d.adiados.length?['lista:adiados',ICON.clock,T`Adiados`,d.adiados.length]:null,
    d.rascunhos?['lista:rascunhos',ICON.pen,d.rascunhos===1?T`rascunho para revisar`:T`rascunhos para revisar`,d.rascunhos]:null,
    d.feitas?['dia',ICON.check,d.feitas===1?T`tarefa concluída`:T`tarefas concluídas`,d.feitas]:null].filter(Boolean);
  const grupos=gruposFila(d.minhas.filter(i=>i!==sugestao.item),'agora');
  atualizarCentro(M,`<div class="home inicio" id="meu-dia"><header class="cab-dia"><h2>${dataLonga()}</h2>
      <p class="resumo-fila">${d.minhas.length+d.esperas.length?contagemFila([...d.minhas,...d.esperas]):''}</p>
      ${sugestao.titulo===T`Fechar o dia`?'':`<button class="btn ghost sm" data-sel="dia">${ICON.moon} ${T`Fechar o dia`}</button>`}</header>
    <div class="colunas-dia"><div>
      ${proximoPasso(d,sugestao)}${rotinasDoDia()}${ofertasHTML()}
      ${grupos.map(g=>cartao(esc(g.nome),g.itens,'lista:agora',corGrupo(g.nome))).join('')}
    </div><div>
      <section class="agenda-dia cartao">${relogiosDia(d)}${diaEscolhido()?outroDia(diaEscolhido()):`<p class="frase-dia">${esc(fraseAgenda(d))}</p>
        ${d.inteiro.map(diaInteiro).join('')}
        ${UI.agendaLista?listaDoDia(d):alertasAgenda(d)+linhaDoDia(d)}`}</section>
      ${cartao(T`Aguardando retorno`,d.esperas,'lista:outros')}
      ${outros.length?`<div class="cartao atalhos-dia">${outros.map(([sel,ic,t,n])=>`<button data-sel="${sel}">${ic}<span>${esc(cap(t))}</span><small>${n}</small></button>`).join('')}</div>`:''}
    </div></div></div>`,'meu-dia');
};
// as contagens ficam no alto: aqui, só o que é da agenda
function fraseAgenda(d){ return fraseDia({...d,atrasadas:0,hoje:0}); }

// ---------- a faixa de cima ----------
// Se o Fio está em dia: lendo o Slack (a linha embaixo das abas), o Claude numa conversa, ou há quanto tempo leu.
function sinalFaixa(){
  const s=(ponto,t,cls='')=>`<span class="sinal-fio${cls}" title="${esc(t)}">${ponto}<span>${esc(t)}</span></span>`, gira='<span class="spin"></span>';
  if(!D.slack_ok) return conferindo()?s(gira,T`Conferindo o Slack…`):s('<span class="dot err"></span>',T`Slack desconectado`,' warn');
  if(slackSemResposta()) return s('<span class="dot warn"></span>',T`Slack sem resposta desde ${D.ultimo_ciclo>agora()-86400?hhmm(D.ultimo_ciclo):rel(D.ultimo_ciclo)}`,' warn');
  if(claudeLendo()) return s(gira,claudeLendo());
  return voltaSlack() || !D.ultimo_ciclo?'':s('<span class="dot ok"></span>',T`Slack lido ${haQuanto(D.ultimo_ciclo)}`);
}
const faixa=document.createElement('header');
faixa.id='faixa';
$('#main').before(faixa);
function abaAtual(sel){
  if(['ajustes','estilo'].includes(sel)) return 'ajustes';
  if(naFila(sel) || sel==='lista:adiados') return 'lista:agora';
  if(sel==='lista:rotinas' || sel?.startsWith('rotina:')) return 'lista:rotinas';
  return sel==='pessoas' || sel?.startsWith('p:') ? 'pessoas' : '';
}
function pintarFaixa(){
  if(!D) return;
  const {minhas,atrasadas}=totaisFila(filaAgora()), rot=rotinasEsperando(), atual=abaAtual(UI.sel);
  const n=(v,tarde)=>v?` <span class="n${tarde?' err':''}">${v}</span>`:'', aqui=sel=>sel===atual?' aria-current="page"':'';
  const aba=(sel,t,conta='')=>`<button class="aba" data-sel="${sel}"${aqui(sel)}>${t}${conta}</button>`;
  const recado=avisoClaude()||avisoAtualizacao(D.atualizacao);
  const html=`<div class="linha-faixa"><nav aria-label="Fio">${aba('',T`Meu dia`)}${aba('lista:agora',T`Pendências`,n(minhas.length,atrasadas))}${
      aba('lista:rotinas',T`Rotinas`,n(rot.length,rot.some(r=>r.atrasada)))}${aba('pessoas',T`Pessoas`)}</nav>
    ${sinalFaixa()}
    <button class="btn ghost sm" data-act="nova-tarefa" title="${T`Nova tarefa`}">${ICON.plus}<span>${T`Nova tarefa`}</span></button>
    ${botaoConsulta()}
    <button class="btn ghost sm" data-sel="ajustes" title="${T`Ajustes`}" aria-label="${T`Ajustes`}"${aqui('ajustes')}>${ICON.gear}</button></div>
    ${voltaHTML()}${recado?`<div class="recado">${recado}</div>`:''}`;
  if(faixa._html===html) return;
  const foco=document.activeElement?.closest?.('#faixa') && [...faixa.querySelectorAll('button')].indexOf(document.activeElement);
  faixa.innerHTML=faixa._html=html;
  if(foco>=0) faixa.querySelectorAll('button')[foco]?.focus({preventScroll:true});
}
