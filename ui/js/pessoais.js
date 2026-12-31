"use strict";
// O plano vale só no dia local. Uma nova menção não herda o foco de uma já respondida.
function diaLocal(d=new Date()){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
function noFoco(i){
  return !!D.dia?.prioridades?.includes(i.ok||i.key) && D.dia.data===diaLocal();
}
function botaoFoco(i){
  if(i.tipo==='outros') return '';
  const sim=noFoco(i);
  return `<button class="btn ghost sm btn-foco" data-it="foco" aria-pressed="${sim}" title="${sim?T`Tirar do foco`:T`Priorizar hoje sem mudar o prazo`}">
    ${ICON.flag}${sim?T`Em foco`:T`Foco de hoje`}</button>`;
}
function botaoNovaTarefa(){
  return `<button class="btn sm nova-tarefa" data-act="nova-tarefa">${ICON.plus} ${T`Nova tarefa`}</button>`;
}

function tarefasPessoais(){
  return Object.values(D.pessoais||{}).map(t=>({...t,kind:'pessoal',tipo:'minha',conv:t.origem?.conv||T`Tarefa pessoal`}));
}
function alvoTarefa(t){
  if(t.kind!=='pessoal') return alvoOrigem({...D.seguidas[t.chave],k:t.chave},t.origem);
  return {channel:t.origem?.channel, thread:t.origem?.thread_ts, msg:t.origem?.ts};
}
function tarefaDaMensagem(channel,ts){
  if(!channel || !ts) return null;
  const candidatas=todasTarefas().filter(t=>t.tipo!=='prometi' && t.origem?.ts===ts && alvoTarefa(t).channel===channel);
  return candidatas.find(t=>!feito(t.key))||candidatas.find(t=>t.kind==='pessoal');
}
function irTarefaExistente(t){
  if(adiado(t.key,0)){
    irAoResultado('achar-adiado',t.key);
    toast(T`Essa tarefa está adiada.`,[{t:T`Trazer de volta`,fn:()=>{desadiar(t.key);irItem(t.key);}}]);
  }else if(feito(t.key)){
    toast(T`Essa tarefa já foi concluída.`,[{t:T`Reabrir`,fn:()=>{desfazer(t.key);irItem(t.key);}}]);
  }else irItem(t.key);
}
function tarefaDeMensagem(o){
  const existente=tarefaDaMensagem(o.channel,o.ts);
  if(existente){ irTarefaExistente(existente); return; }
  abrirEditorTarefa(null,o);
}
function tarefaDoChat({m,ch,th}){
  tarefaDeMensagem({channel:ch,ts:m.ts,thread_ts:th||m.thread_ts,conv:nomeConversa(ch),
    de:m.userName,uid:m.user,texto:textoPlano(m.text)||m.arquivos?.[0]?.nome||T`Mensagem com anexo`});
}
function tarefaDoPedido(i){
  tarefaDeMensagem({channel:i.alvo.channel,ts:i.alvo.msg,thread_ts:i.alvo.thread,conv:i.onde,
    de:i.o.de||i.de,uid:i.o.uid||i.x?.de_id,texto:i.o.texto,assunto:i.topico});
}
function botaoTarefaDoPedido(i){
  if(!i.alvo.msg || !i.o?.texto) return '';
  const t=tarefaDaMensagem(i.alvo.channel,i.alvo.msg);
  return `<button class="btn" data-it="anotar">${t?ICON.tasks:ICON.plus}${t?T`Ver tarefa`:T`Criar tarefa`}</button>`;
}

// O editor vive fora dos painéis para o texto sobreviver a uma sincronização.
const editorTarefa=$('#editor-tarefa');
const dataTarefa=$('#tarefa-data'), horaTarefa=$('#tarefa-hora');
let edicaoTarefa=null;
// t sem key: uma tarefa nova já preenchida (a proposta do Claude). depois(key, dados): quando salvar
// outroProjeto: já com o campo do nome do projeto aberto
function abrirEditorTarefa(t=null,origem=null,depois=null,outroProjeto=false){
  const o=t?.origem||origem, velha=!!t?.key;
  edicaoTarefa={key:t?.key,origem:o,salvando:false,depois};
  $('#titulo-editor').textContent=velha?T`Editar tarefa`:T`Nova tarefa`;
  $('#fechar-editor').innerHTML=ICON.x;
  $('#fonte-tarefa').innerHTML=o?`<div class="muted">${esc([o.de,o.conv==='@'+o.de?T`Mensagem direta`:o.conv,quandoCurto(o.ts)].filter(Boolean).join(' · '))}</div>
    <div class="trecho-tarefa">${esc(curto(textoPlano(o.texto),260))}</div>`:'';
  const titulo=$('#tarefa-texto');
  const fonte=textoPlano(o?.texto);
  titulo.value=(t?.alvo && tarefaViva(t.key)?.texto)||t?.texto||o?.assunto||fonte.match(/^\[([^\]]{3,120})\]/)?.[1]||curto(fonte,140);
  $('#tarefa-passo').value=t?.passo||'';
  const [data,hora]=(t?.prazo||'').split('T');
  dataTarefa.value=data; horaTarefa.value=hora||'';
  marcarData();
  $('#tarefa-foco').checked=velha && noFoco(t);
  $('#erro-tarefa').textContent='';
  $('#salvar-tarefa').textContent=velha?T`Salvar`:T`Criar tarefa`;
  $('#excluir-tarefa').hidden=t?.kind!=='pessoal'||!!depois;   // a que o Claude anotou sai marcando como feita
  $('#excluir-tarefa').textContent=T`Excluir`;
  montarProjetos(t);
  editorTarefa.showModal();
  $('.corpo-editor',editorTarefa).scrollTop=0;
  if(outroProjeto){ escolhaDeProjeto.value='+'; escolhaDeProjeto.onchange(); return; }
  titulo.focus({preventScroll:true}); titulo.select();
}
// O projeto de uma tarefa nova é o Claude quem diz ("Automático"), a não ser que você escolha
const escolhaDeProjeto=$('#tarefa-projeto'), projetoNovo=$('#tarefa-projeto-novo');
function montarProjetos(t){
  const atual=t?.alvo?projetoDe(t):null, id=atual===null?'*':idProjeto(atual), nomes=projetosConhecidos();
  if(atual && !nomes.some(n=>n[0]===id)) nomes.push([id,atual]);
  const opcao=(v,n)=>`<option value="${esc(v)}">${esc(n)}</option>`;
  escolhaDeProjeto.innerHTML=(id==='*'?opcao('*',T`Automático`):'')+opcao('',T`Sem projeto`)+nomes.map(([,n])=>opcao('='+n,n)).join('')+opcao('+',T`Outro projeto…`);
  $('#seta-projeto').innerHTML=ICON.chev;
  escolhaDeProjeto.value=id==='*'?'*':id?'='+nomes.find(n=>n[0]===id)[1]:'';
  projetoNovo.value=''; projetoNovo.hidden=true;
  edicaoTarefa.item=t?.alvo?t:null; edicaoTarefa.projeto=escolhaDeProjeto.value;
}
escolhaDeProjeto.onchange=()=>{ projetoNovo.hidden=escolhaDeProjeto.value!=='+'; if(!projetoNovo.hidden){ projetoNovo.focus(); projetoNovo.scrollIntoView({block:'nearest'}); } };
function guardarProjeto(e,key){
  if(e.para===undefined) return;
  const o=e.origem||{};
  mudarProjeto(e.item||{key,texto:e.texto,alvo:{channel:o.channel,thread:o.thread_ts,msg:o.ts}},e.para,true);
}
function dataRapida(k,hoje=new Date()){
  if(!k) return '';
  const dias=k==='segunda'?((8-hoje.getDay())%7||7):Number(k);
  return diaLocal(new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate()+dias));
}
function marcarData(){
  const hoje=new Date();
  for(const b of $$('[data-dia]',editorTarefa)){
    const k=b.dataset.dia;
    if(k==='segunda') b.hidden=hoje.getDay()===0;
    b.setAttribute('aria-pressed',String(!b.hidden && dataRapida(k,hoje)===dataTarefa.value));
  }
  horaTarefa.disabled=!dataTarefa.value;
  if(horaTarefa.disabled) horaTarefa.value='';
  mostrarHoraTarefa();
}
// Sem valor, o WebKitGTK mostra a data de hoje em cinza, como se já houvesse prazo. O Chromium
// (Electron, WebView2) mostra o "dd/mm/aaaa", que fica. Data digitada pela metade não dispara
// input, por isso a marca também é refeita quando o foco sai do campo.
function marcarVazio(...campos){
  const wk=document.documentElement.classList.contains('webkitgtk');
  for(const c of campos) c.classList.toggle('vazio',wk && !c.value && !c.validity.badInput);
}
function mostrarHoraTarefa(){
  marcarVazio(dataTarefa,horaTarefa);
  const data=dataTarefa.value, hora=horaTarefa.value;
  const ts=Date.parse(data+'T'+(hora||'12:00'))/1000;
  $('#prazo-local').textContent=!Number.isFinite(ts)?'':!hora?T`${diaCurto(ts)} · até o fim do dia`:
    hhmm(ts)!==hora?T`Esse horário não existe neste dia no seu fuso.`:
    [diaCurto(ts)+' · '+cidadeFuso(fusoLocal())+' · '+hhmm(ts),compararHora(ts)].filter(Boolean).join(' / ');
}
function enviarTarefa(excluir=false){
  const e=edicaoTarefa;
  if(!e||e.salvando) return;
  const texto=$('#tarefa-texto').value.trim(), erro=$('#erro-tarefa');
  if(!excluir){
    if(!texto){ erro.textContent=T`Escreva o que precisa fazer.`; $('#tarefa-texto').focus(); return; }
    if(dataTarefa.validity.badInput || (dataTarefa.value && !horaTarefa.checkValidity())){
      marcarVazio(dataTarefa,horaTarefa);
      erro.textContent=T`Confira a data e a hora.`; return;
    }
    if(dataTarefa.value && horaTarefa.value){
      const data=new Date(dataTarefa.value+'T'+horaTarefa.value);
      if(diaLocal(data)!==dataTarefa.value || hhmm(data.getTime()/1000)!==horaTarefa.value){
        erro.textContent=T`Esse horário não existe neste dia no seu fuso. Escolha outro.`; return;
      }
    }
  }
  const escolhido=escolhaDeProjeto.value, nomeNovo=projetoNovo.value.trim().replace(/\s+/g,' ');
  if(!excluir && escolhido==='+' && !nomeNovo){ erro.textContent=T`Escreva o nome do projeto.`; projetoNovo.focus(); return; }
  e.para=excluir||escolhido===e.projeto?undefined:escolhido==='+'?nomeNovo:escolhido.slice(1);
  erro.textContent='';
  e.salvando=true;
  $('#salvar-tarefa').disabled=$('#excluir-tarefa').disabled=true;
  e.prazo=dataTarefa.value?(dataTarefa.value+(horaTarefa.value?'T'+horaTarefa.value:'')):null; e.texto=texto;
  if(excluir){
    e.volta={origem:e.origem,texto,passo:$('#tarefa-passo').value.trim(),prazo:e.prazo,prioridade:$('#tarefa-foco').checked};
    send({action:'tarefa_excluir',key:e.key});
  }else{
    send({action:'tarefa_salvar',key:e.key,origem:e.origem,texto,passo:$('#tarefa-passo').value.trim(),prazo:e.prazo,prioridade:$('#tarefa-foco').checked});
  }
}
function resultadoPlanejamento(r){
  if(r.acao==='priorizar'){
    if(!r.ok) toast(r.error);
    return;
  }
  const e=edicaoTarefa;
  if(!e) return;
  e.salvando=false;
  $('#salvar-tarefa').disabled=$('#excluir-tarefa').disabled=false;
  if(!r.ok){ $('#erro-tarefa').textContent=r.error; return; }
  editorTarefa.close();
  if(r.acao==='tarefa_salvar') guardarProjeto(e,r.key);
  if(e.depois){ e.depois(r.key,{texto:e.texto,prazo:e.prazo}); return; }
  if(r.acao==='tarefa_excluir'){ toast(T`Tarefa excluída`,e.volta?.texto?[{t:T`Desfazer`,nome:e.volta.texto,fn:()=>send({action:'tarefa_salvar',...e.volta})}]:[]); return; }
  if(!e.key && (UI.sel==='lista:agora'||UI.sel==='lista:tarefas') && !UI.buscaFila){
    const linha=linhaAtual(r.key);
    if(linha){ escolherItem(r.key); linha.scrollIntoView({block:'nearest'}); }
  }
  toast(e.key?T`Alterações salvas`:T`Tarefa criada`,[{t:T`Ver pendência`,fn:()=>irItem(r.key)}]);
}
$('#cancelar-tarefa').onclick=$('#fechar-editor').onclick=()=>{if(!edicaoTarefa?.salvando) editorTarefa.close();};
editorTarefa.oncancel=e=>{if(edicaoTarefa?.salvando) e.preventDefault();};
editorTarefa.onclose=()=>{if(!editorTarefa.open) edicaoTarefa=null;};
dataTarefa.oninput=marcarData;
horaTarefa.oninput=mostrarHoraTarefa;
for(const c of [dataTarefa,horaTarefa]) c.addEventListener('focusout',()=>marcarVazio(c));
for(const b of $$('[data-dia]',editorTarefa)) b.onclick=()=>{
  // O editor pode ter ficado aberto durante a noite.
  dataTarefa.value=dataRapida(b.dataset.dia);
  dataTarefa.dispatchEvent(new Event('input',{bubbles:true}));
};
$('#salvar-tarefa').onclick=()=>enviarTarefa();
$('#excluir-tarefa').onclick=()=>{
  if(edicaoTarefa?.excluir){ enviarTarefa(true); return; }
  edicaoTarefa.excluir=true;
  $('#excluir-tarefa').textContent=T`Confirmar exclusão`;
  $('#erro-tarefa').textContent=T`A tarefa e as anotações serão apagadas do Fio.`;
};
editorTarefa.oninput=()=>{
  if(!edicaoTarefa) return;
  edicaoTarefa.excluir=false;
  $('#excluir-tarefa').textContent=T`Excluir`;
  $('#erro-tarefa').textContent='';
};
