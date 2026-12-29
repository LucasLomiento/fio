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
// a mensagem direta com a pessoa, se ela aparece nas suas conversas
function dmDe(uid){
  const rec=(D.recentes||[]).filter(r=>r.tipo==='dm');
  const r=rec.find(r=>r.user===uid); if(r) return r;
  const p=pessoaPorId(uid); if(!p) return null;
  const n=semAcento(p.nome); return rec.find(r=>semAcento(String(r.label||'').replace(/^@/,''))===n) || null;
}
function uidDaDM(r){
  if(r.user) return r.user;
  const p=pessoaPorNome(r.label); return p ? p.id : null;
}

// ---------- entregas: as tarefas dos cadernos em que a pessoa é a dona ----------
function tarefasCaderno(){
  const out=[];
  for(const c of seguidas()) for(const t of ((c.caderno||{}).tarefas||[])) out.push({c, t});
  return out;
}
function tarefaAberta(k, t){ return t.status!=='feita' && !feito(chaveTar(k,t)) && !(t.tipo==='pedi' && feito(chaveAg(k,t))); }
function entregaItem(c, t){ return {...t, chave:c.k, conv:c.name, key:chaveTar(c.k,t), pi:prazoInfo(t.prazo), alvo:alvoOrigem(c, t.origem)}; }
function entregasDe(uid){
  return tarefasCaderno().filter(({c,t})=>t.dono_id===uid && tarefaAberta(c.k,t)).map(({c,t})=>entregaItem(c,t)).sort((a,b)=>a.pi.ord-b.pi.ord);
}

// ---------- como a pessoa está: uma palavra e uma cor ----------
function emReuniao(i){ return /reuni|meeting|\bcall\b|chamada|huddle/.test(semAcento(i.status)) || /calendar|date|headphones|telephone|phone/.test(i.emoji||''); }
// evento da agenda dela acontecendo agora (os mesmos horários do painel Hoje)
function reuniaoAgora(uid){
  const now=agora();
  return (D.reunioes||[]).filter(r=>r.pessoa===uid).find(r=>{ const t=new Date(r.inicio_iso||0).getTime()/1000, f=r.fim_iso?new Date(r.fim_iso).getTime()/1000:t+1800; return t && now>=t && now<f; }) || null;
}
function fimReuniao(r){ return r.fim_iso ? new Date(r.fim_iso).getTime()/1000 : new Date(r.inicio_iso).getTime()/1000+1800; }
// o que a varredura achou dela, sem o que você já marcou como feito/resolvido
function varreduraDe(uid){
  const d=liderOn() && naEquipe(uid)?dadosDe(uid)||{}:{};
  const proms=(d.promessas||[]).filter(p=>!feito(p.key));
  const esperam=(d.esperam||[]).filter(x=>!feito(x.key) && !feito(okKey(x))).sort((a,b)=>Number(a.desde)-Number(b.desde));
  const espera=(d.espera||[]).filter(x=>!feito(x.key) && !feito('ok:'+x.key+':'+x.ts)).sort((a,b)=>Number(a.ts)-Number(b.ts));
  return {proms, esperam, espera};
}
function statusPessoa(uid){
  const d=dadosDe(uid), ent=entregasDe(uid), i=infoPessoa(uid);
  const atr=ent.filter(t=>t.pi.cls==='late').length;
  if(atr) return {cls:'err', txt:atr+(atr>1?T` entregas atrasadas`:T` entrega atrasada`), peso:3, dica:atr>1?T`${atr} entregas passaram do prazo`:T`Uma entrega passou do prazo`};
  const trav=varreduraDe(uid).espera.filter(x=>agora()-Number(x.ts)>4*3600).length;
  if(trav) return {cls:'warn', txt:T`aguarda há mais de 4 h`, peso:2, dica:T`Espera resposta de alguém há mais de 4 horas`};
  if(i.status && emReuniao(i)) return {cls:'muted', txt:curto(i.status,16), peso:1, dica:i.status+(i.ate>agora()?T` até ${hhmm(i.ate)}`:'')};
  const ra=reuniaoAgora(uid);
  if(ra) return {cls:'muted', txt:T`em reunião`, peso:1, dica:T`Em reunião até ${hhmm(fimReuniao(ra))}: ${ra.titulo||''}`};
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
    const uid=i.quem_id||i.x?.de_id||i.o?.uid||diretas.get(i.alvo.channel)||nomes.get(semAcento(i.quem).replace(/^@/,''))||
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
    p.atrasoEntrega=p.entregas.some(i=>prazoInfo(i.prazo).cls==='late');
    p.atraso=p.atrasoMeu||p.atrasoRetorno||p.atrasoEntrega;
  }
  lista.sort((a,b)=>Number(b.atraso)-Number(a.atraso)||b.n-a.n||(b.recente||0)-(a.recente||0)||a.nome.localeCompare(b.nome));
  return {filtros,filtro,lista};
}
function linhaContato(p){
  const conta=(itens,rotulo,atraso)=>
    `<span class="volume${itens.length?'':' zero'}${atraso?' err':''}"><span>${rotulo} </span>${itens.length||'—'}</span>`;
  const st=p.membro?statusPessoa(p.id):null;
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
function renderPessoas(M){
  const {filtros,filtro,lista}=diretorioPessoas();
  const buscando=!!UI.buscaPessoas, ativa=filtro.id!=='todas';
  let h=`<div class="home pessoas"><div class="titulo-fila"><h2>${T`Pessoas`}</h2>
    ${liderOn()?`<button class="btn sm" data-act="pal-pessoas">${ICON.plus} ${T`Adicionar à equipe`}</button>`:''}
    ${campoFiltro('busca-pessoas',T`Buscar por nome`,UI.buscaPessoas)}</div>${avisoConexao()}`;
  if(lista.length||buscando||ativa) h+=`<div class="filtros" role="group" aria-label="${T`Filtrar pessoas`}">${filtros.map(f=>
      `<button data-filtro-pessoas="${f.id}" aria-pressed="${f===filtro}">${f.nome} <span>${f.lista.length}</span></button>`).join('')}</div>`;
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
  const id=e.target.closest('[data-filtro-pessoas]')?.dataset.filtroPessoas;
  if(!id) return;
  if(id==='limpar') UI.buscaPessoas='';
  else UI.filtroPessoas=id;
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
  const feitas=tarefasCaderno().filter(({c,t})=>t.dono_id===uid && (Number(t.prova?.ts)||t.feita_em||D.feitos?.[chaveTar(c.k,t)])>=agora()-7*86400);
  const historico=rs?.texto?resumoHTML(rs.texto):feitas.map(({c,t})=>`<button class="atalho-fila" ${attrAlvo(alvoOrigem(c,t.prova||t.origem))}><span class="ok">${ICON.check}</span><span>${esc(t.texto)}</span></button>`).join('');
  const pendencias=p?.minhas.length||p?.dela.length?pendenciasPessoa(lista,'minhas',true)+pendenciasPessoa(lista,'dela',true):
    `<div class="rs"><p class="muted">${T`Sem pendências entre vocês.`}</p></div>`;
  return pendencias+(historico?`<section class="rs direcao-contato"><h3>${T`Últimos 7 dias`}</h3>${historico}</section>`:'');
}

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
function parecidasJS(a, b){
  const A=_pal(a), B=_pal(b); if(!A.size||!B.size) return false;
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
    g.entregas.push({texto:t.texto, prazo:t.prazo, origem:t.origem, feita, quando, prova:t.prova, porVoce:feita&&t.status!=='feita',
      bloqueante:t.bloqueante, keys:[t.tipo==='pedi'?chaveAg(c.k,t):chaveTar(c.k,t)], alvo:alvoOrigem(c,t.origem), alvoProva:t.prova?alvoOrigem(c,t.prova):null});
  }
  // 2) o que ela prometeu com prazo (sem Claude): é a mesma entrega quando é da mesma conversa
  const {proms, esperam, espera}=varreduraDe(uid);
  for(const p of proms){
    const g=fr(chaveFrente(p.channel, p.thread_ts), {channel:p.channel, thread:p.thread_ts||null, label:p.label});
    const e=g.entregas.find(e=>(e.origem&&e.origem.ts===p.ts) || (e.prazo&&p.prazo&&e.prazo.slice(0,10)===p.prazo.slice(0,10)) || parecidasJS(e.texto,p.texto));
    if(e){ e.prom=p; if(!e.feita) e.keys.push(p.key); continue; }
    g.entregas.push({texto:p.texto, prazo:p.prazo, prom:p, origem:{ts:p.ts, de:i.nome, texto:p.mensagem}, feita:false, keys:[p.key],
      alvo:{channel:p.channel, thread:p.thread_ts||null, msg:p.ts}, soPromessa:true});
  }
  // 3) o que ela espera de alguém: a pergunta sem resposta e o que o caderno diz que devem a ela ("para Caio")
  for(const x of espera){
    const g=fr(chaveFrente(x.channel, x.thread_ts), {channel:x.channel, thread:x.thread_ts||null, label:x.label});
    g.espera.push({quem:x.quem, texto:textoPlano(x.texto), desde:Number(x.ts), ts:x.ts, alvo:{channel:x.channel, thread:x.thread_ts||null, msg:x.ts}});
  }
  for(const {c,t} of tarefasCaderno()){
    if(t.dono_id===uid || t.dono==='eu' || !t.para || !mesmoNome(t.para, i.nome) || !tarefaAberta(c.k,t)) continue;
    const {ch, th}=ondeTarefa(c,t), g=fr(chaveFrente(ch,th), {channel:ch, thread:th});
    const ja=g.espera.find(e=>(t.origem&&e.ts===t.origem.ts) || parecidasJS(e.texto, t.texto));
    if(ja){ ja.tarefa=t.texto; ja.quem=ja.quem||t.dono; continue; }
    g.espera.push({quem:t.dono, tarefa:t.texto, texto:t.origem?textoPlano(t.origem.texto):'', desde:Number((t.origem&&t.origem.ts)||t.criada||agora()),
      ts:t.origem&&t.origem.ts, alvo:alvoOrigem(c,t.origem)});
  }
  // 4) quem espera resposta dela
  for(const x of esperam){
    const th=x.tipo==='mencao'?x.thread_ts:null;
    const g=fr(chaveFrente(x.channel, th), {channel:x.channel, thread:th, label:x.label, tipo:x.tipo});
    g.esperam.push(x); if(th && x.titulo && !g.tituloThread) g.tituloThread=x.titulo;
  }
  return ordem.map(fk=>{
    const g=F[fk], c=convDaFrente(fk);
    // o pedido que virou entrega e ainda não teve resposta dela: é a etapa da entrega, não uma linha a mais
    for(const e of g.entregas){
      if(e.feita || !e.origem) continue;
      const x=g.esperam.find(x=>[x.ultima_ts, x.desde].includes(e.origem.ts) || (x.contexto||[]).some(m=>m.ts===e.origem.ts)
        || parecidasJS(textoPlano(x.texto), textoPlano(e.origem.texto)));
      if(x){ e.semResposta=x; g.esperam=g.esperam.filter(y=>y!==x); }
    }
    g.conv=c;
    // o título do Claude é da conversa acompanhada; uma thread de um canal acompanhado inteiro tem o assunto dela
    const exata=c && (c.k===fk || !g.thread);
    const raiz=g.thread && c ? (c.mensagens||[]).find(m=>m.ts===g.thread) : null;
    g.titulo=(exata && c.analise && c.analise.titulo) || g.tituloThread || (raiz && curto(textoPlano(raiz.text),80)) || null;
    g.onde=g.tipo==='dm' ? T`mensagem direta` : label(c ? c.name : (g.label||g.channel));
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
// a etapa de uma entrega: assumiu/pediram → em andamento | esperando alguém | atrasada → entregue
function etapaEntrega(e, g, sozinha=true){
  if(e.feita) return {n:3, cls:'ok', txt:T`Entregue`, peso:0};
  const late=prazoInfo(e.prazo).cls==='late';
  if(e.semResposta) return {n:1, cls:late?'err':'warn', txt:T`Sem resposta`, peso:late?4:3};
  if(sozinha && g.espera.length){
    const quem=[...new Set(g.espera.filter(x=>x.quem).map(x=>aNome(nomeCurtoDe(x.quem))))];
    return {n:2, cls:late?'err':'warn', txt:quem.length?T`Esperando ${juntarNomes(quem)}`:T`Esperando resposta`, peso:late?4:3};
  }
  if(late) return {n:2, cls:'err', txt:T`Atrasada`, peso:4};
  return {n:2, cls:'', txt:T`Em andamento`, peso:1};
}
function etapasHTML(e, pn){
  const o=e.origem||{}, assumiu=e.prom || (o.de && mesmoNome(o.de, pn)) || !o.de;
  const p1=assumiu ? T`Assumiu` : T`${nomeCurtoDe(o.de,true)||T`Alguém`} pediu`;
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
function entregaHTML(e, g, pn, sozinha, pess){
  const ct=e.feita ? {txt:T`entregue ${e.quando?quandoCurto(e.quando):''}`, cls:'ok'} : contagem(e.prazo);
  const k=registrar('frente', {key:'fr:'+e.keys[0], oks:e.keys, texto:e.texto, alvo:e.alvo, porVoce:e.porVoce});
  const o=e.origem||{}, linhas=[];
  // como começou
  if(e.prom) linhas.push(tlLinha(e.prom.ts, null, T`${esc(nomeCurtoDe(pn,true))} assumiu:`, e.prom.texto, {channel:e.prom.channel, thread:e.prom.thread_ts||null, msg:e.prom.ts}, '', pess));
  else if(o.ts){
    const sr=e.semResposta, desde=sr?Number(sr.desde||sr.ultima_ts||o.ts):0, cl=sr?calor(desde, sr.n||1):'';
    linhas.push(tlLinha(o.ts, null, esc(mesmoNome(o.de,pn)?T`${nomeCurtoDe(pn,true)} disse:`:T`${nomeCurtoDe(o.de,true)||T`Alguém`} pediu:`), textoPlano(o.texto), e.alvo,
      sr?` <span class="${cl||'warn'}">${T`· sem resposta ${esc(daNome(nomeCurtoDe(pn)))} ${esc(espera(desde))}${(sr.n||1)>1?' · '+esc(cobrou({n:sr.n, pessoas:sr.pessoas})):''}`}</span>`:'', rostoDe(o.de, pess)));
  }
  // o que está parando (com uma entrega só na conversa, fica junto dela)
  if(sozinha && !e.feita) for(const x of g.espera) linhas.push(esperaLinha(x, pn, pess));
  // como acabou
  if(e.feita) linhas.push(e.prova ? tlLinha(e.prova.ts, null, esc(nomeCurtoDe(e.prova.de,true)||T`Alguém`)+':', textoPlano(e.prova.texto), e.alvoProva, ` <span class="ok">${T`· o Claude viu que foi entregue`}</span>`, rostoDe(e.prova.de, pess))
    : tlLinha(e.quando, null, T`Você marcou como entregue`, '', null, '', {nome:(D.me||{}).nomeCompleto, avatar:(D.me||{}).avatar}));
  return `<div class="ent${e.feita?T` feita`:''}" data-item="${esc(k)}">
    <button class="et" data-it="abrir"><span class="a">${esc(emojiTexto(e.texto))}${e.bloqueante&&!e.feita?` <span class="warn">${T`· bloqueante`}</span>`:''}</span><span class="w ${ct.cls}">${esc(ct.txt)}</span></button>
    ${etapasHTML(e, pn)}
    ${linhas.length?`<div class="tl"><div class="tl-t">${T`O que aconteceu`}</div>${linhas.join('')}</div>`:''}
    <div class="acts"><button class="btn sm" data-it="abrir">${T`Ver conversa`}</button>${e.feita ? (e.porVoce?`<button class="btn sm ghost" data-it="desfazer">${T`Desfazer`}</button>`:'')
      : `<button class="btn sm ghost" data-it="resolver" title="${T`O Claude também marca a entrega se ela aparecer em uma conversa acompanhada`}">${ICON.check} ${T`Marcar como entregue`}</button>`}</div></div>`;
}
function esperaLinha(x, pn, pess){
  const desde=Number(x.desde||agora()), quente=agora()-desde>4*3600;
  const oque=x.tarefa ? esc(x.tarefa.charAt(0).toLowerCase()+x.tarefa.slice(1)) : '';
  const q=x.quem?nomeCurtoDe(x.quem):'', a=IDIOMA==='pt'&&ehA(q)?'à '+q:'a '+q;
  return tlLinha(desde, null, (q?T`${esc(nomeCurtoDe(pn,true))} pediu ${esc(a)}`:T`${esc(nomeCurtoDe(pn,true))} pediu`)+(oque?': '+oque:''), oque?'':x.texto, x.alvo,
    ` <span class="${quente?'warn':'muted'} sem-quebra">${T`· sem resposta ${esc(espera(desde))}`}</span>`, pess);
}
function esperamLinha(x, pn, pess){
  const desde=Number(x.desde||x.ultima_ts||agora()), eu=x.de_id && x.de_id===meId();
  const quem=eu?T`Você`:(nomeCurtoDe(x.de,true)||T`Alguém`), cl=calor(desde, x.n||1);
  return tlLinha(desde, null, T`${esc(quem)} espera resposta ${esc(daNome(pn))}:`, textoPlano(x.texto), {channel:x.channel, thread:alvoAw(x).thread, msg:x.ultima_ts||null},
    ` <span class="${cl||'muted'} sem-quebra">· ${esc(espera(desde))}${(x.n||1)>1?' · '+esc(cobrou({n:x.n, pessoas:x.pessoas})):''}</span>`, {nome:x.de, avatar:x.avatar||null});
}
function frenteHTML(g, pn, pess){
  const seguir = !g.conv && g.entregas.some(e=>!e.feita) && g.channel
    ? `<button class="btn sm ghost" data-seguir-frente="${esc(g.channel+'|'+(g.thread||''))}" title="${T`O Claude passa a ler esta conversa e marca as entregas`}">${ICON.spark} ${T`Acompanhar com o Claude`}</button>` : '';
  const al={channel:g.channel, thread:g.thread||null};
  const av=g.conv ? avatarConversa(g.conv) : {url:null, tipo:g.tipo==='dm'?'dm':String(g.channel||'').startsWith('D')?'dm':'canal'};
  const onde=[g.titulo?g.onde:'', g.thread?'thread':'', g.conv?T`o Claude acompanha`:''].filter(Boolean).join(' · ');
  let x=`<div class="frente${g.feita?T` feita`:''}"><div class="cab-frente"><button class="fh" ${attrAlvo(al)}>${avatar(av.url, g.onde, '', av.tipo)}
    <span class="tx"><b>${esc(g.titulo||g.onde)}</b>${onde?`<small>${esc(onde)}</small>`:''}</span></button>${seguir}</div><div class="fc">`;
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
function renderPessoa(M, uid){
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
        :`<button class="btn" data-resumo-pessoa="${esc(uid)}" title="${T`O Claude lê a semana ${esc(daNome(pn))} nos canais que você vê e resume (usa a sua assinatura do Claude)`}">${ICON.spark} ${T`Resumo da semana`}</button>`}
    </div></div>${avisoConexao()}`;
  // status do Slack: emoji, texto e até quando
  if(i.status || i.emoji){
    const em=i.emoji ? (emojiHTML(i.emoji.replace(/:/g,''))||'') : '';
    x+=`<div class="pst">${em}<span>${esc(i.status||'')}</span>${i.ate>agora()?`<span class="muted">${T`até ${hhmm(i.ate)}`}</span>`:''}</div>`;
  }
  const ra=membro && reuniaoAgora(uid);
  if(ra && !(i.status && emReuniao(i))) x+=`<div class="pst">${ICON.cal}<span>${T`Em reunião: ${esc(ra.titulo||'')}`}</span><span class="muted">${T`até ${hhmm(fimReuniao(ra))}`}</span></div>`;
  if(!painelVisivel()) x+=painelPessoa(uid);
  else x+=origensPessoa(p);
  if(membro && !d) x+=`<div class="busy-line"><span class="spin"></span>${T`O Fio está lendo os canais em que vocês dois estão. Leva alguns minutos.`}</div>`;
  // frentes: cada conversa com as entregas dela e a etapa de cada uma
  const frs=frentesDe(uid), abertas=frs.filter(g=>!g.feita);
  const nAbertas=abertas.reduce((n,g)=>n+Math.max(1, g.entregas.filter(e=>!e.feita).length), 0);
  if(abertas.length) x+=`<h3 class="rotulo-fio">${T`Entregas e pedidos nos canais`} <span>${nAbertas}</span></h3>`;
  else if(!p?.minhas.length && !p?.dela.length && p?.recente && !membro){
    x+=`<p class="muted">${T`Última mensagem direta ${esc(haQuanto(p.recente))}.`}</p>`;
  }
  const pess={nome:i.nome, avatar:i.avatar};
  x+=abertas.map(g=>frenteHTML(g, pn, pess)).join('');
  const feitas=frs.filter(g=>g.feita);
  if(feitas.length) x+=`<h3 class="rotulo-fio">${T`Entregues nos últimos 7 dias`} <span>${feitas.reduce((n,g)=>n+g.entregas.length,0)}</span></h3>${feitas.map(g=>frenteHTML(g, pn, pess)).join('')}`;
  // agenda
  if(membro){
    const reun=reunioesLocais().filter(r=>r.pessoa===uid);
    x+=`<h3 class="rotulo-fio">${T`Hoje na agenda`} <span>${reun.length}</span></h3>`;
    x+= reun.length ? reun.map(r=>{ const now=agora(), fim=r.fim_iso?new Date(r.fim_iso).getTime()/1000:r.t+1800;
        const ja=r.t && now>=r.t && now<fim, passou=r.t && now>=fim;
        return `<div class="meet${ja?' now':''}${passou?' past':''}"><span class="h">${esc(r.inicio||hhmm(r.t))}</span><span class="tx">${esc(r.titulo)}</span>${ja?`<span class="tag">${T`agora`}</span>`:''}</div>`; }).join('')
      : `<p class="muted">${T`Sem compromissos visíveis. O Fio usa a agenda ${esc(daNome(pn))} do Thunderbird.`}</p>`;
    // resumo da semana (Claude por clique)
    const rs=d&&d.resumo;
    if(oc==='resumindo') x+=`<h3 class="rotulo-fio">${T`Resumo da semana`}</h3><div class="busy-line"><span class="spin"></span>${T`O Claude está lendo a semana ${esc(daNome(pn))}…`}</div>`;
    else if(rs && rs.erro) x+=`<h3 class="rotulo-fio">${T`Resumo da semana`} <span>${rs.t?haQuanto(rs.t):''}</span></h3><div class="vazio err">${esc(rs.erro)}</div>`;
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
