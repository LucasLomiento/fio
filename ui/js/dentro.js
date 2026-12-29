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

// ---------- o visual ----------
// Um cartão por grupo, uma cor por tipo e a foto de quem pediu. Em Meu dia, o que fazer de um lado e a agenda do outro.
UI.quadros=localStorage.getItem('fio.quadros')==='1';   // aqui a lista começa por urgência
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
function metaLinha(i,canal=true){
  const quem=quemDaLinha(i), espero=i.tipo==='outros', foto=quem?avatar(fotoDe(i,quem),quem,'xs'):'', direta=i.x?.tipo==='dm' || i.alvo.channel?.startsWith('D') || i.onde?.startsWith('@');
  const onde=i.kind==='pessoal'?T`Tarefa pessoal`:canal && !direta?i.onde:'';
  const selo=(t,cor='',av='')=>`<span class="selo ${cor}">${av}${esc(t)}</span>`;
  const selos=[fazendoDesde(i)?selo(T`Fazendo`,'tarefas'):'', i.pedido?selo(T`Falta responder`,'precisa'):'',
    !espero?'':i.avisado?selo(T`Hora de conferir`,'warn',foto):selo(quem?T`Aguardando ${primeiroNome(quem)}`:T`Aguardando`,'',foto)];
  const notas=(i.notas||[]).filter(Boolean).map(n=>`<span${n===T`bloqueante`?' class="warn"':''}>${esc(n)}</span>`);
  return `<span class="meta-fila">${selos.join('')}${onde?`<b>${esc(onde)}</b>`:''}<span class="quem-fila">${espero?'':foto}${esc(etapasDe(i)[0].t)}</span>${notas.join('')}</span>`;
}
// "@você consegue ver isso?": a marcação no começo é sempre você
function semMeuNome(t){
  const eu=[D.me?.nomeCompleto,D.me?.userName].filter(Boolean).find(n=>semAcento(t).startsWith('@'+semAcento(n)));
  return eu && cap(t.slice(eu.length+1).replace(/^[\s,:.!-]+/,'')) || t;
}
function linhaCartao(i,{quadro=false,ir=false}={}){
  const k=registrar(i.kind==='cobrar'?'cobrar':TIPO_ITEM[i.tipo],i), ativa=!ir && UI.expandido===k;
  const marca=i.tipo==='tarefas'?`<button class="marcar-fila" data-it="concluir" aria-label="${T`Concluir ${esc(i.texto)}`}" title="${T`Marcar como feita`}">${ICON.check}</button>`:peca(i);
  const comPrazo=i.pi.cls && i.rotulo===i.pi.txt, quando=comPrazo?i.pi.curto||i.rotulo:i.rotulo===T`sem prazo`?'':i.rotulo;
  const foco=i.prioridade?`<span class="foco-marca" role="img" title="${T`Foco de hoje`}" aria-label="${T`Foco de hoje`}">${ICON.flag}</span>`:'';
  return `<div class="item-fila${ativa?' ativa':''}" data-item="${esc(k)}">
    <div class="linha-fila" ${ir?`data-ir-item="${esc(k)}"`:'data-it="escolher"'}>${marca}<div class="corpo-fila">
      <button class="texto-fila" ${ir?'':`aria-expanded="${ativa}"`}><span>${esc(semMeuNome(i.tituloFila||i.texto))}</span>${
        i.topico?`<span class="previa-fila">${esc(semAssunto(i.texto,i.topico))}</span>`:''}</button>${metaLinha(i,!quadro)}</div>
    <span class="prazo-fila">${foco}${quando?`<span class="quando ${i.pi.cls}" title="${esc(i.rotulo)}">${esc(quando)}</span>`:''}</span></div>
    ${ir?'':`<div class="abre-fila" ${ativa?'':'inert'}><div>${ativa?detalheFila(i,true):''}</div></div>`}</div>`;
}
linhaFila=(i,quadro=false)=>linhaCartao(i,{quadro});
{
  const linha=linhaDoFechamento;
  linhaDoFechamento=(i,selecao)=>linha({...i,tituloFila:semMeuNome(i.tituloFila||i.texto)},selecao);
}
{ // as etapas da janela viram um botão na linha aberta
  const detalhe=detalheFila;
  detalheFila=(i,inline)=>{
    const sim=!!i && !!fazendoDesde(i);
    return !['tarefas','prometeu'].includes(i?.tipo)?detalhe(i,inline):detalhe(i,inline).replace('</div><div class="row opcoes-fila">',
      `<button class="btn btn-fazendo" data-it="fazendo" aria-pressed="${sim}" title="${sim?T`Voltar para a fazer`:T`Marcar que você começou`}"><span class="dot"></span> ${T`Fazendo`}</button></div><div class="row opcoes-fila">`);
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
      ${proximoPasso(d,sugestao)}${rotinasDoDia()}
      ${grupos.map(g=>cartao(esc(g.nome),g.itens,'lista:agora',corGrupo(g.nome))).join('')}
    </div><div>
      <section class="agenda-dia cartao">${relogiosDia(d)}<p class="frase-dia">${esc(fraseAgenda(d))}</p>
        ${d.inteiro.map(r=>`<p>${T`Dia inteiro · ${esc(r.titulo)}`}</p>`).join('')}
        ${UI.agendaLista?listaDoDia(d):alertasAgenda(d)+linhaDoDia(d)}</section>
      ${cartao(T`Aguardando retorno`,d.esperas,'lista:outros')}
      ${outros.length?`<div class="cartao atalhos-dia">${outros.map(([sel,ic,t,n])=>`<button data-sel="${sel}">${ic}<span>${esc(cap(t))}</span><small>${n}</small></button>`).join('')}</div>`:''}
    </div></div></div>`,'meu-dia');
};
// as contagens ficam no alto: aqui, só o que é da agenda
function fraseAgenda(d){ return fraseDia({...d,atrasadas:0,hoje:0}); }

// ---------- a faixa de cima ----------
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
    <button class="btn ghost sm" data-act="nova-tarefa" title="${T`Nova tarefa`}">${ICON.plus}<span>${T`Nova tarefa`}</span></button>
    ${botaoConsulta()}
    <button class="btn ghost sm" data-sel="ajustes" title="${T`Ajustes`}" aria-label="${T`Ajustes`}"${aqui('ajustes')}>${ICON.gear}</button></div>
    ${recado?`<div class="recado">${recado}</div>`:''}`;
  if(faixa._html===html) return;
  const foco=document.activeElement?.closest?.('#faixa') && [...faixa.querySelectorAll('button')].indexOf(document.activeElement);
  faixa.innerHTML=faixa._html=html;
  if(foco>=0) faixa.querySelectorAll('button')[foco]?.focus({preventScroll:true});
}
