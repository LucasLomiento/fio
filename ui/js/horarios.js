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
function diaDoRetorno(ts){ return diaLocal(new Date(ts*1000))===diaLocal()?'mais tarde':'amanhã'; }
// Se a hora sugerida cair no salto de horário de verão, os botões mostram
// a hora que existirá de fato. Uma escolha explícita exige confirmação válida.
function retornoEm(dias=1){
  const hoje=new Date();
  return new Date(hoje.getFullYear(),hoje.getMonth(),hoje.getDate()+dias,horaRetorno()).getTime()/1000;
}
function retornosRapidos(){
  const diasSegunda=(8-new Date().getDay())%7||7;
  const opcao=(nome,ts)=>({t:nome+' às '+hhmm(ts),quando:ts});
  const opcoes=[opcao('Amanhã',retornoEm())];
  if(diasSegunda!==1) opcoes.push(opcao('Segunda',retornoEm(diasSegunda)));
  const proximo=proximoRetorno();
  if(proximo<opcoes[0].quando) opcoes.unshift(opcao('Hoje',proximo));
  return opcoes;
}
function horaCheia(h){ return String(h).padStart(2,'0')+':00'; }
function fusoLocal(){ return Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'; }
function cidadeFuso(z){
  const nome=z.split('/').pop().replaceAll('_',' ');
  return ({'Sao Paulo':'São Paulo','Lisbon':'Lisboa','New York':'Nova York','London':'Londres',
    'Mexico City':'Cidade do México','Tokyo':'Tóquio','Berlin':'Berlim','Rome':'Roma','Bogota':'Bogotá'})[nome]||nome;
}
function horaLocal(ts,fim){ return ts===fim?'24:00':hhmm(ts); }
let relogioExtra=null;
function segundoFuso(){
  const z=cfg().fuso_extra;
  if(!z) return null;
  if(relogioExtra?.z!==z){
    try{
      const fmt=new Intl.DateTimeFormat('pt-BR',{timeZone:z,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
      const dia=new Intl.DateTimeFormat('pt-BR',{timeZone:z,day:'2-digit',month:'2-digit'});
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
function relogiosDia(d){
  const local=cidadeFuso(fusoLocal()), extra=compararHora(d.agora_);
  const modo=(k,txt,ativo)=>`<button class="${ativo?'on':''}" aria-pressed="${ativo}" data-act="${k}">${txt}</button>`;
  return `<div class="cab-agenda"><h3>Agenda</h3>
    <div class="modos-dia">
      ${UI.agendaLista?'':'<button class="btn sm ghost" data-act="agora-dia">Ir para agora</button>'}
      <div class="segm" role="group" aria-label="Visualização da agenda">${modo('ver-lista','Lista',UI.agendaLista)}${modo('ver-linha','Linha do dia',!UI.agendaLista)}</div>
    </div></div>
    <div class="relogios-dia"><span>${ICON.clock}${esc(local)} <strong>${hhmm(d.agora_)}</strong></span>
      <button class="btn sm ghost" data-act="ajustar-horarios" title="Escolher o segundo fuso">${extra?esc(extra)+' '+ICON.pen:'Comparar fuso'}</button>
    </div>`;
}
function situacaoAgenda(){
  const a=D.agenda;
  if(!a?.estado) return 'consultando';
  if(a.estado==='ok' && (!Number.isFinite(a.atualizada) || a.atualizada<hoje0() || a.atualizada<agora()-1200 || a.atualizada>agora()+60)) return 'erro';
  return a.estado;
}
function avisoAgenda(estado){
  if(estado==='ok') return '';
  const ultima=D.agenda?.atualizada;
  if(estado==='consultando') return 'Conferindo a agenda…';
  if(estado==='ausente') return 'Sem agenda conectada. O Fio mostra seus prazos.';
  return 'Agenda desatualizada.'+(ultima?' Última leitura '+quandoCurto(ultima)+'.':'');
}
function formatarReuniao(r,inicio,fim){
  if(!r.inicio_iso) return !r.dia||r.dia===diaLocal()?{...r,t:0,inicio:'dia inteiro'}:null;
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
  const regioes={America:'América',Pacific:'Pacífico',Europe:'Europa',Africa:'África',Asia:'Ásia',Indian:'Índico',
    Atlantic:'Atlântico',Antarctica:'Antártida',Australia:'Austrália'};
  const ordem=new Intl.Collator('pt-BR');
  const lista=[...new Set([...zonas,'UTC',atual])].filter(z=>z&&z!==local)
    .map(z=>[z,cidadeFuso(z)+' · '+(regioes[z.split('/')[0]]||z.split('/')[0])]).sort((a,b)=>ordem.compare(a[1],b[1]));
  return '<option value="">Só meu horário</option>'+lista.map(([z,n])=>`<option value="${esc(z)}"${z===atual?' selected':''}>${esc(z==='UTC'?'UTC':n)}</option>`).join('');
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
  const temas=[['claro','Claro'],['grafite','Grafite'],['zed','Zed']].map(([v,n])=>escolha('tema',v,n,v===paleta)).join('');
  return `<section class="grupo preferencias"><h2>Aparência</h2>
    <div class="opt"><div class="tx"><div class="a">Tema</div><div class="b">Zed usa as cores do seu editor.</div></div>
      ${grupo('Tema',temas)}</div>
    <div class="opt"><div class="tx"><div class="a">Tamanho do texto</div><div class="b">Ajusta também o tamanho dos botões e ícones.</div></div>
      ${grupo('Tamanho do texto',escolha('texto','normal','Normal',c.texto!=='grande')+escolha('texto','grande','Grande',c.texto==='grande'))}</div></section>
    <section class="grupo preferencias" id="aj-horarios"><h2>Horários</h2>
      <div class="opt"><div class="tx"><div class="a">Intervalo de trabalho</div>
        <div class="b">O Fio calcula seu tempo livre no horário de ${esc(cidadeFuso(fusoLocal()))}. Pendências adiadas para amanhã voltam às ${hhmm(retornoEm())}.</div></div>
        ${grupo('Intervalo de trabalho',escolha('exp','dia','Dia inteiro',!personalizado)+escolha('exp','ajustar','Personalizar',personalizado))}</div>
      ${personalizado?`<div class="opt"><div class="tx"><div class="a">Início e fim</div>
        ${a>b?'<div class="b">O intervalo termina no dia seguinte.</div>':''}</div>
        <div class="row">${lista(`<select id="exp-de" aria-label="Início do intervalo">${horas(0,a,b)}</select>`)} até ${lista(`<select id="exp-ate" aria-label="Fim do intervalo">${horas(1,b,a)}</select>`)}</div></div>`:''}
      <div class="opt"><div class="tx"><div class="a">Segundo fuso</div><div class="b">Compare horários em Meu dia, ao criar tarefas e ao agendar mensagens.</div></div>
        ${lista(`<select id="fuso-extra" aria-label="Segundo fuso">${opcoesFuso()}</select>`)}</div>
    </section>`;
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
