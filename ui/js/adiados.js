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
  return [...juntarPedidos([...grupo('precisa',precisaTodos()),...grupo('prometeu',promessasTodas()),...grupo('tarefas',tarefas)]),
    ...grupo('outros',outrosTodos())].sort((a,b)=>a.retorno-b.retorno);
}
function voltaQuando(t){
  const dia=new Date(t*1000), depois=new Date();
  depois.setDate(depois.getDate()+2);
  depois.setHours(0,0,0,0);
  return dia>=depois?T`${diaCurto(dia)} às ${hhmm(t)}`:quandoFuturo(t);
}
function avisoAdiados(lista){
  if(!lista.length) return '';
  const riscos=lista.filter(i=>i.pi.cls==='late' || riscoAdiamento(i,i.retorno)).length;
  const txt=lista.length===1?T`1 item adiado`:T`${lista.length} itens adiados`;
  const volta=lista.length===1?T`volta `:T`o primeiro volta `;
  return `<button class="aviso-adiados btn sm ghost" data-sel="lista:adiados">${ICON.clock}
    <span>${txt} · ${volta}${esc(voltaQuando(lista[0].retorno))}${riscos?` <span class="warn"> · ${riscos===1?T`1 volta após o prazo`:T`${riscos} voltam após o prazo`}</span>`:''}</span>${ICON.chev}</button>`;
}
function riscoAdiamento(i,ate){
  const p=i.pi||prazoInfo(i.prazo);
  return !!i.prazo && p.cls!=='late' && ate*1000>=p.ord;
}
function antesDoPrazo(i){
  if(!i.prazo?.includes('T')) return;
  const prazo=Date.parse(i.prazo)/1000;
  const min=[30,10,5,1].find(n=>prazo-(n*60)>agora()+60);
  if(min) return {t:T`${min} min antes do prazo`,ate:prazo-min*60};
}
function opcoesAdiar(i){
  const agora_=agora(), ops=[{t:T`Daqui a 1 hora`, ate:Math.ceil((agora_+3600)/60)*60}];
  const antes=antesDoPrazo(i);
  if(antes){
    if(riscoAdiamento(i,ops[0].ate)) ops.unshift(antes);
    else ops.push(antes);
  }
  const d=new Date(), h=d.getHours(), rapidos=retornosRapidos();
  // De madrugada e antes do turno da noite, "Hoje às" vem do início do intervalo.
  if(h<17 && !new Date(rapidos[0].quando*1000).toDateString()===new Date().toDateString()){
    d.setHours(h<13?14:18,0,0,0);
    ops.push({t:T`Hoje às ${hhmm(d.getTime()/1000)}`,ate:d.getTime()/1000});
  }
  const fim=situacaoAgenda()==='ok' && reunioesLocais().filter(r=>r.ini<=agora_ && agora_<r.fim).reduce((v,r)=>Math.max(v,r.fim),0);
  if(fim>agora_) ops.push({t:T`Depois da reunião`,ate:fim});
  for(const {t,quando} of rapidos) ops.push({t,ate:quando});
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
  if(ate<=agora()){ toast(T`Escolha um horário futuro.`); return; }
  const desfazer=adiarQuieto(alvos,ate);
  const frase=alvos.length===1?T`Volta `:T`Voltam ${alvos.length} itens `;
  toast(frase+voltaQuando(ate),[{t:T`Desfazer`,nome:alvos.length===1?alvos[0].tituloAdiar||alvos[0].texto:frase,vale:()=>alvos.some(i=>D.adiados?.[i.key]?.ate===ate),fn:desfazer}]);
}
// adia e devolve como desfazer
function adiarQuieto(alvos,ate){
  // a tarefa leva junto o pedido de resposta da mesma mensagem
  const todos=alvos.flatMap(i=>i.pedido?[i,{...i.pedido,tituloAdiar:i.tituloAdiar||i.texto}]:[i]);
  const antes=todos.map(i=>({key:i.key,...(D.adiados?.[i.key]||{ate:null})}));
  gravarAdiamentos(todos.map(i=>({key:i.key,ate,titulo:i.tituloAdiar||i.tituloFila||i.texto,n:i.n||0,ts:ultimaCobranca(i)})));
  return ()=>{
    const vigentes=antes.filter(a=>D.adiados?.[a.key]?.ate===ate);
    if(vigentes.length) gravarAdiamentos(vigentes);
  };
}
function desadiar(key){
  if(!D.adiados?.[key]) return;
  const pedido=adiadosTodos().find(i=>i.key===key)?.pedido?.key;
  const antes=[key,pedido].filter(k=>D.adiados[k]).map(k=>({key:k,...D.adiados[k]}));
  gravarAdiamentos(antes.map(a=>({key:a.key,ate:null})));
  toast(T`De volta às pendências`,[{t:T`Ver item`,fn:()=>irItem(key)},{t:T`Desfazer`,fn:()=>{
    const vigentes=antes.filter(a=>!D.adiados?.[a.key] && !feito(a.key) && a.ate>agora());
    if(vigentes.length) gravarAdiamentos(vigentes);
  }}]);
}
function menuAdiar(el,i){
  const ops=opcoesAdiar(i).map(o=>{
    const risco=riscoAdiamento(i,o.ate);
    return {t:o.t,ic:ICON.clock,d:risco?T`Após o prazo`:o.ate<limitesDia().fim?hhmm(o.ate):diaCurto(o.ate),
      confirmar:risco?T`Adiar mesmo assim`:'',fn:()=>adiarAcoes([i],o.ate)};
  });
  ops.push('-',{t:T`Escolher dia e hora…`,ic:ICON.cal,fn:()=>escolherRetorno(i)});
  abrirMenu(el,ops,i.prazo?T`Adiar · ${prazoInfo(i.prazo).txt}`:T`Adiar até…`);
}

const dialogoRetorno=$('#escolher-retorno');
const dataRetorno=$('#retorno-data'), horaRetomar=$('#retorno-hora');
let itemRetorno=null;
// O sino do computador é independente do prazo e dos avisos de resposta do Slack.
function lembrarTarefa(key){
  const tarefa=todasTarefas().find(t=>t.key===key);
  if(!D.tem_lembrete || !tarefa || feito(key)) return;
  const sugerido=tarefa.prazo?.includes('T')?tarefa.prazo:tarefa.prazo+'T09:00';
  escolherRetorno({...tarefa,sino:true,retorno:Date.parse(sugerido)/1000},ate=>{
    const atual=todasTarefas().find(t=>t.key===key);
    if(!atual || feito(key) || tarefa.texto!==atual.texto || tarefa.prazo!==atual.prazo){
      toast(T`A tarefa mudou. Confira antes de criar o lembrete.`); return;
    }
    send({action:'lembrar',texto:atual.texto,prazo:diaLocal(new Date(ate*1000))+'T'+hhmm(ate)});
  });
}
function escolherRetorno(i,lembrar=null){
  itemRetorno={...i,lembrar};
  $('#titulo-retorno').textContent=i.sino?T`Lembrar no sino`:lembrar?T`Conferir resposta`:T`Adiar até`;
  const padrao=Math.ceil((agora()+3600)/900)*900;
  const seguro=!lembrar && riscoAdiamento(i,padrao) && antesDoPrazo(i);
  const ts=i.retorno>agora()?i.retorno:seguro?.ate||padrao;
  $('#item-retorno').textContent=i.tituloFila||i.texto||i.tituloAdiar;
  $('#fechar-retorno').innerHTML=ICON.x;
  dataRetorno.value=diaLocal(new Date(ts*1000));
  horaRetomar.value=hhmm(ts);
  pintarRetorno();
  dialogoRetorno.showModal();
  $('.corpo-editor',dialogoRetorno).scrollTop=0;
}
function pintarRetorno(){
  const i=itemRetorno;
  if(!i) return;
  for(const b of $$('[data-dia]',dialogoRetorno)){
    b.hidden=b.dataset.dia==='segunda' && new Date().getDay()===0;
    b.setAttribute('aria-pressed',String(!b.hidden && dataRapida(b.dataset.dia)===dataRetorno.value));
  }
  marcarVazio(dataRetorno,horaRetomar);
  const data=new Date(dataRetorno.value+'T'+horaRetomar.value);
  const ate=data.getTime()/1000;
  const erro=!Number.isFinite(ate)?T`Informe o dia e a hora.`:
    (diaLocal(data)!==dataRetorno.value||hhmm(ate)!==horaRetomar.value)?T`Esse horário não existe neste dia no seu fuso.`:
    ate<=agora()?T`Escolha um horário futuro.`:'';
  const risco=!erro&&!i.lembrar&&riscoAdiamento(i,ate);
  $('#info-retorno').textContent=erro||[diaCurto(ate)+' · '+cidadeFuso(fusoLocal())+' · '+hhmm(ate),compararHora(ate)].filter(Boolean).join(' / ');
  $('#info-retorno').className=erro?'err':'muted';
  $('#prazo-retorno').textContent=i.sino?T`O aviso fica no sino do computador. O prazo da tarefa continua o mesmo.`:
    i.lembrar?T`Se ninguém responder até lá, o Fio avisa só você. Nenhuma mensagem será enviada.`:risco?T`A volta fica depois do vencimento. O prazo continua ${prazoInfo(i.prazo).txt}.`:
    i.prazo?T`O prazo continua ${prazoInfo(i.prazo).txt}.`:T`A pendência volta à lista na hora escolhida.`;
  $('#prazo-retorno').className=risco?'warn':'muted';
  $('#confirmar-retorno').disabled=!!erro;
  $('#confirmar-retorno').textContent=i.lembrar?T`Criar lembrete`:risco?T`Adiar mesmo assim`:i.retorno?T`Salvar horário`:T`Adiar`;
  return erro?null:ate;
}
for(const b of $$('[data-dia]',dialogoRetorno)) b.onclick=()=>{
  dataRetorno.value=dataRapida(b.dataset.dia);
  pintarRetorno();
};
dialogoRetorno.oninput=pintarRetorno;
for(const c of [dataRetorno,horaRetomar]) c.addEventListener('focusout',()=>marcarVazio(c));   // data pela metade não dispara input
$('#cancelar-retorno').onclick=$('#fechar-retorno').onclick=()=>dialogoRetorno.close();
$('#confirmar-retorno').onclick=()=>{
  const ate=pintarRetorno();
  if(!ate) return;
  const i=itemRetorno;
  dialogoRetorno.close();
  if(i.lembrar){ i.lembrar(ate); return; }
  const atual=(i.retorno?adiadosTodos():filaAgora()).find(x=>x.key===i.key);
  if(!atual || ultimaCobranca(atual)!==ultimaCobranca(i) || atual.prazo!==i.prazo){
    toast(T`A pendência mudou. Confira antes de adiar.`); return;
  }
  adiarAcoes([i],ate);
};

function renderAdiados(M){
  const lista=adiadosTodos();
  let grupo='';
  const amanha=new Date(); amanha.setDate(amanha.getDate()+1);
  const linhas=lista.map(i=>{
    const dia=new Date(i.retorno*1000).toDateString()===amanha.toDateString()?T`Amanhã`:diaRotulo(i.retorno);
    const cab=grupo!==dia?`<h3 class="rotulo-fio">${esc(dia)}</h3>`:'';
    grupo=dia;
    const risco=riscoAdiamento(i,i.retorno);
    const meta=[TIPOS[i.tipo],contextoPedido(i)||i.onde,compararHora(i.retorno)].filter(Boolean).join(' · ');
    const info=`<span>${esc(i.tituloFila||i.texto)}${i.alvo.channel?' '+ICON.ext:''}</span><small>${esc(meta)}</small>`;
    const prazo=i.pi.cls==='late'?T`Prazo vencido · ${i.pi.curto}`:
      (risco?T`Volta após o prazo · `:T`Prazo · `)+i.pi.txt;
    return `${cab}<div class="linha-adiado">
      <time class="volta-adiado" title="${T`Volta às ${hhmm(i.retorno)}`}">${ICON.clock}${hhmm(i.retorno)}</time>
      <div class="info-adiado">${i.alvo.channel?`<button class="texto-fila" ${attrAlvo(i.alvo)} title="${T`Abrir a conversa`}">${info}</button>`:`<div class="texto-fila">${info}</div>`}
      ${i.prazo?`<small class="${risco?'warn':i.pi.cls==='late'?'err':'muted'}">${esc(prazo)}</small>`:''}
      <div class="row"><button class="btn sm" data-desadiar="${esc(i.key)}">${T`Trazer de volta`}</button>
      <button class="btn sm ghost" data-readiar="${esc(i.key)}">${T`Mudar horário`} ${ICON.chev}</button></div></div></div>`;
  }).join('');
  const resumo=lista.length===1?T`1 item volta `:T`${lista.length} itens · O primeiro volta `;
  manterRolagem(M,()=>{ M.innerHTML=`<div class="home adiados"><div class="titulo-fila"><div><h2>${T`Adiados`}</h2>
    ${lista.length?`<p class="resumo-fila">${resumo}${esc(voltaQuando(lista[0].retorno))}</p>`:''}</div></div>
    ${lista.length?linhas+(lista.some(i=>i.tipo==='precisa')?`<p class="nota-lista">${T`Uma nova cobrança pode trazer um pedido de volta mais cedo.`}</p>`:''):
      `<div class="sem-itens"><strong>${T`Nenhum item adiado`}</strong><span>${T`Ao adiar uma pendência, você escolhe quando ela volta à lista.`}</span><button class="btn" data-sel="lista:agora">${T`Ver pendências`}</button></div>`}</div>`; });
}
