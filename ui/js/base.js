"use strict";
// ======================================================================
// estado da janela
// ======================================================================
let DENTRO = false;               // a página está na tela de dentro do Slack (dentro.js)
let D = null;                     // último estado vindo do app (store + extras)
const CH = {};                    // chats carregados: 'C123' ou 'C123:ts' -> {mensagens, mais, sobre, carregando, erro}
const IMG = {};                   // id do arquivo -> data URL da miniatura
const ESC = {usuarios: [], emojis: {}, pedido: false};   // pessoas (@menção) e emojis do espaço
const RESUMO = {};
const DMNOME = {};                // conversa direta aberta pelo Fio -> '@Nome' (até chegar nas recentes)                // chave do chat -> {texto, erro, t}
const UI = {
  sel: localStorage.getItem('fio.sel') || null,   // null (início) | 'lista:x' | 'c:<canal>' | 'dia' | 'estilo' | 'ajustes'
  thread: null,                                    // {channel, ts} aberta no painel da direita
  rtab: 'claude',
  painel: localStorage.getItem('fio.painel') !== '0',
  painelCompacto: false,
  q: '',
  fechadas: JSON.parse(localStorage.getItem('fio.fechadas') || '{}'),  // seções recolhidas na lateral
  todas: {},                                       // seções com "mostrar todas"
  comp: {},                                        // caixas de escrever: 'main' | 'thread' -> estado
  itemAgora:null, expandido:null, buscaFila:'', buscaPessoas:'',
  agendaLista:localStorage.getItem('fio.agendaLista')!=='0',
  // como você deixou as listas (lerVista)
  quadros:'projeto',                               // Pendências: 'projeto', true = um quadro por conversa, ou false = a lista por urgência
  filtroFila:'agora',                              // a aba em que Pendências abre
  ordemPessoa:'projeto',                           // a página de alguém: um quadro por projeto, ou 'urgencia'
  filtroPessoas:'todas',
  focoVisto: Number(localStorage.getItem('fio.foco') || 0),
  passosEscondidos: localStorage.getItem('fio.passos') === '0',
  hist: [],                                        // de onde você veio: [{sel, thread}] (o botão Voltar)
  frente: [],                                      // para onde dá para ir de novo depois de voltar (Avançar)
  voltando: false,
};
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// No Linux pelo Electron (fioLocal) ou WebKit (window.webkit). No Windows pelo pywebview,
// que só fica pronto depois do evento "pywebviewready": até lá as mensagens esperam na fila
const FILA_PV = [];
// Uma resposta da IA (mesmo com campos "action" e "confirmado") não é uma
// ativação do botão. O navegador também gera click nativo no Enter e Espaço
// do botão focado. A autorização vale só para o pedido criado por esse clique.
function cliqueNativo(e){ return e instanceof MouseEvent && e.isTrusted; }
const escritaSlack=(()=>{
  const acoes=new Set(['enviar_chat','agendar','desagendar','editar_msg','apagar_msg','reagir']);
  const aceitos=new WeakSet();
  function peloBotao(e,botao,action){
    if(!acoes.has(action) || e?.type!=='click' || e.currentTarget!==document || !cliqueNativo(e) ||
       !botao?.matches('button:enabled') || e.target.closest('button')!==botao || !botao.getClientRects().length) return;
    // Os anexos podem terminar de carregar depois de o clique acabar.
    let usado=false;
    return dados=>{
      if(usado) return;
      usado=true;
      const msg={...dados,action,confirmado:true};
      aceitos.add(msg);
      send(msg);
    };
  }
  return {peloBotao,permitida:msg=>!acoes.has(msg.action)||aceitos.delete(msg)};
})();
function send(msg){
  if(!escritaSlack.permitida(msg)) return;
  const t = JSON.stringify(msg);
  try{
    if(window.fioLocal){ window.fioLocal.enviar(t); return; }
    if(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fio){ window.webkit.messageHandlers.fio.postMessage(t); return; }
    if(window.pywebview && window.pywebview.api && window.pywebview.api.msg){ window.pywebview.api.msg(t); return; }
    FILA_PV.push(t);
  }catch(e){ console.log('send', t.slice(0,300)); }
}
window.addEventListener('pywebviewready', ()=>{ while(FILA_PV.length) window.pywebview.api.msg(FILA_PV.shift()); });
// janela do WebKitGTK: só ela mostra a data de hoje em cinza num campo de data vazio (ver marcarVazio)
if(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.fio) document.documentElement.classList.add('webkitgtk');
function hash(s){ let h=0; for(const c of String(s)) h=(h*31 + c.charCodeAt(0))|0; return (h>>>0).toString(36); }
// Voltar e Avançar, como num navegador: cada ida a outro lugar (outra tela, outra conversa, outra
// thread) guarda de onde você veio; voltar guarda onde você estava para poder avançar de novo
function aqui(){
  const lugar={sel:UI.sel||null, thread:UI.thread?.ts||null, rolagem:$('#main .home')?.scrollTop||0};
  if(naFila(UI.sel)) lugar.fila={itemAgora:UI.itemAgora, expandido:UI.expandido, buscaFila:UI.buscaFila};
  if(UI.sel==='ajustes') lugar.secao=UI.ajSecao;
  return lugar;
}
function mesmoLugar(a, b){ return !!a && !!b && a.sel===b.sel && a.thread===b.thread && (a.secao||'')===(b.secao||''); }
function marcarVolta(sel, thread, secao){
  const de=aqui();
  if(UI.voltando || mesmoLugar(de, {sel:sel||null, thread:thread||null, secao:secao||(sel==='ajustes'?de.secao:'')})) return;
  UI.frente=[];                      // caminho novo: o "avançar" de antes não vale mais
  if(mesmoLugar(UI.hist[UI.hist.length-1], de)) return;
  UI.hist.push(de); if(UI.hist.length>40) UI.hist.shift();
}
function irPara(v){
  UI.voltando=true;
  try{
    if(v.sel && v.sel.startsWith('c:')){
      abrirChat(v.sel.slice(2), {thread:v.thread||undefined, foco:false});
    } else {
      selecionar(v.sel,v.fila);
      if(v.secao && v.secao!==UI.ajSecao) abrirSecaoAjustes(v.secao);
      const home=$('#main .home');
      if(home) home.scrollTop=v.rolagem||0;
    }
  } finally { UI.voltando=false; }
  renderTop();
}
function lugarNome(v){
  const s=v&&v.sel;
  if(!s) return T`Meu dia`;
  if(s.startsWith('c:')) return (v.thread?T`a thread em `:'')+label(nomeConversa(s.slice(2)));
  if(s.startsWith('rotina:')) return D.rotinas?.[s.slice(7)]?.nome || T`Rotinas`;
  if(s.startsWith('p:')) return (pessoaPorId(s.slice(2))||{}).nome || T`a pessoa`;
  if(s.startsWith('lista:')){ const n={agora:T`Pendências`, precisa:T`Responder`, prometeu:T`Prometi`, outros:T`Aguardando`, tarefas:T`Tarefas`, adiados:T`Adiados`,rotinas:T`Rotinas`,rascunhos:T`Rascunhos e agendadas`}[s.slice(6)]; return n||T`a lista`; }
  return {pessoas:T`Pessoas`, dia:T`Fechar o dia`, estilo:T`Seu jeito`, ajustes:T`Ajustes`, busca:T`a busca`}[s] || T`a tela anterior`;
}
function voltar(){
  const v=UI.hist.pop(); if(!v) return;
  UI.frente.push(aqui()); irPara(v);
}
function avancar(){
  const v=UI.frente.pop(); if(!v) return;
  UI.hist.push(aqui()); irPara(v);
}
function guardar(){ if(UI.sel) localStorage.setItem('fio.sel', UI.sel); else localStorage.removeItem('fio.sel'); }
function cfg(){ return (D && D.config) || {}; }
// O jeito de ver as listas fica nos dados do Fio (config.vista), e não no localStorage: dentro do Slack ele some quando o
// Slack fecha. Assim a janela e a tela do Slack abrem como você deixou, e o que muda numa vale na outra.
const QUADROS={projeto:'projeto',conversa:true,urgencia:false};
let vistaLida=null;
function lerVista(){
  const v=cfg().vista||{}, marca=JSON.stringify(v), primeira=vistaLida===null;
  if(marca===vistaLida) return;
  vistaLida=marca;
  UI.quadros=QUADROS[v.quadros]??'projeto';
  UI.filtroFila=naFila('lista:'+v.fila)?v.fila:'agora';
  UI.ordemPessoa=v.pessoa==='urgencia'?'urgencia':'projeto';
  UI.filtroPessoas=v.pessoas||'todas';
  if(primeira && v.fila && naFila(UI.sel)) UI.sel='lista:'+UI.filtroFila;
}
function guardarVista(mudou){
  const vista={...cfg().vista,...mudou};
  D.config={...cfg(),vista}; vistaLida=JSON.stringify(vista);
  send({action:'config',mudancas:{vista}});
}
function meId(){ return D && D.me && D.me.userId; }

// Um campo recriado durante a sincronização mantém inclusive a seleção de trás para frente.
function guardarSelecao(campo){
  if(!campo || campo!==document.activeElement) return;
  const {value,selectionStart,selectionEnd,selectionDirection}=campo;
  return novo=>{
    if(!novo || novo.value!==value) return;
    novo.focus({preventScroll:true});
    novo.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
  };
}

// o mesmo para o que estiver com o foco em raiz (um botão, um campo com texto pela metade), achado pelo data-foco
function guardarFoco(raiz){
  const el=document.activeElement, id=raiz.contains(el) && el.dataset.foco;
  if(!id) return ()=>{};
  const campo=el.matches('input'), {value,selectionStart,selectionEnd}=el;
  return ()=>{
    const novo=$$('[data-foco]',raiz).find(x=>x.dataset.foco===id);
    novo?.focus({preventScroll:true});
    if(campo && novo?.value===value) novo.setSelectionRange(selectionStart,selectionEnd);
  };
}

// aviso rápido, com botões opcionais: toast('Salvo', [{t:'Abrir', fn}])
// O tempo cresce com o texto e para enquanto o mouse ou o foco estão no aviso.
// O que tinha "Desfazer" no aviso continua podendo voltar com Ctrl+Z depois que ele some, do mais novo para o mais antigo.
// vale: se ainda há o que desfazer (a tarefa pode já ter sido reaberta por outro caminho).
const VOLTAS=[];
function guardarVolta(nome, fn, vale){
  const v={nome,fn,vale}; VOLTAS.push(v); if(VOLTAS.length>30) VOLTAS.shift();
  return ()=>{ const n=VOLTAS.indexOf(v); if(n>=0) VOLTAS.splice(n,1); fn(); };
}
function desfazerUltima(){
  let v=VOLTAS.pop();
  while(v && v.vale && !v.vale()) v=VOLTAS.pop();
  if(!v){ toast(T`Nada para desfazer`); return; }
  v.fn();
  toast(T`Desfeito: ${curto(v.nome,90)}`);
}
// O Claude (ou o Fio) trabalhando em algo que vai mudar esta tela: um cartão, para não passar despercebido
function trabalhando(titulo, detalhe){
  return `<div class="trabalhando" role="status"><span class="spin"></span><span class="tx"><b>${titulo}</b>${detalhe?`<small>${detalhe}</small>`:''}</span></div>`;
}
function toast(t, acoes, ms){
  const el=$('#toast');
  acoes=(acoes||[]).map(a=>a.t===T`Desfazer`?{...a,fn:guardarVolta(a.nome||t,a.fn,a.vale)}:a);
  el.innerHTML=`<span class="t">${esc(t)}</span>`+(acoes||[]).map((a,i)=>`<button class="btn sm ${i?'ghost':''}" data-ti="${i}">${esc(a.t)}</button>`).join('');
  el._acoes=acoes||[];
  lugarToast(el);
  el.classList.add('on');
  toast._ms=ms || Math.min(12000, Math.max(acoes&&acoes.length?8000:2500, 1500+55*String(t||'').length));
  // o aviso novo (o "Desfazer" clicado mostra outro) já nasce sob o mouse, sem mouseenter: espera ele sair
  if(el.matches(':hover')) clearTimeout(toast._t); else contarToast();
}
function contarToast(){ clearTimeout(toast._t); toast._t=setTimeout(()=>$('#toast').classList.remove('on'), toast._ms); }
{
  const el=$('#toast');
  el.addEventListener('mouseenter',()=>clearTimeout(toast._t));
  el.addEventListener('focusin',()=>clearTimeout(toast._t));
  el.addEventListener('mouseleave',()=>{ if(!el.contains(document.activeElement)) contarToast(); });
  el.addEventListener('focusout',e=>{ if(!el.contains(e.relatedTarget) && !el.matches(':hover')) contarToast(); });
}

// com uma conversa aberta, o aviso fica logo acima da caixa de escrever, no meio da conversa (não cobre o Enviar)
function lugarToast(el){
  const M=$('#main'), cx=typeof chatAberto==='function' && chatAberto() && $('#comp-main');
  if(cx && M){
    // medidas da tela (já com o zoom do "Tamanho do texto"); o aviso também está dentro do zoom
    const z=parseFloat(document.body.style.zoom)||1, r=cx.getBoundingClientRect(), m=M.getBoundingClientRect();
    el.style.bottom=Math.max(0, innerHeight-r.top)/z + 4 + 'px';
    el.style.left=(m.left+m.width/2)/z + 'px';
  } else { el.style.bottom=''; el.style.left=''; }
}

const ICON = {
  sino:'<svg class="ic" viewBox="0 0 24 24"><path d="M6 10a6 6 0 0 1 12 0c0 4 2 6 2 7H4c0-1 2-3 2-7M10 20a2.6 2.6 0 0 0 4 0M12 4V2"/></svg>',
  listaAberta:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 10h8M8 14h5"/></svg>',
  hash:'<svg class="ic" viewBox="0 0 24 24"><path d="M5 9h14M5 15h14M10 4L8 20M16 4l-2 16"/></svg>',
  voltar:'<svg class="ic" viewBox="0 0 24 24"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  avancar:'<svg class="ic" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  lock:'<svg class="ic" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  users:'<svg class="ic" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21 20c0-2.6-1.6-4.8-4-5.6"/></svg>',
  user:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
  thread:'<svg class="ic" viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  ext:'<svg class="ic" viewBox="0 0 24 24"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  copy:'<svg class="ic" viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h10"/></svg>',
  send:'<svg class="ic" viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-3-7-7-1z"/></svg>',
  check:'<svg class="ic" viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
  spark:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>',
  cal:'<svg class="ic" viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  stop:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  pen:'<svg class="ic" viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  moon:'<svg class="ic" viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  repetir:'<svg class="ic" viewBox="0 0 24 24"><path d="M17 3l3.5 3.5L17 10"/><path d="M3.5 11.5v-1a4 4 0 0 1 4-4h13"/><path d="M7 21l-3.5-3.5L7 14"/><path d="M20.5 12.5v1a4 4 0 0 1-4 4h-13"/></svg>',
  pausa:'<svg class="ic" viewBox="0 0 24 24"><path d="M9 7v10M15 7v10" stroke-width="2.4"/></svg>',
  clock:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
  home:'<svg class="ic" viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/></svg>',
  flag:'<svg class="ic" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  diamond:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 3l9 9-9 9-9-9z"/></svg>',
  hourglass:'<svg class="ic" viewBox="0 0 24 24"><path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/></svg>',
  tasks:'<svg class="ic" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/></svg>',
  gear:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  help:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/></svg>',
  refresh:'<svg class="ic" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  plus:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  pasta:'<svg class="ic" viewBox="0 0 24 24"><path d="M3.5 18V6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2.5h8a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/></svg>',
  search:'<svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  chev:'<svg class="ic chev" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  star:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  starOn:'<svg class="ic" viewBox="0 0 24 24" style="fill:currentColor"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  clip:'<svg class="ic" viewBox="0 0 24 24"><path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.2a1.7 1.7 0 0 1-2.4-2.4L15 7.1"/></svg>',
  smile:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.01M15 9.5v.01"/></svg>',
  smilePlus:'<svg class="ic" viewBox="0 0 24 24"><path d="M20.5 12A8.5 8.5 0 1 1 12 3.5"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.01M15 9.5v.01M18 3v5M15.5 5.5h5"/></svg>',
  at:'<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/></svg>',
  list:'<svg class="ic" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4.5 6v.01M4.5 12v.01M4.5 18v.01"/></svg>',
  quote:'<svg class="ic" viewBox="0 0 24 24"><path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6"/></svg>',
  code:'<svg class="ic" viewBox="0 0 24 24"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5"/></svg>',
  link:'<svg class="ic" viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  dots:'<svg class="ic" viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/></svg>',
  down:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 4v12M6 11l6 6 6-6M5 20h14"/></svg>',
  trash:'<svg class="ic" viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  panel:'<svg class="ic" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>',
  x:'<svg class="ic" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  slack:'<svg class="ic" viewBox="0 0 24 24"><path d="M9 3.5a1.5 1.5 0 0 0 0 3h1.5V5A1.5 1.5 0 0 0 9 3.5zM9 8H4.5a1.5 1.5 0 0 0 0 3H9a1.5 1.5 0 0 0 0-3zM20.5 9a1.5 1.5 0 0 0-3 0v1.5H19A1.5 1.5 0 0 0 20.5 9zM16 9V4.5a1.5 1.5 0 0 0-3 0V9a1.5 1.5 0 0 0 3 0zM15 20.5a1.5 1.5 0 0 0 0-3h-1.5V19a1.5 1.5 0 0 0 1.5 1.5zM15 16h4.5a1.5 1.5 0 0 0 0-3H15a1.5 1.5 0 0 0 0 3zM3.5 15a1.5 1.5 0 0 0 3 0v-1.5H5A1.5 1.5 0 0 0 3.5 15zM8 15v4.5a1.5 1.5 0 0 0 3 0V15a1.5 1.5 0 0 0-3 0z"/></svg>',
  img:'<svg class="ic" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  pronta:'<svg class="ic" viewBox="0 0 24 24"><path d="M5 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-5 4v-4H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M8.5 8.5h7M8.5 11.5h4.5"/></svg>',
  upload:'<svg class="ic" viewBox="0 0 24 24"><path d="M12 16V4M6 9l6-6 6 6M5 20h14"/></svg>',
};

// ======================================================================
// tempo
// ======================================================================
const cap = s => s ? s[0].toUpperCase()+s.slice(1) : s;
function agora(){ return Date.now()/1000; }
function rel(ts){
  if(!ts) return '';
  const d = agora() - Number(ts);
  if(d < 50) return T`agora`;
  if(d < 3600) return T`${Math.round(d/60)} min`;   // haQuanto() conta com "min" e "h" no fim
  const dt=new Date(ts*1000), ont=new Date(); ont.setDate(ont.getDate()-1);
  if(dt.toDateString()===new Date().toDateString()) return Math.round(d/3600)+'h';
  if(dt.toDateString()===ont.toDateString()) return T`ontem`;
  if(d < 6*86400) return DIAS[dt.getDay()];
  return diaMes(dt);
}
function hhmm(ts){ return new Date(ts*1000).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}); }
function diaRotulo(ts){
  const dt=new Date(ts*1000), hoje=new Date(), ont=new Date(); ont.setDate(hoje.getDate()-1);
  if(dt.toDateString()===hoje.toDateString()) return T`Hoje`;
  if(dt.toDateString()===ont.toDateString()) return T`Ontem`;
  return cap(DIAS[dt.getDay()])+', '+diaPorExtenso(dt);
}
function dataLonga(){ const d=new Date(); return cap(DIAS[d.getDay()])+', '+diaPorExtenso(d); }
function prazoInfo(p){
  if(!p || typeof p!=='string') return {txt:'', curto:'', cls:'', ord:9e15, grupo:T`Sem prazo`};
  const temHora = p.includes('T');
  const d = new Date(temHora ? p : p+'T23:59:59.999');
  if(isNaN(d)) return {txt:p, curto:p, cls:'', ord:9e15, grupo:T`Sem prazo`};
  const hoje=new Date(); const h0=new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate());
  const dd=new Date(d.getFullYear(),d.getMonth(),d.getDate());
  const dias=Math.round((dd-h0)/86400000);
  const hora = temHora ? ' '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}) : '';
  // curto: sem o "atrasada" ou o "hoje", para onde o grupo ou a cor já dizem
  let txt, curto, cls='', grupo;
  if(d < hoje){ curto=(dias===0?T`hoje`:diaMes(dd))+hora; txt=T`atrasada · ${curto}`; cls='late'; grupo=T`Atrasadas`; }
  else if(dias===0){ txt=T`hoje`+hora; curto=hora.trim(); cls='today'; grupo=T`Hoje`; }
  else if(dias===1){ txt=T`amanhã`+hora; grupo=T`Amanhã`; }
  else if(dias<7){ txt=DIAS[d.getDay()]+hora; grupo=T`Esta semana`; }
  else { txt=diaMes(dd)+hora; grupo=T`Depois`; }
  return {txt, curto:curto??txt, cls, ord:d.getTime(), grupo};
}
function tamanho(b){ if(!b) return ''; if(b<1024) return b+' B'; if(b<1048576) return T`${Math.round(b/1024)} KB`; return T`${(b/1048576).toFixed(b<10485760?1:0).replace('.',IDIOMA==='en'?'.':',')} MB`; }

// ======================================================================
// emojis (os mais usados no Slack; os do espaço vêm de ESC.emojis)
// ======================================================================
const EMOJI = {'+1':'👍','thumbsup':'👍','-1':'👎','thumbsdown':'👎','white_check_mark':'✅','heavy_check_mark':'✔️','eyes':'👀','pray':'🙏','joy':'😂','heart':'❤️','tada':'🎉','fire':'🔥','100':'💯','rocket':'🚀',
'smile':'😄','smiley':'😃','grinning':'😀','slightly_smiling_face':'🙂','sweat_smile':'😅','rolling_on_the_floor_laughing':'🤣','laughing':'😆','wink':'😉','blush':'😊','innocent':'😇','upside_down_face':'🙃','relieved':'😌','heart_eyes':'😍','star-struck':'🤩','kissing_heart':'😘','yum':'😋','stuck_out_tongue':'😛','stuck_out_tongue_winking_eye':'😜','sunglasses':'😎','nerd_face':'🤓','face_with_monocle':'🧐','thinking_face':'🤔','hugging_face':'🤗','shushing_face':'🤫','zipper_mouth_face':'🤐','neutral_face':'😐','expressionless':'😑','no_mouth':'😶','smirk':'😏','face_with_rolling_eyes':'🙄','grimacing':'😬','pensive':'😔','sleepy':'😪','sleeping':'😴','mask':'😷','face_with_thermometer':'🤒','nauseated_face':'🤢','exploding_head':'🤯','partying_face':'🥳','pleading_face':'🥺','smiling_face_with_tear':'🥲','face_holding_back_tears':'🥹','saluting_face':'🫡','melting_face':'🫠','confused':'😕','worried':'😟','slightly_frowning_face':'🙁','open_mouth':'😮','astonished':'😲','flushed':'😳','scream':'😱','cold_sweat':'😰','cry':'😢','sob':'😭','disappointed':'😞','sweat':'😓','weary':'😩','tired_face':'😫','yawning_face':'🥱','triumph':'😤','rage':'😡','angry':'😠','skull':'💀','clown_face':'🤡','ghost':'👻','robot_face':'🤖','poop':'💩','hankey':'💩','see_no_evil':'🙈','hear_no_evil':'🙉','speak_no_evil':'🙊',
'wave':'👋','raised_hands':'🙌','clap':'👏','ok_hand':'👌','muscle':'💪','point_up':'☝️','point_right':'👉','point_left':'👈','point_down':'👇','v':'✌️','crossed_fingers':'🤞','handshake':'🤝','writing_hand':'✍️','metal':'🤘','call_me_hand':'🤙','raised_hand':'✋','hand':'✋','fist':'✊','punch':'👊','facepunch':'👊','open_hands':'👐','palms_up_together':'🤲','pinched_fingers':'🤌','facepalm':'🤦','face_palm':'🤦','shrug':'🤷','man-shrugging':'🤷‍♂️','woman-shrugging':'🤷‍♀️','raising_hand':'🙋','bow':'🙇','brain':'🧠','eye':'👁️','dancer':'💃','man_dancing':'🕺','runner':'🏃',
'white_heart':'🤍','black_heart':'🖤','green_heart':'💚','blue_heart':'💙','purple_heart':'💜','yellow_heart':'💛','orange_heart':'🧡','broken_heart':'💔','sparkling_heart':'💖','two_hearts':'💕',
'warning':'⚠️','x':'❌','question':'❓','exclamation':'❗','bangbang':'‼️','heavy_plus_sign':'➕','heavy_minus_sign':'➖','no_entry':'⛔','no_entry_sign':'🚫','red_circle':'🔴','large_green_circle':'🟢','large_yellow_circle':'🟡','large_blue_circle':'🔵','white_circle':'⚪','black_circle':'⚫','ballot_box_with_check':'☑️','negative_squared_cross_mark':'❎','arrow_right':'➡️','arrow_left':'⬅️','arrow_up':'⬆️','arrow_down':'⬇️','repeat':'🔁','arrows_counterclockwise':'🔄','new':'🆕','ok':'🆗','sos':'🆘','up':'🆙','cool':'🆒','soon':'🔜','top':'🔝','information_source':'ℹ️','zap':'⚡','sparkles':'✨','boom':'💥','dart':'🎯','trophy':'🏆','medal':'🏅','first_place_medal':'🥇','gift':'🎁','balloon':'🎈','confetti_ball':'🎊','crown':'👑','gem':'💎','star':'⭐','star2':'🌟','dizzy':'💫','rainbow':'🌈','sunny':'☀️','cloud':'☁️','snowflake':'❄️','umbrella':'☂️',
'bulb':'💡','memo':'📝','pencil2':'✏️','pushpin':'📌','round_pushpin':'📍','paperclip':'📎','calendar':'📆','date':'📅','spiral_calendar_pad':'🗓️','hourglass':'⌛','hourglass_flowing_sand':'⏳','alarm_clock':'⏰','stopwatch':'⏱️','clock3':'🕒','bell':'🔔','mega':'📣','loudspeaker':'📢','speech_balloon':'💬','thought_balloon':'💭','email':'📧','envelope':'✉️','inbox_tray':'📥','outbox_tray':'📤','package':'📦','clipboard':'📋','file_folder':'📁','open_file_folder':'📂','page_facing_up':'📄','bookmark_tabs':'📑','books':'📚','book':'📖','link':'🔗','lock':'🔒','unlock':'🔓','key':'🔑','mag':'🔍','gear':'⚙️','wrench':'🔧','hammer':'🔨','hammer_and_wrench':'🛠️','bug':'🐛','construction':'🚧','rotating_light':'🚨','computer':'💻','desktop_computer':'🖥️','keyboard':'⌨️','iphone':'📱','telephone_receiver':'📞','camera':'📷','movie_camera':'🎥','headphones':'🎧','microphone':'🎤','video_game':'🎮','chart_with_upwards_trend':'📈','chart_with_downwards_trend':'📉','bar_chart':'📊','moneybag':'💰','money_with_wings':'💸','dollar':'💵','credit_card':'💳','shopping_trolley':'🛒','scales':'⚖️','test_tube':'🧪','shield':'🛡️','toolbox':'🧰','broom':'🧹','floppy_disk':'💾','satellite':'📡','globe_with_meridians':'🌐','earth_americas':'🌎','world_map':'🗺️','house':'🏠','office':'🏢','airplane':'✈️','car':'🚗','checkered_flag':'🏁','triangular_flag_on_post':'🚩',
'coffee':'☕','tea':'🍵','beer':'🍺','beers':'🍻','champagne':'🍾','clinking_glasses':'🥂','wine_glass':'🍷','pizza':'🍕','hamburger':'🍔','fries':'🍟','taco':'🌮','popcorn':'🍿','doughnut':'🍩','cookie':'🍪','cake':'🍰','birthday':'🎂','apple':'🍎','banana':'🍌','avocado':'🥑','cat':'🐱','dog':'🐶','unicorn_face':'🦄','monkey':'🐒','turtle':'🐢','snail':'🐌','rabbit':'🐰','fox_face':'🦊','penguin':'🐧','owl':'🦉','bee':'🐝','butterfly':'🦋','seedling':'🌱','herb':'🌿','four_leaf_clover':'🍀','sunflower':'🌻','rose':'🌹','cactus':'🌵','palm_tree':'🌴','christmas_tree':'🎄','jack_o_lantern':'🎃','santa':'🎅','flag-br':'🇧🇷','flag-us':'🇺🇸','flag-jp':'🇯🇵','moyai':'🗿','hole':'🕳️','bomb':'💣','zzz':'💤','dash':'💨','sweat_drops':'💦','muscle_arm':'💪',
'grin':'😁','satisfied':'😆','relaxed':'☺️','kissing':'😗','kissing_smiling_eyes':'😙','kissing_closed_eyes':'😚','stuck_out_tongue_closed_eyes':'😝','smiling_face_with_3_hearts':'🥰','zany_face':'🤪','money_mouth_face':'🤑','face_with_hand_over_mouth':'🤭','face_with_open_eyes_and_hand_over_mouth':'🫢','face_with_peeking_eye':'🫣','face_with_raised_eyebrow':'🤨','lying_face':'🤥','drooling_face':'🤤','sneezing_face':'🤧','face_vomiting':'🤮','hot_face':'🥵','cold_face':'🥶','woozy_face':'🥴','dizzy_face':'😵','face_with_spiral_eyes':'😵‍💫','face_exhaling':'😮‍💨','face_in_clouds':'😶‍🌫️','dotted_line_face':'🫥','shaking_face':'🫨','face_with_head_bandage':'🤕','cowboy_hat_face':'🤠','face_with_cowboy_hat':'🤠','disguised_face':'🥸','unamused':'😒','white_frowning_face':'☹️','hushed':'😯','frowning':'😦','anguished':'😧','fearful':'😨','disappointed_relieved':'😥','persevere':'😣','confounded':'😖','face_with_symbols_on_mouth':'🤬','smiling_imp':'😈','imp':'👿','alien':'👽','space_invader':'👾','heart_eyes_cat':'😻','joy_cat':'😹','scream_cat':'🙀',
'heart_hands':'🫶','point_up_2':'👆','raised_back_of_hand':'🤚','raised_hand_with_fingers_splayed':'🖐️','spock-hand':'🖖','i_love_you_hand_sign':'🤟','the_horns':'🤘','left-facing_fist':'🤛','right-facing_fist':'🤜','pinching_hand':'🤏','index_pointing_at_the_viewer':'🫵','nail_care':'💅','selfie':'🤳','ear':'👂','lips':'👄','tongue':'👅','footprints':'👣','speaking_head_in_silhouette':'🗣️','bust_in_silhouette':'👤','busts_in_silhouette':'👥','baby':'👶','technologist':'🧑‍💻','male-technologist':'👨‍💻','female-technologist':'👩‍💻','ninja':'🥷','superhero':'🦸','man-facepalming':'🤦‍♂️','woman-facepalming':'🤦‍♀️','man-raising-hand':'🙋‍♂️','woman-raising-hand':'🙋‍♀️','man-bowing':'🙇‍♂️','woman-bowing':'🙇‍♀️','ok_woman':'🙆','no_good':'🙅','information_desk_person':'💁','walking':'🚶','running':'🏃',
'brown_heart':'🤎','pink_heart':'🩷','light_blue_heart':'🩵','grey_heart':'🩶','heartbeat':'💓','heartpulse':'💗','cupid':'💘','gift_heart':'💝','revolving_hearts':'💞','heart_decoration':'💟','heavy_heart_exclamation_mark_ornament':'❣️','heart_on_fire':'❤️‍🔥','mending_heart':'❤️‍🩹','kiss':'💋','love_letter':'💌','anger':'💢','collision':'💥','left_speech_bubble':'🗨️','right_anger_bubble':'🗯️',
'heavy_exclamation_mark':'❗','grey_exclamation':'❕','grey_question':'❔','interrobang':'⁉️','heavy_multiplication_x':'✖️','heavy_division_sign':'➗','heavy_dollar_sign':'💲','copyright':'©️','registered':'®️','recycle':'♻️','beginner':'🔰','infinity':'♾️','radio_button':'🔘','black_small_square':'▪️','white_small_square':'▫️','black_large_square':'⬛','white_large_square':'⬜','small_orange_diamond':'🔸','small_blue_diamond':'🔹','large_orange_diamond':'🔶','large_blue_diamond':'🔷','large_orange_circle':'🟠','large_purple_circle':'🟣','large_brown_circle':'🟤','large_red_square':'🟥','large_orange_square':'🟧','large_yellow_square':'🟨','large_green_square':'🟩','large_blue_square':'🟦','large_purple_square':'🟪','sparkle':'❇️','eight_spoked_asterisk':'✳️','stars':'🌠',
'zero':'0️⃣','one':'1️⃣','two':'2️⃣','three':'3️⃣','four':'4️⃣','five':'5️⃣','six':'6️⃣','seven':'7️⃣','eight':'8️⃣','nine':'9️⃣','keycap_ten':'🔟','keycap_star':'*️⃣',
'arrow_forward':'▶️','arrow_backward':'◀️','arrow_up_small':'🔼','arrow_down_small':'🔽','arrow_upper_right':'↗️','arrow_lower_right':'↘️','arrow_lower_left':'↙️','arrow_upper_left':'↖️','arrow_up_down':'↕️','left_right_arrow':'↔️','arrow_right_hook':'↪️','leftwards_arrow_with_hook':'↩️','arrow_heading_up':'⤴️','arrow_heading_down':'⤵️','arrows_clockwise':'🔃','twisted_rightwards_arrows':'🔀','fast_forward':'⏩','rewind':'⏪','double_vertical_bar':'⏸️',
'loud_sound':'🔊','mute':'🔇','no_bell':'🔕','musical_note':'🎵','notes':'🎶','watch':'⌚','clock1':'🕐','clock2':'🕑','clock4':'🕓','clock5':'🕔','clock6':'🕕','clock9':'🕘','clock10':'🕙','clock11':'🕚','clock12':'🕛',
'pencil':'📝','lower_left_ballpoint_pen':'🖊️','scissors':'✂️','straight_ruler':'📏','triangular_ruler':'📐','card_index':'📇','notebook':'📓','ledger':'📒','spiral_note_pad':'🗒️','newspaper':'📰','label':'🏷️','bookmark':'🔖','card_file_box':'🗃️','file_cabinet':'🗄️','wastebasket':'🗑️','incoming_envelope':'📨','envelope_with_arrow':'📩','mailbox':'📫','phone':'☎️','telephone':'☎️','battery':'🔋','electric_plug':'🔌','printer':'🖨️','clapper':'🎬','art':'🎨','microscope':'🔬','telescope':'🔭','magnet':'🧲','nut_and_bolt':'🔩','chains':'⛓️','pill':'💊','thermometer':'🌡️','mag_right':'🔎','flashlight':'🔦','candle':'🕯️','closed_lock_with_key':'🔐','briefcase':'💼','eyeglasses':'👓','dark_sunglasses':'🕶️','mortar_board':'🎓','ring':'💍','door':'🚪','euro':'💶','chart':'💹','ribbon':'🎀','ticket':'🎫','fireworks':'🎆','second_place_medal':'🥈','third_place_medal':'🥉','soccer':'⚽','game_die':'🎲','jigsaw':'🧩','bus':'🚌','ship':'🚢','octagonal_sign':'🛑','anchor':'⚓','earth_africa':'🌍','earth_asia':'🌏',
'sun_with_face':'🌞','crescent_moon':'🌙','partly_sunny':'⛅','rain_cloud':'🌧️','thunder_cloud_and_rain':'⛈️','tornado':'🌪️','ocean':'🌊','droplet':'💧','snowman':'⛄','sunrise':'🌅','tulip':'🌷','cherry_blossom':'🌸','bouquet':'💐','fallen_leaf':'🍂','leaves':'🍃','evergreen_tree':'🌲','deciduous_tree':'🌳','potted_plant':'🪴','mushroom':'🍄',
'frog':'🐸','pig':'🐷','cow':'🐮','chicken':'🐔','hatching_chick':'🐣','bird':'🐦','duck':'🦆','horse':'🐴','tiger':'🐯','lion_face':'🦁','bear':'🐻','panda_face':'🐼','koala':'🐨','mouse':'🐭','wolf':'🐺','snake':'🐍','dragon':'🐉','whale':'🐳','dolphin':'🐬','fish':'🐟','octopus':'🐙','shark':'🦈','crab':'🦀','sloth':'🦥','llama':'🦙','parrot':'🦜','feet':'🐾',
'hotdog':'🌭','sushi':'🍣','ramen':'🍜','spaghetti':'🍝','bread':'🍞','croissant':'🥐','cheese_wedge':'🧀','egg':'🥚','fried_egg':'🍳','icecream':'🍦','ice_cream':'🍨','chocolate_bar':'🍫','candy':'🍬','lollipop':'🍭','watermelon':'🍉','strawberry':'🍓','grapes':'🍇','lemon':'🍋','cherries':'🍒','pineapple':'🍍','tomato':'🍅','hot_pepper':'🌶️','mate_drink':'🧉','cup_with_straw':'🥤','tropical_drink':'🍹','cocktail':'🍸','bubble_tea':'🧋',
'flag-pt':'🇵🇹','flag-es':'🇪🇸','flag-ar':'🇦🇷','flag-gb':'🇬🇧','flag-de':'🇩🇪','flag-fr':'🇫🇷','flag-it':'🇮🇹','flag-mx':'🇲🇽','flag-ca':'🇨🇦','flag-in':'🇮🇳','rainbow-flag':'🏳️‍🌈','waving_white_flag':'🏳️'};
const EMOJI_FREQ=['+1','white_check_mark','eyes','pray','joy','heart','tada','fire','100','rocket','raised_hands','clap','ok_hand','muscle','sweat_smile','thinking_face','smile','slightly_smiling_face','wink','sunglasses','heart_eyes','sob','scream','see_no_evil','face_palm','shrug','wave','handshake','crossed_fingers','point_up','warning','x','heavy_check_mark','bulb','memo','pushpin','calendar','hourglass_flowing_sand','coffee','beers'];
function emojiNome(n){ return String(n||'').replace(/::skin-tone-\d$/,''); }
function emojiHTML(nome, cls='emo'){
  const n=emojiNome(nome);
  if(EMOJI[n]) return `<span class="${cls}" title=":${esc(n)}:">${EMOJI[n]}</span>`;
  let v=ESC.emojis[n];
  if(typeof v==='string' && v.startsWith('alias:')){ const a=v.slice(6); if(EMOJI[a]) return `<span class="${cls}" title=":${esc(n)}:">${EMOJI[a]}</span>`; v=ESC.emojis[a]; }
  if(typeof v==='string' && /^https?:/.test(v)) return `<img class="${cls}" src="${esc(v)}" alt=":${esc(n)}:" title=":${esc(n)}:">`;
  if(Object.hasOwn(EMOJI_MAIS,n)) return `<span class="${cls}" title=":${esc(n)}:">${EMOJI_MAIS[n]}</span>`;
  return null;
}

// ======================================================================
// texto do Slack (mrkdwn) -> HTML
// ======================================================================
function decodeEnt(s){ return String(s||'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'); }
function encurta(u){ u=decodeEnt(u).replace(/^https?:\/\//,''); return u.length>60?u.slice(0,57)+'…':u; }
// emLinha: textos de uma linha só (o tema no topo, um item da resposta), sem montar listas nem parágrafos
function fmtSlack(t, emLinha){
  const tok=[]; const put=h=>{ tok.push(h); return '\u0001'+(tok.length-1)+'\u0002'; };
  let s=String(t||'');
  s=s.replace(/```([\s\S]*?)```/g,(_,c)=>put('<pre>'+esc(decodeEnt(c.replace(/^\n/,'')))+'</pre>'));
  s=s.replace(/`([^`\n]+)`/g,(_,c)=>put('<code>'+esc(decodeEnt(c))+'</code>'));
  const me=meId();
  s=s.replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g,(_,id,n)=>put(`<span class="men${id===me?' me':''}">@${esc(n||T`alguém`)}</span>`));
  s=s.replace(/<#([CG][A-Z0-9]+)(?:\|([^>]*))?>/g,(_,id,n)=>put(`<a class="men" tabindex="0" role="link" data-canal="${esc(id)}">#${esc(n||T`canal`)}</a>`));
  s=s.replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g,(_,n)=>put(`<span class="men me">@${n}</span>`));
  s=s.replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g,(_,n)=>put(`<span class="men">${esc(n||T`@grupo`)}</span>`));
  s=s.replace(/<!date\^[^|>]*\|([^>]*)>/g,(_,n)=>put(esc(n)));
  s=s.replace(/<((?:https?|mailto):[^|>]+)(?:\|([^>]+))?>/g,(_,u,l)=>{ const url=decodeEnt(u); return put(`<a tabindex="0" role="link" data-url="${esc(url)}" title="${esc(url)}">${esc(l?decodeEnt(l):encurta(u))}</a>`); });
  s=esc(decodeEnt(s));
  // duas passadas para um dentro do outro (*_x_*); depois do esc, só as marcas postas aqui têm "<" e ">";
  // a marca vai colada ao texto, como no Slack ("2 * 3 = 6 e 4 * 5" não vira negrito)
  for(let i=0;i<2;i++){
    s=s.replace(/(^|[\s(\u0002>])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=[\s).,!?:;\u0001<]|$)/g,'$1<b>$2</b>');
    s=s.replace(/(^|[\s(\u0002>])_([^_\s](?:[^_\n]*[^_\s])?)_(?=[\s).,!?:;\u0001<]|$)/g,'$1<i>$2</i>');
    s=s.replace(/(^|[\s(\u0002>])~([^~\s](?:[^~\n]*[^~\s])?)~(?=[\s).,!?:;\u0001<]|$)/g,'$1<s>$2</s>');
  }
  s=s.replace(/(^|[\s(])(https?:\/\/[^\s<\u0001]+[^\s<.,;:!?)\]\u0001])/g,(_,a,u)=>a+`<a tabindex="0" role="link" data-url="${u}" title="${u}">${u.length>60?u.slice(0,57)+'…':u}</a>`);
  // texto que já veio "plano" (pendências antigas): realça o seu nome
  const meu=(D&&D.me&&D.me.nomeCompleto)||'';
  if(meu) s=s.split('@'+esc(meu)).join('<span class="men me">@'+esc(meu)+'</span>');
  s=s.replace(/:([a-z0-9_+'\-]+(?:::skin-tone-\d)?):/g,(x,n)=>emojiHTML(n)||x);
  if(!emLinha) s=blocosDoTexto(s,tok);
  return s.replace(/\u0001(\d+)\u0002/g,(_,i)=>tok[+i]);
}
// Como o Slack mostra: citação e lista em blocos, e a linha em branco vira um respiro menor que uma linha de texto.
// Listas chegam no text com "• ", "◦ ", "▪︎ " ou "1. " e 4 espaços por nível; um "- " digitado continua texto.
const LINHA_LISTA=/^(?:([ \t]*)([•◦▪‣]\ufe0e?|\d{1,3}\.)|([ \t]+)([a-z]\.|[ivx]{2,4}\.))[ \t]+(.*)$/;
function blocosDoTexto(s,tok){
  let h='', texto=false, vazia=false;       // texto: a última coisa foi uma linha comum
  const bloco=x=>{ h+=(vazia&&h?'<span class="vao"></span>':'')+x; vazia=texto=false; };
  for(const l of s.split('\n')){
    if(!l.trim()){ vazia=true; continue; }
    const m=l.match(LINHA_LISTA), cit=l.match(/^&gt;\s?(.*)$/), pre=l.match(/^\s*\u0001(\d+)\u0002\s*$/);
    if(m) bloco(`<span class="lst" style="--n:${Math.min(8,Math.round((m[1]||m[3]||'').replace(/\t/g,'    ').length/4))}"><span class="mrc">${m[2]||m[4]}</span> ${m[5]}</span>`);
    else if(cit) bloco('<span class="cit">'+cit[1]+'</span>');
    else if(pre && tok[+pre[1]].startsWith('<pre>')) bloco(l.trim());
    else{ h+=vazia&&h?'<span class="vao"></span>'+l:(texto?'\n':'')+l; texto=true; vazia=false; }
  }
  return h;
}
// "- item" e "* item" (digitados, colados ou escritos pelo Claude) viram os marcadores do Slack; quem manda a lista de
// verdade é o agent.js (comListas). Marcador sem nada depois sai. Dentro de ``` nada muda.
const MARCAS=['•','◦','▪︎'];
function emListas(t){
  return String(t||'').split(/(```[\s\S]*?```)/).map((p,i)=>{
    if(i%2) return p;
    let niveis=[];
    return p.split('\n').filter(l=>!/^[ \t]*[•◦▪‣]\ufe0e?[ \t]*$/.test(l)).map(l=>{
      const m=l.match(/^([ \t]*)(?:([•◦▪‣*-]\ufe0e?)|\d{1,3}\.)[ \t]+(\S.*)$/);
      if(!m){ if(l.trim()) niveis=[]; return l; }
      const recuo=m[1].replace(/\t/g,'    ').length;
      while(niveis.length && recuo<niveis.at(-1)) niveis.pop();
      if(!niveis.length || recuo>niveis.at(-1)) niveis.push(recuo);
      const n=Math.min(8,niveis.length-1);
      return '    '.repeat(n)+(m[2]?MARCAS[n%3]:l.trim().match(/^\d+\./)[0])+' '+m[3];
    }).join('\n');
  }).join('');
}
function soEmoji(t){ return /^(\s*:[a-z0-9_+'\-]+(?:::skin-tone-\d)?:\s*){1,3}$/.test(t||''); }

// ======================================================================
// avatares e nomes de conversa
// ======================================================================
function iniciais(n){ n=String(n||'?').replace(/^[#@]/,'').replace(/^grupo:\s*/,'').trim(); const p=n.split(/[\s,]+/).filter(Boolean); return ((p[0]||'?')[0]+(p[1]?p[1][0]:'')).toUpperCase(); }
function avatar(url, nome, cls='', tipo, attrs=''){
  if(attrs) return avatar(url, nome, cls, tipo).replace('<div ', '<div '+attrs+' ');
  if(url) return `<div class="av ${cls}"><img src="${esc(url)}" data-falha-ini="${esc(iniciais(nome))}" alt="" draggable="false"></div>`;
  if(tipo==='canal') return `<div class="av ${cls}">${ICON.hash}</div>`;
  if(tipo==='privado') return `<div class="av ${cls}">${ICON.lock}</div>`;
  if(tipo==='grupo') return `<div class="av ${cls}">${ICON.users}</div>`;
  return `<div class="av ${cls}">${esc(iniciais(nome))}</div>`;
}
// Foto que não carrega: o avatar mostra as iniciais e a imagem de anexo some.
// Um só ouvinte aqui, sem onerror no HTML montado com o conteúdo do Slack.
document.addEventListener('error', e=>{
  const img=e.target;
  if(!(img instanceof HTMLImageElement)) return;
  if(img.hasAttribute('data-falha-tirar')) img.remove();
  else if(img.hasAttribute('data-falha-ini') && img.parentNode) img.parentNode.textContent=img.dataset.falhaIni;
}, true);
function tipoDe(nome){ nome=nome||''; if(nome.startsWith('@')) return 'dm'; if(nome.startsWith('#')) return 'canal'; return 'grupo'; }
function label(n){ n=n||'?'; return /^[#@]|^grupo/.test(n)?n:(/\s/.test(n)?n:'#'+n); }
function conversa(id){ return (D.recentes||[]).find(r=>r.id===id) || null; }
function nomeConversa(id){
  const r=conversa(id); if(r) return r.label;
  // mensagem direta aberta agora (ainda fora das recentes): o nome vem da própria conversa
  const so=(CH[id]||{}).sobre; if(so && so.pessoa && so.pessoa.nome) return '@'+so.pessoa.nome;
  if(DMNOME[id]) return DMNOME[id];
  const s=Object.values(D.seguidas||{}).find(c=>c.channel===id); if(s) return label(s.name);
  const p=((P().voce||[]).concat(P().outros||[])).find(x=>x.channel===id); if(p) return p.label||id;
  return id;
}

// ======================================================================
// derivados do estado (pendências, promessas, tarefas)
// ======================================================================
function feito(k){ return !!(D.feitos && D.feitos[k]); }
function seguidas(){ return Object.entries(D.seguidas||{}).map(([k,c])=>({...c,k})); }
function avatarConversa(c){
  const ms=c.mensagens||[];
  if((c.name||'').startsWith('@')){ const o=ms.find(m=>!m.eu); return {url:o&&o.avatar||null,tipo:'dm'}; }
  if(c.thread_ts){ const p=ms[0]; if(p&&p.avatar) return {url:p.avatar,tipo:'canal'}; }
  return {url:null,tipo:tipoDe(c.name)};
}
// pedido de resposta numa conversa acompanhada: a chave é a conversa (o texto do Claude muda a cada leitura);
// "Já resolvi" vale até chegar outra menção (em DM, outra mensagem da pessoa); a versão olha a conversa
// inteira, como o bridge._lembretes, para a sua resposta e as mensagens sem menção não reabrirem o pedido
function chavePend(c){ return 'pend:'+c.k; }
function okPend(c){
  const ms=c.mensagens||[], dm=String(c.channel||c.k).startsWith('D'), eu=(D.me&&D.me.nomeCompleto)||'\u0000';
  if(c.esperando) return 'ok:pend:'+c.k+':'+c.esperando.ultima_ts;
  const u=[...ms].reverse().find(m=>!m.eu && (dm || m.mencionaMe || (m.text||'').includes('@'+eu)));
  return 'ok:pend:'+c.k+':'+(u?.ts||'');
}
// esperando: chegou um pedido que o Claude ainda não leu (a ponte vê pelas mensagens); lido, vale o que ele disser
function pendente(c){ const a=c.analise; if(c.esperando) return !feito(okPend(c)); return !!(a && a.pendente_resposta && !feito(okPend(c))
  && !feito('pend:'+c.k+':'+hash(a.pergunta||a.resumo||''))); }   // a marcação de antes da chave estável
// chaves de "feito": com o número fixo da tarefa no caderno (t.id); sem ele, o antigo hash do texto
function chaveTar(k, t){ return t && t.id!=null ? 'tar:'+k+':t'+t.id : 'tar:'+k+':'+hash(t.texto); }
function chaveAg(k, a){ return a && a.id!=null ? 'ag:'+k+':t'+a.id : 'ag:'+k+':'+hash(a.quem+'|'+a.o_que); }
function tarefasDe(c){ const a=c.analise; if(!a||!a.tarefas) return []; return a.tarefas.map(t=>({...t, chave:c.k, conv:c.name, key:chaveTar(c.k,t)})); }
function todasTarefas(){ return [...tarefasPessoais(),...seguidas().flatMap(tarefasDe)]; }
const P = () => (D && D.pendencias) || {};
function adiado(key,n=0,ts){
  const a=D.adiados?.[key];
  if(!a || a.ate<=agora()) return false;
  return ts && a.ts ? Number(ts)<=Number(a.ts) : n<=(a.n||0);
}
function pedidoAdiado(i){ return adiado(i.key,i.n||0,ultimaCobranca(i)); }
function okKey(x){ return 'ok:'+x.key+':'+(x.ultima_ts||x.ts||''); }
function espera(desde){
  const d=agora()-desde;
  if(d<60) return T`agora`;
  if(d<3600) return T`há ${Math.floor(d/60)} min`;
  // "há 2h05" (até 3 horas, com os minutos); depois "há 5h"
  if(d<86400){ let h=Math.floor(d/3600), m=Math.round((d%3600)/60); if(m===60){ h++; m=0; }
    return T`há ${h}h${h<3&&m?String(m).padStart(2,'0'):''}`; }
  const dias=Math.round(d/86400); return dias===1?T`há 1 dia`:T`há ${dias} dias`;
}
function calor(desde, n){ const h=(agora()-desde)/3600; if(h>=24||n>=3) return 'fervendo'; if(h>=2||n>=2) return 'quente'; return ''; }
function cobrou(i){
  if(i.x?.tipo==='mencao'){
    const n=i.x.marcacoes?.length||i.n;
    return n>1?T`${n} menções`:T`1 menção`;
  }
  if((i.n||1)<2) return '';
  return (i.pessoas||[]).length>1 ? T`${i.n} pedidos` : T`cobrou ${i.n}×`;
}
function esperaSeguida(c){
  if(c.esperando) return {...c.esperando, desde:Number(c.esperando.desde)};
  const ms=c.mensagens||[]; let ult=-1; ms.forEach((m,i)=>{ if(m.eu) ult=i; });
  const dep=ms.slice(ult+1).filter(m=>!m.eu);
  if(!dep.length){ const u=ms.slice(-1)[0]; return {desde:Number(u?u.ts:c.atualizado||agora()), n:1, de:u&&u.userName, avatar:u&&u.avatar, pessoas:[]}; }
  const eu=(D.me&&D.me.nomeCompleto)||'\u0000';
  const ped=dep.filter(m=>m.mencionaMe||(m.text||'').includes('@'+eu));
  const ultima=String(c.channel||c.k).startsWith('D')?dep.at(-1):ped.at(-1);
  let n=0, ant=null; for(const m of ped){ if(!ant||m.user!==ant.user||Number(m.ts)-Number(ant.ts)>1800) n++; ant=m; }
  n=Math.max(1,n);
  const l=dep[dep.length-1];
  return {desde:Number(dep[0].ts), ultima_ts:ultima?.ts, n, de:l.userName, avatar:l.avatar, pessoas:[...new Set((ped.length?ped:dep).map(m=>m.userName))]};
}
// cada item sabe abrir a conversa certa no chat: {channel, thread}
function alvoAw(x){ return {channel:x.channel, thread: x.tipo==='mencao' && x.thread_ts ? x.thread_ts : null}; }
function alvoSeg(c){ return {channel:c.channel||c.k.split(':')[0], thread:c.thread_ts||null}; }
// o pedido que o Claude ainda não leu abre na mensagem dele, também quando está numa thread do canal
function alvoPedido(c){ const e=c.esperando, a=alvoSeg(c); return e ? {channel:a.channel, thread:a.thread||e.thread_ts||null, msg:e.ultima_ts} : a; }
// a mensagem de onde saiu (ou que provou) uma tarefa: abre a conversa, a thread dela se tiver, e mostra a mensagem
function alvoOrigem(c, o){
  if(o?.channel) return {channel:o.channel, thread:o.thread_ts||null, msg:o.ts||null};
  const a=alvoSeg(c); if(!o) return a;
  return {channel:a.channel, thread:a.thread||o.thread_ts||null, msg:o.ts||null};
}
// atributos de um link para essa mensagem (o clique é o mesmo de qualquer data-abrir)
function attrAlvo(al){ return al&&al.channel ? `data-abrir="${esc(al.channel)}"${al.thread?` data-thread="${esc(al.thread)}"`:''}${al.msg?` data-msg="${esc(al.msg)}"`:''}` : ''; }
// "14:32", "ontem 14:32" ou "03/12"
function quandoCurto(ts){
  ts=Number(ts||0); if(!ts) return '';
  const dia=diaRotulo(ts);
  return dia===T`Hoje` ? hhmm(ts) : dia===T`Ontem` ? T`ontem ${hhmm(ts)}` : diaMes(new Date(ts*1000));
}
function primeiroNome(n){ return String(n||'').replace(/^@/,'').trim().split(/\s+/)[0] || ''; }
function ehEu(nome){ const me=(D&&D.me)||{}, n=semAcento(String(nome||'').replace(/^@/,'').trim()); return !!n && (n===semAcento(me.nomeCompleto) || n===semAcento(me.userName)); }
function nomeCurtoDe(nome, maiuscula){ return ehEu(nome) ? (maiuscula?T`Você`:T`você`) : primeiroNome(nome); }
// "Rui · 14:32" (ontem: "Rui · ontem 14:32")
function quemQuando(o){ return o ? [nomeCurtoDe(o.de, true), quandoCurto(o.ts)].filter(Boolean).join(' · ') : ''; }
// texto do Slack sem marcação, para citar numa linha. Só as sequências do Slack saem: o texto que a ponte
// já decodificou (pendências) pode ter "<" e ">" da própria pessoa ("count < 0 ou > 10")
function textoPlano(t){
  const cod=[]; const guardar=c=>{ cod.push(c); return '\u0001'+(cod.length-1)+'\u0002'; };
  const s=String(t||'').replace(/```([\s\S]*?)```/g,(_,c)=>' '+guardar(c)+' ').replace(/`([^`\n]+)`/g,(_,c)=>guardar(c))
    .replace(/<@[UW][A-Z0-9]+\|([^>]*)>/g,'@$1').replace(/<@[UW][A-Z0-9]+>/g,T`@alguém`)
    .replace(/<#[CG][A-Z0-9]+(?:\|([^>]*))?>/g,(_,n)=>'#'+(n||'canal'))
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g,'@$1').replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g,(_,n)=>n||T`@grupo`)
    .replace(/<![a-z]+(?:\^[^|>]*)?(?:\|([^>]*))?>/g,(_,n)=>n||'')
    .replace(/<([a-z][a-z0-9+.\-]*:[^\s|>]+)(?:\|([^>]+))?>/gi,(_,u,l)=>l||u.replace(/^mailto:/i,''))
    // *negrito*, _itálico_ e ~riscado~, também um dentro do outro (o snake_case fica); como no
    // Slack, só com a marca colada ao texto ("2 * 3 = 6 e 4 * 5" fica como está)
    .replace(/(^|[\s(_~])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?=[\s).,!?:;_~]|$)/g,'$1$2')
    .replace(/(^|[\s(*~])_([^_\s](?:[^_\n]*[^_\s])?)_(?=[\s).,!?:;*~]|$)/g,'$1$2')
    .replace(/(^|[\s(*_])~([^~\s](?:[^~\n]*[^~\s])?)~(?=[\s).,!?:;*_]|$)/g,'$1$2');
  return decodeEnt(emojiTexto(s).replace(/\u0001(\d+)\u0002/g,(_,i)=>cod[+i])).replace(/\s+/g,' ').trim();
}
// :nome: em texto plano: o caractere do emoji (também o apelido de um padrão); o emoji de imagem
// do espaço sai, porque numa linha de texto não tem imagem (se for só ele, fica o código);
// código desconhecido fica como está
function emojiTexto(t){
  t=String(t||'');
  const r=t.replace(/:([a-z0-9_+'\-]+(?:::skin-tone-\d)?):/g,(x,nome)=>{
    const n=emojiNome(nome), v=Object.hasOwn(ESC.emojis,n) && ESC.emojis[n], a=typeof v==='string' && v.startsWith('alias:') ? v.slice(6) : n;
    return Object.hasOwn(EMOJI,a) ? EMOJI[a] : v || Object.hasOwn(ESC.emojis,a) ? '' : Object.hasOwn(EMOJI_MAIS,a) ? EMOJI_MAIS[a] : x;
  });
  return r.trim() ? r : t;
}
// texto do Slack para copiar: sem marcação, com as quebras de linha e o endereço de cada link
function textoCopiar(t){
  const link=(u,l)=>{ const e=u.replace(/^mailto:/,''); return !l||l===e||l===u ? e : l+' ('+e+')'; };
  return decodeEnt(String(t||'').replace(/<@[UW][A-Z0-9]+\|([^>]*)>/g,'@$1').replace(/<@[UW][A-Z0-9]+>/g,T`@alguém`)
    .replace(/<#[CG][A-Z0-9]+\|([^>]*)>/g,'#$1').replace(/<#[CG][A-Z0-9]+>/g,T`#canal`)
    .replace(/<!(here|channel|everyone)(?:\|[^>]*)?>/g,'@$1').replace(/<!subteam\^[A-Z0-9]+(?:\|([^>]*))?>/g,(_,n)=>n||T`@grupo`)
    .replace(/<![a-z]+(?:\^[^|>]*)?(?:\|([^>]*))?>/g,(_,n)=>n||'').replace(/<([^|>]+)(?:\|([^>]*))?>/g,(_,u,l)=>link(u,l)));
}
// Códigos de erro do Slack (is_archived, not_in_channel…) em frase simples. O que já
// vem em português (do próprio Fio) só ganha a maiúscula e o ponto final.
const ERROS_SLACK={
  not_in_channel:T`Você não está nesta conversa.`, channel_not_found:T`O Slack não achou esta conversa.`,
  is_archived:T`A conversa foi arquivada.`, msg_too_long:T`A mensagem é longa demais.`, no_text:T`A mensagem está vazia.`,
  edit_window_closed:T`O prazo para editar esta mensagem acabou.`, cant_update_message:T`O Slack não deixa editar esta mensagem.`,
  cant_delete_message:T`O Slack não deixa apagar esta mensagem.`, message_not_found:T`A mensagem não existe mais.`,
  ratelimited:T`O Slack pediu uma pausa. Tente de novo daqui a pouco.`, restricted_action:T`O Slack não permite isso neste espaço.`,
  no_permission:T`Você não tem permissão para isso.`, already_reacted:T`Você já reagiu com este emoji.`,
  no_reaction:T`Esta reação já tinha saído.`, too_many_reactions:T`A mensagem chegou ao limite de reações.`,
  invalid_blocks:T`O Slack recusou a formatação. Revise as listas antes de tentar de novo.`,
  invalid_name:T`O Slack não conhece este emoji.`, time_in_past:T`O horário já passou.`, time_too_far:T`O horário está longe demais.`,
  invalid_time:T`O Slack não aceitou o horário.`, not_authed:T`O Slack desconectou. Abra o Slack e tente de novo.`,
  invalid_auth:T`O Slack desconectou. Abra o Slack e tente de novo.`, token_revoked:T`O Slack desconectou. Abra o Slack e tente de novo.`,
  file_too_large:T`O arquivo é grande demais para o Slack.`,
};
// Erros técnicos da ligação com o Slack (cdp.py), da rede e do disco: a frase simples no lugar do jargão
const ERROS_TECNICOS=[
  [/^(timeout em |timed out$)/,T`O Slack demorou para responder. Tente de novo.`],
  [/^(não conectado$|conexão fechada|handshake|ws_url)/,T`O Slack não está conectado ao Fio.`],
  [/^net::/,T`A conexão falhou. Confira a internet e tente de novo.`],
  [/^http 40[13]$/,T`O Slack não liberou este arquivo.`],
  [/^http /,T`O Slack não entregou o arquivo. Tente de novo.`],
  // a resposta da API que não veio em JSON (agent.js: "http_502"), como numa queda do Slack
  [/^http_429$/,T`O Slack pediu uma pausa. Tente de novo daqui a pouco.`],
  [/^http_\d+$/,T`O Slack não respondeu direito. Tente de novo daqui a pouco.`],
  [/^(JS: |[A-Z]\w*\.\w+: |\[Errno|['"])|line \d+ column \d+ \(char \d+\)$/,T`Algo deu errado. Tente de novo.`],
];
function erroSlack(cod){
  const c=String(cod||'').trim();
  if(!c) return T`Confira a conexão.`;
  if(/^[a-z_]+$/.test(c)) return (Object.hasOwn(ERROS_SLACK,c)&&ERROS_SLACK[c])||T`O Slack recusou o pedido.`;
  for(const [re,txt] of ERROS_TECNICOS) if(re.test(c)) return txt;
  // "o Slack recusou foto.png (file_too_large)": a frase do Fio, com o código traduzido quando conhecido
  const m=/^(.+?) \(([A-Za-z_]+)\)$/.exec(c);
  if(m) return (cap(m[1])+'. '+(Object.hasOwn(ERROS_SLACK,m[2])?ERROS_SLACK[m[2]]:'')).trim();
  return cap(c)+(/[.!?]$/.test(c)?'':'.');
}
function curto(t, n){ t=String(t||''); return t.length>n ? t.slice(0,n-1).trimEnd()+'…' : t; }
// "Rui: “subi o hotfix” · 14:32": a mensagem que mostrou que a tarefa foi feita
function provaTxt(p){ return p ? `${nomeCurtoDe(p.de,true)||T`Alguém`}: “${curto(textoPlano(p.texto),70)}”`+(p.ts?' · '+quandoCurto(p.ts):'') : ''; }
// quem pode ser arrastado para Pessoas (só com o modo líder ligado, e na janela: dentro do Slack não há lateral)
function attrPessoa(uid, nome, av){
  if(DENTRO || !uid || !/^[UW]/.test(uid) || uid===meId() || !cfg().modo_lider) return '';
  const ja=(D.equipe||[]).some(p=>p.id===uid);
  return `draggable="true" data-arr-id="${esc(uid)}" data-arr-nome="${esc(nome||'')}" data-arr-av="${esc(av||'')}"`+(ja?'':' title="'+T`Arraste para “Pessoas”, na lateral`+'"');
}
// pessoas do Slack: da equipe, da lista do espaço (ESC.usuarios) ou do que o Fio já leu dela
function pessoaPorId(uid){
  if(!uid) return null;
  const eq=(D&&D.equipe||[]).find(p=>p.id===uid), u=ESC.usuarios.find(p=>p.id===uid);
  const dm=(D&&D.recentes||[]).find(r=>r.tipo==='dm' && r.user===uid);
  const info=((D&&D.equipe_dados||{})[uid]||{}).info||{};
  if(!eq && !u && !info.nome && !dm) return null;
  return {id:uid, nome:info.nome||(eq&&eq.nome)||(u&&u.nome)||(dm&&dm.label||'').replace(/^@/,'')||uid, avatar:info.avatar||(eq&&eq.avatar)||(u&&u.avatar)||(dm&&dm.avatar)||null, apelido:u&&u.apelido};
}
function precisaTodos(){
  const out=[];
  for(const x of P().voce||[]){
    if(feito(okKey(x))) continue;
    out.push({kind:'aw', key:x.key, ok:okKey(x), desde:Number(x.desde), n:x.n||1, pessoas:x.pessoas||[], de:x.de||'?', avatar:x.avatar,
      onde: x.tipo==='dm'?T`mensagem direta`:label(x.label), titulo:x.titulo, texto:x.texto||'', alvo:alvoAw(x), x});
  }
  // conversa acompanhada em que a última mensagem é sua: você já respondeu (o Claude confirma na próxima leitura)
  const respondeu=c=>{ const u=(c.mensagens||[]).slice(-1)[0]; return !!(u && u.eu); };
  for(const c of seguidas().filter(c=>pendente(c) && (c.esperando || !respondeu(c)))){
    const w=esperaSeguida(c);
    out.push({kind:'seg', key:chavePend(c), ok:okPend(c), desde:w.desde, ultima_ts:w.ultima_ts, n:w.n, pessoas:w.pessoas, de:w.de||label(c.name), avatar:w.avatar,
      onde:label(c.name), titulo:(c.analise&&c.analise.titulo)||c.titulo, texto:c.esperando?textoPlano(c.esperando.texto):c.analise.pergunta||c.analise.resumo||'', alvo:alvoPedido(c), c});
  }
  const peso=i=>({fervendo:2,quente:1})[calor(i.desde,i.n)]||0;
  return out.sort((a,b)=>peso(b)-peso(a) || a.desde-b.desde);
}
// quem espera: quem pediu (não quem escreveu por último)
function quemEspera(i){
  const ps=(i.pessoas||[]).filter(Boolean);
  if(ps.length>2) return {nome:T`${ps[0]} e mais ${ps.length-1}`, plural:true};
  if(ps.length===2) return {nome:ps[0]+' e '+ps[1], plural:true};
  return {nome:ps[0]||i.de||T`Alguém`, plural:false};
}
function precisaItens(){ return precisaTodos().filter(i=>!pedidoAdiado(i)); }
function promessasTodas(){
  const out=[];
  for(const c of seguidas()) for(const t of tarefasDe(c)) if(t.tipo==='prometi')
    out.push({...t, kind:'tarefa', onde:label(c.name), para:t.para, alvo:alvoOrigem(c, t.origem)});
  // O núcleo já tira as que o Claude leu: elas vêm do caderno.
  for(const p of P().promessas||[]){
    out.push({kind:'msg', key:p.key, texto:p.texto, prazo:p.prazo, onde:label(p.label), p, alvo:{channel:p.channel, thread:p.thread_ts||null, msg:p.ts}}); }
  return out.filter(x=>!feito(x.key)).map(x=>({...x, pi:prazoInfo(x.prazo)})).sort((a,b)=>a.pi.ord-b.pi.ord);
}
function promessasItens(){ return promessasTodas().filter(x=>!adiado(x.key,0)); }
function outrosTodos(){
  const out=[];
  for(const x of P().outros||[]){ const ok='ok:'+x.key+':'+x.ts; if(feito(ok)) continue;
    // pergunta sua numa conversa acompanhada: depois que o Claude lê, vale a espera que ele anotou
    if(x.seguida && !(D.seguidas?.[x.seguida]?.pendentes||[]).includes(x.ts)) continue;
    out.push({kind:'ao', key:x.key, ok, quem:x.quem||'', avatar:x.avatar, texto:x.texto||'', desde:Number(x.ts),
      onde:x.tipo==='dm'?T`mensagem direta`:label(x.label), alvo:{channel:x.channel, thread:x.thread_ts||null}, x}); }
  for(const c of seguidas()) for(const a of ((c.analise||{}).aguardando_de||[])){
    const key=chaveAg(c.k,a), o=a.origem, ch=c.channel||c.k.split(':')[0]; if(feito(key)) continue;
    // resolvida antes de o Claude ler: a mesma mensagem não volta com outra chave
    if(o?.ts && [ch,ch+':'+(o.thread_ts||c.thread_ts||o.ts)].some(k=>feito('ok:ao:'+k+':'+o.ts))) continue;
    const u=a.quem_id && pessoaPorId(a.quem_id);
    out.push({kind:'ag', chave:c.k, origem:a.origem, prazo:a.prazo, quem_id:a.quem_id, key, ok:key, quem:a.quem, avatar:u&&u.avatar, texto:a.o_que, desde:Number(a.desde||c.atualizado||agora()), temDesde:!!a.desde, onde:label(c.name), alvo:alvoOrigem(c, a.origem)}); }
  // A pergunta detectada e o lembrete criado sobre a mesma mensagem são uma espera só.
  const lembretes=new Map(cobrarItens().map(i=>[i.ck,i]));
  for(const i of out){
    const ts=i.x?.ts||i.alvo.msg, ck=i.alvo.channel+':'+ts, lembrete=lembretes.get(ck);
    if(!lembrete) continue;
    Object.assign(i,{ck,ate:lembrete.ate,avisado:lembrete.avisado,inconclusivo:lembrete.inconclusivo});
    lembretes.delete(ck);
  }
  out.push(...lembretes.values());
  return out.sort((a,b)=>Number(!!b.avisado)-Number(!!a.avisado)||a.desde-b.desde);
}
function outrosItens(){ return outrosTodos().filter(x=>!pedidoAdiado(x)); }
function tarefasAbertas(){
  return todasTarefas().filter(t=>t.tipo!=='prometi' && !feito(t.key) && !adiado(t.key,0))
    .map(t=>({...t,pi:prazoInfo(t.prazo),alvo:alvoTarefa(t)})).sort((a,b)=>a.pi.ord-b.pi.ord);
}
function contagem(prazo){
  if(!prazo) return {txt:T`sem prazo`, cls:''};
  const pi=prazoInfo(prazo);
  if(prazo.includes('T')){
    const t=new Date(prazo).getTime()/1000, d=t-agora();
    if(d<0){ const h=-d/3600; return {txt:T`atrasada ${h<1?T`${Math.max(1,Math.round(-d/60))} min`:h<48?Math.round(h)+'h':T`${Math.round(h/24)} dias`}`, cls:'fervendo'}; }
    // hoje: "hoje às 16:00"; na última hora, quanto falta
    if(pi.grupo===T`Hoje`) return {txt:d<3600?T`em ${Math.max(1,Math.round(d/60))} min · ${hhmm(t)}`:T`hoje às ${hhmm(t)}`, cls:d<7200?'fervendo':'quente'};
  }
  if(pi.cls==='late') return {txt:pi.txt, cls:'fervendo'};
  return {txt:pi.txt, cls:pi.cls==='today'?'quente':''};
}
function paraHoje(g){ return g===T`Hoje`||g===T`Atrasadas`; }
function hoje0(){ const x=new Date(); x.setHours(0,0,0,0); return x.getTime()/1000; }
function ultimaAtividade(c){ const u=(c.mensagens||[]).slice(-1)[0]; return Number(u?u.ts:c.adicionado||0); }
// a conversa acompanhada que corresponde a um chat aberto (thread primeiro)
function seguidaDoChat(ch, th){
  const s=D.seguidas||{};
  if(th && s[ch+':'+th]) return {...s[ch+':'+th], k:ch+':'+th};
  if(s[ch]) return {...s[ch], k:ch};
  return null;
}
function pendenciaDoChat(ch, th){
  const fila=precisaItens().filter(i=>i.alvo.channel===ch);
  if(th) return fila.find(i=>i.alvo.thread===th)||null;
  return fila.find(i=>!i.alvo.thread)||fila[0]||null;
}
