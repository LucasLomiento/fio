"use strict";
// A versão é a última mensagem conhecida, inclusive quando duas cobranças
// da mesma pessoa fazem parte da mesma sequência de mensagens.
function ultimaCobranca(i){ return i.x?.ultima_ts||i.x?.ts||i.ultima_ts||null; }
function adiadosTodos(){
  if(!Object.values(D.adiados||{}).some(a=>a.ate>agora())) return [];
  const grupo=(tipo,itens)=>itens.filter(pedidoAdiado).map(i=>{
    const item=itemFila(tipo,i), a=D.adiados[i.key];
    return {...item,retorno:a.ate,tituloAdiar:a.titulo||item.texto};
  });
  const tarefas=todasTarefas().filter(t=>t.tipo!=='prometi'&&!feito(t.key)&&adiado(t.key))
    .map(t=>({...t,alvo:alvoTarefa(t)}));
  return [...grupo('precisa',precisaTodos()),...grupo('prometeu',promessasTodas()),
    ...grupo('outros',outrosTodos()),...grupo('tarefas',tarefas)].sort((a,b)=>a.retorno-b.retorno);
}
function voltaQuando(t){
  const dia=new Date(t*1000), depois=new Date();
  depois.setDate(depois.getDate()+2);
  depois.setHours(0,0,0,0);
  return dia>=depois?diaCurto(dia)+' às '+hhmm(t):quandoFuturo(t);
}
function avisoAdiados(lista){
  if(!lista.length) return '';
  const riscos=lista.filter(i=>i.pi.cls==='late' || riscoAdiamento(i,i.retorno)).length;
  const txt=lista.length===1?'1 item adiado':lista.length+' itens adiados';
  const volta=lista.length===1?'volta ':'o primeiro volta ';
  return `<button class="aviso-adiados btn sm ghost" data-sel="lista:adiados">${ICON.clock}
    <span>${txt} · ${volta}${esc(voltaQuando(lista[0].retorno))}${riscos?` <span class="warn"> · ${riscos} ${riscos===1?'volta':'voltam'} após o prazo</span>`:''}</span>${ICON.chev}</button>`;
}
function riscoAdiamento(i,ate){
  const p=i.pi||prazoInfo(i.prazo);
  return !!i.prazo && p.cls!=='late' && ate*1000>=p.ord;
}
function opcoesAdiar(i){
  const agora_=agora(), ops=[{t:'Daqui a 1 hora', ate:Math.ceil((agora_+3600)/60)*60}];
  const prazo=prazoInfo(i.prazo).ord/1000;
  if(i.prazo?.includes('T') && prazo>agora_+1860 && prazo<9e12)
    ops.push({t:'30 min antes do prazo',ate:prazo-1800});
  const d=new Date(), h=d.getHours();
  if(h<17){
    d.setHours(h<13?14:18,0,0,0);
    ops.push({t:'Hoje às '+hhmm(d.getTime()/1000),ate:d.getTime()/1000});
  }
  const fim=situacaoAgenda()==='ok' && reunioesLocais().filter(r=>!r.pessoa && r.ini<=agora_ && agora_<r.fim).reduce((v,r)=>Math.max(v,r.fim),0);
  if(fim>agora_) ops.push({t:'Depois da reunião',ate:fim});
  for(const {t,quando} of retornosRapidos()) ops.push({t,ate:quando});
  return ops.filter((o,j)=>ops.findIndex(x=>Math.abs(x.ate-o.ate)<60)===j);
}
function gravarAdiamentos(itens){
  const adiados=D.adiados??={};
  for(const {key,ate,...a} of itens){
    if(ate==null) delete adiados[key];
    else adiados[key]={ate,...a};
  }
  send({action:'adiar',itens});
  render(D);
}
function adiarAcoes(alvos,ate){
  if(!alvos.length) return;
  if(ate<=agora()){ toast('Escolha um horário futuro.'); return; }
  const antes=alvos.map(i=>({key:i.key,...(D.adiados?.[i.key]||{ate:null})}));
  gravarAdiamentos(alvos.map(i=>({key:i.key,ate,titulo:i.tituloAdiar||i.tituloFila||i.texto,n:i.n||0,ts:ultimaCobranca(i)})));
  const frase=alvos.length===1?'Volta ':'Voltam '+alvos.length+' itens ';
  toast(frase+voltaQuando(ate),[{t:'Desfazer',fn:()=>{
    const vigentes=antes.filter(a=>D.adiados?.[a.key]?.ate===ate);
    if(vigentes.length) gravarAdiamentos(vigentes);
  }}]);
}
function desadiar(key){
  const a=D.adiados?.[key];
  if(!a) return;
  gravarAdiamentos([{key,ate:null}]);
  toast('De volta em Agora',[{t:'Ver item',fn:()=>irItem(key)}]);
}
function adiarParaAmanha(){ adiarAcoes(paraFechar(filaAgora()),retornoEm()); }
function menuAdiar(el,i){
  const ops=opcoesAdiar(i).map(o=>{
    const risco=riscoAdiamento(i,o.ate);
    return {t:o.t,ic:ICON.clock,d:risco?'Após o prazo':o.ate<limitesDia().fim?hhmm(o.ate):diaCurto(o.ate),
      confirmar:risco?'Adiar mesmo assim':'',fn:()=>adiarAcoes([i],o.ate)};
  });
  ops.push('-',{t:'Escolher dia e hora…',ic:ICON.cal,fn:()=>escolherRetorno(i)});
  abrirMenu(el,ops,i.prazo?'Adiar · '+prazoInfo(i.prazo).txt:'Adiar até…');
}

const dialogoRetorno=$('#escolher-retorno');
const dataRetorno=$('#retorno-data'), horaRetomar=$('#retorno-hora');
let itemRetorno=null;
function escolherRetorno(i,lembrar=null){
  itemRetorno={...i,lembrar};
  $('#titulo-retorno').textContent=lembrar?'Conferir resposta':'Adiar até';
  const ts=i.retorno>agora()?i.retorno:Math.ceil((agora()+3600)/900)*900;
  $('#item-retorno').textContent=i.tituloFila||i.texto||i.tituloAdiar;
  $('#fechar-retorno').innerHTML=ICON.x;
  dataRetorno.value=diaLocal(new Date(ts*1000));
  horaRetomar.value=hhmm(ts);
  pintarRetorno();
  dialogoRetorno.showModal();
}
function pintarRetorno(){
  const i=itemRetorno;
  if(!i) return;
  for(const b of $$('[data-dia]',dialogoRetorno)){
    b.hidden=b.dataset.dia==='segunda' && new Date().getDay()===0;
    b.setAttribute('aria-pressed',String(!b.hidden && dataRapida(b.dataset.dia)===dataRetorno.value));
  }
  const data=new Date(dataRetorno.value+'T'+horaRetomar.value);
  const ate=data.getTime()/1000;
  const erro=!Number.isFinite(ate)?'Informe o dia e a hora.':
    (diaLocal(data)!==dataRetorno.value||hhmm(ate)!==horaRetomar.value)?'Esse horário não existe neste dia no seu fuso.':
    ate<=agora()?'Escolha um horário futuro.':'';
  const risco=!erro&&riscoAdiamento(i,ate);
  $('#info-retorno').textContent=erro||[cidadeFuso(fusoLocal())+' · '+hhmm(ate),compararHora(ate)].filter(Boolean).join(' / ');
  $('#info-retorno').className=erro?'err':'muted';
  $('#prazo-retorno').textContent=i.lembrar?'Se ninguém responder até lá, o Fio avisa só você. Nenhuma mensagem será enviada.':risco?'A volta fica depois do vencimento. O prazo continua '+prazoInfo(i.prazo).txt+'.':
    i.prazo?'O prazo continua '+prazoInfo(i.prazo).txt+'.':'A pendência volta para Agora na hora escolhida.';
  $('#prazo-retorno').className=risco?'warn':'muted';
  $('#confirmar-retorno').disabled=!!erro;
  $('#confirmar-retorno').textContent=i.lembrar?'Criar lembrete':risco?'Adiar mesmo assim':i.retorno?'Salvar horário':'Adiar';
  return erro?null:ate;
}
for(const b of $$('[data-dia]',dialogoRetorno)) b.onclick=()=>{
  dataRetorno.value=dataRapida(b.dataset.dia);
  pintarRetorno();
};
dialogoRetorno.oninput=pintarRetorno;
$('#cancelar-retorno').onclick=$('#fechar-retorno').onclick=()=>dialogoRetorno.close();
$('#confirmar-retorno').onclick=()=>{
  const ate=pintarRetorno();
  if(!ate) return;
  const i=itemRetorno;
  dialogoRetorno.close();
  if(i.lembrar){ i.lembrar(ate); return; }
  const atual=(i.retorno?adiadosTodos():filaAgora()).find(x=>x.key===i.key);
  if(!atual || ultimaCobranca(atual)!==ultimaCobranca(i) || atual.prazo!==i.prazo){
    toast('A pendência mudou. Confira antes de adiar.'); return;
  }
  adiarAcoes([i],ate);
};

function renderAdiados(M){
  const lista=adiadosTodos();
  let grupo='';
  const linhas=lista.map(i=>{
    const dia=diaRotulo(i.retorno);
    const cab=grupo!==dia?`<div class="rotulo-fio">${esc(dia)}</div>`:'';
    grupo=dia;
    const risco=riscoAdiamento(i,i.retorno);
    const meta=[i.onde,i.quem,compararHora(i.retorno)].filter(Boolean).join(' · ');
    const info=`<span>${esc(i.tituloFila||i.texto)}</span><small>${esc(meta)}</small>`;
    return cab+`<div class="linha-adiado"><time class="quando">${hhmm(i.retorno)}</time>
      <div>${i.alvo.channel?`<button class="texto-fila" ${attrAlvo(i.alvo)} title="Abrir a conversa">${info}</button>`:`<div class="texto-fila">${info}</div>`}
      ${i.prazo?`<small class="${risco?'warn':i.pi.cls}">${risco?'Volta após o prazo · ':''}${esc(i.pi.txt)}</small>`:''}
      <div class="row"><button class="btn sm ghost" data-readiar="${esc(i.key)}">${ICON.clock} Mudar horário</button>
      <button class="btn sm" data-desadiar="${esc(i.key)}">Trazer de volta</button></div></div></div>`;
  }).join('');
  manterRolagem(M,()=>{ M.innerHTML=`<div class="home"><div class="titulo-fila"><h2>Adiados</h2><span class="muted">${lista.length}</span></div>
    ${lista.length?`<p class="muted">Pedidos voltam antes do horário se houver nova cobrança.</p>${linhas}`:
      '<div class="sem-itens">Nada adiado. <button class="btn sm ghost" data-sel="lista:agora">Ver Agora</button></div>'}</div>`; });
}
