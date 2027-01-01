"use strict";
// ======================================================================
// modo líder: a sua equipe, a página de cada pessoa e arrastar pessoas
// (contrato em docs/caderno-ritmo-lider.md, parte 3)
// ======================================================================
function liderOn(){ return !!(D && cfg().modo_lider); }
function equipe(){ return (D && D.equipe) || []; }
function naEquipe(uid){ return equipe().some(p=>p.id===uid); }
function dadosDe(uid){ return ((D && D.equipe_dados) || {})[uid] || null; }
// "a Bia" / "da Bia" / "dela": o Fio não sabe o gênero; nome terminado em "a" leva o artigo, os outros ficam sem ("Rui")
function ehA(pn){ return /a$/i.test(semAcento(String(pn||'').trim())); }
function aNome(pn){ return (IDIOMA==='pt'&&ehA(pn)?'a ':'')+pn; }
function daNome(pn){ return IDIOMA==='pt'&&ehA(pn)?T`da ${pn}`:T`de ${pn}`; }
function infoPessoa(uid){
  const p=pessoaPorId(uid) || {id:uid, nome:uid, avatar:null};
  const i=(dadosDe(uid)||{}).info||{};
  return {...p, cargo:i.cargo||'', status:i.status||'', emoji:i.status_emoji||'', ate:Number(i.status_ate||0), presenca:i.presenca||null};
}
function pessoaPorNome(nome){
  const n=semAcento(String(nome||'').replace(/^@/,'').trim()); if(!n) return null;
  return equipe().find(p=>semAcento(p.nome)===n) || ESC.usuarios.find(u=>semAcento(u.nome)===n) || null;
}
// Homônimos podem ter conversas diferentes. Sem o ID do contato a direta não
// aceita arrasto e abrirDM pede a conversa pelo ID da pessoa selecionada.
function dmDe(uid){
  return uid && (D.recentes||[]).find(r=>r.tipo==='dm' && r.user===uid) || null;
}
function uidDaDM(r){ return r.user||null; }

// ---------- entregas: as tarefas dos cadernos em que a pessoa é a dona ----------
function tarefasCaderno(){
  const out=[];
  for(const c of seguidas()) for(const t of ((c.caderno||{}).tarefas||[])) out.push({c, t});
  return out;
}
function tarefaAberta(k, t){ return t.status!=='feita' && !feito(chaveTar(k,t)) && !(t.tipo==='pedi' && feito(chaveAg(k,t))); }

// ---------- como a pessoa está: uma palavra e uma cor ----------
function emReuniao(i){ return /reuni|meeting|\bcall\b|chamada|huddle/.test(semAcento(i.status)) || /calendar|date|headphones|telephone|phone/.test(i.emoji||''); }
function fimReuniao(r){ return r.fim_iso ? new Date(r.fim_iso).getTime()/1000 : new Date(r.inicio_iso).getTime()/1000+1800; }
// o que a varredura achou dela, sem o que você já marcou na página dela. A chave leva a pessoa: a mesma mensagem pode
// marcar várias, e resolver a sua (ou a da Ana) não diz nada da resposta da Bia
function chaveDela(uid, x){ return 'eq:'+uid+':'+x.key+':'+(x.ultima_ts||x.ts||''); }
// quando foi você que perguntou, a espera é a mesma do seu Aguardando
function suaEspera(x){ return x.de_id && x.de_id===meId() ? 'ok:'+String(x.key).replace(/^aw:/,'ao:')+':'+x.ultima_ts : ''; }
function varreduraDe(uid){
  const d=liderOn() && naEquipe(uid)?dadosDe(uid)||{}:{}, desde=agora()-7*86400;
  const proms=(d.promessas||[]).filter(p=>!feito(p.key));
  const entregues=(d.promessas||[]).filter(p=>feito(p.key) && D.feitos[p.key]>=desde);
  const esperam=(d.esperam||[]).filter(x=>!feito(chaveDela(uid,x)) && !feito(suaEspera(x))).sort((a,b)=>Number(a.desde)-Number(b.desde));
  const espera=(d.espera||[]).filter(x=>!feito(chaveDela(uid,x))).sort((a,b)=>Number(a.ts)-Number(b.ts));
  return {proms, entregues, esperam, espera};
}
function statusPessoa(uid,frentes=frentesDe(uid)){
  // as mesmas entregas da página dela: a que o Claude anotou e a que ela prometeu
  const d=dadosDe(uid), ent=frentes.flatMap(g=>g.entregas.filter(e=>!e.feita)), i=infoPessoa(uid);
  const atr=ent.filter(e=>prazoInfo(e.prazo).cls==='late').length;
  if(atr) return {cls:'err', txt:atr+(atr>1?T` entregas atrasadas`:T` entrega atrasada`), peso:3, dica:atr>1?T`${atr} entregas passaram do prazo`:T`Uma entrega passou do prazo`};
  const trav=varreduraDe(uid).espera.filter(x=>agora()-Number(x.ts)>4*3600).length;
  if(trav) return {cls:'warn', txt:T`aguarda há mais de 4 h`, peso:2, dica:T`Espera resposta de alguém há mais de 4 horas`};
  const bloqueio=ent.find(e=>e.bloqueante || e.etapa.espera);
  if(bloqueio) return {cls:'warn',txt:bloqueio.etapa.espera?bloqueio.etapa.txt:T`Bloqueia outra entrega`,peso:2,dica:bloqueio.texto};
  if(i.status && emReuniao(i)) return {cls:'muted', txt:curto(i.status,16), peso:1, dica:i.status+(i.ate>agora()?T` até ${hhmm(i.ate)}`:'')};
  if(!d) return {cls:'muted', txt:T`lendo…`, peso:0, dica:T`O Fio está lendo os canais em que vocês dois estão`};
  return {cls:'ok', txt:T`em dia`, peso:0, dica:ent.length?(ent.length>1?T`${ent.length} entregas abertas, nenhuma atrasada`:T`Uma entrega aberta, no prazo`):T`Nenhuma entrega atrasada`};
}
function estHTML(st){ return `<span class="est ${st.cls}" title="${esc(st.dica)}"><span class="dot ${st.cls}"></span>${esc(st.txt)}</span>`; }

// ---------- pôr e tirar da equipe ----------
function addEquipe(p){
  if(!p || !p.id) return;
  if(p.id===meId()){ toast(T`Você já é quem lidera a equipe`); return; }
  const nome=p.nome || (pessoaPorId(p.id)||{}).nome || T`A pessoa`;
  if(naEquipe(p.id)){ toast(T`${nome} já está na sua equipe`, [{t:T`Ver`, fn:()=>selecionar('p:'+p.id)}]); return; }
  send({action:'equipe_add', id:p.id, nome, avatar:p.avatar||null});
  D.equipe=equipe().concat([{id:p.id, nome, avatar:p.avatar||null}]);
  UI.fechadas.equipe=false;
  toast(T`${nome} entrou na sua equipe`, [{t:T`Ver`, fn:()=>selecionar('p:'+p.id)}]);
  renderSide(); if(UI.sel==='pessoas' || UI.sel==='ajustes' || UI.sel==='p:'+p.id) renderMain();
  if($('#pal').classList.contains('on')) renderPal();
}
function tirarEquipe(uid){
  const p=equipe().find(x=>x.id===uid); if(!p) return;
  send({action:'equipe_remover', id:uid});
  D.equipe=equipe().filter(x=>x.id!==uid);
  const nome=p.nome;
  toast(T`${nome} saiu da sua equipe no Fio`, [{t:T`Desfazer`, fn:()=>addEquipe(p)}]);
  if(UI.sel==='p:'+uid) selecionar('pessoas'); else render(D);
}
function abrirDM(uid){
  const r=dmDe(uid), nome=infoPessoa(uid).nome;
  if(r){ abrirChat(r.id); return; }
  if(!D.slack_ok){ toast(T`O Slack não está conectado ao Fio`); return; }
  send({action:'abrir_dm', id:uid});
  toast(T`Abrindo a conversa com ${primeiroNome(nome)}…`);
}
function abriuDM(r){
  const nome=infoPessoa(r.uid).nome;
  if(r.ok && r.channel){
    DMNOME[r.channel]='@'+nome;
    abrirChat(r.channel); send({action:'recentes'});
    return;
  }
  // não deu para abrir aqui: abre no app do Slack
  const t=D.me && D.me.teamId;
  if(t){ send({action:'abrir', url:`slack://user?team=${encodeURIComponent(t)}&id=${encodeURIComponent(r.uid)}`}); toast(T`Não consegui abrir aqui. ${erroSlack(r.error)} Abrindo a conversa com ${primeiroNome(nome)} no Slack.`); }
  else toast(T`Não consegui abrir a conversa com ${nome}. ${erroSlack(r.error)}`);
}

// A página Pessoas usa os contatos e as pendências que já chegaram na janela.
// O acompanhamento ampliado de canais continua restrito ao modo líder.
function pessoasDaFila(fila){
  const pessoas=new Map(), nomes=new Map(), diretas=new Map();
  function incluir(id,nome,av){
    if(!id||id===meId()||pessoas.has(id)) return;
    nome=String(nome||id).replace(/^@/,'');
    const n=semAcento(nome);
    nomes.set(n,nomes.has(n)?null:id);
    pessoas.set(id,{id,nome,avatar:av,minhas:[],dela:[],entregas:[],membro:liderOn()&&naEquipe(id)});
  }
  if(liderOn()) for(const p of equipe()) incluir(p.id,p.nome,p.avatar);
  for(const u of ESC.usuarios) incluir(u.id,u.nome,u.avatar);
  for(const r of D.recentes||[]) if(r.tipo==='dm' && r.user){
    incluir(r.user,r.label,r.avatar); diretas.set(r.id,r.user);
    const p=pessoas.get(r.user); if(p) p.recente=Number(r.latest||0);
  }
  for(const {c,t} of tarefasCaderno()){
    if(!t.dono_id||!tarefaAberta(c.k,t)||t.tipo==='pedi') continue;
    incluir(t.dono_id,t.dono);
    pessoas.get(t.dono_id)?.entregas.push(t);
  }
  for(const i of fila){
    const direta=i.x?.tipo==='dm' || String(i.alvo.channel).startsWith('D');
    let uid=i.quem_id||i.x?.de_id||diretas.get(i.alvo.channel)||i.o?.uid;
    if(!uid && !direta) uid=nomes.get(semAcento(i.quem).replace(/^@/,'')) ||
      (i.tipo!=='outros' && nomes.get(semAcento(i.o?.de).replace(/^@/,'')));
    if(!uid) continue;
    incluir(uid,i.quem,i.avatar);
    const p=pessoas.get(uid);
    if(p) (i.tipo==='outros'?p.dela:p.minhas).push(i);
  }
  return pessoas;
}
// A busca e os filtros valem para o diretório e para o painel ao lado.
// Os totais dos filtros contam pessoas, mesmo quando há vários pedidos.
function diretorioPessoas(){
  const nomes=[...pessoasDaFila(filaAgora()).values()].filter(p=>combinarBusca(UI.buscaPessoas,p.nome));
  const filtros=[
    {id:'todas',nome:T`Todas`,lista:nomes},
    {id:'minhas',nome:T`Com você`,lista:nomes.filter(p=>p.minhas.length)},
    {id:'dela',nome:T`Você aguarda`,lista:nomes.filter(p=>p.dela.length)}
  ];
  const filtro=filtros.find(f=>f.id===UI.filtroPessoas)||filtros[0], lista=filtro.lista;
  for(const p of lista){
    const v=p.membro?varreduraDe(p.id):null;
    p.n=p.minhas.length+p.dela.length+p.entregas.length;
    p.extra=v && (v.espera.length||v.esperam.length||v.proms.length);
    p.atrasoMeu=p.minhas.some(i=>i.pi.cls==='late');
    p.atrasoRetorno=p.dela.some(i=>i.pi.cls==='late');
    p.frentes=p.membro?frentesDe(p.id):[];
    p.st=p.membro?statusPessoa(p.id,p.frentes):null;
    p.atrasoEntrega=p.st?p.st.cls==='err':p.entregas.some(i=>prazoInfo(i.prazo).cls==='late');
    p.atraso=p.atrasoMeu||p.atrasoRetorno||p.atrasoEntrega;
  }
  lista.sort((a,b)=>Number(b.atraso)-Number(a.atraso)||b.n-a.n||(b.recente||0)-(a.recente||0)||a.nome.localeCompare(b.nome));
  return {filtros,filtro,lista};
}
function linhaContato(p){
  const conta=(itens,rotulo,atraso)=>
    `<span class="volume${itens.length?'':' zero'}${atraso?' err':''}"><span>${rotulo} </span>${itens.length||'—'}</span>`;
  const st=p.st;
  const estado=st && !(p.atraso && st.cls==='ok')?estHTML(st):'';
  const atraso=[p.atrasoMeu?T`Prazo vencido com você`:'',p.atrasoRetorno?T`Retorno em atraso`:'',
    p.atrasoEntrega && !st?T`Entrega em atraso`:''].filter(Boolean).join(' · ');
  const entregas=p.entregas.length && st?.cls!=='err'?p.entregas.length+(p.entregas.length===1?T` entrega`:T` entregas`):'';
  const recente=p.recente?T`Última mensagem ${haQuanto(p.recente)}`:'';
  const extra=atraso||entregas||(p.extra?T`Pedidos nos canais`:'')||recente;
  return `<div class="registro-contato">
    <button class="contato" data-sel="p:${esc(p.id)}" ${attrPessoa(p.id,p.nome,p.avatar)}>
      ${avatar(p.avatar,p.nome)}
      <span class="nome-contato"><b>${esc(p.nome)}</b>${estado}
        ${extra?`<small class="${atraso?'err':extra===recente&&p.n?'recente':''}">${esc(extra)}</small>`:''}</span>
      <span class="volumes">${conta(p.minhas,T`Com você`,p.atrasoMeu)}${conta(p.dela,T`Você aguarda`,p.atrasoRetorno)}</span>
    </button>
    <button class="tbtn icon dm-contato" data-dm="${esc(p.id)}" title="${T`Mensagem direta para ${esc(p.nome)}`}">${ICON.thread}</button>
  </div>`;
}
// As frentes já juntaram a promessa, a tarefa e o pedido. Uma entrega
// vencida que também bloqueia outra aparece uma vez e atende aos dois filtros.
function entregasEquipe(lista){
  const itens=[];
  for(const p of lista) for(const g of p.frentes) for(const e of g.entregas){
    if(e.feita) continue;
    const pi=prazoInfo(e.prazo);
    const bloqueio=[e.bloqueante?T`Bloqueia outra entrega`:'',e.etapa.espera?e.etapa.txt:''].filter(Boolean).join(' · ');
    if(bloqueio || pi.cls==='late' || pi.cls==='today') itens.push({p,g,e,pi,bloqueio});
  }
  return itens.sort((a,b)=>a.pi.ord-b.pi.ord || Number(!!b.bloqueio)-Number(!!a.bloqueio));
}
function panoramaEquipe(lista){
  const itens=entregasEquipe(lista);
  if(!itens.length) return '';
  const filtros=[
    {id:'todas',nome:T`Todas`,lista:itens},
    {id:'late',nome:T`Atrasadas`,lista:itens.filter(i=>i.pi.cls==='late')},
    {id:'today',nome:T`Para hoje`,lista:itens.filter(i=>i.pi.cls==='today')},
    {id:'bloqueios',nome:T`Bloqueios`,lista:itens.filter(i=>i.bloqueio)}
  ];
  const filtro=filtros.find(f=>f.id===UI.filtroEntregasEquipe && f.lista.length)||filtros[0];
  const mais=!!UI.maisEntregasEquipe, limite=3;
  const linha=({p,g,e,pi,bloqueio})=>`<button class="atalho-fila" ${attrAlvo(e.alvo)} title="${T`Ver a mensagem`}">
    ${forma(e.soPromessa?'prometeu':'tarefas')}
    <span><span class="texto-entrega">${esc(emojiTexto(e.texto))}</span>
      <small><b>${esc(p.nome)}</b>${bloqueio?` · <span class="warn">${esc(bloqueio)}</span>`:''} · ${esc(g.onde)}</small></span>
    ${pi.txt?`<span class="quando ${pi.cls}">${esc(pi.txt)}</span>`:''}</button>`;
  return `<section class="entregas-equipe">
    <div class="cab-frentes"><h3 class="rotulo-fio">${T`Entregas da equipe`}</h3>
      <div class="segm" role="group" aria-label="${T`Filtrar entregas da equipe`}">${filtros.map(f=>
        `<button data-entregas-equipe="${f.id}" data-foco="entregas-${f.id}" aria-pressed="${f===filtro}" ${f.lista.length?'':'disabled'}>${f.nome} <span>${f.lista.length}</span></button>`).join('')}</div></div>
    <div class="cartao">${(mais?filtro.lista:filtro.lista.slice(0,limite)).map(linha).join('')}</div>
    ${filtro.lista.length>limite?`<button class="btn sm ghost" data-entregas-equipe="mais" data-foco="entregas-mais" aria-expanded="${mais}">${mais?T`Mostrar menos`:T`Mostrar mais`}</button>`:''}
  </section>`;
}
function renderPessoas(M){
  const {filtros,filtro,lista}=diretorioPessoas();
  const buscando=!!UI.buscaPessoas, ativa=filtro.id!=='todas';
  let h=`<div class="home pessoas"><div class="cab-pessoas"><div class="titulo-fila"><h2>${T`Pessoas`}</h2>
    ${liderOn()?`<button class="btn sm" data-act="pal-pessoas">${ICON.plus} ${T`Adicionar à equipe`}</button>`:''}
    ${campoFiltro('busca-pessoas',T`Buscar por nome`,UI.buscaPessoas)}</div>${avisoConexao()}`;
  if(lista.length||buscando||ativa) h+=`<div class="filtros" role="group" aria-label="${T`Filtrar pessoas`}">${filtros.map(f=>
      `<button data-filtro-pessoas="${f.id}" aria-pressed="${f===filtro}">${f.nome} <span>${f.lista.length}</span></button>`).join('')}</div>`;
  h+='</div>';
  if(liderOn()) h+=panoramaEquipe(lista);
  const grupo=(titulo,ps)=>{
    if(!ps.length) return '';
    const colunas=ps.some(p=>p.minhas.length||p.dela.length);
    return `<div class="grupo-contatos${colunas?'':' sem-volumes'}">
      <div class="titulos-contatos"><h3 class="rotulo-fio">${titulo} <span>${ps.length}</span></h3>
        ${colunas?`<span class="volumes"><span>${T`Com você`}</span><span>${T`Você aguarda`}</span></span>`:''}</div>
      <div class="cartao">${ps.slice(0,UI.limPessoas||60).map(linhaContato).join('')}</div></div>`+
      (ps.length>(UI.limPessoas||60)?`<button class="btn ghost" data-act="mais-pessoas">${T`Mostrar mais`}</button>`:'');
  };
  h+=grupo(T`Minha equipe`,lista.filter(p=>p.membro))+grupo(T`Em aberto`,lista.filter(p=>!p.membro&&p.n))+
     grupo(T`Outros contatos`,lista.filter(p=>!p.membro&&!p.n));
  if(!lista.length && (D.slack_ok||buscando||ativa)){
    const vazio=buscando?T`Nenhuma pessoa encontrada nesta busca.`:ativa?T`Nenhuma pessoa neste filtro.`:
      T`Seus contatos vão aparecer quando o Slack terminar de sincronizar.`;
    h+=`<div class="vazio">${vazio}${buscando||ativa?` <button class="btn sm ghost" data-filtro-pessoas="${buscando?'limpar':'todas'}">${buscando?T`Limpar busca`:T`Ver todas`}</button>`:''}</div>`;
  }
  atualizarCentro(M,h+'</div>','busca-pessoas');
}
$('#main').addEventListener('click',e=>{
  const entregas=e.target.closest('[data-entregas-equipe]')?.dataset.entregasEquipe;
  if(entregas){
    if(entregas==='mais') UI.maisEntregasEquipe=!UI.maisEntregasEquipe;
    else{ UI.filtroEntregasEquipe=entregas; UI.maisEntregasEquipe=false; }
    renderMain();
    return;
  }
  const id=e.target.closest('[data-filtro-pessoas]')?.dataset.filtroPessoas;
  if(!id) return;
  if(id==='limpar') UI.buscaPessoas='';
  else{ UI.filtroPessoas=id; guardarVista({pessoas:id}); }
  UI.limPessoas=60;
  renderMain(); renderRight();
  $('#rbody').scrollTop=0;
  (id==='limpar'?$('#busca-pessoas'):$('.pessoas [aria-pressed="true"]'))?.focus({preventScroll:true});
});

// No diretório, cada atalho identifica a pessoa. Na ficha, mostra a conversa.
function pendenciasPessoa(lista,direcao,individual=false){
  const minhas=direcao==='minhas', titulo=minhas?T`Com você`:T`Você aguarda`;
  const dm=individual && lista.length?dmDe(lista[0].id)?.id:null;
  const itens=lista.flatMap(p=>p[direcao].map(i=>{
    const contexto=individual?(dm && i.alvo.channel===dm?T`Mensagem direta`:i.onde):p.nome;
    return `<button class="pedido-contato${individual?'':' no-diretorio'}" data-ir-item="${esc(i.key)}">
      ${individual?forma(i.tipo):avatar(p.avatar,p.nome,'sm')}
      <span class="assunto-contato"><span class="referencia-contato"><b>${esc(contexto)}</b>
        <span class="quando ${i.pi.cls}">${esc(i.rotulo)}</span></span>
        <span class="trecho-contato">${esc(i.tituloFila||i.texto)}</span></span>
    </button>`;
  }));
  const vazio=minhas?T`Nada pendente com você.`:T`Nenhum retorno pendente.`;
  return `<section class="rs direcao-contato"><h3>${titulo} <span class="n">${itens.length}</span></h3>
    ${itens.join('')||`<p class="muted">${vazio}</p>`}</section>`;
}
function painelPessoas(){
  const {lista,filtro}=diretorioPessoas();
  if(!lista.length) return `<div class="rs"><p class="muted">${T`Nenhuma pessoa para exibir.`}</p></div>`;
  if(!lista.some(p=>p.minhas.length||p.dela.length)) return `<div class="rs"><p class="muted">${T`Sem pendências com estes contatos.`}</p></div>`;
  return (filtro.id==='dela'?'':pendenciasPessoa(lista,'minhas'))+
    (filtro.id==='minhas'?'':pendenciasPessoa(lista,'dela'));
}
function painelPessoa(uid){
  const p=pessoasDaFila(filaAgora()).get(uid);
  const lista=p?[p]:[];
  const rs=liderOn() && naEquipe(uid) && dadosDe(uid)?.resumo;
  // sem o painel ao lado, a própria página já lista as entregues
  const entregues=!painelVisivel()?'':frentesDe(uid).flatMap(g=>g.entregas.filter(e=>e.feita)).sort((a,b)=>b.quando-a.quando).map(e=>`<button class="atalho-fila" ${attrAlvo(e.alvoProva||e.alvo)}><span class="ok">${ICON.check}</span><span>${esc(emojiTexto(e.texto))}</span></button>`).join('');
  const pendencias=p?.minhas.length||p?.dela.length?pendenciasPessoa(lista,'minhas',true)+pendenciasPessoa(lista,'dela',true):
    `<div class="rs"><p class="muted">${T`Sem pendências entre vocês.`}</p></div>`;
  // o resumo é uma foto do dia em que foi escrito: fica à parte, com a data, e fechado quando já passou da semana
  const aberto=UI.resumos?.[uid]??(rs?.t>=agora()-7*86400);
  return pendencias+(entregues?`<section class="rs direcao-contato"><h3>${T`Entregues nos últimos 7 dias`}</h3>${entregues}</section>`:'')+
    (rs?.texto?`<details class="rs direcao-contato resumo-pessoa" data-uid="${esc(uid)}" ${aberto?'open':''}><summary><h3>${T`Resumo de ${diaMes(new Date(rs.t*1000))}`}</h3></summary>
      <p class="muted">${T`Escrito naquele dia. O que mudou depois não aparece aqui.`}</p>${resumoHTML(rs.texto)}</details>`:'');
}
document.addEventListener('toggle',e=>{ if(e.target.matches?.('.resumo-pessoa')) (UI.resumos??={})[e.target.dataset.uid]=e.target.open; },true);

// ======================================================================
// frentes: tudo o que a pessoa tem numa mesma conversa, junto e com a etapa.
// A entrega que o Claude anotou, a promessa que ela escreveu ("We can deliver
// by Tuesday") e o que ela espera de alguém para entregar são a mesma coisa:
// viram uma entrega só, com "Assumiu → Esperando a Lara → Entregue".
// ======================================================================
function chaveFrente(ch, th){ return ch ? ch+(th?':'+th:'') : ''; }
function convDaFrente(fk){
  const s=D.seguidas||{}; if(s[fk]) return {...s[fk], k:fk};
  const ch=fk.split(':')[0]; return s[ch] ? {...s[ch], k:ch} : null;
}
function _pal(t){ return new Set((semAcento(String(t||'')).toLowerCase().match(/[a-z0-9]{3,}/g))||[]); }
// "guia 12" e "guia 14" são coisas diferentes, mesmo com todas as outras palavras iguais (data e hora não contam)
function outroNumero(a, b){
  const nums=t=>String(t||'').replace(/\d+[\/:h]\d*/g,' ').match(/\d+/g)||[], A=nums(a), B=nums(b);
  return !!A.length && !!B.length && !A.some(x=>B.includes(x));
}
function parecidasJS(a, b){
  const A=_pal(a), B=_pal(b); if(!A.size||!B.size||outroNumero(a,b)) return false;
  let n=0; for(const w of A) if(B.has(w)) n++;
  return n>=2 && n/Math.min(A.size,B.size)>=0.5;
}
// "Caio" e "Caio Moreira Lima" são a mesma pessoa; "Caio Silva" e "Caio Moreira" não
function mesmoNome(a, b){
  a=semAcento(String(a||'').replace(/^@/,'').trim()); b=semAcento(String(b||'').replace(/^@/,'').trim());
  if(!a||!b) return false; if(a===b) return true;
  const pa=a.split(/\s+/), pb=b.split(/\s+/);
  return pa[0]===pb[0] && (pa.length===1 || pb.length===1);
}
// A tarefa do Claude e a promessa que a pessoa escreveu são a mesma entrega? Tirando o que toda entrega tem (mandar, hoje,
// sexta), as palavras de uma têm de estar todas na outra: "guia da Aurora" e "guia da Nimbus" são duas.
const TODA_ENTREGA=new Set(('mando mandar envio enviar entrego entregar passo passar subo subir faco fazer termino terminar fecho fechar vou vamos '+
  'gente consigo ate hoje amanha segunda terca quarta quinta sexta sabado domingo feira dia semana para pra pro por com que uma isso ainda '+
  'send share deliver finish will have can the this that today tomorrow monday tuesday wednesday thursday friday saturday sunday week for and with you').split(' '));
function mesmaEntrega(a, b){
  if(outroNumero(a,b)) return false;
  const so=t=>[..._pal(t)].filter(w=>!TODA_ENTREGA.has(w) && !/^\d+h\d*$/.test(w)), A=so(a), B=so(b);
  return !!A.length && !!B.length && (A.every(w=>B.includes(w)) || B.every(w=>A.includes(w)));
}
function juntarNomes(ns){ return listaPalavras(ns.filter(Boolean)) || T`alguém`; }
function frentesDe(uid){
  const i=infoPessoa(uid), F={}, ordem=[], f=D.feitos||{}, desde=agora()-7*86400;
  const fr=(fk, base)=>{ if(!F[fk]){ F[fk]={fk, entregas:[], espera:[], esperam:[], ...base}; ordem.push(fk); } return F[fk]; };
  const ondeTarefa=(c,t)=>{ const ch=c.channel||c.k.split(':')[0], th=c.thread_ts||(t.origem&&t.origem.thread_ts)||null; return {ch, th}; };
  // 1) as entregas que o Claude anotou (abertas, e as feitas nos últimos 7 dias)
  for(const {c,t} of tarefasCaderno()){
    if(t.dono_id!==uid) continue;
    const marcada=f[chaveTar(c.k,t)] || (t.tipo==='pedi'&&f[chaveAg(c.k,t)]), feita=t.status==='feita' || !!marcada;
    // entregue quando a mensagem que mostra foi escrita (prova.ts), não quando o Claude leu
    const quando=t.status==='feita' ? Number((t.prova&&t.prova.ts)||t.feita_em||0) : Number(marcada||0);
    if(feita && quando<desde) continue;
    const {ch, th}=ondeTarefa(c,t), g=fr(chaveFrente(ch,th), {channel:ch, thread:th});
    g.entregas.push({texto:t.texto, prazo:t.prazo, prazoEditado:t.seu?.includes('prazo'), origem:t.origem, feita, quando, prova:t.prova, porVoce:feita&&t.status!=='feita',
      bloqueante:t.bloqueante, keys:[t.tipo==='pedi'?chaveAg(c.k,t):chaveTar(c.k,t)], alvo:alvoOrigem(c,t.origem), alvoProva:t.prova?alvoOrigem(c,t.prova):null});
  }
  // 2) o que ela prometeu com prazo (sem Claude). Vira a mesma entrega quando saiu da mesma mensagem, diz a mesma coisa
  // ou é a única promessa na thread de um pedido só. Na dúvida ficam as duas: uma repetida custa menos que uma escondida
  const {proms, entregues, esperam, espera}=varreduraDe(uid), promessas=[...proms,...entregues];
  const doCanal=ch=>ordem.flatMap(fk=>F[fk].channel===ch?F[fk].entregas:[]);
  for(const p of promessas){
    const fk=chaveFrente(p.channel, p.thread_ts), marcada=Number(f[p.key]||0);
    const daThread=p.thread_ts?doCanal(p.channel).filter(e=>!e.soPromessa && e.origem?.ts && (e.origem.thread_ts||e.origem.ts)===p.thread_ts):[];
    // entregue antes de ela prometer não é a entrega desta promessa
    const pode=e=>(!e.prom||e.soPromessa) && (!e.feita||e.quando>=Number(p.ts));
    const unica=daThread.length===1 && pode(daThread[0]) && Number(daThread[0].origem.ts)<Number(p.ts) &&
      promessas.filter(q=>q.channel===p.channel && q.thread_ts===p.thread_ts).length===1;
    const e=doCanal(p.channel).find(e=>e.origem?.ts===p.ts) ||
      [...new Set([...(F[fk]?.entregas||[]),...daThread])].find(e=>pode(e) && mesmaEntrega(e.texto,p.texto)) || (unica?daThread[0]:null);
    if(e){
      e.prom??=p;
      // Uma promessa pode completar o prazo que faltou no caderno, salvo se você o retirou.
      if(!e.prazo && !e.prazoEditado) e.prazo=p.prazo;
      if(!e.feita||marcada) e.keys.push(p.key);
      continue;
    }
    fr(fk, {channel:p.channel, thread:p.thread_ts||null, label:p.label}).entregas.push({texto:p.texto, prazo:p.prazo, prom:p,
      origem:{ts:p.ts, de:i.nome, texto:p.mensagem}, feita:!!marcada, quando:marcada, porVoce:!!marcada, keys:[p.key],
      alvo:{channel:p.channel, thread:p.thread_ts||null, msg:p.ts}, soPromessa:true});
  }
  // 3) o que ela espera de alguém: a pergunta sem resposta e o que o caderno diz que devem a ela ("para Caio")
  for(const x of espera){
    const g=fr(chaveFrente(x.channel, x.thread_ts), {channel:x.channel, thread:x.thread_ts||null, label:x.label});
    g.espera.push({oks:[chaveDela(uid,x)], quem:x.quem, texto:textoPlano(x.texto), desde:Number(x.ts), ts:x.ts, alvo:{channel:x.channel, thread:x.thread_ts||null, msg:x.ts}});
  }
  for(const {c,t} of tarefasCaderno()){
    if(t.dono_id===uid || t.dono==='eu' || !t.para || !mesmoNome(t.para, i.nome) || !tarefaAberta(c.k,t)) continue;
    const {ch, th}=ondeTarefa(c,t), g=fr(chaveFrente(ch,th), {channel:ch, thread:th});
    const ja=g.espera.find(e=>(t.origem&&e.ts===t.origem.ts) || parecidasJS(e.texto, t.texto));
    const key=t.tipo==='pedi'?chaveAg(c.k,t):chaveTar(c.k,t);
    if(ja){ ja.tarefa=t.texto; ja.quem=ja.quem||t.dono; ja.oks.push(key); continue; }
    g.espera.push({oks:[key], quem:t.dono, tarefa:t.texto, texto:t.origem?textoPlano(t.origem.texto):'', desde:Number((t.origem&&t.origem.ts)||t.criada||agora()),
      ts:t.origem&&t.origem.ts, alvo:alvoOrigem(c,t.origem)});
  }
  // 4) quem espera resposta dela
  for(const x of esperam){
    const th=x.tipo==='mencao'?x.thread_ts:null;
    const g=fr(chaveFrente(x.channel, th), {channel:x.channel, thread:th, label:x.label, tipo:x.tipo});
    g.esperam.push({...x, ok:chaveDela(uid,x)}); if(th && x.titulo && !g.tituloThread) g.tituloThread=x.titulo;
  }
  // o pedido que virou entrega e ainda não teve resposta dela é a etapa da entrega, não uma linha a mais. O pedido solto no
  // canal e a thread dele são duas chaves da mesma conversa. Entregue, o pedido de antes da entrega sai junto
  for(const g of Object.values(F)) for(const e of g.entregas){
    if(!e.origem) continue;
    const mesma=x=>[x.ultima_ts, x.desde].includes(e.origem.ts);
    for(const h of Object.values(F)){
      if(h.channel!==g.channel) continue;
      const x=h.esperam.find(mesma) || (h===g && h.esperam.find(x=>(x.contexto||[]).some(m=>m.ts===e.origem.ts)
        || parecidasJS(textoPlano(x.texto), textoPlano(e.origem.texto))));
      if(!x || (e.feita ? Number(x.ultima_ts)>e.quando : e.semResposta)) continue;
      if(!e.feita) e.semResposta=x;
      h.esperam=h.esperam.filter(y=>y!==x);
    }
  }
  juntarAssuntos(uid, F, ordem);
  return ordem.filter(fk=>F[fk].entregas.length||F[fk].espera.length||F[fk].esperam.length).map(fk=>{
    const g=F[fk], c=convDaFrente(g.fonte||fk);
    g.conv=c;
    // o título do Claude é da conversa acompanhada; uma thread de um canal acompanhado inteiro tem o assunto dela
    const exata=c && (c.k===(g.fonte||fk) || !g.thread);
    const raiz=g.thread && c ? (c.mensagens||[]).find(m=>m.ts===g.thread) : null;
    if(!g.resumo && exata && c.analise?.resumo) g.resumo=curto(c.analise.resumo,240);
    g.titulo=g.assunto || (exata && c.analise && c.analise.titulo) || g.tituloThread || (raiz && curto(textoPlano(raiz.text),80)) || null;
    g.onde=g.fontes ? [...new Set(g.fontes.map(f=>String(f.channel).startsWith('D')?T`mensagem direta`:ondeFrente(f)))].join(' · ') : ondeFrente(g);
    // a espera dela é da conversa: só vira a etapa quando há uma entrega aberta (com duas, cada uma diria
    // "Esperando a Lara" sem ser por ela; a espera aparece uma vez, em "Também nesta conversa")
    const sozinha=g.entregas.filter(e=>!e.feita).length===1;
    for(const e of g.entregas) e.etapa=etapaEntrega(e, g, sozinha);
    g.entregas.sort((a,b)=>(a.feita-b.feita) || prazoInfo(a.prazo).ord-prazoInfo(b.prazo).ord);
    const abertas=g.entregas.filter(e=>!e.feita);
    // a espera que não virou etapa (duas entregas abertas) ainda trava a conversa: o peso que ela teria na etapa
    const travou=abertas.length>1 ? (abertas.some(e=>prazoInfo(e.prazo).cls==='late')?4:3) : 1.5;
    g.peso=Math.max(0, ...abertas.map(e=>e.etapa.peso), g.esperam.length?2:0, g.espera.length?travou:0);
    g.prazo=Math.min(9e15, ...abertas.filter(e=>e.prazo).map(e=>prazoInfo(e.prazo).ord));
    g.feita=!abertas.length && !g.espera.length && !g.esperam.length;
    return g;
  }).sort((a,b)=>(a.feita-b.feita) || b.peso-a.peso || a.prazo-b.prazo);
}
function ondeFrente(g){
  const c=convDaFrente(g.fk);
  return g.tipo==='dm' ? T`mensagem direta` : label(c ? c.name : (g.label||g.channel));
}
// O que o Claude entendeu ao abrir a página (bridge.entender_pessoa): entregas de conversas diferentes que são do mesmo
// trabalho ficam num cartão só, com título e texto claros. O que ele não leu continua por conversa
function juntarAssuntos(uid, F, ordem){
  const lidos=((liderOn() && naEquipe(uid) && dadosDe(uid)||{}).entendido||{}).assuntos||[], tem=(ks,lista)=>ks.some(k=>(lista||[]).includes(k));
  lidos.forEach((a,n)=>{
    const g={fk:'as:'+n, assunto:a.titulo, resumo:a.resumo, entregas:[], espera:[], esperam:[], fontes:[]}, de=f=>{ if(!g.fontes.includes(f)) g.fontes.push(f); };
    for(const x of a.entregas||[]) for(const feita of [false,true]){   // a que já foi entregue não esconde a que falta
      const es=[];
      for(const f of Object.values(F)) for(const e of f.entregas) if(!e.juntas && e.feita===feita && tem(e.keys,x.keys)){ es.push(e); de(f); f.entregas=f.entregas.filter(y=>y!==e); }
      if(!es.length) continue;
      es.sort((p,q)=>Number(p.origem?.ts||0)-Number(q.origem?.ts||0));
      for(const e of es) e.titulado=true;
      const dele=es.find(e=>!e.soPromessa), ult=es.at(-1);   // a tarefa do caderno segue a conversa: o texto e o prazo dela valem mais
      let prazo=dele?dele.prazo:x.prazo||ult.prazo;
      if(dele && !prazo && !dele.prazoEditado) prazo=es.filter(e=>e.prom?.prazo).at(-1)?.prom.prazo;
      g.entregas.push({...ult, ...(dele||{}), texto:dele?dele.texto:x.texto, prazo, soPromessa:false, juntas:es, alvo:ult.alvo,
        keys:[...new Set(es.flatMap(e=>e.keys))], bloqueante:es.some(e=>e.bloqueante), semResposta:es.map(e=>e.semResposta).find(Boolean), quando:Math.max(...es.map(e=>e.quando||0))});
    }
    for(const f of Object.values(F)){
      const pedem=f.esperam.filter(e=>tem([e.ok],a.outros)), espera=f.espera.filter(e=>tem(e.oks,a.outros));
      if(!pedem.length && !espera.length) continue;
      de(f); g.esperam.push(...pedem); g.espera.push(...espera);
      f.esperam=f.esperam.filter(e=>!pedem.includes(e)); f.espera=f.espera.filter(e=>!espera.includes(e));
    }
    if(!g.fontes.length) return;
    const f=g.fontes.find(f=>!String(f.channel).startsWith('D'))||g.fontes[0];   // o canal do trabalho, não a conversa em que se falou dele
    Object.assign(g, {fonte:f.fk, channel:f.channel, thread:f.thread, label:f.label, tipo:f.tipo});
    F[g.fk]=g; ordem.push(g.fk);
  });
}
// falta o Claude ler alguma coisa desta página? (a tarefa do caderno ele já escreveu)
function faltaEntender(uid){
  const v=varreduraDe(uid), lidos=((dadosDe(uid)||{}).entendido||{}).lidos||[];
  return [...v.proms.map(p=>p.key), ...v.esperam.map(x=>chaveDela(uid,x)), ...v.espera.map(x=>chaveDela(uid,x))].filter(k=>!lidos.includes(k));
}
// abrir a página é o pedido: uma leitura por novidade, sem repetir a cada redesenho
function entenderPessoa(uid){
  const falta=faltaEntender(uid), marca=uid+'|'+falta.join('|');
  if(!falta.length || UI.entendeu===marca || cfg().claude_auto===false || pausaClaude()) return;
  UI.entendeu=marca; send({action:'entender_pessoa', id:uid});
}
// a etapa de uma entrega: assumiu/pediram → em andamento | esperando alguém | atrasada → entregue
function etapaEntrega(e, g, sozinha=true){
  if(e.feita) return {n:3, cls:'ok', txt:T`Entregue`, peso:0};
  const late=prazoInfo(e.prazo).cls==='late';
  if(e.semResposta) return {n:1, cls:late?'err':'warn', txt:T`Sem resposta`, peso:late?4:3};
  if(sozinha && g.espera.length){
    const quem=[...new Set(g.espera.filter(x=>x.quem).map(x=>aNome(nomeCurtoDe(x.quem))))];
    return {n:2, espera:true, cls:late?'err':'warn', txt:quem.length?T`Esperando ${juntarNomes(quem)}`:T`Esperando resposta`, peso:late?4:3};
  }
  if(late) return {n:2, cls:'err', txt:T`Atrasada`, peso:4};
  return {n:2, cls:'', txt:T`Em andamento`, peso:1};
}
function etapasHTML(e, pn){
  const o=e.origem||{}, assumiu=e.prom || (o.de && mesmoNome(o.de, pn)) || !o.de;
  const p1=assumiu ? T`Assumiu`+(e.soPromessa&&e.prom ? ' '+quandoCurto(e.prom.ts) : '') : T`${nomeCurtoDe(o.de,true)||T`Alguém`} pediu`;
  const st=(n, txt, cls)=>{ const feito=e.etapa.n>n || (e.etapa.n===3&&n===3), agora_=e.etapa.n===n&&n<3;
    return `<span class="st${feito?' feito':''}${agora_?' agora '+cls:''}"><span class="dot${feito?' cheio':agora_?' '+cls+' cheio':''}"></span>${esc(txt)}</span>`; };
  const sr=e.semResposta, t1=e.etapa.n===1 ? T`${p1} · sem resposta ${sr?espera(Number(sr.desde||sr.ultima_ts||agora())):''}` : p1;
  const t2=e.etapa.n===2 ? e.etapa.txt : T`Em andamento`;
  return `<div class="etapas">${st(1,t1,e.etapa.cls)}<span class="ln"></span>${st(2,t2,e.etapa.cls)}<span class="ln"></span>${st(3,T`Entregue`,'ok')}</div>`;
}
// uma linha da linha do tempo: quando · quem/como · "o que disse"
function tlLinha(ts, quando, txt, cita, alvo, extra, quem){
  const at=attrAlvo(alvo), tag=at?'button':'div';
  const av=quem ? avatar(quem.avatar, quem.nome, 'xs') : '<div class="av xs vazio-av"></div>';
  return `<${tag} class="evento-pessoa" ${at}>${av}<time>${esc(quando||quandoCurto(ts))}</time>
    <span class="tx2">${txt}${cita?` <span class="cita">“${esc(curto(emojiTexto(cita),140))}”</span>`:''}${extra||''}</span></${tag}>`;
}
// o rosto de alguém pelo nome (da equipe, do espaço ou o da própria pessoa da página)
function rostoDe(nome, pess){
  if(pess && mesmoNome(nome, pess.nome)) return pess;
  const u=pessoaPorNome(nome); return {nome, avatar:u&&u.avatar||null};
}
function comecoEntrega(e, pn, pess, linhas){
  const o=e.origem||{};
  if(e.prom){
    // a frase inteira; quando ela já é o título (o Claude ainda não leu), não se repete embaixo
    const frase=textoPlano(e.prom.mensagem||e.prom.texto), igual=e.soPromessa && semAcento(frase).replace(/\W+/g,'')===semAcento(textoPlano(e.texto)).replace(/\W+/g,'');
    if(!igual || e.titulado) linhas.push(tlLinha(e.prom.ts, null, T`${esc(nomeCurtoDe(pn,true))} assumiu:`, frase, {channel:e.prom.channel, thread:e.prom.thread_ts||null, msg:e.prom.ts}, '', pess));
  } else if(o.ts){
    const sr=e.semResposta, desde=sr?Number(sr.desde||sr.ultima_ts||o.ts):0, cl=sr?calor(desde, sr.n||1):'';
    linhas.push(tlLinha(o.ts, null, esc(mesmoNome(o.de,pn)?T`${nomeCurtoDe(pn,true)} disse:`:T`${nomeCurtoDe(o.de,true)||T`Alguém`} pediu:`), textoPlano(o.texto), e.alvo,
      sr?` <span class="${cl||'warn'}">${T`· sem resposta ${esc(daNome(nomeCurtoDe(pn)))} ${esc(espera(desde))}${(sr.n||1)>1?' · '+esc(cobrou({n:sr.n, pessoas:sr.pessoas})):''}`}</span>`:'', rostoDe(o.de, pess)));
  }
}
function entregaHTML(e, g, pn, sozinha, pess){
  const ct=e.feita ? {txt:T`entregue ${e.quando?quandoCurto(e.quando):''}`, cls:'ok'} : contagem(e.prazo);
  const k=registrar('frente', {key:'fr:'+e.keys[0], oks:e.keys, texto:e.texto, alvo:e.alvo, porVoce:e.porVoce});
  const linhas=[];
  // como começou (cada mensagem que fala dela, da mais antiga para a mais nova)
  for(const m of e.juntas||[e]) comecoEntrega(m, pn, pess, linhas);
  // o que está parando (com uma entrega só na conversa, fica junto dela)
  if(sozinha && !e.feita) for(const x of g.espera) linhas.push(esperaLinha(x, pn, pess));
  // como acabou
  if(e.feita) linhas.push(e.prova ? tlLinha(e.prova.ts, null, esc(nomeCurtoDe(e.prova.de,true)||T`Alguém`)+':', textoPlano(e.prova.texto), e.alvoProva, ` <span class="ok">${T`· entrega identificada pela IA`}</span>`, rostoDe(e.prova.de, pess))
    : tlLinha(e.quando, null, T`Você marcou como entregue`, '', null, '', {nome:(D.me||{}).nomeCompleto, avatar:(D.me||{}).avatar}));
  return `<div class="ent${e.feita?T` feita`:''}" data-item="${esc(k)}">
    <button class="et" data-it="abrir"><span class="a">${esc(emojiTexto(e.texto))}${e.bloqueante&&!e.feita?` <span class="warn">${T`· bloqueante`}</span>`:''}</span><span class="w ${ct.cls}">${esc(ct.txt)}</span></button>
    ${etapasHTML(e, pn)}
    ${linhas.length?`<div class="tl"><div class="tl-t">${T`O que aconteceu`}</div>${linhas.join('')}</div>`:''}
    <div class="acts"><button class="btn sm" data-it="abrir">${T`Ver conversa`}</button>${e.feita ? (e.porVoce?`<button class="btn sm ghost" data-it="desfazer">${T`Desfazer`}</button>`:'')
      : `<button class="btn sm ghost" data-it="resolver" title="${T`O Claude também marca a entrega se ela aparecer em uma conversa acompanhada`}">${ICON.check} ${T`Marcar como entregue`}</button>`}</div></div>`;
}
// a linha de quem espera, com o botão para quando você já sabe que foi resolvido
function linhaResolver(linha, oks, texto, rotulo, aviso, dica){
  const k=registrar('frente', {key:'fr:'+oks[0], oks, texto, aviso});
  return `<div class="linha-espera" data-item="${esc(k)}">${linha}<button class="btn sm ghost" data-it="resolver" title="${dica}">${ICON.check} ${rotulo}</button></div>`;
}
function esperaLinha(x, pn, pess){
  const desde=Number(x.desde||agora()), quente=agora()-desde>4*3600;
  const oque=x.tarefa ? esc(x.tarefa.charAt(0).toLowerCase()+x.tarefa.slice(1)) : '';
  const q=x.quem?nomeCurtoDe(x.quem):'', quemPediu=esc(nomeCurtoDe(pn,true));
  // cada idioma monta a frase do seu jeito: "pediu à Bia", "asked Bia"; e com você, "asked you", "te pidió"
  const pediu=!q?T`${quemPediu} pediu`:ehEu(x.quem)?T`${quemPediu} pediu a você`:T`${quemPediu} pediu ${esc(IDIOMA==='en'?q:(IDIOMA==='pt'&&ehA(q)?'à ':'a ')+q)}`;
  return linhaResolver(tlLinha(desde, null, pediu+(oque?': '+oque:''), oque?'':x.texto, x.alvo,
    ` <span class="${quente?'warn':'muted'} sem-quebra">${T`· sem resposta ${esc(espera(desde))}`}</span>`, pess), x.oks,
    T`${pn} esperava: ${curto(x.tarefa||x.texto,80)}`, T`Já recebeu`, T`Marcado como recebido`, T`${esc(pn)} já teve essa resposta`);
}
function esperamLinha(x, pn, pess){
  const desde=Number(x.desde||x.ultima_ts||agora()), eu=x.de_id && x.de_id===meId();
  const quem=eu?T`Você`:(nomeCurtoDe(x.de,true)||T`Alguém`), cl=calor(desde, x.n||1);
  return linhaResolver(tlLinha(desde, null, T`${esc(quem)} espera resposta ${esc(daNome(pn))}:`, textoPlano(x.texto), {channel:x.channel, thread:alvoAw(x).thread, msg:x.ultima_ts||null},
    ` <span class="${cl||'muted'} sem-quebra">· ${esc(espera(desde))}${(x.n||1)>1?' · '+esc(cobrou({n:x.n, pessoas:x.pessoas})):''}</span>`, {nome:x.de, avatar:x.avatar||null}), [x.ok,suaEspera(x)].filter(Boolean),
    T`${pn} respondeu: ${curto(textoPlano(x.texto),80)}`, T`Já respondeu`, T`Marcado como respondido`, T`${esc(pn)} já respondeu por outro lugar`);
}
function frenteHTML(g, pn, pess){
  const seguir = !g.conv && g.entregas.some(e=>!e.feita) && g.channel
    ? `<button class="btn sm ghost" data-seguir-frente="${esc(g.channel+'|'+(g.thread||''))}" title="${T`O Claude passa a ler esta conversa e marca as entregas`}">${ICON.spark} ${T`Acompanhar com o Claude`}</button>` : '';
  const al={channel:g.channel, thread:g.thread||null};
  const av=g.conv ? avatarConversa(g.conv) : {url:null, tipo:g.tipo==='dm'?'dm':String(g.channel||'').startsWith('D')?'dm':'canal'};
  const onde=[g.titulo?g.onde:'', g.thread&&!(g.fontes?.length>1)?'thread':'', g.conv?T`o Claude acompanha`:''].filter(Boolean).join(' · ');
  let x=`<div class="frente${g.feita?T` feita`:''}"><div class="cab-frente"><button class="fh" ${attrAlvo(al)}>${avatar(av.url, g.onde, '', av.tipo)}
    <span class="tx"><b>${esc(g.titulo||g.onde)}</b>${onde?`<small>${esc(onde)}</small>`:''}</span></button>${seguir}${botaoProjetoFrente(g)}</div><div class="fc">${g.resumo?`<p class="resumo-frente">${esc(g.resumo)}</p>`:''}`;
  const sozinha=g.entregas.filter(e=>!e.feita).length===1;
  x+=g.entregas.map(e=>entregaHTML(e, g, pn, sozinha, pess)).join('');
  // o que não é entrega: quem espera resposta dela, e o que ela espera (quando não cabe numa entrega só)
  const soltas=[...g.esperam.map(xx=>esperamLinha(xx, pn, pess)), ...(sozinha?[]:g.espera.map(xx=>esperaLinha(xx, pn, pess)))];
  if(soltas.length) x+=`<div class="tl avulsa">${g.entregas.length?`<div class="tl-t">${T`Também nesta conversa`}</div>`:''}${soltas.join('')}</div>`;
  return x+'</div></div>';
}
// resumo da semana: o Claude escreve em tópicos ("**Entregou:**" e itens "- 04/12: …");
// vira títulos, itens com a data numa coluna, e o que está travado em destaque
function resumoHTML(t){
  const inl=x=>fmtSlack(String(x||'').replace(/\*\*(.+?)\*\*/g,'*$1*'));
  let h='', lista=false;
  const abre=()=>{ if(!lista){ h+='<div class="rsm-l">'; lista=true; } }, fecha=()=>{ if(lista){ h+='</div>'; lista=false; } };
  for(const l0 of String(t||'').replace(/\r/g,'').split('\n')){
    if(!l0.trim()) continue;
    const recuo=/^\s{2,}/.test(l0), l=l0.trim();
    let m=!recuo && (l.match(/^(?:[-*•]\s*)?(?:#{1,4}\s*)?\*\*(.+?)\*\*\s*:?\s*(.*)$/) || l.match(/^#{1,4}\s+(.+?)\s*:?\s*()$/));
    if(m){
      fecha();
      const tit=m[1].replace(/:$/,''), alerta=/atras|trav|bloque|sem resposta|risco/i.test(semAcento(tit));
      h+=`<div class="rsm-t${alerta?' warn':''}">${esc(tit)}</div>`;
      if(m[2]) { abre(); h+=`<div class="rsm-i"><span class="d"></span><span class="t">${inl(m[2])}</span></div>`; }
      continue;
    }
    const it=l.replace(/^[-*•]\s+/, '');
    const d=it.match(/^((?:\d{1,2}\/\d{1,2})(?:\s*(?:e|a|,)\s*\d{1,2}\/\d{1,2})*)\s*[:–-]\s*(.*)$/);
    abre();
    h+= d ? `<div class="rsm-i"><span class="d">${esc(d[1])}</span><span class="t">${inl(d[2])}</span></div>`
          : `<div class="rsm-i"><span class="d"><span class="pt"></span></span><span class="t">${inl(it)}</span></div>`;
  }
  fecha();
  return `<div class="rsm">${h}</div>`;
}

// Uma só mensagem pode pedir uma resposta e também dar origem a uma tarefa.
// Mostre o trecho uma vez, mesmo quando as duas continuam separadas na fila (ver juntarPedidos).
function origensPessoa(p){
  if(!p) return '';
  const links=new Map(), dm=dmDe(p.id)?.id;
  const hora=i=>Number(i.o?.ts||i.alvo.msg||0);
  const itens=[...p.minhas,...p.dela].sort((a,b)=>hora(b)-hora(a));
  for(const i of itens){
    const {channel,thread,msg}=i.alvo;
    if(!channel) continue;
    const key=chaveFrente(channel,thread)+'|'+(msg||i.key);
    if(links.has(key)) continue;
    const remetente=i.o?.de?nomeCurtoDe(i.o.de,true):'';
    const trecho=textoPlano(i.o?.texto);
    const lugar=[channel===dm?T`Mensagem direta`:i.onde,thread?T`Thread`:''].filter(Boolean).join(' · ');
    links.set(key,`<button class="origem-contato" ${attrAlvo(i.alvo)}>
      <span><span class="referencia-contato">
        ${remetente&&trecho?`<b>${esc(remetente)}</b><span class="muted">${esc(lugar)}</span>`:`<b>${esc(lugar)}</b>`}
        <time>${esc(quandoCurto(hora(i)))}</time></span>
        <span class="trecho-contato">${esc(trecho||i.tituloFila||i.texto)}</span></span>
      ${ICON.avancar}</button>`);
  }
  return links.size?`<section><h3 class="rotulo-fio">${T`Mensagens de origem`} <span>${links.size}</span></h3>${[...links.values()].join('')}</section>`:'';
}
function entendendoHTML(uid, abertas){
  if(!abertas) return '';
  const falta=faltaEntender(uid).length, erro=(dadosDe(uid)?.entendido||{}).erro, bt=t=>`<button class="btn sm ghost" data-entender="${esc(uid)}">${ICON.spark} ${t}</button>`;
  if((D.ocupado||{})['pe:'+uid]) return trabalhando(T`O Claude está lendo estas conversas`,T`Ele junta por assunto o que está em aberto. A lista abaixo muda sozinha em alguns segundos.`);
  if(!falta) return '';
  if(erro) return `<div class="busy-line">${esc(erro)} ${bt(T`Tentar de novo`)}</div>`;
  return cfg().claude_auto===false || pausaClaude() ? `<div class="busy-line">${bt(T`Resumir por assunto`)}</div>` : '';
}
function renderPessoa(M, uid){
  if(liderOn() && naEquipe(uid)){ verPessoa(uid); entenderPessoa(uid); }
  const lendo=!!D.ocupado?.['pe:'+uid];
  if(UI.lendoPessoa===uid && !lendo && !dadosDe(uid)?.entendido?.erro) toast(T`Pronto: o Claude atualizou a lista`);
  UI.lendoPessoa=lendo?uid:null;
  manterRolagem(M, ()=>{
  for(const k in ITENS) delete ITENS[k];
  const p=pessoasDaFila(filaAgora()).get(uid), i=infoPessoa(uid), membro=liderOn()&&naEquipe(uid);
  if(i.nome===uid && p?.nome) i.nome=p.nome;
  const d=liderOn()?dadosDe(uid):null, pn=primeiroNome(i.nome)||i.nome;
  const oc=(D.ocupado||{})['p:'+uid];
  const pres=i.presenca==='active'?`<span class="ok"><span class="dot ok"></span> ${T`Online`}</span>`:i.presenca==='away'?T`Ausente`:'';
  const sub=[i.cargo?esc(i.cargo):membro?T`Minha equipe`:T`Contato do Slack`,pres].filter(Boolean).join(' · ');
  let x=`<div class="home pessoa"><div class="titulo-fila perfil-pessoa">${avatar(i.avatar||p?.avatar,i.nome,'xl')}
    <div class="identidade"><h2>${esc(i.nome)}</h2><div class="muted">${sub}</div></div>
    <div class="row">
      <button class="btn primary" data-dm="${esc(uid)}" title="${T`Abrir a conversa direta com ${esc(pn)}`}">${ICON.thread} ${T`Mensagem direta`}</button>
      ${!membro?'':oc==='resumindo'?`<button class="btn" disabled><span class="spin"></span> ${T`Resumindo`}</button>`
        :`<button class="btn" data-resumo-pessoa="${esc(uid)}" title="${T`O Claude lê a semana ${esc(daNome(pn))} nos canais que você vê e resume`}">${ICON.spark} ${T`Resumo da semana`}</button>`}
    </div></div>${avisoConexao()}`;
  // status do Slack: emoji, texto e até quando
  if(i.status || i.emoji){
    const em=i.emoji ? (emojiHTML(i.emoji.replace(/:/g,''))||'') : '';
    x+=`<div class="pst">${em}<span>${esc(i.status||'')}</span>${i.ate>agora()?`<span class="muted">${T`até ${hhmm(i.ate)}`}</span>`:''}</div>`;
  }
  if(!painelVisivel()) x+=painelPessoa(uid);
  else x+=origensPessoa(p);
  if(membro && !d) x+=trabalhando(T`O Fio está lendo os canais em que vocês dois estão`,T`Leva alguns minutos.`);
  // frentes: cada conversa com as entregas dela e a etapa de cada uma
  const frs=frentesDe(uid), abertas=frs.filter(g=>!g.feita);
  if(frs.length){ projetosDaPessoa(uid,frs); x+=filtrosPessoaHTML(uid,i.nome,frs); }
  else if(!p?.minhas.length && !p?.dela.length && p?.recente && !membro){
    x+=`<p class="muted">${T`Última mensagem direta ${esc(haQuanto(p.recente))}.`}</p>`;
  }
  const pess={nome:i.nome, avatar:i.avatar};
  if(membro) x+=entendendoHTML(uid, abertas.length);
  if(frs.length) x+=separandoHTML(membro);
  const soFeitas=fichaPessoa(uid).tipo==='feitas', feitas=soFeitas||fichaPessoa(uid).tipo!=='tudo'?[]:frs.filter(g=>g.feita && noProjetoAberto(uid,g));
  x+=frentesHTML(uid, soFeitas?frs:abertas, i.nome, pn, pess);
  if(feitas.length) x+=`<h3 class="rotulo-fio">${T`Entregues nos últimos 7 dias`} <span>${feitas.reduce((n,g)=>n+g.entregas.length,0)}</span></h3>${feitas.map(g=>frenteHTML(g, pn, pess)).join('')}`;
  if(membro){
    // resumo da semana (Claude por clique)
    const rs=d&&d.resumo;
    if(oc==='resumindo') x+=`<h3 class="rotulo-fio">${T`Resumo da semana`}</h3>${trabalhando(T`O Claude está lendo a semana ${esc(daNome(pn))}…`,T`O resumo aparece aqui.`)}`;
    else if(rs && rs.erro) x+=`<h3 class="rotulo-fio">${T`Resumo da semana`} <span>${rs.erro_t||rs.t?haQuanto(rs.erro_t||rs.t):''}</span></h3><div class="vazio err">${esc(rs.erro)}</div>`;
  }
  // rodapé
  const u=d&&d.ultima;
  const linhaUlt=[u&&u.ts?T`Última mensagem ${haQuanto(u.ts)}${u.label?T` em ${esc(label(u.label))}`:''}`:'', d&&d.msgs_hoje!=null&&d.atualizado>=hoje0()?d.msgs_hoje+(d.msgs_hoje===1?T` mensagem hoje`:T` mensagens hoje`):'',
    d&&d.atualizado?T`atualizado ${haQuanto(d.atualizado)}`:''].filter(Boolean).join(' · ');
  x+=`<div class="pfim">${linhaUlt?`<div>${linhaUlt}</div>`:''}
    <div>${T`O Fio mostra apenas conversas das quais você participa.`}</div>
    <div class="row">${!liderOn()?'':membro?(armado('tirar:'+uid)?`<button class="btn sm ghost" data-tirar="${esc(uid)}" style="color:var(--warn)">${ICON.x} ${T`Clique de novo para tirar`}</button>`
      :`<button class="btn sm ghost" data-tirar="${esc(uid)}" title="${T`${esc(pn)} sai da sua equipe no Fio. Ninguém é avisado.`}">${ICON.x} ${T`Tirar da equipe`}</button>`)
      :`<button class="btn sm" data-pequipe="${esc(uid)}">${ICON.plus} ${T`Adicionar à equipe`}</button>`}</div></div>`;
  M.innerHTML=x+'</div>';
  });
}

// ======================================================================
// arrastar nomes para Pessoas
// ======================================================================
const ARR = {p:null, t:0, adiado:{}};
function zonaDe(e){ return e.target && e.target.closest ? e.target.closest('[data-zona="equipe"]') : null; }
function marcarZona(z){ UI.zona=!!z; $$('[data-zona="equipe"]').forEach(x=>x.classList.toggle('sobre', x===z)); }
// redesenhar a lateral ou a tela no meio de um arrasto troca o elemento arrastado e o WebKit cancela o arrasto:
// o redesenho espera a pessoa soltar (ou 10 s sem notícia do arrasto, por segurança)
function arrastando(qual, args){
  if(!ARR.p) return false;
  if(Date.now()-ARR.t>10000){ fimArrasto(); return false; }
  ARR.adiado[qual]=args; return true;
}
function fimArrasto(){
  ARR.p=null; document.body.classList.remove('arr-pessoa'); marcarZona(null);
  const a=ARR.adiado; ARR.adiado={};
  if(a.side) renderSide();
  if(a.main) renderMain(...a.main);
}
document.addEventListener('dragstart', e=>{
  const el=e.target && e.target.closest && e.target.closest('[data-arr-id]');
  if(!el || !liderOn()) return;
  const p={id:el.dataset.arrId, nome:el.dataset.arrNome||'', avatar:el.dataset.arrAv||null};
  ARR.p=p; ARR.t=Date.now();
  try{ e.dataTransfer.setData('text/x-fio-pessoa', JSON.stringify(p)); e.dataTransfer.setData('text/plain', p.nome); e.dataTransfer.effectAllowed='copy'; }catch(_){}
  const g=$('#arrimg');
  if(g){ g.innerHTML=avatar(p.avatar,p.nome,'xs')+`<span>${esc(p.nome)}</span>`; try{ e.dataTransfer.setDragImage(g, 14, 14); }catch(_){} }
  // só depois do dragstart: a dica muda a altura da lateral, e mexer no layout durante o dragstart faz o WebKit cancelar o arrasto
  setTimeout(()=>{ if(ARR.p===p) document.body.classList.add('arr-pessoa'); }, 0);
});
document.addEventListener('dragend', fimArrasto);
// se o elemento arrastado sumiu da tela no meio do caminho, o "dragend" não chega: o primeiro movimento do mouse limpa
document.addEventListener('mousemove', e=>{ if(ARR.p && !e.buttons && Date.now()-ARR.t>500) fimArrasto(); });
document.addEventListener('dragenter', e=>{ if(!ARR.p) return; ARR.t=Date.now(); const z=zonaDe(e); if(z) e.preventDefault(); marcarZona(z); });
document.addEventListener('dragover', e=>{ if(!ARR.p) return; ARR.t=Date.now(); const z=zonaDe(e); if(z){ e.preventDefault(); e.dataTransfer.dropEffect='copy'; } marcarZona(z); });
document.addEventListener('drop', e=>{
  if(!ARR.p) return;
  const z=zonaDe(e), p=ARR.p;
  // limpa depois dos outros "drop" (o de arquivos, em eventos.js, ainda vê que era uma pessoa)
  setTimeout(fimArrasto, 0);
  if(z){ e.preventDefault(); addEquipe(p); }
});
