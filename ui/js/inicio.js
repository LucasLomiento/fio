"use strict";
// Intervalos adjacentes não se sobrepõem. O horário de término já está livre.
function conflitosDe(reunioes,prazos,agora_){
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
  return {sobrepostas,durante};
}
function agendaDoDia(){
  const {inicio,fim,intervalos,personalizado,virada}=limitesDia(), agora_=agora();
  let [abre,fecha]=intervalos.find(([,ate])=>ate>agora_)||intervalos.at(-1);
  // Um turno da noite vai até a manhã seguinte. Até a metade da folga, o dia
  // ainda é o do turno que terminou de manhã.
  if(virada){
    const [manha,noite]=[intervalos[0][1],intervalos[1][0]];
    if(agora_>=manha && agora_<(manha+noite)/2) [abre,fecha]=intervalos[0];
    else if(abre===noite) fecha=virada;
  }
  const estado=situacaoAgenda();
  const agenda=reunioesLocais();
  const reunioes=agenda.filter(r=>r.inicio_iso);
  const livres=[];
  // Só o turno atual conta. As reuniões conhecidas vão até a meia-noite.
  for(const [de,ate] of estado==='ok'?[[abre,Math.min(fecha,fim)]]:[]){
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
  const {sobrepostas,durante}=conflitosDe(reunioes,prazos,agora_);
  const adiados=adiadosTodos(), rascunhos=listaRascunhos().length;
  const feitas=fila.length||adiados.length?0:todasTarefas().filter(t=>t.tipo!=='prometi' && D.feitos?.[t.key]>=inicio).length;
  return {inicio,fim,abre,fecha,personalizado,agora_,reunioes,estado,sobrepostas,durante,adiados,rascunhos,feitas,
    inteiro:agenda.filter(r=>!r.inicio_iso),livres,prazos,minhas,atrasadas,hoje,rotinas:rotinasEsperando(),
    prioridades:minhas.filter(i=>i.prioridade),esperas:fila.filter(i=>i.tipo==='outros'),conferir:fila.filter(i=>i.tipo==='outros' && i.avisado),
    atual:reunioes.find(r=>r.ini<=agora_ && agora_<r.fim),proxima:reunioes.find(r=>r.ini>agora_)};
}
function tempoLivre(seg){
  const m=Math.round(seg/60), h=Math.floor(m/60);
  return [h?h+' h':'',m%60?T`${m%60} min`:''].filter(Boolean).join(' ')||T`0 min`;
}
function fraseDia(d){
  const reun=d.reunioes.filter(r=>r.ini>d.agora_).length;
  const partes=[];
  if(d.atrasadas) partes.push(d.atrasadas+(d.atrasadas===1?T` pendência atrasada`:T` pendências atrasadas`));
  if(d.hoje) partes.push(T`${d.hoje+(d.hoje===1?T` prazo`:T` prazos`)} para hoje`);
  if(reun && d.personalizado) partes.push(T`${reun+(reun===1?T` reunião`:T` reuniões`)} pela frente`);
  const livre=d.livres.reduce((s,[a,b])=>s+b-a,0);
  const fim=d.estado!=='ok'?avisoAgenda(d.estado):d.personalizado
    ?(livre>0?T`${tempoLivre(livre)} livres no intervalo escolhido.`:T`Sem tempo livre no intervalo escolhido.`)
    :(reun?T`Sua próxima reunião começa às ${hhmm(d.proxima.ini)}.`:d.atual?T`Em reunião até ${horaLocal(d.atual.fim,d.fim)}.`:T`Sem outras reuniões hoje.`);
  return (partes.length?partes.join(' · ')+'. ':'')+fim;
}
// A duração da tarefa não vem no caderno. Sugerimos um bloco de trabalho, sem
// prometer que a tarefa termina nele. Intervalos curtos priorizam respostas.
function sugestaoDia(d){
  if(d.atual) return {rotulo:(d.estado==='ok'?T`Em reunião até `:T`Na última leitura, até `)+horaLocal(d.atual.fim,d.fim), titulo:d.atual.titulo, reuniao:d.atual};
  const depois=diaDoRetorno(proximoRetorno());
  if(d.agora_>=d.fecha) return {rotulo:T`Fim do intervalo`,titulo:T`Fechar o dia`, motivo:T`Confira o que foi resolvido e o que fica para ${depois}.`};
  const inicio=Math.max(d.agora_,d.abre);
  const ocupada=d.reunioes.find(r=>r.ini<=inicio && inicio<r.fim);
  const proxima=ocupada||d.reunioes.find(r=>r.ini>inicio && r.ini<d.fecha);
  const limite=ocupada?inicio:proxima?.ini||d.fecha;
  if(limite-inicio<300) return {rotulo:proxima?T`Próxima reunião`:T`Fim do dia`,titulo:proxima?.titulo||T`Fechar o dia`,
    motivo:proxima?T`Começa às ${hhmm(proxima.ini)}.`:T`Confira o que fica para ${depois}.`,reuniao:proxima};
  const disponivel=Math.floor((limite-inicio)/60);
  // Não empurre um prazo para depois de uma reunião para encaixar uma resposta curta.
  const primeira=d.minhas[0], critica=primeira && (primeira.prioridade||primeira.pi.cls==='late'||d.durante.has(primeira.key)||
    primeira.pi.ord/1000<=Math.min(limite,d.agora_+1800));
  const i=critica?primeira:d.minhas.find(i=>disponivel>=(i.tipo==='precisa'?5:25))||primeira;
  const rotulo=d.estado!=='ok' || (!d.personalizado && limite===d.fim)?T`Próximo passo`:
    (inicio>d.agora_?T`Livre das ${hhmm(inicio)} às `:T`Livre até `)+horaLocal(limite,d.fim);
  const rotina=d.rotinas[0];
  const chegou=rotina && (rotina.atrasada || rotina.hora<=hhmm(d.agora_));
  if(rotina && !critica && (chegou || (!i && !d.conferir.length))){
    const [quando]=estadoRotina(rotina);
    return {rotulo:rotina.atrasada?T`Rotina atrasada`:T`Rotina de hoje`,titulo:rotina.nome,
      motivo:[quando,rotina.destino.nome].filter(Boolean).join(' · '),rotina};
  }
  if(!i && d.conferir.length) return {rotulo:T`Próximo passo`,titulo:T`Conferir os retornos`,conferir:true,
    motivo:T`Veja se alguém já respondeu às mensagens que você acompanha.`};
  if(!i && d.adiados.length) return {rotulo:T`Nenhuma pendência ativa`,titulo:T`Próximo retorno`,adiado:true,
    motivo:voltaQuando(d.adiados[0].retorno)+' · '+(d.adiados[0].tituloFila||d.adiados[0].texto)};
  if(!i && d.esperas.length) return {rotulo:T`Aguardando retorno`,titulo:T`Nenhuma ação sua por enquanto`,
    motivo:d.esperas.length===1?T`Você está esperando uma resposta.`:T`Você está esperando ${d.esperas.length} respostas.`};
  if(!i && conferindo()) return {rotulo:T`Pendências`,titulo:conferindo()==='busca'?T`Procurando suas pendências no Slack…`:T`Conferindo o Slack…`,
    motivo:T`Na primeira vez, pode levar alguns minutos. A lista aparece aqui sozinha.`};
  if(!i) return D.slack_ok?{rotulo:T`Pendências`,titulo:T`Tudo em dia`}:
    {rotulo:T`Neste computador`,titulo:T`Nenhuma pendência salva`,motivo:T`Você pode criar tarefas mesmo sem conectar o Slack.`};
  const motivo=[i.prioridade?T`Foco de hoje`:'',contextoPedido(i)||i.onde,i.rotulo,i.bloqueante?T`bloqueia outra entrega`:''].filter(Boolean).join(' · ');
  const prazo=i.pi.ord/1000, antes= Math.floor((prazo-inicio)/60);
  const minutos=Math.min(i.tipo==='precisa'?5:25,disponivel,prazo>=inicio?antes:Infinity);
  return {rotulo,titulo:i.tituloFila||curto(i.texto,150),motivo,item:i,minutos};
}
// A sugestão e a agenda ficam na área central mesmo quando o painel está fechado.
function proximoPasso(d,f){
  const i=f.item, r=f.reuniao;
  let botao='';
  if(i) botao=`<button class="btn primary" data-ir-item="${esc(i.key)}">${i.tipo==='precisa'?T`Ver pedido`:i.tipo==='prometeu'?T`Ver compromisso`:T`Abrir tarefa`}${ICON.avancar}</button>`;
  else if(r?.url) botao=`<button class="btn primary" data-url="${esc(r.url)}">${T`Entrar na reunião`} ${ICON.ext}</button>`;
  else if(f.rotina) botao=`<button class="btn primary" data-sel="rotina:${esc(f.rotina.id)}">${T`Abrir rotina`} ${ICON.avancar}</button>`;
  else if(f.conferir) botao=`<button class="btn primary" data-sel="lista:outros">${T`Ver retornos`}</button>`;
  else if(f.adiado) botao=`<button class="btn" data-sel="lista:adiados">${T`Ver adiados`}</button>`;
  else if(f.titulo===T`Fechar o dia`) botao=`<button class="btn" data-sel="dia">${T`Revisar o dia`}</button>`;
  else if(!r && d.esperas.length) botao=`<button class="btn" data-sel="lista:outros">${T`Ver o que estou aguardando`}</button>`;
  else if(!r) botao=botaoNovaTarefa();
  const dica=i && f.minutos && d.estado==='ok'?T`Sugestão de ${f.minutos} min`:'';
  const pedido=i?.topico?semAssunto(i.texto,i.topico):'';
  const conflito=i && d.durante.get(i.key);
  return `<section class="proximo-passo">
    <div class="momento">${i?.prioridade?ICON.flag:r?ICON.cal:f.rotina?ICON.repetir:ICON.clock}<span>${esc(f.rotulo)}</span>
      ${dica?`<small>${dica}</small>`:''}</div>
    <h2>${esc(f.titulo)}</h2>
    ${f.motivo?`<p class="motivo">${esc(f.motivo)}</p>`:''}
    ${pedido?`<p class="pedido-dia">${esc(curto(pedido,240))}</p>`:''}
    ${i?.passo?`<p class="passo-pessoal">${esc(i.passo)}</p>`:''}
    ${conflito?`<p class="warn">${T`O prazo cai durante a reunião “${esc(conflito.titulo)}”.`}</p>`:''}
    ${botao?`<div class="row passo-acoes">${botao}
      ${i?`<button class="btn ghost" data-act="adiar-passo" data-key="${esc(i.key)}">${ICON.clock} ${T`Adiar`}</button>`:''}</div>`:''}</section>`;
}
function focoDia(d){
  const sugerida=sugestaoDia(d).item;
  const outras=d.minhas.filter(i=>i!==sugerida && !i.prioridade);
  const prioridades=d.prioridades.filter(i=>i!==sugerida);
  const vencidas=outras.filter(i=>i.pi.cls==='late');
  const hoje=outras.filter(i=>i.pi.cls==='today');
  const respostas=outras.filter(i=>pedeResposta(i) && !i.pi.cls);
  const depois=outras.filter(i=>!pedeResposta(i) && !i.pi.cls);
  const secao=(titulo,lista,filtro='agora')=>lista.length?`<section>
    <div class="rotulo-fio">${titulo} <span>${lista.length}</span></div>
    ${lista.slice(0,4).map(i=>linkFila(i,titulo)).join('')}
    ${lista.length>4?`<button class="btn sm ghost" data-sel="lista:${filtro}">${T`Ver todas as pendências`} ${ICON.avancar}</button>`:''}
    </section>`:'';
  const conteudo=secao(T`Hora de conferir`,d.conferir,'outros')+secao(T`Foco de hoje`,prioridades)+
    secao(T`Atrasadas`,vencidas)+secao(T`A responder`,respostas,'precisa')+secao(T`Hoje`,hoje)+
    secao(T`Próximos prazos`,depois.filter(i=>i.prazo))+secao(T`Sem prazo`,depois.filter(i=>!i.prazo));
  const espera=d.esperas.filter(i=>!i.avisado);
  const {rascunhos:ras,feitas}=d;
  const retomar=ras?`<button class="btn sm ghost aviso-adiados" data-sel="lista:rascunhos">${ICON.pen}
    <span>${ras} ${ras===1?T`rascunho para revisar`:T`rascunhos para revisar`}</span>${ICON.chev}</button>`:'';
  const vazio=!d.minhas.length && !d.esperas.length && !d.adiados.length;
  // Se a sugestão for o único item, aproveite o painel para mostrar de onde ela veio.
  const o=sugerida?.o;
  const fonte=!conteudo && !d.esperas.length && !d.adiados.length && painelVisivel() &&
    o?.texto && sugerida.alvo.channel && sugerida.tipo!=='precisa'
    ? `<section><div class="rotulo-fio">${T`Mensagem de origem`}</div>${mensagemOrigem(sugerida.alvo,o.de,o.avatar,o.ts,textoPlano(o.texto))}</section>`:'';
  if(!painelVisivel() && !conteudo && !espera.length && !d.adiados.length && !ras && !feitas) return '';
  return `<div class="foco-dia">
    ${conteudo||fonte}
    ${secao(T`Aguardando retorno`,espera,'outros')}
    ${avisoAdiados(d.adiados)}
    ${retomar}
    ${feitas?`<button class="btn sm ghost aviso-adiados" data-sel="dia">${ICON.check}
      <span>${T`${feitas} ${feitas===1?T`tarefa concluída`:T`tarefas concluídas`} hoje`}</span>${ICON.chev}</button>`:''}
    ${vazio&&!ras&&!feitas&&!d.rotinas.length?`<p class="muted">${T`Suas tarefas, pedidos de resposta e retornos vão aparecer aqui.`}</p>`:''}
    ${!vazio?`<button class="btn sm ghost ver-fila" data-sel="lista:agora">${T`Ver pendências`} ${ICON.avancar}</button>`:''}
  </div>`;
}
function alertasAgenda(d){
  const n=d.sobrepostas.size, p=d.durante.size;
  if(!n && !p) return '';
  const avisos=[n?T`${n} reuniões com horários sobrepostos`:'',p?p+(p===1?T` prazo durante uma reunião`:T` prazos durante reuniões`):''];
  return `<button class="btn ghost sm sinal-agenda" data-act="ver-lista">${ICON.clock}<span>${T`${avisos.filter(Boolean).join(' · ')} · Ver na lista`}</span>${ICON.chev}</button>`;
}
function listaDoDia(d){
  const anteriores=d.reunioes.filter(r=>r.fim<=d.agora_);
  const mostrar=UI.maisCedo===diaLocal();
  const reuniao=r=>{
    const ativa=r.ini<=d.agora_ && r.fim>d.agora_;
    const periodo=(r.continua?T`Desde ontem até `:hhmm(r.ini)+'–')+horaLocal(r.fim,d.fim);
    const nota=[ativa?T`Em andamento`:T`Reunião`,compararHora(r.t)].filter(Boolean).join(' · ');
    const entrar=r.url && r.fim>d.agora_?`<button class="btn sm${ativa?' primary':''}" data-url="${esc(r.url)}" title="${T`Entrar na reunião`}">${T`Entrar`}</button>`:'';
    return `<div class="linha-agenda reuniao-dia${ativa?' em-curso':''}">
      <time>${esc(periodo)}</time><span class="marca-agenda">${ICON.cal}</span><span>${esc(r.titulo)}
      <small>${esc(nota)}</small>
      ${d.sobrepostas.has(r)?`<small class="warn">${T`Coincide com outra reunião`}</small>`:''}</span>${entrar}</div>`;
  };
  const prazo=i=>{
    const t=i.pi.ord/1000, r=d.durante.get(i.key), comHora=i.prazo.includes('T');
    const nota=[i.pi.cls==='late'?T`Prazo vencido`:T`Prazo`,i.onde,comHora?compararHora(t):''].filter(Boolean).join(' · ');
    return `<button class="linha-agenda entrega-dia ${i.pi.cls}" data-ir-item="${esc(i.key)}">
      <time class="${comHora?(i.pi.cls==='late'?'err':''):'sem-hora'}">${comHora?hhmm(t):T`Sem hora`}</time><span class="marca-agenda">${ICON.diamond}</span><span>${esc(i.tituloFila||i.texto)}
      <small>${esc(nota)}</small>${r?`<small class="warn">${T`Vence durante ${esc(r.titulo)}`}</small>`:''}</span></button>`;
  };
  // Um prazo vencido continua em destaque até a tarefa sair da fila.
  const itens=d.reunioes.filter(r=>r.fim>d.agora_).map(r=>({t:r.ini,html:reuniao(r)}));
  if(d.extras) itens.push(...d.extras);
  for(const i of d.prazos) itens.push({t:i.pi.ord/1000,html:prazo(i)});
  const lista=itens.sort((a,b)=>a.t-b.t).map(i=>i.html).join('');
  return `<div class="lista-dia">${anteriores.length?`<button class="btn sm ghost" data-act="mais-cedo" aria-expanded="${mostrar}">${mostrar?T`Ocultar reuniões anteriores`:T`Mais cedo`} · ${anteriores.length}</button>
    ${mostrar?anteriores.map(reuniao).join(''):''}` : ''}
    ${lista||'<p class="muted">'+(d.outro?T`Nenhuma reunião neste dia.`:d.estado==='ok'?T`Nenhum outro compromisso com hora marcada hoje.`:T`Nenhum prazo com hora marcada hoje.`)+'</p>'}</div>`;
}
// O eixo cresce nos horários concorridos. Assim dois prazos no mesmo minuto
// continuam clicáveis e a linha da hora acompanha a mesma escala dos eventos.
function linhaDoDia(d){
  // Recolha só o início vazio que já passou. Calcule em instantes para manter
  // as duas ocorrências de uma mesma hora no fim do horário de verão.
  const primeiro=Math.min(d.agora_-3600,...d.reunioes.map(r=>r.ini-1800),...d.prazos.map(i=>i.pi.ord/1000-1800));
  const horas=Math.floor((primeiro-d.inicio)/3600), expandido=UI.diaCompleto===diaLocal();
  const h0=horas>=4&&!expandido?d.inicio+horas*3600:d.inicio, h1=d.fim, extra=segundoFuso();
  const mostrar=horas<4?'':`<button class="btn ghost sm ver-horas" data-act="dia-completo" aria-expanded="${expandido}">${expandido?T`Recolher horas vazias`:T`Mostrar desde ${hhmm(d.inicio)}`}</button>`;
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
      const periodo=(r.continua?T`desde ontem até `:hhmm(r.ini)+'–')+horaLocal(r.fim,h1);
      const texto=[r.titulo,periodo,compararHora(r.t)].filter(Boolean).join(' · ');
      const proximo=pontos.find(s=>s.t>p.t && s.reun.length);
      const alto=idx<p.reun.length-1?32:Math.max(32,Math.min(y(r.fim),proximo?.y??Infinity)-p.y-idx*36-3);
      const attrs=r.url?`data-url="${esc(r.url)}"`:'disabled';
      h+=`<button class="bloco-dia${r.fim<=d.agora_?' passou':''}" style="top:${p.y+idx*36}px;height:${alto}px" title="${esc(texto)}" ${attrs}>
        <span>${esc(r.titulo)}</span> <small>${esc(periodo)}</small>${r.url?ICON.ext:''}</button>`;
    }
    if(p.livre) h+=`<div class="livre-dia" style="top:${p.y+5}px">${T`Livre · ${hhmm(p.t)}–${horaLocal(p.livre,h1)}`}</div>`;
    for(const [idx,i] of p.tarefas.entries()){
      h+=`<button class="prazo-dia ${i.pi.cls}" data-ir-item="${esc(i.key)}" style="top:${p.y+idx*42}px" title="${esc(i.texto+' · '+i.rotulo)}">
        <span>${esc(i.texto)}</span><time>${i.pi.cls==='late'?T`atrasada ${hhmm(p.t)}`:T`hoje ${hhmm(p.t)}`}</time></button>`;
    }
  }
  if(agoraY!==null) h+=`<div class="agora-dia${linhaCurta(agoraY)}" style="top:${agoraY}px"><span>${hhmm(d.agora_)}</span></div>`;
  return `${mostrar}<div class="linha-dia${extra?' dois-fusos':''}" style="height:${Math.max(altura+20,baseReun,basePrazo)}px">${h}</div>`;
}
function passosNoPainel(d){
  return painelVisivel() && UI.rtab!=='hoje' && !d.minhas.length && !d.esperas.length && !d.adiados.length && !d.rascunhos && !d.feitas;
}
function guiaInicial(){
  if(UI.passosEscondidos) return '';
  const ps=passosIniciais(), feitos=ps.filter(p=>p.feito).length;
  return feitos<ps.length?`<div class="passos"><div class="tt"><span>${T`Primeiros passos`}</span> <span class="muted">${T`${feitos} de ${ps.length}`}</span><span class="spacer"></span><button class="btn sm ghost" data-act="esconder-passos">${T`Esconder`}</button></div>
    ${ps.map(p=>`<div class="passo${p.feito?' feito':''}"><div class="ck">${p.feito?ICON.check:''}</div><div class="tx"><div>${esc(p.t)}</div>${p.feito?'':`<div class="muted">${esc(p.d)}</div>`}</div>${p.feito?'':p.bt}</div>`).join('')}</div>`:'';
}
function renderInicio(M){
  const d=agendaDoDia(), sugestao=sugestaoDia(d);
  const passos=passosNoPainel(d)?'':guiaInicial();
  const semHora=d.minhas.filter(i=>i!==sugestao.item && i.pi.cls==='today' && !i.prazo.includes('T'));
  const semPainel=!painelVisivel(), plano=semPainel?focoDia(d):'';
  const tela=`<div class="home inicio" id="meu-dia">${avisoConexao()}
    <div class="titulo-fila"><div><h2>${T`Meu dia`}</h2><p class="data-dia">${dataLonga()}</p></div>
    ${sugestao.titulo===T`Fechar o dia`?'':`<button class="btn" data-sel="dia">${ICON.moon} ${T`Fechar o dia`}</button>`}</div>
    ${proximoPasso(d,sugestao)}${rotinasDoDia(sugestao.rotina)}
    ${plano?`<section class="plano-dia">
      <div class="rotulo-fio">${T`Pendências`} <button class="btn sm ghost" data-act="ir-agenda">${ICON.cal} ${T`Ver agenda`}${ICON.chev}</button></div>${plano}</section>`:''}
    <section class="agenda-dia">
      ${relogiosDia(d)}${agendaFutura(d)??`
      <p class="frase-dia">${esc(fraseDia(d))}</p>
      ${d.inteiro.map(diaInteiro).join('')}
      ${semHora.length && !semPainel?`<div class="rotulo-fio">${T`Hoje, sem hora marcada`}</div>${semHora.map(i=>linkFila(i,T`Hoje`)).join('')}`:''}
      ${UI.agendaLista?listaDoDia(d):alertasAgenda(d)+linhaDoDia(d)}`}
    </section>${passos}</div>`;
  atualizarCentro(M,tela,'meu-dia');
}
