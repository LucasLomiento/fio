"use strict";
// Botão direito: as ações de uma conversa, um rascunho, uma rotina ou uma mensagem sem precisar abri-la antes.
// Num campo de texto, ou com um trecho selecionado, fica o menu do sistema (copiar, colar).
// O teclado abre o mesmo menu pela tecla de menu ou Shift+F10, que o navegador já entrega como contextmenu.
function pararDeAcompanhar(k){
  const c=D.seguidas?.[k]; if(!c) return;
  const n=tarefasDe({...c,k}).filter(t=>!feito(t.key)).length, nome=curto(nomeSeguida(c),60);
  send({action:'parar',channel:k});
  toast(n===1?T`O Claude parou de acompanhar ${nome}. A tarefa dela saiu da lista.`
    :n?T`O Claude parou de acompanhar ${nome}. As ${n} tarefas dela saíram da lista.`:T`O Claude parou de acompanhar ${nome}`,
    [{t:T`Desfazer`,fn:()=>send({action:'voltar_a_acompanhar',chave:k})}]);
}
// A conversa sai do acompanhamento, e o que era seu nela continua na lista
function ficarComTarefas(k){
  const c=D.seguidas?.[k]; if(!c) return;
  send({action:'ficar_com_tarefas',chave:k});
  toast(T`O Claude parou de acompanhar ${curto(nomeSeguida(c),60)}. O que era seu continua na lista.`,[{t:T`Desfazer`,fn:()=>send({action:'voltar_a_acompanhar',chave:k})}]);
}
function rotinaDaConversa(ch, uid=null, nome=nomeConversa(ch)){
  const c=conversa(ch);
  abrirEditorRotina(null,{destino:{channel:ch||null,uid:c?.tipo==='dm'?c.user:uid,nome,tipo:c?.tipo||(uid?'dm':tipoDe(nome))}});
}
// O que dá para fazer com uma conversa (ou uma thread dela), acompanhada ou não.
function itensConversa({channel:ch,thread:th,msg}){
  const k=th?ch+':'+th:ch, r=conversa(ch), seguida=D.seguidas?.[k], ocupado=!!D.ocupado?.[k];
  const ras=listaRascunhos().find(i=>i.k===chaveRasc(ch,th)), fav=(D.favoritos||[]).includes(ch);
  const itens=[{t:ras?T`Continuar escrevendo`:th?T`Abrir a thread`:T`Abrir a conversa`,ic:ras?ICON.pen:ICON.thread,fn:()=>abrirChat(ch,{thread:th||null,msg:msg||null})},
    {t:T`Abrir no Slack`,ic:ICON.ext,fn:()=>send({action:'abrir_conversa',channel:ch,ts:msg||th||null,thread_ts:th||null})}];
  if(!th && r?.unread && r.latest) itens.push({t:T`Marcar como lida`,ic:ICON.check,desab:!D.slack_ok,fn:()=>send({action:'marcar_lida',channel:ch,ts:r.latest})});
  itens.push('-');
  if(seguida) itens.push({t:T`Ler agora com o Claude`,ic:ICON.spark,desab:ocupado||!D.slack_ok,fn:()=>{
      send({action:'analisar_agora',chave:k}); (D.ocupado??={})[k]='lendo'; renderSide(); renderRight(); }},
    {t:T`Parar de acompanhar`,ic:ICON.stop,fn:()=>pararDeAcompanhar(k)});
  else itens.push({t:T`Acompanhar com o Claude`,ic:ICON.spark,desab:!D.slack_ok,fn:()=>{
      send(th?{action:'seguir',channel:ch,ts:th,thread_ts:th}:{action:'seguir',channel:ch,name:r?r.label:ch});
      toast(th?T`O Claude está lendo a thread`:T`O Claude está lendo a conversa`); }});
  itens.push({t:T`Criar rotina`,ic:ICON.repetir,fn:()=>rotinaDaConversa(ch)});
  if(!th) itens.push({t:fav?T`Tirar dos favoritos`:T`Fixar nos favoritos`,ic:fav?ICON.starOn:ICON.star,fn:()=>favoritar(ch)});
  if(ras && !ras.ocupado && !ras.arquivos) itens.push('-',itemDescartar([ras]));
  return itens;
}
function itemDescartar(lista){
  return {t:lista.length===1?T`Descartar o rascunho`:T`Descartar os ${lista.length} rascunhos`,ic:ICON.trash,perigo:true,
    confirmar:T`Clique de novo para descartar`,fn:()=>{ for(const i of lista) apagarRascunho(i); }};
}
function itensRascunhos(){
  const lista=listaRascunhos(), ags=listaAgendadas(), livres=lista.filter(i=>!i.ocupado && !i.arquivos);
  const abrir=(i,ic,d)=>({t:(i.thread?T`Thread em `:'')+i.nome,d,ic,fn:()=>abrirChat(i.channel,{thread:i.thread||null})});
  const itens=[...lista.slice(0,6).map(i=>abrir(i,ICON.pen,quandoCurto(i.t))),
    ...ags.slice(0,6).map(x=>abrir({channel:x.channel,thread:x.thread_ts,nome:nomeConversa(x.channel)},ICON.clock,quandoFuturo(+x.post_at)))];
  if(livres.length) itens.push('-',itemDescartar(livres));
  return itens;
}
function itensRotinas(){
  const esperando=rotinasEsperando().slice(0,6).map(r=>({t:r.nome,d:r.atrasada?diaRotina(r.vez):r.hora,ic:ICON.repetir,fn:()=>selecionar('rotina:'+r.id)}));
  return [...esperando,...(esperando.length?['-']:[]),{t:T`Nova rotina`,ic:ICON.plus,fn:()=>abrirEditorRotina()}];
}
function itensRotina(r){
  return [{t:T`Abrir a rotina`,ic:ICON.repetir,fn:()=>selecionar('rotina:'+r.id)},
    ...(r.destino.channel?[{t:T`Abrir a conversa`,ic:ICON.thread,fn:()=>abrirChat(r.destino.channel)}]:[]),'-',
    {t:T`Editar`,ic:ICON.pen,fn:()=>abrirEditorRotina(r)},
    {t:r.pausada?T`Retomar`:T`Pausar`,ic:r.pausada?ICON.refresh:ICON.pausa,fn:()=>send({action:'rotina_pausar',id:r.id,sim:!r.pausada})}];
}
function itensAdiados(){
  return adiadosTodos().slice(0,6).map(i=>({t:curto(i.tituloFila||i.texto,60),d:diaCurto(i.retorno),ic:ICON.clock,fn:()=>desadiar(i.key)}));
}
function itensPessoa(uid){
  const p=equipe().find(x=>x.id===uid), dm=dmDe(uid), nome=infoPessoa(uid).nome;
  return [{t:T`Ver a página`,ic:ICON.user,fn:()=>selecionar('p:'+uid)},{t:T`Mensagem direta`,ic:ICON.thread,fn:()=>abrirDM(uid)},
    {t:T`Criar rotina`,ic:ICON.repetir,fn:()=>rotinaDaConversa(dm?.id,uid,dm?.label||'@'+nome)},
    ...(p?['-',{t:T`Tirar da sua equipe`,ic:ICON.x,fn:()=>tirarEquipe(uid)}]:[])];
}
// uma linha de Meu dia: as mesmas ações do detalhe dela
function itensPendencia(key){
  const it=ITENS[key], i=it?.item; if(!i) return [];
  const editar=podeItens(i) && !i.fechado, projeto=UI.quadros===POR_PROJETO||editar?[{t:T`Mudar de projeto`,ic:ICON.pasta,fn:()=>abrirMenuAqui(menuProjetos(i),T`De que projeto é?`)}]:[];
  const faz=(t,ic,acao)=>({t,ic,fn:()=>acaoItem(key,acao,linhaAtual(key)||$('#main'))});
  const itens=editar?[faz(T`Editar`,ICON.pen,'editar-tarefa'),...projeto,'-']:[];
  if(i.alvo?.channel) itens.push(faz(T`Abrir a conversa`,ICON.thread,'abrir'),
    {t:T`Abrir no Slack`,ic:ICON.ext,fn:()=>send({action:'abrir_conversa',channel:i.alvo.channel,ts:i.alvo.msg||null,thread_ts:i.alvo.thread||null})},'-');
  if(i.fechado) return [...itens,...projeto].filter((x,n,l)=>x!=='-' || n<l.length-1);
  if(i.tipo==='outros') itens.push(faz(T`Marcar como resolvido`,ICON.check,'resolver'));
  else{
    itens.push(faz(i.tipo==='precisa'?T`Marcar como respondido`:T`Marcar como feita`,ICON.check,'concluir'));
    if(i.pedido) itens.push(faz(T`Já respondi`,ICON.thread,'respondido'));
    itens.push(faz(noFoco(i)?T`Tirar do foco de hoje`:T`Foco de hoje`,ICON.flag,'foco'),faz(T`Adiar até…`,ICON.clock,'adiar'));
  }
  if(!editar) itens.push(...projeto);
  const seguida=i.kind!=='pessoal' && ehTrabalho(i) && D.seguidas?.[i.chave];
  if(seguida && !seguida.notas) itens.push({t:T`Parar de acompanhar e manter a tarefa`,ic:ICON.stop,fn:()=>ficarComTarefas(i.chave)});
  if(i.alvo?.channel) itens.push('-',{t:T`Criar rotina`,ic:ICON.repetir,fn:()=>rotinaDaConversa(i.alvo.channel)});
  return itens;
}
const NAV_DIREITO={'lista:agora':()=>[{t:T`Nova tarefa`,ic:ICON.plus,fn:()=>abrirEditorTarefa()}],
  'lista:rascunhos':itensRascunhos,'lista:rotinas':itensRotinas,'lista:adiados':itensAdiados};
// o que foi clicado -> {el, titulo, itens}; a mensagem já tem o menu dela
function menuDireito(t){
  const msg=t.closest('.msg[data-ts]');
  if(msg){ const alvo=acharMsg(t); if(alvo) return {el:msg,abrir:()=>menuMensagem(alvo,msg)}; }
  const linha=t.closest('.item-fila[data-item]');
  if(linha) return {el:linha,titulo:curto(ITENS[linha.dataset.item]?.item.texto,60),itens:itensPendencia(linha.dataset.item)};
  const seg=t.closest('[data-seguida]'), s=seg && D.seguidas?.[seg.dataset.seguida];
  if(s) return {el:seg,titulo:curto(nomeSeguida(s),60),itens:itensConversa(alvoSeg({...s,k:seg.dataset.seguida}))};
  const agendada=t.closest('.linha-rascunho')?.querySelector('[data-x="desagendar"]:not([disabled])')?.dataset;
  const el=t.closest('[data-abrir]')||t.closest('.linha-rascunho')?.querySelector('[data-abrir]');
  if(el){
    const {abrir:channel,thread,msg:ts}=el.dataset, itens=itensConversa({channel,thread,msg:ts});
    if(agendada) itens.push('-',{t:T`Cancelar envio`,ic:ICON.x,perigo:true,confirmar:T`Clique de novo para cancelar`,slack:'desagendar',
      fn:confirmar=>desagendar(agendada.ch,agendada.id,confirmar)});
    return {el,titulo:(thread?T`Thread em `:'')+nomeConversa(channel),itens};
  }
  const nav=t.closest('[data-sel]'), sel=nav?.dataset.sel;
  if(!sel) return null;
  if(sel.startsWith('rotina:') && D.rotinas?.[sel.slice(7)]) return {el:nav,titulo:D.rotinas[sel.slice(7)].nome,itens:itensRotina(D.rotinas[sel.slice(7)])};
  if(sel.startsWith('p:')) return {el:nav,titulo:infoPessoa(sel.slice(2)).nome,itens:itensPessoa(sel.slice(2))};
  return NAV_DIREITO[sel]?{el:nav,titulo:sel==='lista:adiados'?T`Trazer de volta agora`:'',itens:NAV_DIREITO[sel]()}:null;
}
document.addEventListener('contextmenu',e=>{
  const t=e.target instanceof Element?e.target:null, sel=getSelection();
  if(!t || t.closest('input,textarea,select,[contenteditable],dialog,#pal,#lb,#bv,#emo,#men,#toast')) return;
  if(t.closest('#menu')){ e.preventDefault(); return; }
  if(!sel.isCollapsed && sel.toString().trim() && sel.containsNode(t,true)) return;
  const m=menuDireito(t);
  if(!m || (m.itens && !m.itens.length)) return;
  e.preventDefault();
  // pela tecla de menu o evento não traz o botão direito: o menu abre embaixo do item e leva o foco
  const mouse=e.button===2;
  if(!mouse) UI.teclado=true;
  if(m.abrir) m.abrir(); else abrirMenu(m.el,m.itens,m.titulo);
  if(mouse) posicionarPop($('#menu'),e.clientX,e.clientY);
});
