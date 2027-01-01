"use strict";
// O editor é separado dos Ajustes para preservar os campos enquanto as conexões
// são conferidas em segundo plano. Cada agente guarda seus próprios modelos.
const editorAgente=$('#editor-agente'), tipoEscolhido=$('#agente-tipo'), modeloAgente=$('#agente-modelo'), urlAgente=$('#agente-url');
const erroAgente=$('#erro-agente'), salvarAgente=$('#salvar-agente');
const URL_API='https://api.openai.com/v1';
const SUGESTOES_MODELO={
  claude:['haiku','sonnet','opus','fable'],
  codex:['gpt-6.3-astra','gpt-6.2-sol','gpt-6.2-astra','gpt-6.1-terra','gpt-6-sol','gpt-6-luna','gpt-5.5'],
  gemini:['auto','pro','flash','flash-lite'],
  api:['gpt-5.4-mini','gpt-5-mini','gpt-4.1-mini']
};
const FUNCOES_AGENTE={
  leitura:[T`Conversas e tarefas`,T`Inclui a classificação por projeto e a identificação de ofertas de tarefa.`],
  notas:[T`Notas pessoais`,T`Identifica tarefas nas mensagens que você envia para si.`],
  escrita:[T`Escrita`,T`Rascunhos, reescritas, mensagens de rotina e relatórios de projeto.`],
  estilo:[T`Aprender seu jeito`,T`Cria o guia de escrita a partir das suas mensagens.`],
  perguntas:[T`Perguntas e pedidos`,T`Responde a consultas e interpreta seus pedidos ao agente.`],
  resumos:[T`Resumos`,T`Resume conversas e atividades das pessoas que você acompanha.`]
};
tipoEscolhido.innerHTML=Object.keys(SUGESTOES_MODELO).map(tipo=>
  `<label><input type="radio" name="agente" value="${tipo}"><span>${NOMES_AGENTES[tipo]}</span></label>`).join('');
$('#agente-funcoes').innerHTML=Object.entries(FUNCOES_AGENTE).map(([id,[nome,descricao]])=>
  `<div class="campo-projeto"><div><label for="modelo-${id}">${nome}</label><p class="muted" id="ajuda-${id}">${descricao}</p></div>
    <div class="campo-modelo"><input id="modelo-${id}" data-funcao="${id}" maxlength="160" spellcheck="false" autocomplete="off" aria-describedby="ajuda-${id}"></div></div>`).join('');
const modelosFuncao=$$('#agente-funcoes input');
$('#agente-modelos summary').insertAdjacentHTML('beforeend',ICON.chev);
$('#fechar-agente').innerHTML=ICON.x;
$('#cancelar-agente').onclick=$('#fechar-agente').onclick=()=>editorAgente.close();
$('#agente-janela').onclick=()=>editorAgente.close();

let perfisEmEdicao, tipoEmEdicao;
function abrirEditorAgente(){
  tipoEmEdicao=null;
  perfisEmEdicao={...cfg().perfis_agentes,[tipoAgente]:cfg().agente};
  // Só sugere a URL ao abrir. Se a pessoa apagar o endereço, alternar a lista
  // não deve preencher de novo e enviar dados a outro provedor por engano.
  if(!DENTRO && !perfisEmEdicao.api?.url) perfisEmEdicao.api={...perfisEmEdicao.api,url:URL_API};
  const radio=$('input[value="'+(tipoAgente==='invalido'?'claude':tipoAgente)+'"]',tipoEscolhido);
  radio.checked=true;
  $('#agente-modelos').open=false;
  camposAgente();
  editorAgente.showModal();
  $('.corpo-editor',editorAgente).scrollTop=0;
  radio.focus({preventScroll:true});
}
function agenteDoEditor(){
  const tipo=tipoEmEdicao, modelo=modeloAgente.value.trim(), url=tipo==='api'?urlAgente.value.trim():'';
  const agente={tipo,modelo,url}, modelos={};
  for(const campo of modelosFuncao) if(campo.value.trim()) modelos[campo.dataset.funcao]=campo.value.trim();
  if(Object.keys(modelos).length) agente.modelos=modelos;
  return agente;
}
function padroesAgente(tipo){
  return cfg().padroes_agentes?.[tipo] || (tipo==='claude' && cfg().padroes_claude) || {};
}
function atualizarPadroes(){
  const geral=modeloAgente.value.trim(), modelos=padroesAgente(tipoEmEdicao);
  const padrao=tipoEmEdicao==='api'?T`Modelo geral`:T`Padrão do agente`;
  for(const campo of modelosFuncao){
    const id=campo.dataset.funcao;
    campo.placeholder=geral || modelos[id] || (tipoEmEdicao==='claude'?(id==='leitura'?'haiku':'sonnet'):padrao);
  }
  const n=modelosFuncao.filter(campo=>campo.value.trim()).length;
  $('#agente-contagem').textContent=n?'('+n+')':'';
}
function sugestoesModelo(){
  const tipo=tipoEmEdicao, perfil=perfisEmEdicao[tipo]||{};
  const base=url=>url.trim().replace(/\/+$/,'').replace(/\/chat\/completions$/,'');
  const mesmo=tipo!=='api'||base(urlAgente.value)===base(perfil.url||URL_API);
  const oficial=tipo!=='api'||base(urlAgente.value)===URL_API;
  const opcoes=new Set(oficial?[...SUGESTOES_MODELO[tipo],...Object.values(padroesAgente(tipo))]:[]);
  if(mesmo) for(const m of [perfil.modelo,...Object.values(perfil.modelos||{})]) if(m) opcoes.add(m);
  return [...opcoes];
}
function ajustarListaGeral(){
  // Um provedor sem modelos conhecidos começa como campo de texto.
  modeloAgente.setAttribute('aria-autocomplete',sugestoesModelo().length?'list':'none');
}
// Um único menu, fora da área rolável do editor. O campo continua editável e
// mantém o foco enquanto as setas percorrem as opções.
const listaModelo=$('#agente-sugestoes');
let campoModelo=null;
function fecharSugestoesModelo(){
  if(!campoModelo) return;
  campoModelo.setAttribute('aria-expanded','false');
  campoModelo.removeAttribute('aria-activedescendant');
  campoModelo=null;
  listaModelo.hidden=true;
}
function marcarModelo(opcao){
  const ativa=$('[aria-selected=true]',listaModelo);
  ativa?.setAttribute('aria-selected','false');
  opcao.setAttribute('aria-selected','true');
  campoModelo.setAttribute('aria-activedescendant',opcao.id);
  opcao.scrollIntoView({block:'nearest'});
}
function abrirSugestoesModelo(campo,filtrar=false){
  fecharSugestoesModelo();
  const nome=campo.value.trim(), filtro=filtrar?nome.toLowerCase():'';
  const opcoes=sugestoesModelo().filter(m=>m.toLowerCase().includes(filtro));
  if(!campo.required && !filtro) opcoes.unshift('');
  if(!opcoes.length) return;
  listaModelo.innerHTML=opcoes.map((m,i)=>
    `<div id="opcao-modelo-${i}" role="option" data-modelo="${esc(m)}" aria-selected="false">
      <span>${!m && campo.dataset.funcao?`<small>${T`Padrão`} · </small>`:''}${esc(m||campo.placeholder)}</span>${m===nome?ICON.check:''}</div>`).join('');
  const area=editorAgente.getBoundingClientRect(), r=campo.getBoundingClientRect();
  const acima=r.top-area.top, abaixo=area.bottom-r.bottom, subir=abaixo<200 && acima>abaixo;
  Object.assign(listaModelo.style,{width:r.width+'px',left:(r.left-area.left-1)+'px',
    maxHeight:Math.min(220,(subir?acima:abaixo)-12)+'px',
    top:subir?'auto':(r.bottom-area.top+4)+'px',bottom:subir?(area.bottom-r.top+4)+'px':'auto'});
  campoModelo=campo;
  campo.setAttribute('aria-expanded','true');
  listaModelo.hidden=false;
  listaModelo.scrollTop=0;
  const atual=opcoes.indexOf(nome);
  if(atual>=0) marcarModelo(listaModelo.children[atual]);
}
function aplicarSugestaoModelo(opcao){
  campoModelo.value=opcao.dataset.modelo;
  fecharSugestoesModelo();
  erroAgente.textContent='';
  atualizarPadroes();
}
listaModelo.onmousedown=e=>e.preventDefault();
listaModelo.onclick=e=>{
  const opcao=e.target.closest('[role=option]');
  if(opcao && campoModelo) aplicarSugestaoModelo(opcao);
};
$('.corpo-editor',editorAgente).onscroll=fecharSugestoesModelo;
window.addEventListener('resize',fecharSugestoesModelo);
for(const campo of [modeloAgente,...modelosFuncao]){
  campo.insertAdjacentHTML('afterend',ICON.chev);
  campo.setAttribute('role','combobox');
  campo.setAttribute('aria-autocomplete','list');
  campo.setAttribute('aria-controls',listaModelo.id);
  campo.setAttribute('aria-expanded','false');
  campo.onblur=fecharSugestoesModelo;
  campo.onclick=()=>campoModelo===campo?fecharSugestoesModelo():abrirSugestoesModelo(campo);
  campo.oninput=e=>{ if(!e.isComposing) abrirSugestoesModelo(campo,true); };
  campo.onkeydown=e=>{
    if(e.isComposing) return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(!campoModelo) abrirSugestoesModelo(campo);
      if(!campoModelo) return;
      const atual=$('[aria-selected=true]',listaModelo);
      marcarModelo(e.key==='ArrowDown'?atual?.nextElementSibling||listaModelo.firstElementChild:
        atual?.previousElementSibling||listaModelo.lastElementChild);
    }else if(campoModelo && (e.key==='Escape'||e.key==='Enter')){
      e.preventDefault();
      const atual=$('[aria-selected=true]',listaModelo);
      if(e.key==='Enter' && atual) aplicarSugestaoModelo(atual);
      else fecharSugestoesModelo();
    }
  };
}
function camposAgente(){
  fecharSugestoesModelo();
  // Alternar a lista não descarta edições. Só o perfil selecionado vai no pedido de gravação.
  if(tipoEmEdicao) perfisEmEdicao[tipoEmEdicao]=agenteDoEditor();
  const tipo=tipoEmEdicao=$('input:checked',tipoEscolhido).value, api=tipo==='api', perfil=perfisEmEdicao[tipo]||{};
  const semApi=DENTRO && api && !perfil.url;
  erroAgente.textContent='';
  $('#agente-api').hidden=!api||semApi;
  $('#agente-geral').hidden=$('#agente-modelos').hidden=salvarAgente.hidden=semApi;
  $('#agente-janela').hidden=!api||!DENTRO;
  $('#agente-chave').hidden=urlAgente.readOnly=DENTRO;
  urlAgente.setAttribute('aria-describedby',DENTRO?'agente-info':'agente-chave');
  $('#agente-opcional').hidden=api;
  modeloAgente.required=urlAgente.required=api;
  modeloAgente.value=perfil.modelo||'';
  urlAgente.value=perfil.url||'';
  for(const campo of modelosFuncao) campo.value=perfil.modelos?.[campo.dataset.funcao]||'';
  modeloAgente.placeholder=api?T`Nome do modelo no provedor`:T`Padrões por função`;
  $('#agente-padrao').textContent=api?T`Informe o nome do modelo no seu provedor.`
    :T`Escolha ou digite um modelo. Em branco, o Fio usa os padrões de cada função.`;
  ajustarListaGeral();
  atualizarPadroes();
  $('#agente-info').textContent=semApi?T`Cadastre o endereço da API em Ajustes → Conexões na janela do Fio. Depois, você pode trocar o modelo aqui.`
    :api && DENTRO?T`Você pode trocar o modelo aqui. Para mudar o endereço da API, use a janela do Fio.`
    :tipo==='claude'?T`Usa sua conta do Claude Code. Você pode instalar o programa e entrar pela tela de Conexões.`
    :api?T`Use uma API compatível com Chat Completions da OpenAI e respostas em JSON Schema. Confira o endereço antes de salvar.`
    :T`Instale o ${NOMES_AGENTES[tipo]} CLI e execute ${tipo} no terminal para entrar na conta.`
      +(tipo==='gemini'?' '+T`O Gemini CLI pode salvar um histórico local.`:'');
}
tipoEscolhido.onchange=camposAgente;
editorAgente.oninput=e=>{
  erroAgente.textContent='';
  if(e.target===urlAgente) ajustarListaGeral();
  else if(e.target.closest('.campo-modelo')) atualizarPadroes();
};
editorAgente.onkeydown=e=>{
  if(e.key==='Enter' && !e.isComposing && e.target===urlAgente){ e.preventDefault(); salvarAgente.click(); }
};
editorAgente.onclose=()=>{
  if(editorAgente.open) return;
  fecharSugestoesModelo();
  ($('#consulta[open] #consulta-agente')||$('#bv.on [data-act="agente"]')||$('#main [data-act="agente"]'))?.focus({preventScroll:true});
};
salvarAgente.onclick=async()=>{
  if(salvarAgente.hidden) return;
  fecharSugestoesModelo();
  const agente=agenteDoEditor(), {tipo,modelo,url}=agente;
  const falha=(msg,alvo)=>{
    erroAgente.textContent=msg;
    if(alvo?.dataset.funcao) $('#agente-modelos').open=true;
    alvo?.focus();
  };
  if(tipo==='api'&&!modelo) return falha(T`Informe o modelo da API.`,modeloAgente);
  if(tipo==='api'&&(!url||!urlAgente.validity.valid)) return falha(T`Informe o endereço da API.`,urlAgente);
  const invalido=[modeloAgente,...modelosFuncao].find(c=>c.value.trim()&&!/^[a-zA-Z0-9_][a-zA-Z0-9_./:@+\[\]-]{0,159}$/.test(c.value.trim()));
  if(invalido) return falha(T`Confira o nome do modelo. Use até 160 caracteres, sem espaços.`,invalido);
  erroAgente.textContent='';
  salvarAgente.disabled=true;
  const r=await pedirAoFio({action:'config',mudancas:{agente}});
  salvarAgente.disabled=false;
  if(!r.ok) return falha(r.error);
  editorAgente.close();
  CHK=null; chkPedido=!DENTRO||UI.sel==='ajustes';
  pintarConexoes();
  if(chkPedido) send({action:'checar'});
  toast(T`Agente salvo.`);
};

function ultimaChamadaHTML(){
  const c=D.ultimo_agente;
  if(!c?.t || !Object.hasOwn(FUNCOES_AGENTE,c.funcao) || !Object.hasOwn(NOMES_AGENTES,c.tipo)) return '';
  const estado=c.ok?T`Última chamada concluída`:T`Falha na última chamada`;
  return `<div class="muted ultima-chamada"><span class="${c.ok?'sucesso':'falha'}">${estado}</span> · ${diaRotulo(c.t)} ${hhmm(c.t)}
    <div>${NOMES_AGENTES[c.tipo]} · ${esc(c.modelo)||T`Padrão do agente`} · ${FUNCOES_AGENTE[c.funcao][0]} · ${c.guia?T`Com guia de escrita`:T`Sem guia de escrita`}</div>
    ${!c.ok && c.erro?`<div class="falha">${esc(c.erro)}</div>`:''}</div>`;
}
function ajustarAgenteHTML(){
  const modelo=cfg().agente?.modelo;
  const nome=tipoAgente==='invalido'?T`Escolha um agente da lista.`:NOMES_AGENTES[tipoAgente];
  return `<div class="ajuste-agente"><div><b>${T`Agente de IA`}</b><div class="muted">${nome}${modelo?' · '+esc(modelo):''}</div></div>
    <button class="btn sm" data-act="agente">${ICON.gear} ${T`Configurar agente`}</button>${ultimaChamadaHTML()}</div>`;
}
function estadoAgenteHTML(c){
  const a=c.agente, nome=NOMES_AGENTES[tipoAgente];
  if(!a||a.tipo!==tipoAgente) return linhaChk('',nome,T`Conferindo conexões…`);
  if(!a.ok) return linhaChk('warn',nome,esc(a.erro || T`Confira a configuração do agente.`));
  if(tipoAgente==='api') return linhaChk('ok',nome,T`Configuração local pronta. O Fio só testa o acesso ao usar a API.`);
  return linhaChk('ok',nome,a.logado?T`Conectado.`:T`Instalado. Para entrar na conta, execute ${tipoAgente} no terminal.`);
}
