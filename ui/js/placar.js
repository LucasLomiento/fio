"use strict";
// O que o Fio mostra na barra do topo do Slack: o que espera você, separado por assunto.
// A conta é a mesma da lateral. Daqui sai pronta e traduzida; o agent.js só desenha.
let placarAntes;
// O ✓ da linha, sem abrir o Fio. A mensagem que também é tarefa só deixa de esperar resposta: a tarefa continua.
function marcaPlacar(i){
  if(!pedeResposta(i)) return {ok:T`Marcar como feita`,pronto:T`Tarefa concluída`};
  return {ok:T`Não preciso responder`,pronto:i.pedido?T`Saiu da lista. A tarefa continua no Fio.`:T`Saiu da lista`};
}
function linhaPlacar(i){
  const {channel,thread,msg}=i.alvo||{};
  // a foto é de quem pediu; sem ela, o agente põe o desenho do assunto
  const foto=!pedeResposta(i)||ehEu(i.o?.de)?null:i.avatar||i.o?.avatar||pessoaPorId(i.o?.uid)?.avatar||(String(channel).startsWith('D')?conversa(channel)?.avatar:null);
  return {k:i.key,t:curto(i.tituloFila||i.texto,220),d:contextoPedido(i)||i.onde||'',q:i.rotulo===T`sem prazo`?'':i.rotulo,
    tarde:i.pi.cls==='late',foto:foto||'',channel,thread,msg,...marcaPlacar(i)};
}
function montarPlacar(fila){
  const nome=(n,c,txt)=>({c:c(n),txt:txt?txt(n):n+' '+c(n)});
  const {minhas}=totaisFila(fila), tarefas=minhas.filter(i=>!pedeResposta(i)), tarde=i=>i.pi.cls==='late';
  // a rotina e a tarefa pessoal não têm conversa para abrir no Slack: abrem na tela do Fio
  const rot=rotinasEsperando().map(r=>({k:'rotina:'+r.id,t:r.nome,d:r.destino.nome,q:r.atrasada?diaRotina(r.vez):r.hora,tarde:!!r.atrasada}));
  // um assunto por vez, sem repetir item: quem espera resposta, o que passou do dia, o que é de hoje e as rotinas
  const grupos=[
    ['responder',T`Para responder`,minhas.filter(pedeResposta).map(linhaPlacar),()=>T`responder`,n=>T`${n} para responder`],
    ['atrasadas',T`Atrasadas`,tarefas.filter(tarde).map(linhaPlacar),n=>n===1?T`atrasada`:T`atrasadas`],
    ['hoje',T`Para hoje`,tarefas.filter(i=>!tarde(i) && (i.prioridade||i.pi.cls==='today')).map(linhaPlacar),()=>T`hoje`,n=>T`${n} para hoje`],
    ['rotinas',T`Rotinas`,rot,n=>n===1?T`rotina`:T`rotinas`],
  ].filter(([,,l])=>l.length);
  return {partes:grupos.map(([tipo,,l,c,txt])=>({tipo,n:l.length,...nome(l.length,c,txt),
    ...(l.length===2?{um:nome(1,c,txt)}:{})})),
    listas:grupos.map(([tipo,titulo,l])=>({tipo,titulo,n:l.length,itens:l.slice(0,15),mais:l.length>15?T`e mais ${l.length-15} no Fio`:'',
      ...(tipo==='rotinas'?{ir:'lista:rotinas'}:{})})),
    titulo:T`O que espera você`,...(conferindo()?{vazio:T`Conferindo…`,pronto:T`Procurando suas pendências no Slack…`,nada:T`Na primeira vez, pode levar alguns minutos. A lista aparece aqui sozinha.`}
      :{vazio:T`Nada para hoje`,pronto:T`Tudo certo por aqui.`,nada:T`Nenhuma mensagem espera sua resposta e nada vence hoje.`}),abrir:T`Abrir no Fio`,desfazer:T`Desfazer`,dica:T`Fio: ver o que espera você`};
}
function enviarPlacar(fila=filaAgora()){
  const dados=cfg().mostrar_no_slack===false?null:montarPlacar(fila), txt=JSON.stringify(dados);
  if(txt===placarAntes) return;
  placarAntes=txt;
  send({action:'placar',dados});
}
// com a janela na bandeja nada é desenhado, só contado (no idioma de agora, que pode ter mudado na tela do Slack)
window.__contar=function(json){ D=JSON.parse(json); if(!idiomaMudou(cfg().idioma)) enviarPlacar(); };
// o ✓ de uma linha da lista do Slack, e o Desfazer dele
const marcadosNoSlack=new Map();   // "assunto|item" -> as chaves que ele fechou
window.__feito=function(json){
  const {tipo,k,volta}=JSON.parse(json), id=tipo+'|'+k;
  if(volta){ for(const x of marcadosNoSlack.get(id)||[]) desfazer(x); marcadosNoSlack.delete(id); return; }
  const i=filaAgora().find(i=>i.key===k && i.tipo!=='outros');
  if(!i) return;
  if(tipo==='responder' && i.pedido){
    marcadosNoSlack.set(id,[i.pedido.ok]);
    resolver(i.pedido.ok,T`${i.pedido.de} em ${i.onde}`,T`Marcado como respondido`);
  }else{
    marcadosNoSlack.set(id,[i.ok||k,...(i.pedido?[i.pedido.ok]:[])]);
    fecharItem(k,{tipo:TIPO_ITEM[i.tipo],item:i});
  }
};
// um clique no Slack em algo que não é conversa
window.__ir=function(json){
  const {k}=JSON.parse(json);
  if(k==='lista:rotinas' || k?.startsWith('rotina:') && D.rotinas?.[k.slice(7)]) selecionar(k);
  else if(k && filaAgora().some(i=>i.key===k)) irItem(k);
  else selecionar(null);
};
