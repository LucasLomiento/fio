"use strict";
// Uma tarefa é um trabalho: as partes dela são itens, que você marca um a um e põe na ordem que quiser.
// Marcar tudo não conclui nada: quem conclui é você, na bolinha ao lado do título.
function ehTrabalho(i){ return ['tarefas','prometeu'].includes(i.tipo); }
function podeItens(i){ return ehTrabalho(i) && /^(tar|local):/.test(i.key); }   // a promessa que o Claude ainda não leu não tem onde guardar
function contaItens(i){ const l=i.itens||[]; return {n:l.length,feitos:l.filter(x=>x.feito).length}; }
function tudoFeito(i){ const {n,feitos}=contaItens(i); return n>0 && n===feitos; }
function textoProgresso(i){ const {n,feitos}=contaItens(i); return n?T`${feitos} de ${n}`:''; }
// para o Claude, com as mesmas palavras de fio/itens.py
function itensEmTexto(i){
  const lista=sim=>(i.itens||[]).filter(x=>!!x.feito===sim).map(x=>x.texto).join('; '), f=lista(true), a=lista(false);
  return [f&&'feito: '+f,a&&'falta: '+a].filter(Boolean).join(' · ');
}
// Os que o Claude pôs e você ainda não viu. Abrir o cartão conta como ver, mas o selo fica até ele fechar.
function itensNovos(i){ return (i.itens||[]).filter(x=>x.novo || (UI.itensNovos?.key===i.key && UI.itensNovos.ids.includes(x.id))); }
function seloIncerto(motivo){ return motivo?`<span class="tag-novo incerto" title="${esc(motivo)}">${T`Incerto`}</span>`:''; }
function seloNovos(i){
  const duvida=i.fechado?'':seloIncerto(i.incerto), n=i.fechado?0:itensNovos(i).filter(x=>!x.feito).length;
  // criada agora de "Parece que você assumiu": o título e os itens ainda estão chegando
  if(i.oferta && D.ocupado?.['of:'+i.oferta]) return ` <span class="spin" role="status" title="${T`O Claude está lendo a conversa…`}"></span>`;
  return duvida+(n?`<span class="tag-novo">${n===1?T`1 item novo`:T`${n} itens novos`}</span>`:'');
}
function verItens(key){
  const novos=(tarefaViva(key)?.itens||[]).filter(x=>x.novo);
  if(!novos.length || feito(key)){ if(UI.itensNovos?.key!==key) UI.itensNovos=null; return; }
  UI.itensNovos={key,ids:novos.map(x=>x.id)};
  for(const x of novos) delete x.novo;
  send({action:'item',key,op:'visto'});
}

// ---------- o que aparece ----------
function bolinha(i){
  const prometi=i.tipo==='prometeu', pronto=tudoFeito(i);
  return `<button class="marcar-fila ${i.tipo}${pronto?' pronto':''}" data-it="concluir" aria-label="${T`Concluir ${esc(i.texto)}`}"
    title="${pronto?T`Tudo pronto: marque para concluir`:prometi?T`Marcar como entregue`:T`Marcar como feita`}">${ICON.check}</button>`;
}
// os três pontinhos da linha: o mesmo menu do botão direito
function botaoMais(i){
  return podeItens(i) && !i.fechado?`<button class="btn ghost sm icon mais-tarefa" data-it="menu" data-foco="mais:${esc(i.key)}" title="${T`Mais ações`}" aria-label="${T`Mais ações para ${esc(i.texto)}`}">${ICON.dots}</button>`:'';
}
function barraItens(i){ const {n,feitos}=contaItens(i); return `<span class="barra-itens"><i style="width:${n?Math.round(100*feitos/n):0}%"></i></span>`; }
function miniProgresso(i){ return i.itens?.length?`<span class="mini-itens${tudoFeito(i)?' tudo':''}">${barraItens(i)}${textoProgresso(i)}</span>`:''; }
function progressoItens(i){
  if(!i.itens?.length) return '';
  const pronto=tudoFeito(i);
  return `<div class="prog-itens${pronto?' tudo':''}">${barraItens(i)}<span>${textoProgresso(i)}${pronto&&!i.fechado?T` · tudo pronto, marque a bolinha para concluir`:''}</span></div>`;
}
const PEGA='<svg viewBox="0 0 10 16" aria-hidden="true"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg>';
function campoItem(valor,rotulo){
  return `<input class="campo-item" data-foco="campo-item" maxlength="200" autocomplete="off" placeholder="${rotulo}" aria-label="${rotulo}" value="${esc(valor)}">`;
}
function provaItem(x){
  return x.feito&&x.prova?.channel?`<button class="btn sm ghost icon" ${attrAlvo(alvoOrigem(null,x.prova))} title="${esc(provaTxt(x.prova))}" aria-label="${T`Ver a mensagem`}">${ICON.ext}</button>`:'';
}
function linhaItem(x,novos){
  const parado=x.provisorio?' disabled':'', id=esc(x.id), fazendo=!!x.fazendo && !x.feito;
  if(UI.campoItem?.id===x.id) return `<div class="sub-item" data-n="${id}"><span class="pega"></span><span class="caixa-item"></span>${campoItem(UI.campoItem.texto,T`Texto do item`)}</div>`;
  return `<div class="sub-item${x.feito?' feito':''}${fazendo?' fazendo':''}" data-n="${id}">
    <button class="pega" data-foco="pega:${id}"${parado} title="${T`Arraste para mudar a ordem`}" aria-label="${T`Mover ${esc(x.texto)}: use as setas para cima e para baixo`}">${PEGA}</button>
    <button class="marca-item" role="checkbox" aria-checked="${!!x.feito}" data-it="item" data-op="feito" data-foco="item:${id}"${parado}
      ${x.feito&&x.prova?`title="${T`A IA marcou este item com base na conversa`}"`:''}><span class="caixa-item">${ICON.check}</span>
      <span class="texto-item">${esc(x.texto)}${!x.feito && novos.includes(x)?`<span class="tag-novo">${T`novo`}</span>`:''}</span></button>
    <span class="acoes-item">${x.feito?provaItem(x):`<button class="btn sm btn-fazendo" data-it="item" data-op="fazendo" data-foco="faz:${id}" aria-pressed="${fazendo}"${parado}
      title="${fazendo?T`Voltar para a fazer`:T`Marcar que você começou`}"><span class="dot"></span>${T`Fazendo`}</button>`}
      <button class="btn ghost sm icon" data-it="item" data-op="menu" data-foco="menu:${id}"${parado} title="${T`Mais ações`}" aria-label="${T`Mais ações para ${esc(x.texto)}`}">${ICON.dots}</button></span></div>`;
}
function listaItens(i){
  if(!podeItens(i)) return '';
  const novos=itensNovos(i), aqui=UI.campoItem?.key===i.key;
  if(UI.campoItem && !aqui) UI.campoItem=null;
  return `${progressoItens(i)}<div class="subs-itens" role="group" aria-label="${T`Itens`}">${(i.itens||[]).map(x=>linhaItem(x,novos)).join('')}</div>
    ${aqui&&!UI.campoItem.id?`<div class="mais-item">${ICON.plus}${campoItem(UI.campoItem.texto,T`O que falta fazer?`)}</div>`
      :`<button class="mais-item" data-it="item" data-op="abrir" data-foco="mais-item">${ICON.plus}<span>${T`Adicionar item`}</span></button>`}`;
}
// o que ficou com outra pessoa no mesmo trabalho
function comOutrasPessoas(i){
  const c=i.c;
  if(!c?.analise || c.notas || (UI.quadros && UI.sel==='lista:agora' && !UI.buscaFila)) return '';   // o quadro da conversa já mostra
  const mesma=o=>c.k?.includes(':') || (!!o?.ts && (o.ts===i.o?.ts || (!!i.alvo.thread && o.thread_ts===i.alvo.thread)));
  const deles=[...(c.analise.outros||[]).filter(x=>!feito(chaveTar(c.k,x))),
    ...(c.analise.aguardando_de||[]).filter(x=>!feito(chaveAg(c.k,x))).map(x=>({...x,texto:x.o_que}))].filter(x=>mesma(x.origem));
  return deles.length?`<div class="sub-fila">${T`Com outras pessoas`}</div><div class="deles-itens">${deles.slice(0,6).map(x=>outraNoQuadro(c,x)).join('')}</div>`:'';
}
// O que o Claude não conseguiu saber (o pedido veio num áudio, por exemplo): some quando você confirma ou muda o título
function avisoIncerto(i){
  return i.incerto?`<div class="aviso-incerto"><p>${esc(i.incerto)}</p><div class="row"><button class="btn sm" data-it="certa" title="${T`Tira o aviso de Incerto`}">${ICON.check} ${T`Está certo`}</button>
    ${podeItens(i)?`<button class="btn sm" data-it="editar-tarefa">${ICON.pen} ${T`Corrigir`}</button>`:''}</div></div>`:'';
}
function confirmarTarefa(i){
  const motivo=i.incerto, por=m=>{ const t=tarefaViva(i.key); if(t) t.incerto=m; send({action:'tarefa_certa',key:i.key,...(m?{motivo:m}:{})}); render(D); };
  por(''); guardarVolta(i.texto,()=>por(motivo));
}
// À esquerda, o que fazer; à direita, o que explica o pedido. Numa tela estreita, um embaixo do outro.
function detalheTrabalho(i,{inline,msg,resumo,historico,falta,outras,abrir}){
  const fazendo=!!fazendoDesde(i), pessoal=i.kind==='pessoal', lembrar=D.tem_lembrete && i.prazo && (i.chave||pessoal);
  const acoes=`<div class="row acoes-trabalho">
    ${i.pedido?`<button class="btn sm primary" data-it="abrir">${ICON.thread} ${i.alvo.thread?T`Responder na thread`:T`Responder`}</button>
      <button class="btn ghost sm" data-it="respondido" title="${T`Tira só o aviso de resposta. A tarefa continua.`}">${ICON.check} ${T`Já respondi`}</button>`:''}
    <button class="btn sm btn-fazendo" data-it="fazendo" aria-pressed="${fazendo}" title="${fazendo?T`Voltar para a fazer`:T`Marcar que você começou`}"><span class="dot"></span>${T`Fazendo`}</button>
    ${botaoFoco(i)}<button class="btn ghost sm" data-it="adiar">${ICON.clock} ${T`Adiar`}</button>${botaoProjeto(i)}
    ${lembrar?`<button class="btn ghost sm" data-lembrar="${esc(i.key)}" title="${T`Lembrar no sino da barra`}">${ICON.sino} ${T`Lembrar`}</button>`:''}
    ${podeItens(i)?`<button class="btn ghost sm" data-it="editar-tarefa">${ICON.pen} ${T`Editar`}</button>`:''}${i.pedido?'':abrir}</div>`;
  return `<div class="det-fila trabalho${inline?' interno':''}" data-item="${esc(i.key)}">
    ${inline?'':`<div class="titulo-trabalho">${bolinha(i)}<h2>${esc(i.texto)}${seloNovos(i)}</h2></div><div class="info-fila">
      <span class="quando ${i.pi.cls}">${i.prazo?ICON.cal:ICON.clock}${esc(i.rotulo)}</span><span>${esc(i.meta)}</span></div>`}
    ${avisoIncerto(i)}${acoes}${inline&&DENTRO?'':escolhaProjeto(i)}${falta}
    <div class="corpo-trabalho"><div class="esq-trabalho">${i.passo?`<div class="sub-fila">${T`Próximo passo`}</div><div class="passo-pessoal">${esc(i.passo)}</div>`:''}
      ${listaItens(i)}</div>
    <div class="lado-trabalho">${resumo?`<div class="sub-fila">${T`Resumo da conversa`}</div><div>${esc(resumo)}</div>`:''}${msg}
      <div class="sub-fila">${T`Histórico`}</div><div class="etapas-fila">${historico}</div>${comOutrasPessoas(i)}
      ${outras.length?`<div class="sub-fila">${T`Da mesma mensagem`}</div>${outras.map(x=>linkFila(x)).join('')}`:''}</div></div></div>`;
}
// o prazo por extenso, no cartão aberto: "segunda, 04/01" e quanto falta
function entregaTrabalho(i){
  if(!i.prazo) return '';
  const hora=i.prazo.includes('T'), d=new Date(hora?i.prazo:i.prazo+'T12:00');
  if(isNaN(d)) return '';
  const dia=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()), dias=Math.round((dia(d)-dia(new Date()))/86400000);
  const falta=dias<0?(dias===-1?T`atrasada 1 dia`:T`atrasada ${-dias} dias`):dias===0?(i.pi.cls==='late'?T`o horário já passou`:T`é hoje`):dias===1?T`é amanhã`:T`faltam ${dias} dias`;
  return `<span class="entrega ${i.pi.cls}">${ICON.cal}<span><b>${esc(DIAS[d.getDay()]+', '+diaMes(d))}${hora?' '+esc(hhmm(d.getTime()/1000)):''}</b><small>${esc(falta)}</small></span></span>`;
}

// ---------- mexer ----------
// A tela muda na hora; o que foi guardado chega logo depois, com o número certo do que você acabou de criar.
let provisorios=0;
function tarefaViva(key){
  if(D.pessoais?.[key]) return D.pessoais[key];
  for(const [k,c] of Object.entries(D.seguidas||{})) for(const t of c.analise?.tarefas||[]) if(chaveTar(k,t)===key) return t;
  return null;
}
function itemVivo(key,id){ return tarefaViva(key)?.itens?.find(x=>String(x.id)===String(id)); }
function mexerItem(key,op,dados,mudar){
  const t=tarefaViva(key); if(!t) return;
  send({action:'item',key,op,...dados});
  t.itens=mudar((t.itens||[]).map(x=>({...x})));
  $('#main')._html=null;
  render(D);
}
function marcarItem(key,id,muda,quieto){
  const x=itemVivo(key,id); if(!x) return;
  const antes={feito:!!x.feito,fazendo:!!x.fazendo}, comecou=!!muda.fazendo && !D.andamento?.[key];
  if(comecou) (D.andamento||(D.andamento={}))[key]=agora();   // começar uma parte é começar o trabalho
  mexerItem(key,'marcar',{item:x.id,...muda},l=>{
    const y=l.find(y=>y.id===x.id);
    delete y.novo; delete y.prova;
    if('feito' in muda){ y.feito=muda.feito?agora():null; if(muda.feito) y.fazendo=null; }
    if('fazendo' in muda){ y.fazendo=muda.fazendo?agora():null; if(muda.fazendo) y.feito=null; }
    return l;
  });
  if(!quieto) guardarVolta(x.texto,()=>{
    if(comecou && D.andamento?.[key]){ delete D.andamento[key]; send({action:'etapa',key,fazendo:false}); }
    marcarItem(key,x.id,antes,true);
  });
}
function adicionarItem(key,texto){
  texto=texto.trim().replace(/\s+/g,' '); if(!texto) return;
  mexerItem(key,'novo',{texto},l=>[...l,{id:'p'+(++provisorios),texto,feito:null,fazendo:null,provisorio:true}]);
  guardarVolta(texto,()=>{ const x=(tarefaViva(key)?.itens||[]).filter(x=>x.texto===texto && !x.provisorio).at(-1); if(x) tirarItem(key,x.id,true); });
}
function reescreverItem(key,id,texto,quieto){
  texto=texto.trim().replace(/\s+/g,' ');
  const x=itemVivo(key,id); if(!x || !texto || texto===x.texto) return;
  const antes=x.texto;
  mexerItem(key,'texto',{item:x.id,texto},l=>{ const y=l.find(y=>y.id===x.id); y.texto=texto; delete y.novo; return l; });
  if(!quieto) guardarVolta(antes,()=>reescreverItem(key,x.id,antes,true));
}
function tirarItem(key,id,quieto){
  const l=tarefaViva(key)?.itens||[], pos=l.findIndex(x=>String(x.id)===String(id)), x=l[pos]; if(!x) return;
  mexerItem(key,'tirar',{item:x.id},l=>l.filter(y=>y.id!==x.id));
  if(!quieto) toast(T`Item tirado`,[{t:T`Desfazer`,nome:x.texto,vale:()=>!itemVivo(key,x.id),
    fn:()=>mexerItem(key,'voltar',{item:x.id},l=>l.toSpliced(pos,0,x))}]);
}
function ordenarItens(key,ids,quieto){
  const antes=(tarefaViva(key)?.itens||[]).map(x=>x.id), nova=antes.filter(n=>ids.includes(n)).sort((a,b)=>ids.indexOf(a)-ids.indexOf(b)).concat(antes.filter(n=>!ids.includes(n)));
  if(nova.join()===antes.join()) return;
  mexerItem(key,'ordem',{ids:nova.filter(n=>typeof n==='number')},l=>nova.map(n=>l.find(x=>x.id===n)));
  if(!quieto) guardarVolta(T`a ordem dos itens`,()=>ordenarItens(key,antes,true));
}
function abrirCampoItem(key,id=null,texto=''){
  UI.campoItem={key,id,texto};
  $('#main')._html=null; render(D);
  const el=$('.campo-item'); el?.focus({preventScroll:true}); el?.select(); el?.scrollIntoView({block:'nearest'});
}
// Enter guarda e já abre o próximo; sair do campo guarda e fecha; Esc desiste.
function fecharCampoItem(guardar,continuar){
  const c=UI.campoItem; if(!c) return;
  UI.campoItem=guardar && continuar && !c.id && c.texto.trim()?{...c,texto:''}:null;
  if(guardar && c.texto.trim()) c.id?reescreverItem(c.key,c.id,c.texto):adicionarItem(c.key,c.texto);
  $('#main')._html=null; render(D);
  if(!UI.campoItem && continuar) $(c.id?`[data-foco="item:${CSS.escape(String(c.id))}"]`:'[data-foco="mais-item"]')?.focus({preventScroll:true});
}
function acaoDoItem(key,el){
  const op=el.dataset.op, id=el.closest('.sub-item')?.dataset.n, x=id && itemVivo(key,id);
  if(op==='abrir') return abrirCampoItem(key);
  if(!x) return;
  if(op==='feito') marcarItem(key,x.id,{feito:!x.feito});
  else if(op==='fazendo') marcarItem(key,x.id,{fazendo:!x.fazendo});
  else if(op==='menu') abrirMenu(el,[{t:T`Editar`,ic:ICON.pen,fn:()=>abrirCampoItem(key,x.id,x.texto)},{t:T`Tirar da lista`,ic:ICON.x,fn:()=>tirarItem(key,x.id)}]);
}
document.addEventListener('input',e=>{ if(e.target.matches?.('.campo-item') && UI.campoItem) UI.campoItem.texto=e.target.value; });
// Sair do campo guarda. Redesenhar a tela também tira o foco, mas ele volta logo; e, saindo com um clique, a tela só
// muda depois dele, para o botão clicado não ser trocado no meio.
let apertado=false;
for(const tipo of ['pointerdown','pointerup','pointercancel']) document.addEventListener(tipo,()=>{ apertado=tipo==='pointerdown'; },true);
document.addEventListener('focusout',e=>{
  if(!e.target.matches?.('.campo-item')) return;
  const saiu=()=>setTimeout(()=>{ if(UI.campoItem && document.hasFocus() && !document.activeElement?.matches('.campo-item')) fecharCampoItem(true); });
  if(apertado) document.addEventListener('pointerup',saiu,{once:true}); else saiu();
});
document.addEventListener('keydown',e=>{
  const t=e.target;
  if(movendo && e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); soltarLinha(false); return; }
  if(t.matches?.('.campo-item')){
    if(e.isComposing || !['Enter','Escape'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    fecharCampoItem(e.key==='Enter',true);
  }else if(t.matches?.('.pega') && ['ArrowUp','ArrowDown'].includes(e.key)){
    e.preventDefault(); e.stopPropagation();
    const key=t.closest('[data-item]').dataset.item, ids=(tarefaViva(key)?.itens||[]).map(x=>x.id);
    const de=ids.findIndex(n=>String(n)===t.closest('.sub-item').dataset.n), para=de+(e.key==='ArrowUp'?-1:1);
    if(de<0 || para<0 || para>=ids.length) return;
    [ids[de],ids[para]]=[ids[para],ids[de]];
    ordenarItens(key,ids);
  }
},true);

// ---------- arrastar pelos pontinhos ----------
// A linha segue o ponteiro e as outras abrem espaço. A tela não é redesenhada até soltar (o que chegar espera).
let movendo=null;
function rolagemDe(el){ return el.closest('.home,#rbody'); }
document.addEventListener('pointerdown',e=>{
  const pega=e.target.closest?.('.pega:enabled');
  if(!pega || e.button || movendo) return;
  const linha=pega.closest('.sub-item'), linhas=[...linha.parentElement.children], rolo=rolagemDe(linha);
  if(linhas.length<2) return;
  movendo={pega,linha,linhas,rolo,y0:e.clientY,s0:rolo?.scrollTop||0,de:linhas.indexOf(linha),para:linhas.indexOf(linha),
    z:parseFloat(document.body.style.zoom)||1,topos:linhas.map(l=>l.offsetTop),alturas:linhas.map(l=>l.offsetHeight),
    key:linha.closest('[data-item]').dataset.item,y:e.clientY};
  pega.setPointerCapture?.(e.pointerId);
  linha.classList.add('movendo'); linha.parentElement.classList.add('arrumando');
});
function moverLinha(){
  const m=movendo, {de,topos,alturas}=m;
  const dy=(m.y-m.y0)/m.z+(m.rolo?.scrollTop||0)-m.s0, alto=topos[de]+dy, baixo=alto+alturas[de];
  // troca de lugar quando a borda que vai na frente passa do meio da outra linha
  m.para=m.linhas.filter((l,n)=>n!==de && topos[n]+alturas[n]/2<(n<de?alto:baixo)).length;
  m.linha.style.transform=`translateY(${dy}px)`;
  m.linhas.forEach((l,n)=>{ if(n!==de) l.style.transform=n>de && n<=m.para?`translateY(${-alturas[de]}px)`:n<de && n>=m.para?`translateY(${alturas[de]}px)`:''; });
}
document.addEventListener('pointermove',e=>{
  if(!movendo) return;
  movendo.y=e.clientY;
  const r=movendo.rolo?.getBoundingClientRect();
  if(r){ if(e.clientY<r.top+36) movendo.rolo.scrollTop-=10; else if(e.clientY>r.bottom-36) movendo.rolo.scrollTop+=10; }
  moverLinha();
});
function soltarLinha(valeu){
  const m=movendo; if(!m) return;
  movendo=null;
  m.linha.classList.remove('movendo'); m.linha.parentElement?.classList.remove('arrumando');
  for(const l of m.linhas) l.style.transform='';
  if(m.depois) D=m.depois;
  const ids=m.linhas.map(l=>itemVivo(m.key,l.dataset.n)?.id).filter(n=>n!==undefined), [id]=ids.splice(m.de,1);
  if(valeu && m.para!==m.de && id!==undefined){ ids.splice(m.para,0,id); ordenarItens(m.key,ids); }
  else if(m.depois) render(D);
}
document.addEventListener('pointerup',()=>soltarLinha(true));
// perdeu o ponteiro (outra janela na frente, o Slack trocou de aba): a tela não pode ficar esperando para sempre
for(const tipo of ['pointercancel','lostpointercapture']) document.addEventListener(tipo,()=>soltarLinha(false));
window.addEventListener('blur',()=>soltarLinha(false));
