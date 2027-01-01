"use strict";
// Idioma da janela. A chave de cada texto é o próprio texto em português, com os valores numerados:
//   T`Olá, ${nome}`  procura "Olá, {0}" em ui/idiomas/<idioma>.js
// Sem tradução, aparece o português. A escolha fica em Ajustes (config.idioma) e aqui, no localStorage,
// porque os textos são lidos quando os arquivos carregam: trocar de idioma recarrega a janela.
const IDIOMAS={pt:['Português','pt-BR'],en:['English','en-US'],es:['Español','es-ES']};
const IDIOMA=IDIOMAS[localStorage.getItem('fio.idioma')]?localStorage.getItem('fio.idioma'):'pt';
const LOCALE=IDIOMAS[IDIOMA][1];
const DIC=IDIOMA==='pt'?null:(window.FIO_TEXTOS||{})[IDIOMA]||{};
const SEM_TRADUCAO=new Set(), MOLDES=new Map();
// Só os moldes da interface mudam de nome. Os valores interpolados (mensagens, nomes,
// projetos…) e as referências ao histórico do Claude Code ficam como vieram.
const NOMES_AGENTES={claude:'Claude',codex:'Codex',gemini:'Gemini',api:'API',invalido:IDIOMA==='en'?'AI':'IA'};
let tipoAgente='claude';
function comNomeAgente(texto){
  if(tipoAgente==='claude') return texto;
  const nome=tipoAgente==='api'?{pt:'modelo da API',en:'API assistant',es:'asistente de la API'}[IDIOMA]:NOMES_AGENTES[tipoAgente];
  return texto.replace(/\bClaude\b(?! Code)/g,nome);
}
function molde(texto){
  const chave=texto.replace(/\s+/g,' ').trim();
  if(!chave) return [texto];
  if(!Object.hasOwn(DIC,chave)) SEM_TRADUCAO.add(chave);
  const dito=Object.hasOwn(DIC,chave)?DIC[chave]:chave;
  return (texto.match(/^\s*/)[0]+dito+texto.match(/\s*$/)[0]).split(/\{(\d)\}/);
}
function T(partes,...v){
  if(typeof partes==='string') return DIC?molde(partes).join(''):partes;
  if(!DIC && tipoAgente==='claude') return partes.reduce((o,p,i)=>o+v[i-1]+p);
  let m=MOLDES.get(partes);
  if(!m){
    const formato=DIC?molde(partes.reduce((o,p,i)=>o+'{'+(i-1)+'}'+p)):partes;
    MOLDES.set(partes,m=formato.map(comNomeAgente));
  }
  return DIC?m.map((p,i)=>i%2?v[p]:p).join(''):m.reduce((o,p,i)=>o+v[i-1]+p);
}
// dias e datas: "22/12" em português e espanhol, "Dec 22" em inglês (12/22 e 22/12 se confundem)
const DIAS=[T`domingo`,T`segunda`,T`terça`,T`quarta`,T`quinta`,T`sexta`,T`sábado`];
const MESES=[T`janeiro`,T`fevereiro`,T`março`,T`abril`,T`maio`,T`junho`,T`julho`,T`agosto`,T`setembro`,T`outubro`,T`novembro`,T`dezembro`];
const DIA_MES={day:IDIOMA==='en'?'numeric':'2-digit',month:IDIOMA==='en'?'short':'2-digit'};
function diaMes(d,opcoes){ return d.toLocaleDateString(LOCALE,{...DIA_MES,...opcoes}); }
function diaMesAno(d){ return diaMes(d,{year:'numeric'}); }
function diaPorExtenso(d){ return IDIOMA==='en'?MESES[d.getMonth()]+' '+d.getDate():d.getDate()+' de '+MESES[d.getMonth()]; }
function listaPalavras(xs){ return xs.length<2?xs.join(''):T`${xs.slice(0,-1).join(', ')} e ${xs.at(-1)}`; }
// O idioma das preferências vale sobre o daqui: guarda e recarrega, já com os textos certos.
function idiomaMudou(novo){
  if(!IDIOMAS[novo] || novo===IDIOMA) return false;
  localStorage.setItem('fio.idioma',novo);
  if(localStorage.getItem('fio.idioma')!==novo) return false;
  location.reload();
  return true;
}
// o que já está escrito em ui/index.html
if(DIC){
  document.documentElement.lang=LOCALE;
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
  for(let n=w.nextNode();n;n=w.nextNode()){
    if(n.nodeType===3){ if(n.parentNode.nodeName!=='SCRIPT' && /\p{L}{2}/u.test(n.data)) n.data=T(n.data); }
    else for(const a of ['title','aria-label','placeholder']) if(n.getAttribute(a)) n.setAttribute(a,T(n.getAttribute(a)));
  }
}
const ROTULOS_AGENTE=Array.from(document.querySelectorAll('[data-nome-agente]'),el=>[el,el.textContent]);
function nomeAgenteMudou(tipo='claude'){
  if(!Object.hasOwn(NOMES_AGENTES,tipo)) tipo='invalido';
  if(tipo===tipoAgente) return false;
  tipoAgente=tipo;
  MOLDES.clear();
  for(const [el,original] of ROTULOS_AGENTE) el.textContent=comNomeAgente(original);
  return true;
}
