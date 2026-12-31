"use strict";
// ---------- Pendências por projeto ----------
// O mesmo projeto aparece em threads, canais e conversas diretas diferentes. O Claude diz de que projeto é cada assunto
// (fio/porprojeto.py) e, enquanto não respondeu, vale o nome do canal. O que você muda na mão vale mais que tudo.
const POR_PROJETO='projeto', PEDIR_DE_NOVO=600;
// o que os nomes de canal têm em comum e não diz de que projeto é
const SEM_NOME=new Set('doc docs documentacao documentation ext external externo int internal interno team time equipe project projeto client cliente shared canal channel'.split(' '));
function palavrasProjeto(nome){
  const empresa=semAcento(D.me?.teamName).replace(/\s+/g,''), todas=semAcento(nome).match(/[\p{L}\p{N}]+/gu)||[];
  const uteis=todas.filter(p=>!SEM_NOME.has(p) && p!==empresa);
  return uteis.length?uteis:todas;
}
function idProjeto(nome){ return palavrasProjeto(nome).join(' '); }   // "aurora-docs" e "Aurora" são o mesmo
function nomeProjeto(nome){ return /^[\p{Ll}\p{N}_-]+$/u.test(nome)?palavrasProjeto(nome).map(cap).join(' '):nome; }   // de uma nota ou de um canal: "aurora-docs"
function assuntoProprio(i){ const {channel,thread,msg}=i.alvo; return channel?channel+':'+(thread||msg||''):i.original||i.key; }
// "acho que sai rapidinho", numa direta, é do projeto da conversa de que vocês falavam, a não ser que você diga outro
function assuntoDe(i){
  const proprio=assuntoProprio(i), s=i.x?.sobre;
  return s && !D.projeto_de?.[proprio]?.seu?s.channel+':'+s.thread_ts:proprio;
}
function lugarDoAssunto(i){ return assuntoDe(i)===assuntoProprio(i)?lugarDe(i):lugarSobre(i.x.sobre); }
function lugarDe(i){
  const id=i.alvo.channel, nome=[i.conv,i.c?.name,id && nomeConversa(id)].find(n=>n?.trim() && n!==id);
  return nome?label(nome):'';
}
function projetosDitos(){
  const ditos=Object.values(D.projeto_de||{}), dasNotas=seguidas().filter(c=>c.notas).flatMap(c=>[...(c.analise?.tarefas||[]),...(c.analise?.feitas||[])]).map(t=>t.projeto);
  return [...new Set([...ditos.filter(x=>x.seu).map(x=>x.nome),...ditos.map(x=>x.nome),...dasNotas].filter(Boolean))];
}
// O nome do canal: "ext-aurora-migracao" é da Aurora, se a Aurora já é um projeto; senão, o próprio canal dá o nome.
function peloCanal(i,ditos){
  const lugar=lugarDoAssunto(i);
  if(!lugar.startsWith('#')) return '';
  const palavras=palavrasProjeto(lugar);
  return ditos.find(n=>palavrasProjeto(n).every(p=>palavras.includes(p))) || palavras.map(cap).join(' ');
}
function projetoDe(i,ditos=projetosDitos()){
  if(i.projeto) return i.projeto;                       // nas suas notas, você ou o Claude já disse
  if(i.c?.notas) return '';
  const dito=D.projeto_de?.[assuntoDe(i)];
  return dito?dito.nome:peloCanal(i,ditos);
}
// Um quadro por projeto, na ordem em que os itens vêm; o que não é de projeto nenhum fica por último.
function quadrosProjeto(lista){
  const ditos=projetosDitos(), nomes=new Map(ditos.map(n=>[idProjeto(n),n]).reverse()), quadros=new Map();
  for(const i of lista){
    const nome=projetoDe(i,ditos), id=idProjeto(nome);
    if(!quadros.has(id)) quadros.set(id,{k:'projeto:'+id,projeto:nomeProjeto(nomes.get(id)||nome),itens:[]});
    quadros.get(id).itens.push(i);
  }
  const soltos=quadros.get('');
  if(soltos){ quadros.delete(''); quadros.set('',soltos); }
  return [...quadros.values()];
}
function outrasPorProjeto(ditos){
  const por=new Map();
  for(const c of seguidas()) for(const x of c.analise?.outros||[]){
    if(feito(chaveTar(c.k,x))) continue;
    const id=idProjeto(projetoDe({c,alvo:alvoOrigem(c,x.origem)},ditos));
    if(id) por.set(id,[...(por.get(id)||[]),{...x,conversa:c}]);
  }
  return por;
}
// dentro do quadro, a conversa de cada item só aparece quando o projeto está em mais de uma
function lugarNoQuadro(i){ const nome=lugarDe(i); return i.x?.sobre?T`Mensagem direta sobre ${lugarSobre(i.x.sobre)}`:nome.startsWith('@')?T`Mensagem direta`:nome; }
function corProjeto(nome){ return parseInt(hash(idProjeto(nome)),36)%12*30; }
function dadosProjeto({k,projeto,itens}){
  const id=k.slice(8), lugares=[...new Map(itens.map(i=>[lugarDe(i),i.alvo.channel])).entries()].filter(([nome])=>nome);
  const um=lugares.length===1, alvo=um && projeto?{channel:lugares[0][1],thread:null}:null;
  const onde=!projeto?T`O que não dá para ligar a um projeto`:um?lugares[0][0]:lugares.length?T`${new Set(itens.filter(i=>i.alvo.channel).map(i=>chaveFrente(i.alvo.channel,i.alvo.thread))).size} conversas`:'';
  return {titulo:projeto||T`Sem projeto`,onde,alvo,lugares,nome:projeto,porProjeto:true,
    feitas:0,outras:UI._outrasProjeto?.get(id)||[]};
}
// ---------- o que já foi feito, no pé do quadro ----------
// A mesma tarefa também está em Concluídas, mais embaixo: aqui ela tem outra chave, para abrir uma sem abrir a outra.
const FEITAS_NO_QUADRO=10;
let feitasNosQuadros=[];
function feitasPorProjeto(filtro){
  const por=UI.quadros===POR_PROJETO?quadrosProjeto(fechadasFila(filtro)).filter(q=>q.projeto):[];
  UI._feitasProjeto=new Map(por.map(q=>[q.k,q.itens.map(i=>({...i,key:'no-quadro:'+i.key,original:i.key}))]));
}
function feitasVisiveis(k){
  const todas=UI._feitasProjeto?.get(k)||[];
  return !UI.todas['quadro:feitas:'+k]?[]:UI.todas['quadro:mais:'+k]?todas:todas.slice(0,FEITAS_NO_QUADRO);
}
function feitasDoQuadro(k,linha){
  const n=UI._feitasProjeto?.get(k)?.length||0, vistas=feitasVisiveis(k), aberta=!!UI.todas['quadro:feitas:'+k];
  return !n?'':`<div class="feitas-quadro${aberta?' aberta':''}"><button class="btn sm ghost" data-feitas="${esc(k)}" aria-expanded="${aberta}">${ICON.chev} ${n===1?T`1 concluída`:T`${n} concluídas`}</button>
    ${vistas.map(i=>linhaFila(linha(i),true)).join('')}
    ${vistas.length && n>vistas.length?`<button class="btn sm ghost" data-todas="quadro:mais:${esc(k)}">${T`Mostrar as outras ${n-vistas.length}`}</button>`:''}</div>`;
}
function alternarFeitas(k){
  const abrir=!UI.todas['quadro:feitas:'+k];
  UI.todas['quadro:feitas:'+k]=abrir;
  if(!abrir) delete UI.todas['quadro:mais:'+k];
  renderMain(); renderRight();
}
function pecaProjeto(d){
  return d.nome?`<div class="av projeto" style="--matiz:${corProjeto(d.nome)}">${esc(iniciais(d.nome))}</div>`:`<div class="av">${ICON.tasks}</div>`;
}
// Os assuntos ainda sem resposta vão para o Claude numa lista só: a conversa, o assunto e uma linha do texto.
function separarProjetos(abertas,fechadas){
  const ditos=projetosDitos();
  UI._outrasProjeto=outrasPorProjeto(ditos);
  const deles=seguidas().flatMap(c=>(c.analise?.outros||[]).map(x=>({c,texto:x.texto,alvo:alvoOrigem(c,x.origem)})));
  pedirProjetos([...abertas,...deles,...fechadas].filter(i=>!i.projeto && !i.c?.notas).map(i=>{
    const sobre=assuntoDe(i)!==assuntoProprio(i) && i.x.sobre;
    // numa direta, o que foi dito logo antes ajuda a saber do que se fala
    const antes=!sobre && i.x?.tipo==='dm'?(i.x.contexto||[]).slice(-4,-1).map(m=>curto(textoPlano(m.text),50)).filter(Boolean).join(' / '):'';
    return {assunto:assuntoDe(i),onde:lugarDoAssunto(i),titulo:i.titulo||(i.alvo.thread && i.c?.analise?.titulo)||'',
      texto:sobre?textoPlano(sobre.texto):curto(textoPlano(i.texto),antes?80:240)+(antes?` (${antes})`:'')};
  }));
}
function pedirProjetos(itens){
  const faltam=new Map();
  for(const x of itens) if(!D.projeto_de?.[x.assunto] && !faltam.has(x.assunto)) faltam.set(x.assunto,{...x,texto:curto(x.texto,240)});
  const marca=[...faltam.keys()].join('|');
  if(!faltam.size || D.ocupado?.projetos || (UI._separou?.marca===marca && agora()-UI._separou.t<PEDIR_DE_NOVO)) return;
  UI._separou={marca,t:agora()};
  send({action:'separar_projetos',itens:[...faltam.values()].slice(0,60)});
}
// na primeira vez, a lista diz; depois, só o sinal ao lado das abas (claudeLendo), para nada pular a cada mensagem nova
function separandoHTML(aberta=UI.quadros===POR_PROJETO && !Object.keys(D.projeto_de||{}).length){
  return aberta && D.ocupado?.projetos?`<p class="muted separando" role="status"><span class="spin"></span> ${T`O Claude está separando por projeto…`}</p>`:'';
}

// ---------- mudar de projeto ----------
function mudarProjeto(i,nome,quieto){
  const assunto=assuntoProprio(i), antes=D.projeto_de?.[assunto], nota=i.c?.notas && i.chave;
  const trocar=projeto=>{ for(const t of [...(D.seguidas?.[i.chave]?.analise?.tarefas||[]),...(D.seguidas?.[i.chave]?.analise?.feitas||[])]) if(t.id===i.id) t.projeto=projeto||null; };
  const por=(projeto,desfazer)=>{
    if(nota){ send({action:'projeto_da_nota',chave:i.chave,id:i.id,projeto}); trocar(projeto); }
    else{
      send({action:'projeto_de',assunto,projeto,...(desfazer?{desfazer:true}:{})});
      if(desfazer) delete (D.projeto_de||={})[assunto]; else (D.projeto_de||={})[assunto]={nome:projeto,em:agora(),seu:true};
    }
    render(D);
  };
  const voltar=guardarVolta(i.texto,()=>por(nota?i.projeto||'':antes?.nome||'',!nota && !antes));
  por(nome);
  if(!quieto) toast(nome?T`Agora em ${nome}`:T`Agora sem projeto`,[{t:T`Desfazer`,fn:voltar}]);
}
function projetosConhecidos(){   // [id, nome], em ordem alfabética
  const nomes=new Map();
  for(const q of quadrosProjeto([...filaCompleta,...todasFechadas()])) if(q.projeto) nomes.set(q.k.slice(8),q.projeto);
  for(const n of projetosDitos()) if(!nomes.has(idProjeto(n))) nomes.set(idProjeto(n),n);
  return [...nomes].sort((a,b)=>a[1].localeCompare(b[1]));
}
function menuProjetos(i){
  const atual=idProjeto(projetoDe(i));
  const opcao=(nome,id)=>({t:nome||T`Sem projeto`,ic:nome?ICON.pasta:ICON.x,cls:id===atual?'cur':'',fn:()=>{ if(id!==atual) mudarProjeto(i,nome); }});
  const novo=podeItens(i) && !i.fechado?[{t:T`Outro projeto…`,ic:ICON.plus,fn:()=>abrirEditorTarefa(i,null,null,true)}]:[];
  return [...projetosConhecidos().map(([id,n])=>opcao(n,id)),'-',opcao('',''),...novo];
}
function botaoProjeto(i){
  return UI.quadros===POR_PROJETO?`<button class="btn ghost sm" data-it="mudar-projeto" title="${T`Mudar de projeto`}">${ICON.pasta} ${esc(projetoDe(i)||T`Sem projeto`)}</button>`:'';
}
