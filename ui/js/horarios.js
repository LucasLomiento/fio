"use strict";
// Os instantes continuam em segundos. Construa os limites no calendário da
// pessoa, pois no horário de verão nem todo dia dura 86.400 segundos.
function limitesDia(){
  const data=new Date(), hora=h=>new Date(data.getFullYear(),data.getMonth(),data.getDate(),h).getTime()/1000;
  const inicio=hora(0), fim=hora(24);
  const faixa=cfg().expediente;
  const [a,b]=Array.isArray(faixa)?faixa:[];
  const personalizado=Number.isInteger(a)&&Number.isInteger(b)&&a>=0&&a<24&&b>0&&b<=24&&a!==b;
  const intervalos=!personalizado?[[inicio,fim]]:a<b?[[hora(a),hora(b)]]:[[inicio,hora(b)],[hora(a),fim]];
  // O turno que começa à noite só termina no dia seguinte.
  const virada=personalizado&&a>b?hora(24+b):null;
  return {inicio,fim,intervalos,personalizado,virada};
}
function horaRetorno(){
  return limitesDia().personalizado?cfg().expediente[0]:9;
}
// O próximo começo do dia de trabalho. Quem fecha o dia de madrugada, ou
// antes de um turno que atravessa a meia-noite, ainda volta hoje.
function proximoRetorno(){
  const a=horaRetorno(), h=new Date().getHours();
  return retornoEm(h<a && (limitesDia().virada || h<5)?0:1);
}
function diaDoRetorno(ts){ return diaLocal(new Date(ts*1000))===diaLocal()?T`mais tarde`:T`amanhã`; }
// Se a hora sugerida cair no salto de horário de verão, os botões mostram
// a hora que existirá de fato. Uma escolha explícita exige confirmação válida.
function retornoEm(dias=1){
  const hoje=new Date();
  return new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate()+dias,horaRetorno()).getTime()/1000;
}
function retornosRapidos(){
  const diasSegunda=(8-new Date().getDay())%7||7;
  const opcao=(nome,ts)=>({t:T`${nome} às ${hhmm(ts)}`,quando:ts});
  const opcoes=[opcao(T`Amanhã`,retornoEm())];
  if(diasSegunda!==1) opcoes.push(opcao(T`Segunda`,retornoEm(diasSegunda)));
  const proximo=proximoRetorno();
  if(proximo<opcoes[0].quando) opcoes.unshift(opcao(T`Hoje`,proximo));
  return opcoes;
}
function horaCheia(h){ return String(h).padStart(2,'0')+':00'; }
function fusoLocal(){ return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'; }
function cidadeFuso(z){
  const nome=z.split('/').pop().replaceAll('_',' ');
  return ({'Sao Paulo':T`São Paulo`,'Lisbon':T`Lisboa`,'New York':T`Nova York`,'London':T`Londres`,
    'Mexico City':T`Cidade do México`,'Tokyo':T`Tóquio`,'Berlin':T`Berlim`,'Rome':T`Roma`,'Bogota':T`Bogotá`})[nome]||nome;
}
function horaLocal(ts,fim){ return ts===fim?'24:00':hhmm(ts); }
let relogioExtra=null;
function segundoFuso(){
  const z=cfg().fuso_extra;
  if(!z) return null;
  if(relogioExtra?.z!==z){
    try{
      const fmt=new Intl.DateTimeFormat('pt-BR',{timeZone:z,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      const dia=new Intl.DateTimeFormat(LOCALE,{timeZone:z,...DIA_MES});
      const data=new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'numeric',day:'numeric'});
      relogioExtra={z,nome:cidadeFuso(z),fmt,dia,data};
    }catch(_){ return null; }
  }
  return relogioExtra;
}
function horaParalela(f,ts,inicio){
  const d=new Date(ts*1000), base=new Date(inicio*1000);
  const campos=Object.fromEntries(f.data.formatToParts(d).map(p=>[p.type,p.value]));
  const dias=(Date.UTC(+campos.year,+campos.month-1,+campos.day)-Date.UTC(base.getFullYear(),base.getMonth(),base.getDate()))/86400000;
  return f.fmt.format(d)+(dias>0?' +'+dias:dias<0?' −'+(-dias):'');
}
function compararHora(ts){
  const f=segundoFuso();
  if(!f||!Number.isFinite(ts)) return '';
  const d=new Date(ts*1000);
  return f.nome+' · '+f.fmt.format(d)+' · '+f.dia.format(d);
}
// Hoje vem sozinho. Outro dia só quando você escolhe: o app Google Calendar do Slack mostra um dia por vez.
const DIAS_AGENDA={};
function diaEscolhido(){ return UI.diaAgenda>diaLocal()?UI.diaAgenda:null; }
function verDiaAgenda(dia){
  UI.semanaAgenda=false;
  UI.diaAgenda=dia;
  const g=DIAS_AGENDA[dia];
  if(diaEscolhido() && D.slack_ok && situacaoAgenda()!=='ausente' && !g?.buscando && !(agora()-g?.t<300)){
    DIAS_AGENDA[dia]={buscando:true};
    send({action:'agenda_dia',dia});
  }
  renderMain();
}
function resultadoAgenda(r){
  DIAS_AGENDA[r.dia]=r.ok?{t:agora(),eventos:r.eventos}:{erro:true};
  if(diaEscolhido()===r.dia) renderMain();
}
function seletorDia(){
  const outro=diaEscolhido(), hoje=diaLocal(), amanha=diaLocal(new Date(retornoEm()*1000)), solto=outro && outro!==amanha;
  const b=(dia,txt,on)=>`<button class="${on?'on':''}" aria-pressed="${on}" data-act="agenda-dia" data-dia="${dia}">${txt}</button>`;
  return `<div class="dias-agenda"><div class="segm" role="group" aria-label="${T`Dia da agenda`}">${b(hoje,T`Hoje`,!outro&&!UI.semanaAgenda)}${b(amanha,T`Amanhã`,outro===amanha)}
    <button class="${UI.semanaAgenda?'on':''}" aria-pressed="${!!UI.semanaAgenda}" data-act="agenda-semana">${T`7 dias`}</button></div>
    <label class="btn sm campo-data${solto?' on':''}">${ICON.cal} ${solto?esc(dataCurta(outro)):T`Outro dia`}<input type="date" id="dia-agenda" min="${hoje}" value="${outro||''}" aria-label="${T`Outro dia`}"></label></div>`;
}
function dataCurta(dia){ return new Date(dia+'T12:00').toLocaleDateString(LOCALE,{weekday:'short',...DIA_MES}); }
// A semana é uma projeção local. O calendário externo só é consultado por verDiaAgenda.
function rotinaPrevista(r,dia){
  if(r.pausada || !r.proxima || dia<r.proxima || r.vezes[dia]) return false;
  const data=new Date(dia+'T12:00'), rep=r.repete;
  // Mesmas regras de fio.rotinas.cai_em, inclusive para o fim de fevereiro.
  if(rep.cada==='uteis') return data.getDay()>0 && data.getDay()<6;
  if(rep.cada==='semana') return rep.dias.includes(data.getDay());
  if(rep.cada==='mes') return data.getDate()===Math.min(rep.dia,new Date(data.getFullYear(),data.getMonth()+1,0).getDate());
  return rep.cada==='dia';
}
function planoLocal(d,dia){
  const inicio=new Date(dia+'T00:00').getTime()/1000, fim=proximaMeiaNoite(inicio);
  const nesteDia=t=>t>=inicio && t<fim;
  const prazos=d.minhas.filter(i=>nesteDia(i.pi.ord/1000)), extras=[];
  const linha=(t,icone,titulo,meta,acao,aviso='',semHora=false)=>{
    extras.push({t,html:`<button class="linha-agenda" ${acao}>
      <time class="${semHora?'sem-hora':''}">${semHora?T`Sem hora`:hhmm(t)}</time><span class="marca-agenda">${icone}</span>
      <span>${esc(titulo)}<small>${esc(meta.filter(Boolean).join(' · '))}</small>${aviso?`<small class="warn">${esc(aviso)}</small>`:''}</span></button>`});
  };
  for(const i of d.esperas){
    if(i.ck && !i.avisado && nesteDia(i.ate)) linha(i.ate,ICON.clock,i.tituloFila||i.texto,
      [T`Verificar resposta`,i.quem,i.onde],`data-ir-item="${esc(i.key)}"`);
  }
  for(const i of d.adiados){
    const prazo=i.pi.ord/1000, vence=nesteDia(prazo), volta=nesteDia(i.retorno);
    if(!vence && !volta) continue;
    const risco=i.retorno>=prazo, mostrarPrazo=vence && (!volta || risco);
    const meta=mostrarPrazo?[T`Prazo`,T`Volta ${voltaQuando(i.retorno)}`]:[T`Retorno de item adiado`,i.prazo?T`Prazo ·`+' '+i.pi.txt:''];
    linha(mostrarPrazo?prazo:i.retorno,ICON.clock,i.tituloFila||i.texto,[...meta,i.onde],
      `data-act="achar-adiado" data-key="${esc(i.key)}"`,risco?T`O item volta após o prazo.`:'',mostrarPrazo && !i.prazo.includes('T'));
  }
  for(const r of rotinas()){
    if(rotinaPrevista(r,dia)) linha(new Date(dia+'T'+r.hora).getTime()/1000,ICON.repetir,r.nome,
      [T`Rotina`,r.destino.nome],`data-sel="rotina:${esc(r.id)}"`);
  }
  return {outro:dia,agora_:d.agora_,inicio,fim,prazos,extras,reunioes:[],durante:new Map()};
}
function semanaAgenda(d){
  const data=new Date(d.agora_*1000);
  data.setHours(12,0,0,0);
  let html='';
  for(let n=1;n<=7;n++){
    data.setDate(data.getDate()+1);
    const dia=diaLocal(data), plano=planoLocal(d,dia), total=plano.prazos.length+plano.extras.length;
    if(total) html+=`<section class="dia-previsto"><h4 class="rotulo-fio">${esc(dataCurta(dia))} <span>${total}</span></h4>${listaDoDia(plano)}</section>`;
  }
  return `<p class="frase-dia">${T`Prazos, retornos e rotinas dos próximos 7 dias, a partir de amanhã.`}</p>`+
    (html||`<p class="muted">${T`Nenhum item previsto para esses dias.`}</p>`);
}
function outroDia(dia,d){
  const plano=planoLocal(d,dia), {inicio,fim,agora_,prazos}=plano;
  const conectado=D.slack_ok && d.estado!=='ausente', g=conectado?DIAS_AGENDA[dia]||{}:{};
  const aviso=!conectado?`<p class="frase-dia">${T`Apenas itens do Fio. A agenda de reuniões está desconectada.`}</p>`:
    g.buscando?`<div class="busy-line"><span class="spin"></span>${T`Buscando no Google Calendar do Slack…`}</div>`:
    !g.eventos?`<p class="muted">${T`O Google Calendar do Slack não respondeu.`}</p>
      <button class="btn sm" data-act="agenda-dia" data-dia="${dia}">${T`Tentar de novo`}</button>`:'';
  const todas=(g.eventos||[]).map(r=>formatarReuniao(r,inicio,fim,dia)).filter(Boolean).sort((a,b)=>a.t-b.t);
  const reunioes=todas.filter(r=>r.inicio_iso), inteiras=todas.filter(r=>!r.inicio_iso);
  if(!reunioes.length && !prazos.length && !plano.extras.length && (aviso||inteiras.length)) return aviso+inteiras.map(diaInteiro).join('');
  const comHora=prazos.filter(i=>i.prazo.includes('T'));
  return aviso+inteiras.map(diaInteiro).join('')+listaDoDia({...plano,reunioes,...conflitosDe(reunioes,comHora,agora_)});
}
function agendaFutura(d){
  if(UI.semanaAgenda) return semanaAgenda(d);
  const dia=diaEscolhido();
  return dia?outroDia(dia,d):null;
}
function proximaMeiaNoite(ts){ const d=new Date(ts*1000); return new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime()/1000; }
function diaInteiro(r){ return `<p>${T`Dia inteiro · ${esc(r.titulo)}`}</p>`; }
function relogiosDia(d){
  const local=cidadeFuso(fusoLocal()), extra=compararHora(d.agora_);
  const modo=(k,txt,ativo)=>`<button class="${ativo?'on':''}" aria-pressed="${ativo}" data-act="${k}">${txt}</button>`;
  if(diaEscolhido()||UI.semanaAgenda) return `<div class="cab-agenda"><h3>${T`Agenda`}</h3></div>${seletorDia()}`;
  return `<div class="cab-agenda"><h3>${T`Agenda`}</h3>
    <div class="modos-dia">
      ${UI.agendaLista?'':`<button class="btn sm ghost" data-act="agora-dia">${T`Ir para agora`}</button>`}
      <div class="segm" role="group" aria-label="${T`Visualização da agenda`}">${modo('ver-lista',T`Lista`,UI.agendaLista)}${modo('ver-linha',T`Linha do dia`,!UI.agendaLista)}</div>
    </div></div>${seletorDia()}
    <div class="relogios-dia"><span>${ICON.clock}${esc(local)} <strong>${hhmm(d.agora_)}</strong></span>
      <button class="btn sm ghost" data-act="ajustar-horarios" title="${T`Escolher o segundo fuso`}">${extra?esc(extra)+' '+ICON.pen:T`Comparar fuso`}</button>
    </div>`;
}
function situacaoAgenda(){
  const a=D.agenda;
  if(!a?.estado) return D.slack_ok?'consultando':'ausente';
  if(a.estado==='ok' && (!Number.isFinite(a.atualizada) || a.atualizada<hoje0() || a.atualizada<agora()-1200 || a.atualizada>agora()+60)) return 'erro';
  return a.estado;
}
function avisoAgenda(estado){
  if(estado==='ok') return '';
  const ultima=D.agenda?.atualizada;
  if(estado==='consultando') return T`Conferindo a agenda…`;
  if(estado==='ausente') return T`Sem agenda conectada. Para ver suas reuniões aqui, conecte sua conta no app Google Calendar do Slack.`;
  return T`Agenda desatualizada.${ultima?T` Última leitura ${quandoCurto(ultima)}.`:''}`;
}
function formatarReuniao(r,inicio,fim,dia=diaLocal()){
  if(!r.inicio_iso) return !r.dia||r.dia===dia?{...r,t:0,inicio:T`dia inteiro`}:null;
  const t=Date.parse(r.inicio_iso)/1000;
  let ate=fimReuniao(r);
  if(!Number.isFinite(t)) return null;
  if(!(ate>t)) ate=t+1800;
  if(t>=fim||ate<=inicio) return null;
  return {...r,t,ini:Math.max(t,inicio),fim:Math.min(ate,fim),inicio:t<inicio?'00:00':hhmm(t),continua:t<inicio};
}
function reunioesLocais(){
  const {inicio,fim}=limitesDia();
  return (D.reunioes||[]).map(r=>formatarReuniao(r,inicio,fim)).filter(Boolean).sort((a,b)=>a.t-b.t);
}
function opcoesFuso(){
  const local=fusoLocal(), atual=cfg().fuso_extra;
  const zonas=Intl.supportedValuesOf?.('timeZone')||['America/Sao_Paulo','America/New_York','America/Los_Angeles',
    'America/Mexico_City','America/Argentina/Buenos_Aires','Europe/Lisbon','Europe/London','Europe/Madrid','Asia/Kolkata','Asia/Tokyo','Australia/Sydney'];
  const regioes={America:T`América`,Pacific:T`Pacífico`,Europe:T`Europa`,Africa:T`África`,Asia:T`Ásia`,Indian:T`Índico`,
    Atlantic:T`Atlântico`,Antarctica:T`Antártida`,Australia:T`Austrália`};
  const ordem=new Intl.Collator(LOCALE);
  const lista=[...new Set([...zonas,'UTC',atual])].filter(z=>z&&z!==local)
    .map(z=>[z,cidadeFuso(z)+' · '+(regioes[z.split('/')[0]]||z.split('/')[0])]).sort((a,b)=>ordem.compare(a[1],b[1]));
  return `<option value="">${T`Só meu horário`}</option>${lista.map(([z,n])=>`<option value="${esc(z)}"${z===atual?' selected':''}>${esc(z==='UTC'?'UTC':n)}</option>`).join('')}`;
}
function preferenciasVisuais(c){
  const {personalizado}=limitesDia();
  const paleta=c.aparencia||'claro';
  const grupo=(rotulo,botoes)=>`<div class="segm" role="group" aria-label="${rotulo}">${botoes}</div>`;
  const escolha=(campo,v,nome,ativa)=>`<button id="aj-${campo}-${v}" data-${campo}="${v}" class="${ativa?'on':''}" aria-pressed="${ativa}">${nome}</button>`;
  const horas=(ini,v,ignorar)=>Array.from({length:24},(_,i)=>i+ini).map(h=>
    `<option value="${h}"${v===h?' selected':''}${h===ignorar?' disabled':''}>${horaCheia(h)}</option>`).join('');
  const [a,b]=personalizado?c.expediente:[9,18];
  const lista=html=>`<span class="sel">${html}${ICON.chev}</span>`;
  const temas=[['claro',T`Claro`],['grafite',T`Grafite`],['zed','Zed']].map(([v,n])=>escolha('tema',v,n,v===paleta)).join('');
  return `<section class="grupo preferencias"><h2>${T`Idioma`}</h2>
    <div class="opt"><div class="tx"><div class="a">${T`Idioma do Fio`}</div><div class="b">${T`Vale também para os resumos e as respostas do Claude. As mensagens que ele escreve seguem a conversa.`}</div></div>
      ${escolherIdioma()}</div></section>
    <section class="grupo preferencias"><h2>${T`Aparência`}</h2>
    ${DENTRO?'':`<div class="opt"><div class="tx"><div class="a">${T`Tema`}</div><div class="b">${T`Zed usa as cores do seu editor.`}</div></div>
      ${grupo(T`Tema`,temas)}</div>`}
    <div class="opt"><div class="tx"><div class="a">${T`Tamanho do texto`}</div><div class="b">${T`Ajusta também o tamanho dos botões e ícones.`}</div></div>
      ${grupo(T`Tamanho do texto`,escolha('texto','normal',T`Normal`,c.texto!=='grande')+escolha('texto','grande',T`Grande`,c.texto==='grande'))}</div></section>
    <section class="grupo preferencias" id="aj-horarios"><h2>${T`Horários`}</h2>
      <div class="opt"><div class="tx"><div class="a">${T`Intervalo de trabalho`}</div>
        <div class="b">${T`O Fio calcula seu tempo livre no horário de ${esc(cidadeFuso(fusoLocal()))}. Pendências adiadas para amanhã voltam às ${hhmm(retornoEm())}.`}</div></div>
        ${grupo(T`Intervalo de trabalho`,escolha('exp','dia',T`Dia inteiro`,!personalizado)+escolha('exp','ajustar',T`Personalizar`,personalizado))}</div>
      ${personalizado?`<div class="opt"><div class="tx"><div class="a">${T`Início e fim`}</div>
        ${a>b?`<div class="b">${T`O intervalo termina no dia seguinte.`}</div>`:''}</div>
        <div class="row">${lista(`<select id="exp-de" aria-label="${T`Início do intervalo`}">${horas(0,a,b)}</select>`)} ${T`até`} ${lista(`<select id="exp-ate" aria-label="${T`Fim do intervalo`}">${horas(1,b,a)}</select>`)}</div></div>`:''}
      <div class="opt"><div class="tx"><div class="a">${T`Segundo fuso`}</div><div class="b">${T`Compare horários em Meu dia, ao criar tarefas e ao agendar mensagens.`}</div></div>
        ${lista(`<select id="fuso-extra" aria-label="${T`Segundo fuso`}">${opcoesFuso()}</select>`)}</div>
    </section>`;
}
function escolherIdioma(){
  return `<div class="segm" role="group" aria-label="${T`Idioma`}">${Object.entries(IDIOMAS).map(([v,[nome]])=>
    `<button data-idioma="${v}" lang="${v}" class="${v===IDIOMA?'on':''}" aria-pressed="${v===IDIOMA}">${nome}</button>`).join('')}</div>`;
}
// A troca recarrega a janela quando as preferências voltam do Fio (render): o que só existe nela se perderia.
function trocarIdioma(v){
  if(v===IDIOMA) return;
  if(Object.values(COMP).some(c=>c.arquivos?.length)){ toast(T`Envie ou tire os anexos das conversas antes de trocar o idioma.`); return; }
  send({action:'config',mudancas:{idioma:v}});
}
function ajustarPreferencias(mudancas){
  Object.assign(D.config,mudancas);
  send({action:'config',mudancas});
  renderAjustes($('#main'),true);
  renderRight();
}
document.addEventListener('change',e=>{
  const id=e.target.id;
  if(id==='exp-de'||id==='exp-ate') ajustarPreferencias({expediente:[+$('#exp-de').value,+$('#exp-ate').value]});
  if(id==='fuso-extra') ajustarPreferencias({fuso_extra:e.target.value});
});
