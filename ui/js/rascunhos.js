"use strict";
// Uma edição por destino. O texto pendente pertence à conversa, mesmo que a
// caixa de texto já tenha sido desmontada para abrir outra thread.
let seqRascunho=0;
function rascunhoDe(c){
  return c.edicao||D.rascunhos?.[chaveCaixa(c)];
}
function caixaDe(c){
  return Object.keys(UI.comp).find(o=>UI.comp[o]===c && $('#resp-'+o));
}
function iniciarRascunho(c,texto,descartar=false){
  clearTimeout(c.timerSalvar);
  const revisao=Date.now()+'-'+(++seqRascunho);
  const mencoes=Object.fromEntries(Object.entries(c.mencoes).filter(([nome])=>texto.includes('@'+nome)));
  c.mencoes=mencoes;
  c.edicao={revisao,texto,mencoes,nome:nomeConversa(c.ch),t:agora(),descartar};
  c.erroSalvar=false;
  c.servidor=texto;
  c.timerSalvar=setTimeout(()=>salvarRascunho(c),480);
}
function salvarRascunho(c){
  const r=c?.edicao;
  if(!r || c.salvando===r.revisao) return;
  clearTimeout(c.timerSalvar);
  c.salvando=r.revisao;
  c.erroSalvar=false;
  send({action:'rascunho_chat',channel:c.ch,thread_ts:c.th,texto:r.texto,nome:r.nome,mencoes:r.mencoes,do_claude:r.do_claude,revisao:r.revisao,...(c.rotina?{rotina:c.rotina}:{})});
}
function salvarCaixas(){
  salvarGuia();
  for(const c of Object.values(UI.comp)) salvarRascunho(c);
}
document.addEventListener('focusout',e=>{
  if(e.target.id==='guia') salvarGuia();
  if(e.target.id?.startsWith('resp-')) salvarRascunho(UI.comp[e.target.id.slice(5)]);
});
document.addEventListener('visibilitychange',()=>{if(document.hidden) salvarCaixas();});
window.addEventListener('pagehide',salvarCaixas);
function resultadoRascunho(r){
  const c=COMP[r.key];
  if(!c?.edicao || r.revisao!==c.edicao.revisao) return;
  c.salvando=null;
  if(!r.ok){
    if(c.edicao.descartar) {
      c.edicao=null;
      toast(T`Não consegui descartar o rascunho.`);
    } else {
      c.erroSalvar=true;
      toast(T`O rascunho está só nesta janela. Não consegui gravar no computador.`,[
        {t:T`Tentar salvar`,fn:()=>salvarRascunho(c)}],10000);
    }
  }else{
    const textos=D.rascunhos??={};
    if(c.edicao.texto) textos[r.key]=c.edicao;
    else delete textos[r.key];
    c.edicao=null;
  }
  const onde=caixaDe(c);
  if(onde) pintarComposer(onde);
  atualizarRascunhos();
}
function atualizarRascunhos(){
  renderSide();
  if(!UI.sel){ renderMain(); renderRight(); }
  else if(UI.sel==='lista:rascunhos'||UI.sel==='dia') renderMain();
}
function limparTextoEnviado(c,revisao){
  const r=rascunhoDe(c);
  if(r && (r.revisao||'')!==revisao) return;
  clearTimeout(c.timerSalvar);
  c.edicao=null;
  c.erroSalvar=false;
  c.mencoes={};
  c.servidor='';
  const onde=caixaDe(c);
  if(onde){ const ta=$('#resp-'+onde); ta.value=''; autoAltura(ta); }
  if(D.rascunhos) delete D.rascunhos[chaveCaixa(c)];
}
function infoRascunho(c){
  if(c.erroSalvar) return `<span class="err">${T`Rascunho ainda não salvo`}</span>`;
  const partes=[];
  if(rascunhoDe(c)?.texto?.trim()) partes.push(c.edicao?T`Salvando no Fio…`:T`Rascunho salvo no Fio`);
  if(c.arquivos.length) partes.push(T`Anexos só nesta janela`);
  return partes.join(' · ');
}
function listaRascunhos(){
  const textos=D.rascunhos||{}, todos=[];
  for(const k of new Set([...Object.keys(textos),...Object.keys(COMP)])){
    if(!k.startsWith('c:') && !k.startsWith('t:')) continue;
    const [,channel,thread]=k.split(':'), c=COMP[k];
    const r=c?.edicao?.descartar?textos[k]:c?.edicao||textos[k];
    const arquivos=c?.arquivos?.length||0;
    if(!r?.texto?.trim() && !arquivos) continue;
    const nome=nomeConversa(channel);
    todos.push({k,channel,thread,nome:nome===channel?r?.nome||nome:nome,texto:r?.texto||'',arquivos,
      t:r?.t||c?.anexado||0,claude:r?.do_claude,ocupado:c?.enviando||c?.agendando||c?.edicao?.descartar,erro:c?.erroSalvar});
  }
  return todos.sort((a,b)=>b.t-a.t);
}
function listaAgendadas(){
  return (D.agendadas?.itens||[]).filter(x=>Number(x.post_at)>agora()).sort((a,b)=>a.post_at-b.post_at);
}
function descartarRascunho(chave){
  const i=listaRascunhos().find(x=>x.k===chave);
  if(!i || i.ocupado || i.arquivos) return;
  if(!armado('descartar:'+chave)){ armar('descartar:'+chave,()=>{ if(UI.sel==='lista:rascunhos') renderMain(); }); return; }
  UI.armado=null;
  apagarRascunho(i);
}
function apagarRascunho(i){
  const c=composerPara(i.channel,i.thread);
  iniciarRascunho(c,'',true);
  salvarRascunho(c);
  atualizarRascunhos();
}
function renderRascunhos(M){
  const ras=listaRascunhos(), ags=listaAgendadas();
  const secao=(nome,lista,linha)=>!lista.length?'':`<section>
    <h3 class="rotulo-fio">${nome} <span>${lista.length}</span></h3>${lista.map(linha).join('')}</section>`;
  const linha=(i,meta,acao,agendada=false)=>{
    const nome=(i.thread?T`Thread em `:'')+i.nome;
    const local=conversa(i.channel), tipo=local?.tipo||tipoDe(i.nome);
    return `<div class="linha-rascunho">
      <button class="texto-fila" ${attrAlvo(i)} title="${agendada?T`Abrir conversa`:DENTRO?T`Copiar e abrir a conversa`:T`Continuar escrevendo`} · ${esc(nome)}">
        ${avatar(local?.avatar,i.nome,'',tipo)}
        <span class="info-rascunho"><b>${esc(nome)}</b>
        <small class="${i.erro?'err':agendada?'agendada':''}">${agendada?ICON.clock:''}${esc(meta)}</small>
        <span class="previa-rascunho">${esc(curto(i.texto,220))}</span></span></button>${acao}</div>`;
  };
  const textos=secao(T`Em edição`,ras,i=>{
    const meta=[i.t?T`Editado ${quandoCurto(i.t)}`:'',i.claude?T`Sugestão da IA para revisar`:'',
      i.arquivos?T`${i.arquivos+(i.arquivos===1?T` anexo`:T` anexos`)} só nesta janela`:'',
      i.erro?T`Ainda não foi salvo`:''].filter(Boolean).join(' · ');
    const acao=i.ocupado||i.arquivos?'':`<button class="btn sm ${armado('descartar:'+i.k)?'danger':'ghost'}" data-descartar="${esc(i.k)}">${armado('descartar:'+i.k)?T`Confirmar descarte`:T`Descartar`}</button>`;
    return linha(i,meta,acao);
  });
  const agendadas=secao(T`Agendadas no Slack`,ags,x=>{
    const i={channel:x.channel,thread:x.thread_ts,nome:nomeConversa(x.channel),texto:textoPlano(x.text)};
    const meta=[quandoFuturo(+x.post_at),compararHora(+x.post_at)].filter(Boolean).join(' / ');
    return linha(i,meta,`<button class="btn sm ${armado('desag:'+x.id)?'danger':'ghost'}" data-x="desagendar" data-id="${esc(x.id)}" data-ch="${esc(x.channel)}"
      ${!D.slack_ok||AGD.cancelando?'disabled':''}>${armado('desag:'+x.id)?T`Confirmar cancelamento`:T`Cancelar envio`}</button>`,true);
  });
  manterRolagem(M,()=>{M.innerHTML=`<div class="home rascunhos"><div class="titulo-fila"><div><h2>${T`Rascunhos e agendadas`}</h2>
    ${textos?`<p class="resumo-fila">${DENTRO?T`Os rascunhos ficam neste computador. Clique em um para copiar o texto e abrir a conversa no Slack.`:T`Os rascunhos ficam neste computador. Abra uma conversa para continuar escrevendo.`}</p>`:''}</div></div>
    ${textos}${agendadas}
    ${agendadas&&!D.slack_ok?`<p class="nota-lista">${T`Horários da última sincronização. Reconecte o Slack para confirmar ou cancelar um envio.`}</p>`:''}
    ${!textos&&!agendadas?`<div class="sem-itens"><strong>${T`Nenhuma mensagem por enviar`}</strong><span>${T`Se você sair de uma conversa enquanto escreve, o rascunho fica aqui.`}</span><button class="btn" data-sel="lista:agora">${T`Ver pendências`}</button></div>`:''}</div>`;});
}
