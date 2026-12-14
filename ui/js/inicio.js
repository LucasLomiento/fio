"use strict";
// Reuniões da equipe aparecem na agenda dela e nunca ocupam o seu dia.
function agendaDoDia(){
  const {inicio,fim,intervalos,personalizado}=limitesDia(), agora_=agora();
  const [abre,fecha]=intervalos.find(([,ate])=>ate>agora_)||intervalos.at(-1);
  const estado=situacaoAgenda();
  const agenda=reunioesLocais().filter(r=>!r.pessoa);
  const reunioes=agenda.filter(r=>r.inicio_iso);
  const livres=[];
  for(const [de,ate] of estado==='ok'?intervalos:[]){
    let cursor=Math.max(agora_,de);
    for(const r of reunioes){
      if(r.ini>=ate) break;
      if(r.ini>cursor) livres.push([cursor,r.ini]);
      cursor=Math.max(cursor,r.fim);
    }
    if(cursor<ate) livres.push([cursor,ate]);
  }
  const fila=filaAgora(), {minhas,atrasadas,hoje}=totaisFila(fila);
  const prazos=minhas.filter(i=>i.pi.ord>=inicio*1000 && i.pi.ord<fim*1000 && i.prazo.includes('T'));
  // Intervalos adjacentes não se sobrepõem. O horário de término já está livre.
  const sobrepostas=new Set(), durante=new Map();
  for(const [j,r] of reunioes.entries()){
    if(r.fim<=agora_) continue;
    for(let k=j+1;k<reunioes.length && reunioes[k].ini<r.fim;k++){
      if(reunioes[k].fim>agora_){ sobrepostas.add(r); sobrepostas.add(reunioes[k]); }
    }
    for(const i of prazos){
      const t=i.pi.ord/1000;
      if(t>=agora_ && t>=r.ini && t<r.fim && !durante.has(i.key)) durante.set(i.key,r);
    }
  }
  return {inicio,fim,abre,fecha,personalizado,agora_,reunioes,estado,sobrepostas,durante,adiados:adiadosTodos(),inteiro:agenda.filter(r=>!r.inicio_iso),livres,prazos,minhas,atrasadas,hoje,
    prioridades:minhas.filter(i=>i.prioridade),conferir:fila.filter(i=>i.tipo==='outros' && i.avisado),
    atual:reunioes.find(r=>r.ini<=agora_ && agora_<r.fim),proxima:reunioes.find(r=>r.ini>agora_)};
}
function tempoLivre(seg){
  const m=Math.round(seg/60), h=Math.floor(m/60);
  return [h?h+' h':'',m%60?(m%60)+' min':''].filter(Boolean).join(' ')||'0 min';
}
function fraseDia(d){
  const reun=d.reunioes.filter(r=>r.ini>d.agora_).length;
  const partes=[];
  if(d.atrasadas) partes.push(d.atrasadas+(d.atrasadas===1?' pendência atrasada':' pendências atrasadas'));
  if(d.hoje) partes.push(d.hoje+(d.hoje===1?' prazo':' prazos')+' para hoje');
  if(reun && d.personalizado) partes.push(reun+(reun===1?' reunião':' reuniões')+' pela frente');
  const livre=d.livres.reduce((s,[a,b])=>s+b-a,0);
  const fim=d.estado!=='ok'?avisoAgenda(d.estado):d.personalizado
    ?(livre>0?tempoLivre(livre)+' livres no intervalo escolhido.':'Sem tempo livre no intervalo escolhido.')
    :(reun?'Sua próxima reunião começa às '+hhmm(d.proxima.ini)+'.':d.atual?'Em reunião até '+horaLocal(d.atual.fim,d.fim)+'.':'Sem outras reuniões hoje.');
  return (partes.length?partes.join(' · ')+'. ':'Sem prazos pendentes para hoje. ')+fim;
}
// A duração da tarefa não vem no caderno. Sugerimos um bloco de trabalho, sem
// prometer que a tarefa termina nele. Intervalos curtos priorizam respostas.
function sugestaoDia(d){
  if(d.atual) return {rotulo:(d.estado==='ok'?'Em reunião até ':'Na última leitura, até ')+horaLocal(d.atual.fim,d.fim), titulo:d.atual.titulo, reuniao:d.atual};
  if(d.agora_>=d.fecha) return {rotulo:'Fim do intervalo',titulo:'Fechar o dia', motivo:'Confira o que foi resolvido e o que fica para amanhã.'};
  const inicio=Math.max(d.agora_,d.abre);
  const ocupada=d.reunioes.find(r=>r.ini<=inicio && inicio<r.fim);
  const proxima=ocupada||d.reunioes.find(r=>r.ini>inicio && r.ini<d.fecha);
  const limite=ocupada?inicio:proxima?.ini||d.fecha;
  if(limite-inicio<300) return {rotulo:proxima?'Próxima reunião':'Fim do dia',titulo:proxima?.titulo||'Fechar o dia',
    motivo:proxima?'Começa às '+hhmm(proxima.ini)+'.':'Confira o que fica para amanhã.',reuniao:proxima};
  const disponivel=Math.floor((limite-inicio)/60);
  // Não empurre um prazo para depois de uma reunião para encaixar uma resposta curta.
  const primeira=d.minhas[0], critica=primeira && (primeira.prioridade||primeira.pi.cls==='late'||d.durante.has(primeira.key)||
    primeira.pi.ord/1000<=Math.min(limite,d.agora_+1800));
  const i=critica?primeira:d.minhas.find(i=>disponivel>=(i.tipo==='precisa'?5:25))||primeira;
  const rotulo=d.estado!=='ok' || (!d.personalizado && limite===d.fim)?'Próximo passo':
    (inicio>d.agora_?'Livre das '+hhmm(inicio)+' às ':'Livre até ')+horaLocal(limite,d.fim);
  if(!i && d.conferir.length) return {rotulo:'Próximo passo',titulo:'Conferir os retornos',conferir:true,
    motivo:'Veja se alguém já respondeu às mensagens que você acompanha.'};
  if(!i && d.adiados.length) return {rotulo:'Nenhuma pendência ativa',titulo:'Próximo retorno',adiado:true,
    motivo:voltaQuando(d.adiados[0].retorno)+' · '+(d.adiados[0].tituloFila||d.adiados[0].texto)};
  if(!i) return {rotulo,titulo:'Tudo em dia',motivo:'Nenhuma pendência sua na fila.'};
  const motivo=[i.prioridade?'Foco de hoje':'',i.onde,i.rotulo,i.bloqueante?'bloqueia outra entrega':''].filter(Boolean).join(' · ');
  const prazo=i.pi.ord/1000, antes= Math.floor((prazo-inicio)/60);
  const minutos=Math.min(i.tipo==='precisa'?5:25,disponivel,prazo>=inicio?antes:Infinity);
  return {rotulo,titulo:i.tituloFila||i.texto,motivo,item:i,minutos};
}
function focoDia(d,integrado=false){
  const f=sugestaoDia(d), i=f.item, r=f.reuniao;
  const botao=i?`<button class="btn primary" data-ir-item="${esc(i.key)}">${i.tipo==='precisa'?'Ver pedido':'Abrir a tarefa'}</button>`:
    r?(r.url?`<button class="btn primary" data-url="${esc(r.url)}">Entrar na reunião</button>`:''):
    f.conferir?'<button class="btn primary" data-sel="lista:outros">Ver quem falta responder</button>':
    f.adiado?'<button class="btn" data-sel="lista:adiados">Ver adiados</button>':
    f.titulo==='Fechar o dia'?'<button class="btn" data-sel="dia">Revisar o dia</button>':'<button class="btn" data-sel="lista:agora">Ver Agora</button>';
  const resto=d.minhas.filter(x=>x!==i && !x.prioridade && x.tipo!=='precisa' && paraHoje(x.pi.grupo));
  const vencidas=resto.filter(x=>x.pi.cls==='late'), hoje=resto.filter(x=>x.pi.cls==='today');
  const respostas=d.minhas.filter(x=>x!==i && !x.prioridade && x.tipo==='precisa');
  const proximas=(titulo,lista)=>lista.length?`<div class="rotulo-fio">${titulo} <span>${lista.length}</span></div>${lista.slice(0,3).map(linkFila).join('')}`:'';
  // Com o painel fechado, a agenda já vem a seguir na mesma coluna.
  const mais=integrado?`<div class="row atalhos-inicio">
    ${d.conferir.length&&!f.conferir?`<button class="btn ghost sm" data-sel="lista:outros">Hora de conferir · ${d.conferir.length}</button>`:''}
    ${respostas.length?`<button class="btn ghost sm" data-sel="lista:precisa">A responder · ${d.minhas.filter(x=>x.tipo==='precisa').length}</button>`:''}
    ${vencidas.length?`<button class="btn ghost sm" data-sel="lista:agora">Ver atrasadas · ${d.atrasadas}</button>`:''}
    </div>`:
    proximas('Hora de conferir',d.conferir)+proximas('Atrasadas',vencidas)+
    (UI.agendaLista?'':proximas('Ainda hoje',hoje))+proximas('A responder',respostas)+
    (respostas.length>3||vencidas.length>3||hoje.length>3||d.conferir.length>3?'<button class="btn sm ghost" data-sel="lista:agora">Ver todas em Agora</button>':'');
  return `<section class="foco-dia"><div class="rotulo-fio">${esc(f.rotulo)}</div><h2>${esc(f.titulo)}</h2>
    ${f.motivo?`<p class="muted">${esc(f.motivo)}</p>`:''}
    ${i?.passo?`<div class="sub-fila">Próximo passo</div><div class="passo-pessoal">${esc(i.passo)}</div>`:''}
    ${i&&d.durante.has(i.key)?`<p class="warn">Vence durante ${esc(d.durante.get(i.key).titulo)}.</p>`:''}
    ${i&&f.minutos&&d.estado==='ok'?`<p>Reserve ${f.minutos} min para ${i.tipo==='precisa'?'responder':'começar'}.</p>`:''}${botao}
    ${mais}</section>`;
}
function alertasAgenda(d){
  const n=d.sobrepostas.size, p=d.durante.size;
  if(!n && !p) return '';
  const avisos=[n?n+' reuniões com horários sobrepostos':'',p?p+(p===1?' prazo durante uma reunião':' prazos durante reuniões'):''];
  return `<button class="btn ghost sm sinal-agenda" data-act="ver-lista">${ICON.clock}<span>${avisos.filter(Boolean).join(' · ')} · Ver na lista</span>${ICON.chev}</button>`;
}
function listaDoDia(d){
  const anteriores=d.reunioes.filter(r=>r.fim<=d.agora_);
  const mostrar=UI.maisCedo===diaLocal();
  const reuniao=r=>{
    const ativa=r.ini<=d.agora_ && r.fim>d.agora_;
    const periodo=(r.continua?'Desde ontem até ':hhmm(r.ini)+'–')+horaLocal(r.fim,d.fim);
    const nota=[ativa?'Em andamento':'Reunião',compararHora(r.t),r.url?'Entrar na reunião':''].filter(Boolean).join(' · ');
    const tag=r.url?'button':'div';
    return `<${tag} class="linha-agenda${ativa?' em-curso':''}" ${r.url?'data-url="'+esc(r.url)+'"':''}>
      <time>${esc(periodo)}</time><span>${esc(r.titulo)}
      <small>${esc(nota)}${r.url?' '+ICON.ext:''}</small>
      ${d.sobrepostas.has(r)?'<small class="warn">Coincide com outra reunião</small>':''}</span></${tag}>`;
  };
  const prazo=i=>{
    const t=i.pi.ord/1000, r=d.durante.get(i.key);
    const nota=[i.pi.cls==='late'?'Prazo vencido':'Prazo',i.onde,compararHora(t)].filter(Boolean).join(' · ');
    return `<button class="linha-agenda" data-ir-item="${esc(i.key)}">
      <time class="${i.pi.cls==='late'?'err':''}">${hhmm(t)}</time><span>${esc(i.tituloFila||i.texto)}
      <small>${esc(nota)}</small>${r?'<small class="warn">Vence durante '+esc(r.titulo)+'</small>':''}</span></button>`;
  };
  // Um prazo vencido continua em destaque até a tarefa sair da fila.
  const itens=d.reunioes.filter(r=>r.fim>d.agora_).map(r=>({t:r.ini,html:reuniao(r)}));
  for(const i of d.prazos) itens.push({t:i.pi.ord/1000,html:prazo(i)});
  const lista=itens.sort((a,b)=>a.t-b.t).map(i=>i.html).join('');
  return `<div class="lista-dia">${anteriores.length?`<button class="btn sm ghost" data-act="mais-cedo" aria-expanded="${mostrar}">${mostrar?'Ocultar reuniões anteriores':'Mais cedo'} · ${anteriores.length}</button>
    ${mostrar?anteriores.map(reuniao).join(''):''}` : ''}
    ${lista||'<p class="muted">'+(d.estado==='ok'?'Nenhum outro compromisso com hora marcada hoje.':'Nenhum prazo com hora marcada hoje.')+'</p>'}</div>`;
}
// O eixo cresce nos horários concorridos. Assim dois prazos no mesmo minuto
// continuam clicáveis e a linha da hora acompanha a mesma escala dos eventos.
function linhaDoDia(d){
  // Recolha só o início vazio que já passou. Calcule em instantes para manter
  // as duas ocorrências de uma mesma hora no fim do horário de verão.
  const primeiro=Math.min(d.agora_-3600,...d.reunioes.map(r=>r.ini-1800),...d.prazos.map(i=>i.pi.ord/1000-1800));
  const horas=Math.floor((primeiro-d.inicio)/3600), expandido=UI.diaCompleto===diaLocal();
  const h0=horas>=4&&!expandido?d.inicio+horas*3600:d.inicio, h1=d.fim, extra=segundoFuso();
  const mostrar=horas<4?'':`<button class="btn ghost sm ver-horas" data-act="dia-completo" aria-expanded="${expandido}">${expandido?'Recolher horas vazias':'Mostrar desde '+hhmm(d.inicio)}</button>`;
  const instantes=new Map();
  function ponto(t){
    if(!instantes.has(t)) instantes.set(t,{t,reun:[],tarefas:[],livre:null});
    return instantes.get(t);
  }
  for(let t=h0;t<h1;t+=3600) ponto(t).hora=true;
  ponto(h1).hora=true;
  for(const r of d.reunioes) ponto(r.ini).reun.push(r);
  for(const i of d.prazos) ponto(i.pi.ord/1000).tarefas.push(i);
  for(const [a,b] of d.livres) if(b-a>=900) ponto(a).livre=b;
  const pontos=[...instantes.values()].sort((a,b)=>a.t-b.t);
  let altura=0,baseReun=0,basePrazo=0,anterior=h0;
  for(const p of pontos){
    // As primeiras horas já passadas ocupam menos espaço, mantendo a régua
    // completa e deixando a hora atual mais perto das próximas ações.
    const escala=p.t<=d.agora_-3600?24:40;
    p.y=Math.max(altura+(p.t-anterior)*escala/3600,p.reun.length||p.livre?baseReun:0,p.tarefas.length?basePrazo:0);
    if(p.reun.length||p.livre) baseReun=p.y+p.reun.length*36+(p.livre?24:0);
    if(p.tarefas.length) basePrazo=p.y+p.tarefas.length*42;
    altura=p.y; anterior=p.t;
  }
  const y=t=>{
    const j=pontos.findIndex(p=>p.t>=t);
    if(j<=0) return j===0?0:altura;
    const a=pontos[j-1],b=pontos[j];
    return a.y+(b.y-a.y)*(t-a.t)/(b.t-a.t);
  };
  let h='';
  const agoraY=d.agora_>=h0&&d.agora_<=h1?y(d.agora_):null;
  // Interrompa a régua antes do texto. O fundo do tema pode ser translúcido.
  const linhaCurta=y=>pontos.some(p=>p.tarefas.length && y>=p.y-20 && y<=p.y+(p.tarefas.length-1)*42+20)?' curta':'';
  for(const p of pontos){
    if(p.hora){
      const horario=horaLocal(p.t,h1), mostrar=agoraY===null||Math.abs(agoraY-p.y)>=18;
      const paralelo=extra?horaParalela(extra,p.t,d.inicio):'';
      const rotulo=mostrar?esc(horario)+(extra?`<small>${esc(paralelo)}</small>`:''):'';
      const livre=pontos.some(l=>l.livre && p.y>l.y+4 && p.y<l.y+21);
      h+=`<div class="hora-dia${linhaCurta(p.y)}${livre?' intervalo':''}" style="top:${p.y}px"><span>${rotulo}</span></div>`;
    }
    for(const [idx,r] of p.reun.entries()){
      const periodo=(r.continua?'desde ontem até ':hhmm(r.ini)+'–')+horaLocal(r.fim,h1);
      const texto=[r.titulo,periodo,compararHora(r.t)].filter(Boolean).join(' · ');
      const proximo=pontos.find(s=>s.t>p.t && s.reun.length);
      const alto=idx<p.reun.length-1?32:Math.max(32,Math.min(y(r.fim),proximo?.y??Infinity)-p.y-idx*36-3);
      const attrs=r.url?`data-url="${esc(r.url)}"`:'disabled';
      h+=`<button class="bloco-dia${r.fim<=d.agora_?' passou':''}" style="top:${p.y+idx*36}px;height:${alto}px" title="${esc(texto)}" ${attrs}>
        <span>${esc(r.titulo)}</span> <small>${esc(periodo)}</small>${r.url?ICON.ext:''}</button>`;
    }
    if(p.livre) h+=`<div class="livre-dia" style="top:${p.y+5}px">Livre · ${hhmm(p.t)}–${horaLocal(p.livre,h1)}</div>`;
    for(const [idx,i] of p.tarefas.entries()){
      h+=`<button class="prazo-dia ${i.pi.cls}" data-ir-item="${esc(i.key)}" style="top:${p.y+idx*42}px" title="${esc(i.texto+' · '+i.rotulo)}">
        <span>${esc(i.texto)}</span><time>${i.pi.cls==='late'?'atrasada':'hoje'} ${hhmm(p.t)}</time></button>`;
    }
  }
  if(agoraY!==null) h+=`<div class="agora-dia${linhaCurta(agoraY)}" style="top:${agoraY}px"><span>${hhmm(d.agora_)}</span></div>`;
  return `${mostrar}<div class="linha-dia${extra?' dois-fusos':''}" style="height:${Math.max(altura+20,baseReun,basePrazo)}px">${h}</div>`;
}
function renderInicio(M){
  const d=agendaDoDia(), h=new Date().getHours(), nome=primeiroNome(D.me?.nomeCompleto||D.me?.userName);
  const ps=passosIniciais(), feitos=ps.filter(p=>p.feito).length;
  const passos=feitos<ps.length&&!UI.passosEscondidos?`<div class="passos"><div class="tt">Primeiros passos <span class="muted">${feitos} de ${ps.length}</span><span class="spacer"></span><button class="btn sm ghost" data-act="esconder-passos">Esconder</button></div>
    ${ps.map(p=>`<div class="passo${p.feito?' feito':''}"><div class="ck">${p.feito?ICON.check:''}</div><div class="tx"><div>${esc(p.t)}</div>${p.feito?'':`<div class="muted">${esc(p.d)}</div>`}</div>${p.feito?'':p.bt}</div>`).join('')}</div>`:'';
  const sugerida=painelVisivel()&&UI.rtab==='hoje'?null:sugestaoDia(d).item;
  const semHora=d.minhas.filter(i=>i!==sugerida && !i.prioridade && i.pi.cls==='today'&&!i.prazo.includes('T'));
  const prioridades=d.prioridades.filter(i=>i!==sugerida);
  manterRolagem(M,()=>{ M.innerHTML=`<div class="home inicio">${avisoConexao()}
    <div class="titulo-fila"><h2>${h<12?'Bom dia':h<18?'Boa tarde':'Boa noite'}${nome?', '+esc(nome):''}</h2>
    <span class="muted">${dataLonga()}</span><span class="spacer"></span>${botaoNovaTarefa()}<button class="btn ghost sm" data-sel="dia">${ICON.moon} Fechar o dia</button></div>
    <p class="frase-dia">${esc(fraseDia(d))}</p>
    ${painelVisivel()?'':focoDia(d,true)}
    ${prioridades.length?`<section class="plano-dia"><div class="rotulo-fio">${ICON.flag} Foco de hoje <span>${prioridades.length}</span></div>${prioridades.map(linkFila).join('')}</section>`:''}
    ${d.inteiro.map(r=>`<p>Dia inteiro · ${esc(r.titulo)}</p>`).join('')}
    ${semHora.length?'<div class="rotulo-fio">Hoje, sem hora marcada</div>'+semHora.map(linkFila).join(''):''}
    ${d.minhas.length?avisoAdiados(d.adiados):''}
    ${relogiosDia(d)}${UI.agendaLista?listaDoDia(d):alertasAgenda(d)+linhaDoDia(d)}${passos}</div>`; });
}
