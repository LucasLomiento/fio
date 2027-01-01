// O teste só libera operações de estado local no final, em uma pasta temporária.
(async()=>{
  const mensagens=[], erros=[], placares=[];   // o placar do Slack vai junto de qualquer mudança: fica à parte
  const enviarLocal=send;
  send=m=>(m.action==='placar'?placares:mensagens).push(m);
  window.addEventListener('error',e=>erros.push(e.message));
  let total=0;
  const ok=(teste,descricao)=>{ if(!teste) throw Error(descricao); total++; };
  const esperar=ms=>new Promise(r=>setTimeout(r,ms));
  const clicar=s=>{ const el=$(s); if(!el) throw Error('Faltou '+s); el.click(); };
  const tecla=(alvo,key,shiftKey=false)=>alvo.dispatchEvent(new KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}));
  const paineisParados=()=>!$('#main').getAnimations().length && !$('#rbody').getAnimations().length;
  const filtrar=(s,q)=>{ const el=$(s); el.focus(); el.value=q; el.dispatchEvent(new Event('input',{bubbles:true})); };
  const data=new Date(2026,6,8,11,30);
  const Real=Date;
  window.Date=class extends Real{
    constructor(...a){ super(...(a.length?a:[data.getTime()])); }
    static now(){return data.getTime();}
  };
  const hora=h=>'2026-07-08T'+h;
  const origem={ts:'1783509000.123456',texto:'Pode conferir o relatório?',de:'Ana Prado'};
  const tarefas=[{id:1,tipo:'pediram',texto:'Conferir o relatório '+('da equipe '.repeat(10)),prazo:hora('11:00'),origem},
    {id:2,tipo:'minha',texto:'Conferir orçamento',prazo:hora('14:00')},
    {id:3,tipo:'prometi',texto:'Responder ao Rui',prazo:hora('14:00'),para:'Rui Campos'},
    {id:4,tipo:'minha',texto:'Mandar o arquivo',prazo:null}];
  const reunir=(inicio,fim,url)=>({inicio_iso:hora(inicio),fim_iso:hora(fim),titulo:'Revisão',inicio,url});
  const d={slack_ok:true,agenda:{estado:'ok',atualizada:agora()},me:{userId:'U0',nomeCompleto:'Lucas'},config:{boas_vindas:true,expediente:[9,18]},
    seguidas:{C1:{name:'#aurora',channel:'C1',mensagens:[{ts:origem.ts,userName:origem.de,text:origem.texto}],
      analise:{titulo:'Portal',resumo:'Resumo da migração',tarefas,aguardando_de:[{id:5,quem:'Ana Prado',quem_id:'U1',o_que:'Aprovar a revisão'}]}}},
    reunioes:[reunir('13:00','14:30'),reunir('14:00','15:00')],
    recentes:[{id:'D1',tipo:'dm',user:'U1',label:'@Ana Prado',latest:origem.ts,unread:true}],
    pendencias:{voce:[{key:'aw:D1',tipo:'dm',channel:'D1',label:'@Ana Prado',de:'Ana Prado',de_id:'U1',texto:'Terminou?',desde:origem.ts,ultima_ts:origem.ts}]}};
  Object.assign(UI,{sel:null,passosEscondidos:false,painel:true,fechadas:{},agendaLista:true});
  const inicioLocal={slack_ok:false,config:{boas_vindas:true},agenda:{estado:'ausente'},pessoais:{}};
  render(inicioLocal);
  ok($('#rbody .passos') && !$('#main .passos') && $('#main .nova-tarefa') &&
    $('.proximo-passo').textContent.includes('Nenhuma pendência salva'),'primeiro uso desconectado oferece tarefa local e guia');
  const telaDia=$('#meu-dia');
  const lado=$('#divisor-lado'), detalhes=$('#divisor-detalhes');
  const esq=$('#side').offsetWidth, dir=$('#right').offsetWidth;
  const centro=$('#main').getBoundingClientRect();
  ok(document.elementFromPoint(centro.left,100)===lado && document.elementFromPoint(centro.right,100)===detalhes,
    'as divisórias ficam nas bordas do centro');
  ok(lado.getBoundingClientRect().bottom===centro.bottom && detalhes.getBoundingClientRect().bottom===centro.bottom,
    'as áreas de arraste não cobrem o rodapé');
  // O navegador só permite capturar ponteiros físicos. Para os eventos
  // sintéticos, entregue o gesto ao mesmo elemento até soltar ou cancelar.
  function arrastar(barra,delta,fim){
    const evento=(tipo,x)=>barra.dispatchEvent(new PointerEvent(tipo,{
      pointerId:77,isPrimary:true,button:0,clientX:x,bubbles:true,cancelable:true
    }));
    barra.setPointerCapture=()=>{};
    try {
      evento('pointerdown',400);
      evento('pointermove',400+delta);
      const largura=document.getElementById(barra.getAttribute('aria-controls')).offsetWidth;
      if(fim==='Escape') tecla(barra,fim);
      else evento(fim,400+delta);
      return largura;
    } finally { delete barra.setPointerCapture; }
  }
  ok(arrastar(lado,48,'Escape')===esq+48 && $('#side').offsetWidth===esq && !localStorage.getItem('fio.largura.lado'),
    'Esc desfaz o arraste antes de salvar');
  ok(arrastar(detalhes,-35,'pointercancel')===dir+35 && $('#right').offsetWidth===dir && !$('.movendo'),
    'cancelar o ponteiro devolve a largura anterior');
  arrastar(lado,40,'pointerup');
  arrastar(detalhes,-45,'pointerup');
  ok($('#side').offsetWidth===esq+40 && $('#right').offsetWidth===dir+45 && !$('#app').classList.contains('redimensionando'),
    'soltar as duas divisórias mantém os tamanhos e libera o cursor');
  tecla(lado,'Enter');
  tecla(detalhes,'Enter');
  tecla(lado,'ArrowRight');
  tecla(detalhes,'ArrowLeft',true);
  ok($('#side').offsetWidth===esq+10 && $('#right').offsetWidth===dir+1 && $('#team').offsetWidth===esq+10,
    'setas movem as bordas, Shift ajusta um pixel e o rodapé acompanha');
  ok(+localStorage.getItem('fio.largura.lado')===esq+10 && +localStorage.getItem('fio.largura.detalhes')===dir+1,
    'as larguras ficam salvas separadamente');
  render(inicioLocal);
  ok(telaDia.isConnected && paineisParados() && $('#side').offsetWidth===esq+10 && $('#right').offsetWidth===dir+1,
    'a mesma agenda e larguras se mantêm ao sincronizar');
  tecla(lado,'End');
  ok($('#main').offsetWidth>=420 && $('#right').offsetWidth===dir+1,'a navegação deixa espaço para a lista e os detalhes');
  lado.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
  ok($('#side').offsetWidth===esq && $('#right').offsetWidth===dir+1 && !localStorage.getItem('fio.largura.lado'),
    'duplo clique restaura só a navegação');
  tecla(detalhes,'Home');
  ok($('#right').offsetWidth===280,'os detalhes têm largura mínima');
  tecla(detalhes,'End');
  ok($('#main').offsetWidth>=420 && $('#side').offsetWidth===esq,'detalhes não escondem a lista ou a navegação');
  clicar('#btn-painel');
  ok(!detalhes.offsetWidth && lado.offsetWidth,'só a divisória da navegação permanece ao recolher os detalhes');
  ok($('#main .passos') && !$('#rbody .passos') && !$('.plano-dia'),'janela sem painel mantém só um guia');
  clicar('#btn-painel');
  ok($('#right').offsetWidth>dir && detalhes.offsetWidth,'reabrir o painel preserva a largura escolhida');
  tecla(detalhes,'Enter');
  ok($('#right').offsetWidth===dir && !localStorage.getItem('fio.largura.detalhes'),'Enter recupera a largura automática dos detalhes');
  inicioLocal.rascunhos={'c:D1':{texto:'Falta conferir',t:agora()}};
  atualizarRascunhos();
  ok($('#rbody [data-sel="lista:rascunhos"]') && $('#main .passos'),'a introdução não esconde um rascunho');
  delete inicioLocal.rascunhos;
  inicioLocal.pessoais['local:teste']={key:'local:teste',texto:'Conferir a previsão',origem:{...origem,channel:'D1'}};
  render(inicioLocal);
  ok($('#rbody .origem-fila')?.dataset.msg===origem.ts,'a única tarefa abre o contexto de origem ao lado');
  inicioLocal.feitos={'local:teste':agora()};
  render(inicioLocal);
  ok($('#rbody [data-sel="dia"]')?.textContent.includes('1 tarefa concluída hoje'),'o resumo dá acesso ao trabalho já concluído');
  // Slack aberto do jeito normal, sem a porta do Fio: o aviso e os passos oferecem fechar e reabrir
  ok(mensagens.some(m=>m.action==='checar'),'sem o Slack a janela confere se ele está aberto sem a porta');
  // o Slack do Fio ainda subindo (porta fechada) não é "aberto sem a conexão": o núcleo decide
  window.__resultado({acao:'checar',slack:true,slack_aberto:true,slack_porta:false,slack_sem_porta:false,claude:true,claude_logado:true});
  ok(!$('#main [data-act="reabrir-slack"]') && conexoesHTML().includes('Conectando ao Slack'),'o Slack do Fio subindo: conectando, sem reabrir');
  window.__resultado({acao:'checar',slack:true,slack_aberto:true,slack_porta:false,slack_sem_porta:true,claude:true,claude_logado:true});
  ok($('#main .aviso [data-act="reabrir-slack"]') && !$('#main .aviso [data-act="slack"]') && $('.passos [data-act="reabrir-slack"]') &&
    $('#main .aviso').textContent.includes('aberto sem a conexão'),'Slack aberto sem a porta troca o botão por fechar e reabrir');
  window.__resultado({acao:'abrir_slack',aberto_sem_porta:true});
  clicar('#toast [data-ti]');
  ok(mensagens.at(-1).action==='reabrir_slack','o aviso depois do clique oferece fechar e reabrir');
  // boas-vindas em Conexões: nada de conferir com a janela escondida nem com tudo conectado
  const intervalo=window.setInterval; let tique=null;
  window.setInterval=fn=>{ tique=fn; return 0; };
  abrirBoasVindas(); irBV(1);
  window.setInterval=intervalo;
  const conferencias=()=>mensagens.filter(m=>m.action==='checar').length;
  let conferidas=conferencias(); tique();
  ok(conferencias()===conferidas+1,'boas-vindas conferem as conexões');
  Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});
  conferidas=conferencias(); tique(); delete document.hidden;
  ok(conferencias()===conferidas,'boas-vindas não conferem com a janela escondida');
  inicioLocal.slack_ok=true; tique();
  ok(conferencias()===conferidas+1,'Slack conectado e ainda fora da tela: confere de novo');
  pintarBV(false); conferidas=conferencias(); for(let j=0;j<10;j++) tique();
  ok(conferencias()===conferidas,'com o Slack e o Claude conectados as boas-vindas param de conferir');
  inicioLocal.slack_ok=false; fecharBoasVindas();
  CHK=null; render(inicioLocal);
  ok($('#main .aviso [data-act="slack"]'),'sem a conferência o aviso volta a abrir pelo Fio');
  // guia apagado de propósito: sem o alerta em "Seu jeito"
  ok($('#btn-estilo .dot.warn'),'guia ainda não criado tem o alerta');
  inicioLocal.estilo={desligado:true}; render(inicioLocal);
  ok(!$('#btn-estilo .dot'),'guia apagado não deixa alerta em Seu jeito');
  delete inicioLocal.estilo; render(inicioLocal);
  clicar('[data-act="esconder-passos"]');
  ok(!$('.passos') && UI.passosEscondidos,'esconder os primeiros passos remove o guia');
  UI.agendaLista=false;
  render(d);
  ok($('.seg .t2').textContent.startsWith('Atrasada'),'a lateral sinaliza tarefa vencida mesmo sem resposta pendente');
  ok($('.proximo-passo').textContent.includes('Conferir o relatório') && $('#rbody .foco-dia').textContent.includes('Ana Prado'),
    'Meu dia apresenta o próximo passo e identifica quem está esperando');
  clicar('[data-act="adiar-passo"]');
  ok($('#menu').classList.contains('on') && !adiadosTodos().length,'o menu da sugestão só adia após a escolha');
  fecharPop('#menu');
  clicar('#btn-follow');
  ok($('#pal').open && document.activeElement.id==='pq','a escolha de conversas começa pela busca');
  filtrar('#pq','ana');
  ok($$('#plist button').length===1 && $('#plist .sel').textContent.includes('Ana'),'a seleção da conversa é visível e filtrável');
  clicar('#fechar-pal');
  ok(!$('#pal').open && !mensagens.some(m=>m.action==='seguir'),'fechar a escolha não acompanha conversas');
  const proximo={prazo:hora('11:48')};
  ok(opcoesAdiar(proximo)[0].ate===Date.parse(hora('11:38'))/1000,'oferece voltar antes de um prazo próximo');
  escolherRetorno(proximo);
  ok(!riscoAdiamento(proximo,pintarRetorno()),'o horário sugerido para adiamento cabe antes da entrega');
  dialogoRetorno.close();
  ok(prazoInfo('2026-07-08').cls==='today','prazo sem hora vale até o fim do dia');
  ok(agendaDoDia().livres.reduce((n,[a,b])=>n+b-a,0)===4.5*3600,'reuniões sobrepostas contam uma vez');
  ok(!$('.hora-dia').textContent.includes('00:00') && $$('.prazo-dia').length===3,'recolhe somente o começo vazio do dia');
  clicar('[data-act="dia-completo"]');
  ok($$('.hora-dia').length===25 && $('.hora-dia').textContent.startsWith('00:00'),'expande as 24 horas');
  clicar('[data-act="dia-completo"]');
  ok(agendaDoDia().sobrepostas.size===2 && agendaDoDia().durante.size===2,'encontra sobreposições e prazos dentro de reunião');
  D.reunioes.push(reunir('09:00','09:30'),reunir('15:00','15:30'));
  render(D);
  ok(agendaDoDia().sobrepostas.size===2,'reuniões em sequência não são conflito');
  clicar('.sinal-agenda');
  ok($$('.linha-agenda').length===6 && $$('.linha-agenda [class="warn"]').length===4,'lista de prazos e reuniões com avisos');
  ok($$('.linha-agenda[data-ir-item]').length===3 && $('.linha-agenda .err'),'a lista mantém prazos vencidos à vista');
  clicar('[data-act="mais-cedo"]');
  ok($$('.linha-agenda').length===7 && $('[data-act="mais-cedo"]').getAttribute('aria-expanded')==='true','expande as reuniões passadas na lista');
  const comSala=reunir('13:20','13:40','https://meet.google.com/abc');
  D.reunioes.push(comSala,reunir('08:00','08:30','https://meet.google.com/def')); render(D);
  ok($$('.lista-dia [data-url]').length===1 && $('.lista-dia [data-url]').tagName==='BUTTON' && $('.lista-dia [data-url]').textContent==='Entrar',
    'o botão de entrar aparece só na reunião que ainda não acabou');
  D.reunioes.splice(-2,2); render(D);
  // outro dia: só com o clique, sem mexer no de hoje
  const pediuDia=()=>mensagens.filter(m=>m.action==='agenda_dia').map(m=>m.dia), noDiaSeguinte=h=>'2026-07-09T'+h;
  ok(!pediuDia().length && $('.dias-agenda [aria-pressed=true]').textContent==='Hoje','abre em hoje e não pede outro dia sozinho');
  clicar('.dias-agenda button:nth-child(2)');
  ok(pediuDia().join()==='2026-07-09' && $('.agenda-dia .spin') && !$('.agenda-dia .frase-dia'),'Amanhã busca o dia no Slack');
  render(D); clicar('.dias-agenda button:nth-child(2)');
  ok(pediuDia().length===1,'não repete o pedido enquanto espera');
  window.__resultado({acao:'agenda_dia',dia:'2026-07-09',ok:true,eventos:[{titulo:'Oficina <b>',dia:'2026-07-09',inicio_iso:null},
    {titulo:'Planejamento',inicio_iso:noDiaSeguinte('15:00'),fim_iso:noDiaSeguinte('16:00'),url:'https://meet.google.com/ghi'},
    {titulo:'Entrevista',inicio_iso:noDiaSeguinte('09:00'),fim_iso:noDiaSeguinte('10:00')}]});
  ok($$('.agenda-dia .reuniao-dia').map(e=>e.textContent.match(/Entrevista|Planejamento/)[0]).join()==='Entrevista,Planejamento' &&
    $('.agenda-dia').textContent.includes('Dia inteiro · Oficina <b>') && !$('.agenda-dia .spin'),'mostra as reuniões de amanhã em ordem');
  ok($$('.agenda-dia [data-url]').length===1 && !$('.agenda-dia [data-act="ver-linha"]') && reunioesLocais().length===4,'as de hoje continuam as mesmas');
  const campoDia=$('#dia-agenda'); campoDia.value='2026-07-13'; campoDia.dispatchEvent(new Event('change',{bubbles:true}));
  ok(pediuDia().at(-1)==='2026-07-13' && $('.campo-data').classList.contains('on') && /13/.test($('.campo-data').textContent),'outra data vem do seletor');
  window.__resultado({acao:'agenda_dia',dia:'2026-07-13',ok:false});
  ok($('.agenda-dia').textContent.includes('não respondeu'),'diz quando o app não responde');
  clicar('.agenda-dia .btn[data-act="agenda-dia"]');
  ok(pediuDia().length===3,'tentar de novo pede outra vez');
  window.__resultado({acao:'agenda_dia',dia:'2026-07-13',ok:true,eventos:[]});
  ok($('.lista-dia').textContent.includes('Nenhuma reunião neste dia'),'dia vazio');
  clicar('.dias-agenda button');
  ok($('.agenda-dia .frase-dia') && !diaEscolhido(),'Hoje volta para o dia');
  clicar('[data-act="ver-linha"]');
  D.reunioes.splice(-2,2);
  D.agenda={estado:'erro',atualizada:agora()-300};
  render(D);
  ok(!$('.livre-dia') && !agendaDoDia().livres.length && $('.frase-dia').textContent.includes('desatualizada'),'não propõe horários livres se a agenda falha');
  D.agenda={estado:'ok',atualizada:agora()-1260};
  ok(situacaoAgenda()==='erro','detecta uma leitura com mais de vinte minutos');
  D.agenda={estado:'ausente'};
  ok(!agendaDoDia().livres.length && fraseDia(agendaDoDia()).includes('Sem agenda'),'agenda opcional não inventa tempo livre');
  {
    const salvos=[D.pessoais,D.adiados,D.rotinas], quantos=pediuDia().length;
    const pessoal=(key,prazo)=>({key,prazo,texto:'Plano '+key});
    const rotina=(id,repete,extra={})=>({id,nome:'Lembrete '+id,destino:{nome:'#aurora',tipo:'canal'},tipo:'lembrete',
      hora:'09:00',repete,vezes:{},proxima:'2026-07-09',...extra});
    D.pessoais={'local:a':pessoal('local:a','2026-07-09'),'local:b':pessoal('local:b',noDiaSeguinte('10:00')),
      'local:c':pessoal('local:c','2026-07-15'),'local:d':pessoal('local:d','2026-07-16')};
    D.adiados={'local:b':{ate:Date.parse(noDiaSeguinte('11:00'))/1000}};
    D.rotinas={r1:rotina('r1',{cada:'uteis'},{vezes:{'2026-07-10':{como:'pulada'}}}),
      r2:rotina('r2',{cada:'semana',dias:[0,3]}),r3:rotina('r3',{cada:'dia'},{pausada:true})};
    render(D);
    clicar('[data-act="agenda-semana"]');
    ok($$('.dia-previsto').length===5 && $$('.dia-previsto .linha-agenda').length===9 &&
      !$('.dia-previsto [data-ir-item="local:d"]') && $('.dia-previsto [data-ir-item="local:c"]'),'sete dias a partir de amanhã, sem os vazios');
    ok($$('.dia-previsto [data-sel="rotina:r1"]').length===4 && $$('.dia-previsto [data-sel="rotina:r2"]').length===2 &&
      !$('.dia-previsto [data-sel="rotina:r3"]'),'respeita dias úteis, semana, pausas e vezes puladas');
    ok($$('.dia-previsto [data-key="local:b"]').length===1 && $('.dia-previsto .warn').textContent.includes('após o prazo') &&
      $('.dia-previsto [data-ir-item="local:a"] time').textContent==='Sem hora','um adiado com alerta e um prazo sem hora inventada');
    const fimMes=rotina('fim',{cada:'mes',dia:31});
    ok(rotinaPrevista(fimMes,'2027-02-28') && !rotinaPrevista(fimMes,'2028-02-28') && rotinaPrevista(fimMes,'2028-02-29'),'fevereiro e ano bissexto');
    clicar('.dias-agenda button:nth-child(2)');
    ok(pediuDia().length===quantos && $$('.lista-dia .linha-agenda').length===3 && !$('.lista-dia .reuniao-dia'),
      'sem calendário, amanhã mostra somente os itens locais e ignora reuniões em cache');
    const plano=planoLocal({...agendaDoDia(),esperas:[
      {ck:'a',key:'cb:a',texto:'Conferir entrega',ate:Date.parse(noDiaSeguinte('08:30'))/1000},
      {ck:'b',key:'cb:b',avisado:agora(),ate:Date.parse(noDiaSeguinte('08:30'))/1000}
    ]},'2026-07-09');
    ok(listaDoDia(plano).includes('data-ir-item="cb:a"') && !listaDoDia(plano).includes('data-ir-item="cb:b"'),
      'lembrete de resposta aparece até o Fio avisar');
    clicar('.dias-agenda button');
    [D.pessoais,D.adiados,D.rotinas]=salvos;
  }
  delete D.agenda;
  ok(situacaoAgenda()==='consultando'&&!agendaDoDia().livres.length,'sem leitura não presume agenda livre');
  D.agenda={estado:'ok',atualizada:agora()};
  render(D);
  ok($$('.prazo-dia').length===3 && $('.agora-dia'),'prazos simultâneos e relógio');
  ok(sugestaoDia(agendaDoDia()).item.key==='tar:C1:t1','foco na atrasada');
  data.setHours(13,10);
  ok(sugestaoDia(agendaDoDia()).reuniao.titulo==='Revisão','reunião em curso');
  data.setHours(11,30);
  const pedidosAntes=mensagens.filter(m=>m.action==='buscar').length;
  filtrar('#q','relatorio ANA');
  $('#q').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  ok($$('.achado').length===1 && mensagens.filter(m=>m.action==='buscar').length===pedidosAntes,'buscar localmente e pressionar Enter não consulta o Slack');
  clicar('.achado');
  ok(UI.itemAgora==='tar:C1:t1'&&!UI.q,'busca por tarefa e autor abre o item correto e limpa a lateral');
  filtrar('#q','conferir');
  clicar('[data-x="buscar-q"]');
  ok(mensagens.some(m=>m.action==='buscar' && m.q==='conferir') && !UI.q,'busca no Slack somente por clique');
  window.__busca({q:'conferir',ok:true,pagina:1,paginas:1,itens:[{userName:'Ana',channel:'C1',ts:origem.ts,text:origem.texto,label:'#aurora'}]});
  const achou=$('#bres button.bres');
  ok(achou && $('mark',achou).textContent.toLowerCase()==='conferir' && achou.dataset.msg===origem.ts,'o resultado da busca marca o termo e leva à mensagem');
  clicar('[data-sel="lista:agora"]');
  ok($$('.item-fila').length===6 && $('.nav.sel .n').textContent==='5','a fila conta cada ação e exclui esperas do total pessoal');
  ok($('.item-fila.ativa').dataset.item==='tar:C1:t1','ordenação');
  ok($('#rbody').textContent.includes(origem.texto) && !$('#rbody [data-lembrar]'),'origem e lembrete indisponível');
  ok($('#rbody [data-item]').dataset.item==='tar:C1:t1','detalhe selecionado');
  ok($$('#main .marcar-fila').length===4 && $('.nova-tarefa').closest('#side'),'tarefas e compromissos de Tudo permitem concluir e a criação fica na lateral');
  ok(UI.quadros==='projeto' && $('.agrupar').textContent.trim()==='Projeto' && $$('.quadro').length>0,'Pendências começa por projeto');
  clicar('[data-act="agrupar-fila"]'); $$('#menu button')[2].click();
  ok(UI.quadros===true && $$('.quadro').length===2 && $('.cab-quadro b').textContent==='Portal' && $('.cab-quadro small').textContent.startsWith('#aurora') &&
    $$('.quadro')[0].querySelectorAll('.item-fila').length===5,'por conversa, um quadro para cada');
  clicar('[data-act="agrupar-fila"]');
  $$('#menu button')[1].click();
  ok(!UI.quadros && !$('.quadro') && $('.grupo-fila .rotulo-fio').textContent.includes('Atrasadas') && D.config.vista.quadros==='urgencia' && mensagens.at(-1).action==='config' && mensagens.at(-1).mudancas.vista.quadros==='urgencia' &&
    $('#rbody [data-item]').dataset.item===UI.itemAgora,'a lista por urgência mantém a seleção');
  ok($$('.grupo-fila').some(g=>g.querySelectorAll('.item-fila').length>1) && !$('.grupo-fila .etapas') &&
    $$('.grupo-fila .texto-fila').every(l=>l.querySelector('small')),'na lista por urgência, todas as linhas mostram a conversa e nenhuma as etapas');
  clicar('[data-act="agrupar-fila"]'); $$('#menu button')[2].click();
  ok(UI.quadros===true && $$('.quadro').length===2,'voltar aos quadros por conversa');
  { // como você deixou: a aba e a organização valem ao abrir de novo e nas duas telas
    clicar('.filtros [data-sel="lista:tarefas"]');
    ok(D.config.vista.fila==='tarefas' && D.config.vista.quadros==='conversa','escolher uma aba guarda, sem perder a organização');
    selecionar(null); clicar('.nav[data-sel="lista:agora"]');
    ok(UI.sel==='lista:tarefas' && $('.filtros [aria-pressed="true"]').dataset.sel==='lista:tarefas','Pendências volta na aba em que você deixou');
    clicar('.nav[data-sel="lista:agora"]'); ok(UI.sel==='lista:tarefas','clicar de novo no menu não troca a aba');
    const antes=D.config, abrir=vista=>{ vistaLida=null; UI.sel='lista:agora'; render({...D,config:{...antes,vista}}); };
    abrir({quadros:'urgencia',fila:'prometeu',pessoas:'dela',pessoa:'urgencia'});
    ok(UI.quadros===false && UI.sel==='lista:prometeu' && UI.filtroPessoas==='dela' && UI.ordemPessoa==='urgencia','ao abrir o Fio, tudo como ficou');
    render({...D,config:{...antes,vista:{quadros:'projeto',fila:'outros'}}});
    ok(UI.quadros==='projeto' && UI.sel==='lista:prometeu' && UI.filtroFila==='outros','a mudança feita na outra tela vale aqui, sem trocar a aba aberta');
    abrir({quadros:'<b>',fila:'constructor'}); ok(UI.quadros==='projeto' && UI.sel==='lista:agora','um valor estranho cai no padrão');
    render({...D,config:antes}); selecionar('lista:agora'); clicar('.filtros [data-sel="lista:agora"]'); ok(UI.quadros===true && D.config.vista.fila==='agora','Tudo também fica guardado'); }
  filtrar('#busca-fila','orcamento');
  ok($$('.item-fila').length===1 && document.activeElement.id==='busca-fila','filtro sem acento preserva foco');
  $('#busca-fila').setSelectionRange(1,6,'backward');
  D.slack_ok=false; renderMain();
  irItem('tar:C1:t2');
  ok(UI.buscaFila==='orcamento' && UI.sel==='lista:agora' && $('.item-fila.ativa').dataset.item==='tar:C1:t2',
    'ver um item do filtro mantém a busca');
  const filtro=$('#busca-fila');
  ok(filtro===document.activeElement && filtro.selectionStart===1 && filtro.selectionEnd===6 &&
    filtro.selectionDirection==='backward','sincronizar a fila preserva o trecho selecionado e a direção');
  D.slack_ok=true;
  clicar('.filtros [data-sel="lista:prometeu"]');
  const painelDoDia=$('#rbody .rs');
  clicar('.filtros [data-sel="lista:outros"]');
  ok($('.sem-itens') && painelDoDia && painelDoDia.isConnected && paineisParados(),'filtros vazios mantêm o painel Hoje no lugar');
  const caixaLista=document.createElement('div');
  caixaLista.className='home';
  caixaLista.style.cssText='position:fixed;left:0;top:0;width:300px;height:200px;flex:none;visibility:hidden';
  document.body.append(caixaLista);
  const largLista=caixaLista.clientWidth;
  caixaLista.innerHTML='<div style="height:900px"></div>';
  ok(caixaLista.clientWidth===largLista,'lista que rola e que não rola têm a mesma largura: o cabeçalho não pula');
  caixaLista.remove();
  clicar('[data-act="limpar-fila"]');
  ok(UI.sel==='lista:outros' && !UI.buscaFila && $$('.item-fila').length===1 && document.activeElement.id==='busca-fila','limpar a busca mantém a aba e o foco');
  clicar('.filtros [data-sel="lista:precisa"]');
  const pedidoAberto=$('#rbody .resposta-fila');
  ok(pedidoAberto && paineisParados(),'Responder mostra o pedido sem animar o centro e o painel');
  clicar('.filtros [data-sel="lista:agora"]');
  ok(pedidoAberto.isConnected && paineisParados(),'Tudo mantém o detalhe do mesmo pedido sem recriá-lo');
  clicar('.filtros [data-sel="lista:tarefas"]');
  ok($$('#main .marcar-fila').length===3 && paineisParados(),'trocar de filtro de novo mantém os painéis parados');
  $$('#main .marcar-fila')[1].click();
  clicar('#toast [data-ti]');
  ok(!$('.saindo') && $$('#main .marcar-fila').length===3,'desfazer antes de terminar a animação');
  D.tem_lembrete=true;
  clicar('.texto-fila');
  ok(!$('.abre-fila') && $('#rbody [data-item]').dataset.item==='tar:C1:t1' && $('.texto-fila').getAttribute('aria-pressed')==='true',
    'a tarefa em Tarefas e em Tudo usa o mesmo painel');
  clicar('#rbody [data-lembrar]');
  ok(dialogoRetorno.open && !mensagens.some(m=>m.action==='lembrar') && pintarRetorno()>agora(),'o sino sugere um horário futuro quando o prazo venceu');
  ok(document.activeElement.id==='retorno-data','o diálogo de horário abre com o foco no dia, não no ×');
  filtrar('#retorno-hora','11:00');
  ok($('#confirmar-retorno').disabled,'o sino não permite marcar um lembrete no passado');
  filtrar('#retorno-hora','12:45');
  clicar('#confirmar-retorno');
  ok(mensagens.at(-1).action==='lembrar' && mensagens.at(-1).prazo===hora('12:45') && !$('#toast').textContent.includes('Lembrete criado'),
    'lembrete só por confirmação, sem alterar o prazo nem anunciar sucesso antecipado');
  window.__resultado({acao:'lembrar',ok:false,error:'Não consegui confirmar o lembrete.'});
  ok($('#toast').textContent.includes('Não consegui confirmar'),'o sino informa a falha');
  window.__resultado({acao:'lembrar',ok:true});
  ok($('#toast').textContent.includes('Lembrete criado'),'confirma quando o sino responde');
  clicar('#rbody [data-it="adiar"]'); clicar('#menu button');
  ok(adiadosTodos().length===1 && tarefasAbertas().length===2,'adiar');
  filtrar('#q','relatorio');
  clicar('[data-act="achar-adiado"]');
  ok(UI.sel==='lista:adiados' && $('.linha-adiado.achado-ativo') && adiadosTodos().length===1,'busca por tarefa adiada preserva o retorno');
  const voltaAntiga=adiadosTodos()[0].retorno;
  selecionar('lista:precisa');
  irTarefaExistente(adiadosTodos()[0]);
  ok(UI.sel==='lista:adiados' && $('.linha-adiado.achado-ativo [data-readiar]').dataset.readiar==='tar:C1:t1',
    'abrir uma tarefa adiada pela origem destaca a linha correspondente');
  clicar('[data-readiar]'); $$('#menu button').at(-1).click();
  ok(dialogoRetorno.open,'escolher outro dia e hora');
  filtrar('#retorno-hora','10:00');
  ok($('#confirmar-retorno').disabled,'horário passado não pode ser salvo');
  clicar('#escolher-retorno [data-dia="1"]');
  filtrar('#retorno-hora','14:25');
  clicar('#confirmar-retorno');
  ok(!dialogoRetorno.open && hhmm(adiadosTodos()[0].retorno)==='14:25','retorno personalizado');
  ok($('#main .adiados h3.rotulo-fio')?.textContent==='Amanhã','o grupo de amanhã em Adiados diz Amanhã');
  clicar('#toast [data-ti]');
  ok(adiadosTodos()[0].retorno===voltaAntiga,'desfazer mudança de horário');
  clicar('[data-desadiar]');
  ok(!adiadosTodos().length,'trazer de volta');
  selecionar('lista:prometeu');
  clicar('#rbody [data-it="adiar"]');
  ok($('#menu').textContent.includes('Após o prazo') && !$('#menu button').textContent.includes('Após o prazo'),'aviso ao adiar para depois do vencimento');
  clicar('#menu button');
  ok(adiadosTodos().length===1 && !promessasItens().length,'promessa adiada aparece uma só vez');
  desadiar(adiadosTodos()[0].key);
  clicar('.filtros [data-sel="lista:agora"]');
  clicar('.item-fila .texto-fila');
  ok($('#rbody [data-item]').dataset.item==='tar:C1:t1' && paineisParados(),'selecionar outra linha troca o detalhe sem animação');
  clicar('#rbody [data-it="concluir"]');
  for(let i=0;i<30 && ($$('.item-fila').length!==5 || $('.item-fila.saindo'));i++) await esperar(100);   // a linha sai animada
  ok($$('.item-fila').length===5 && UI.itemAgora==='tar:C1:t2','concluir seleciona a próxima');
  clicar('#toast [data-ti]');
  ok($$('.item-fila').length===6,'desfazer');
  clicar('#btn-painel');
  clicar('.texto-fila');
  ok($('.item-fila.ativa .origem-fila') && !painelVisivel(),'detalhe sem painel');
  ok($('.item-fila.ativa .marcar-fila[data-it="concluir"]') && !$('.item-fila.ativa .abre-fila [data-it="concluir"]'),'sem painel, a tarefa se conclui na bolinha, sem outro botão');
  clicar('#btn-painel');
  clicar('.origem-fila');
  ok(chatAberto()==='C1' && UI.irMsg.ts===origem.ts,'ir à origem');
  CH.C1={mensagens:[{ts:origem.ts,userName:origem.de,text:origem.texto,respostas:2}]};
  pintarMensagens('main');
  ok($('.ref-fila') && !UI.irMsg,'caminho da mensagem de volta para a fila');
  ok(getComputedStyle($('#resp-main')).cursor==='text' && getComputedStyle($('.msg [data-thread]')).cursor==='pointer',
    'o campo de mensagem e o link das respostas têm cursores diferentes');
  const marca='#rbody button[data-tar="tar:C1:t1"]';
  clicar(marca);
  ok(feito('tar:C1:t1') && $(marca).getAttribute('aria-pressed')==='true','concluir pelo painel de uma conversa');
  clicar('#toast [data-ti]');
  ok(!feito('tar:C1:t1') && $(marca).getAttribute('aria-pressed')==='false','desfazer uma conclusão no painel');
  filtrar('#askin','Qual o prazo da proposta?');
  $('#askin').setSelectionRange(7,12);
  D.seguidas.C1.analise.resumo+=' atualizado';
  renderRight();
  const pergunta=$('#askin');
  ok(pergunta===document.activeElement && pergunta.value.slice(pergunta.selectionStart,pergunta.selectionEnd)==='prazo',
    'a atualização do painel conserva a seleção na pergunta');
  $('#resp-main').value='Teste';
  $('#resp-main').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  ok(!mensagens.some(m=>m.action==='enviar_chat'),'Enter não envia mensagem');
  clicar('.nova-tarefa');
  ok(editorTarefa.open,'criar uma tarefa durante uma conversa');
  clicar('#cancelar-tarefa');
  ok($('#resp-main').value==='Teste' && chatAberto()==='C1','voltar do editor preserva a conversa e o rascunho');
  clicar('.ref-fila');
  ok(UI.itemAgora==='tar:C1:t1','atalho da mensagem');
  selecionar('lista:tarefas');
  filtrar('#busca-fila','relatorio');
  clicar('.texto-fila');
  clicar('#rbody .origem-fila');
  clicar('#btn-voltar');
  ok($('#busca-fila').value==='relatorio' && $('#rbody .origem-fila') && $$('.item-fila').length===1,'voltar restaura a busca e a tarefa aberta');
  clicar('#btn-painel');
  ok($('.ativa .origem-fila') && $('.texto-fila').getAttribute('aria-expanded')==='true','fechar o painel expande a tarefa em linha');
  clicar('.filtros [data-sel="lista:agora"]');
  clicar('.filtros [data-sel="lista:tarefas"]');
  ok($('.ativa .origem-fila') && UI.expandido===UI.itemAgora && $('#busca-fila').value==='relatorio' && paineisParados(),
    'uma tarefa que pertence aos dois filtros mantém o detalhe aberto sem painel');
  clicar('.texto-fila');
  ok(!$('.abre-fila .det-fila') && $('.texto-fila').getAttribute('aria-expanded')==='false','recolher em linha remove as ações ocultas');
  clicar('#btn-painel');
  // a parte do Slack na lateral: as seções, a ordem, os emojis e o que cada uma mostra vêm da barra de lá
  {
    const antes=[D.secoes,D.recentes,D.favoritos,UI.sel,UI.fechadas], de=n=>agora()-n*86400;
    const r=(id,tipo,label,x)=>({id,tipo,label,latest:String(de(1)),unread:false,mentions:0,...x});
    const s=(id,tipo,ids,x)=>({id,tipo,nome:id,ids:ids||[],emoji:null,mostra:'tudo',ordem:'nome',recolhida:false,...x});
    UI.fechadas={}; UI.sel=null; D.favoritos=[];
    D.recentes=[r('C10','canal','#zebra'),r('C11','privado','#Abelha'),r('C12','canal','#abelha 10',{parada:true}),r('C13','canal','#abelha 9',{unread:true}),r('C14','canal','#solto'),
      r('C15','canal','#parceiro',{externa:true}),r('C16','canal','#mudo',{muda:true,unread:true}),r('D10','dm','@Bia Nunes'),r('D11','dm','@Você',{eu:true}),r('D12','dm','@Robô',{app:true,unread:true}),
      r('D13','dm','@Sem conversa',{latest:'0000000000.000000'}),r('D14','dm','@Rui Campos'),r('G10','grupo','Ana, Rui',{fechada:true})];
    D.secoes=[s('Obras','standard',['C10','C11','C12','C13','C404'],{emoji:'blue_book'}),s('Equipe <b>','standard',['D10','G10'],{imagem:'http://127.0.0.1/x.png',emoji:'norte'}),s('Apps','recent_apps',[]),
      s('dms','direct_messages',[],{nome:''}),s('can','channels',[],{nome:'',mostra:'nao_lidas'}),s('Parceiros','slack_connect')];
    const mostra=()=>{ $('#list')._html=null; renderSide(); return $$('#list [data-slack]').map(b=>b.querySelector('span:not(.emo)').textContent+': '+[...b.nextElementSibling.querySelectorAll('[data-abrir]')].map(x=>x.dataset.abrir).join(' ')).join(' | '); };
    const m1=mostra();
    ok(m1==='Obras: C11 C13 C12 C10 | Equipe <b>: D10 | Diretas: D11 D14 | Canais:  | Parceiros: C15','as seções na ordem do Slack, por nome, sem apps nem fechadas: '+m1);
    ok($('[data-sec="slack:Obras"] .emo').textContent==='📘' && $('[data-sec="slack:Equipe <b>"] img.emo') && !$('[data-sec="favoritas"]'),'o emoji da seção; Favoritas do Fio só para quem usa');
    ok($('[data-abrir="C13"]').matches('.unread'),'a não lida em destaque');
    clicar('[data-todas="slack:can"]'); ok(mostra().includes('Canais: C16 C14') && !$('[data-abrir="C16"]').matches('.unread'),'a seção sem novidade deixa ver as outras; a silenciada não se destaca');
    delete UI.todas['slack:can'];
    D.secoes[0].mostra='ativas'; ok(mostra().startsWith('Obras: C11 C13 C10 |'),'só as ativas esconde a parada');
    D.secoes[0].mostra='nao_lidas'; ok(mostra().startsWith('Obras: C13 |'),'só as não lidas');
    UI.sel='c:C10'; ok(mostra().startsWith('Obras: C13 C10 |'),'a conversa aberta continua à vista'); UI.sel=null;
    D.secoes[0].mostra='mencoes'; ok(mostra().startsWith('Obras:  |'),'só as menções');
    D.secoes[0].mostra='tudo'; D.secoes[0].ordem='recente'; D.recentes[0].latest=String(agora()); ok(mostra().startsWith('Obras: C10 C11'),'da mais recente para a mais antiga'); D.secoes[0].ordem='nome';
    clicar('[data-sec="slack:Obras"]');
    ok(mostra().startsWith('Obras: C13 |') && $('[data-sec="slack:Obras"]').getAttribute('aria-expanded')==='false' && $('[data-sec="slack:Obras"] .n').textContent==='4','recolhida, ainda mostra a que tem novidade');
    D.secoes[0].recolhida=true; mostra(); D.secoes[0].recolhida=false;
    clicar('[data-sec="slack:Obras"]'); ok(mostra().startsWith('Obras: C11 C13 C12 C10 |'),'abre de novo');
    D.secoes[0].recolhida=true; ok(mostra().startsWith('Obras: C13 |'),'quando recolhe no Slack, o Fio acompanha');
    D.favoritos=['C14']; mostra(); ok($('[data-sec="favoritas"]').textContent.includes('Favoritas do Fio'),'a estrela do Fio tem a seção dela');
    D.secoes=[]; const m2=mostra(); ok(m2.includes('Canais: ') && m2.includes('Diretas: D11 D10 D14'),'sem seções no Slack, canais e diretas: '+m2);
    [D.secoes,D.recentes,D.favoritos,UI.sel,UI.fechadas]=antes; localStorage.removeItem('fio.fechadas'); render(D);
  }
  clicar('[data-sel="pessoas"]');
  clicar('[data-sel="p:U1"]');
  ok($('#rbody').textContent.includes('Terminou?') && $('#rbody').textContent.includes('Aprovar a revisão'),'pendências nos dois sentidos');
  const pedi=detalheFila(itemFila('outros',{kind:'ag',chave:'C1',key:'ag:teste',quem:'Ana Prado',texto:'Aprovar',desde:agora(),
    origem:{ts:origem.ts,de:'Lucas',texto:'Ana, pode aprovar?'},alvo:{channel:'C1',thread:null,msg:origem.ts}}));
  ok(pedi.includes('data-it="conferir"') && pedi.includes('<b>Você</b>'),'pedido seu no caderno aparece como Você e aceita lembrete');
  ok(/class="av sm">L<|data-falha-ini="L"/.test(pedi) && !/class="av sm">V<|data-falha-ini="V"/.test(pedi),'o avatar da sua mensagem usa as suas iniciais, não o V de Você');
  const pendAntes=D.pendencias;
  D.pendencias={...pendAntes,outros:[{key:'ao:C9:1',tipo:'canal',channel:'C9',ts:origem.ts,texto:'Alguém revisa?',quem:null,label:'#nimbus'}]};
  const solta=itemFila('outros',outrosTodos().find(i=>i.key==='ao:C9:1'));
  ok(!solta.quem && tituloItem({tipo:'outro',item:solta})==='Esperando resposta em #nimbus','pergunta no canal sem pessoa marcada');
  D.pendencias=pendAntes;
  const diaAntes=D.dia, lemb={channel:'C9',ts:'1783509000.5',ate:agora()+3600,texto:'Alguém revisa?',onde:'#nimbus'};
  D.dia={data:diaLocal(),resolvidas:[{key:'ok:teste',titulo:'Esperando Ana',t:agora(),lembrete:lemb}]};
  desfazer('ok:teste');
  ok(mensagens.some(m=>m.action==='cobrar' && m.ts===lemb.ts) && cobrancas()['C9:'+lemb.ts] && !D.dia.resolvidas.length,
    'desfazer no fechamento devolve o lembrete');
  delete D.cobrar['C9:'+lemb.ts];
  const bloco=document.createElement('div');
  bloco.className='rs';
  bloco.innerHTML='<p class="ask">Pode revisar?</p><button data-pend="pend:teste">Já resolvi</button>';
  document.body.append(bloco);
  bloco.querySelector('button').click();
  bloco.remove();
  ok(D.dia.resolvidas.some(r=>r.key==='pend:teste' && r.titulo==='Pode revisar?') && feito('pend:teste') &&
    $('#toast [data-ti="0"]')?.textContent==='Desfazer','Já resolvi no painel entra no fechamento e pode ser desfeito');
  desfazer('pend:teste');
  // "Já resolvi" num pedido de conversa acompanhada vale até outra menção, mesmo com a pergunta reescrita pelo Claude
  const [feitosAntes,seguidasAntes]=[D.feitos,D.seguidas];
  const lumen={name:'#lumen',channel:'C7',analise:{pendente_resposta:true,pergunta:'Pode revisar o texto?'},
    mensagens:[{ts:'1783509100.000100',user:'U1',userName:'Ana Prado',text:'<@U0> pode revisar?',mencionaMe:true}]};
  D.seguidas={...seguidasAntes,C7:lumen};
  const pedLumen=()=>({...lumen,k:'C7'}), naFilaLumen=()=>precisaTodos().some(i=>i.key==='pend:C7');
  ok(pendente(pedLumen()) && naFilaLumen(),'pedido de conversa acompanhada entra na fila');
  bloco.innerHTML=`<p class="ask">Pode revisar o texto?</p><button data-pend="${okPend(pedLumen())}">Já resolvi</button>`;
  document.body.append(bloco);
  bloco.querySelector('button').click();
  bloco.remove();
  ok(!pendente(pedLumen()) && !naFilaLumen() && D.dia.resolvidas.some(r=>r.key===okPend(pedLumen()) && r.titulo==='Ana Prado · #lumen'),
    'Já resolvi tira o pedido da fila com o título de quem pediu');
  lumen.analise.pergunta='Revisar o texto da página de preços';
  lumen.mensagens.push({ts:'1783509200.000100',user:'U2',userName:'Bia Nunes',text:'Vou olhar também'});
  ok(!pendente(pedLumen()) && !naFilaLumen(),'pergunta reescrita e mensagem sem menção não reabrem o pedido');
  lumen.mensagens.push({ts:'1783509210.000100',user:'U0',userName:'Você',text:'olhando',eu:true});
  ok(!pendente(pedLumen()),'a sua resposta depois do Já resolvi não reabre o pedido');
  lumen.mensagens.push({ts:'1783509220.000100',user:'U3',userName:'Rui Campos',text:'valeu'});
  ok(!pendente(pedLumen()) && !naFilaLumen(),'resolvi, respondi e outra pessoa escreveu sem menção: o pedido continua fechado');
  lumen.mensagens.push({ts:'1783509300.000100',user:'U1',userName:'Ana Prado',text:'<@U0> e agora?',mencionaMe:true});
  ok(pendente(pedLumen()) && naFilaLumen(),'menção nova reabre o pedido');
  // o pedido que o Claude ainda não leu já está em Responder, com a mesma chave de depois da leitura
  {
    D.feitos={}; lumen.analise.pendente_resposta=false;
    ok(!naFilaLumen(),'sem pedido, fora da fila');
    lumen.mensagens.push({ts:'1783509400.000100',user:'U1',userName:'Ana Prado',text:'<@U0> <b>fecha</b> a pauta?',mencionaMe:true,thread_ts:'1783509000.000100'},
      {ts:'1783509410.000100',user:'U0',userName:'Você',text:'outro assunto',eu:true});
    lumen.esperando={desde:'1783509400.000100',ultima_ts:'1783509400.000100',n:1,de:'Ana Prado',texto:'<@U0> <b>fecha</b> a pauta?',thread_ts:'1783509000.000100',pessoas:['Ana Prado']};
    const i=precisaTodos().find(i=>i.key==='pend:C7');
    ok(i && i.texto.includes('a pauta?') && i.de==='Ana Prado' && i.alvo.thread==='1783509000.000100' && i.alvo.msg==='1783509400.000100','pedido novo aparece antes da leitura e abre na mensagem');
    ok(estadoSeguida(pedLumen(),filaAgora()).estado.includes('a pauta?'),'e na lista de acompanhadas');
    const semLer=okPend(pedLumen()); D.feitos={[semLer]:agora()};
    ok(!naFilaLumen(),'Já resolvi vale antes da leitura');
    lumen.esperando=null; lumen.analise.pendente_resposta=true;
    ok(okPend(pedLumen())===semLer && !naFilaLumen(),'e continua valendo depois dela');
    // pergunta sua sem resposta: some da varredura quando o Claude lê e anota a espera
    const antes=D.pendencias, sua='1783509500.000100', esp=()=>outrosTodos().filter(i=>i.alvo.channel==='C7').map(i=>i.kind).join();
    D.pendencias={...antes,outros:[{key:'ao:C7:'+sua,tipo:'canal',channel:'C7',thread_ts:null,ts:sua,texto:'Rui, consegue ver?',quem:'Rui Campos',label:'#lumen',seguida:'C7'}]};
    lumen.pendentes=[sua]; ok(esp()==='ao','pergunta sua em conversa acompanhada entra em Aguardando');
    lumen.pendentes=[]; lumen.analise.aguardando_de=[{id:3,quem:'Rui Campos',o_que:'ver o build',origem:{ts:sua}}];
    ok(esp()==='ag','lida pelo Claude, fica só a espera que ele anotou');
    D.feitos={['ok:ao:C7:'+sua+':'+sua]:agora()}; ok(esp()==='','resolvida antes da leitura não volta');
    D.pendencias=antes; delete lumen.analise.aguardando_de; lumen.mensagens.splice(-2);
  }
  D.feitos={['pend:C7:'+hash(lumen.analise.pergunta)]:agora()};
  ok(!pendente(pedLumen()),'a marcação antiga pela pergunta ainda vale');
  {
  // ---------- o pedido de resposta e a tarefa da mesma mensagem são uma pendência só ----------
  const raizN='1783500000.000100', pedidoTs='1783500100.000200';
  const nimbus={name:'#nimbus',channel:'C5',thread_ts:raizN,titulo:'Site da Nimbus',mensagens:[{ts:raizN,userName:'Lara Souza',text:'Site da Nimbus'}],
    analise:{titulo:'Site da Nimbus',resumo:'Falta o projeto de testes',pendente_resposta:true,pergunta:'Pode abrir o projeto de testes da Nimbus?',
      tarefas:[{id:1,tipo:'pediram',texto:'Abrir o projeto de testes da Nimbus',prazo:null,bloqueante:true,origem:{ts:pedidoTs,texto:'abre o projeto?',de:'Lara Souza'}},
        {id:2,tipo:'pediram',texto:'Conferir as páginas migradas',prazo:null,origem:{ts:'1783500200.000300',texto:'e confere as páginas',de:'Lara Souza'}}],
      aguardando_de:[],outros:[{id:3,quem:'Caio Reis',texto:'Ligar o domínio novo'}],feitas:[{id:4,texto:'Exportar o site',dono:'eu'}]}};
  Object.assign(D,{feitos:{},adiados:{},andamento:{},seguidas:{['C5:'+raizN]:nimbus},pendencias:{},pessoais:{}});
  const K1='tar:C5:'+raizN+':t1', KP='pend:C5:'+raizN, nimb=()=>filaAgora().filter(i=>i.alvo.channel==='C5');
  Object.assign(UI,{buscaFila:'',itemAgora:null,expandido:null});
  selecionar('lista:agora');
  ok(nimb().length===2 && nimb()[0].key===K1 && nimb()[0].pedido?.key===KP && totaisFila(filaAgora()).minhas.length===2,
    'a pergunta e a tarefa do mesmo pedido contam uma vez');
  ok($$('.quadro').length===1 && $$('.item-fila').length===2 && $('.cab-quadro').textContent.includes('Site da Nimbus') &&
    $('.cab-quadro small').textContent==='#nimbus · thread · 2 em aberto · 1 feita','o quadro junta as tarefas da thread sob o título dela');
  ok($('.item-fila .etapas').textContent.replace(/\s+/g,' ').includes('Falta responder') && $$('.item-fila')[1].textContent.includes('Lara pediu') &&
    $('.outras-quadro').textContent.includes('Caio') && !$('.outras-quadro .marcar-fila'),'as etapas e o que ficou com outra pessoa aparecem no quadro');
  ok($$('.filtros button').map(b=>b.querySelector('span').textContent).slice(0,3).join()==='2,1,2','a tarefa com resposta em aberto aparece em Responder e em Tarefas');
  ok($('#rbody [data-it="respondido"]') && $('#rbody .btn.primary').textContent.includes('Responder na thread') && !$('.pedido-vinculado'),
    'o detalhe oferece responder, sem repetir o pedido');
  clicar('.item-fila [data-it="fazendo"]');
  ok(D.andamento[K1] && mensagens.at(-1).action==='etapa' && mensagens.at(-1).fazendo===true && $('.item-fila [data-it="fazendo"]').getAttribute('aria-pressed')==='true',
    'marcar que começou');
  clicar('.item-fila [data-it="fazendo"]');
  ok(!D.andamento[K1] && mensagens.at(-1).fazendo===false,'voltar para a fazer');
  clicar('#rbody [data-it="adiar"]'); clicar('#menu button');
  ok(D.adiados[K1] && D.adiados[KP] && nimb().length===1 && adiadosTodos().length===1,'adiar leva junto o pedido de resposta');
  desadiar(K1);
  ok(!D.adiados[K1] && !D.adiados[KP] && nimb().length===2,'trazer de volta traz os dois');
  UI.itemAgora=K1; renderMain(); renderRight();
  clicar('#rbody [data-it="concluir"]');
  await esperar(730);
  ok(feito(K1) && feito(okPend({...nimbus,k:'C5:'+raizN})) && nimb().length===1 && D.dia.resolvidas.filter(r=>r.titulo.includes('projeto de testes')).length===1,
    'concluir encerra a tarefa e o pedido, e conta uma vez no fechamento');
  clicar('#toast [data-ti]');
  ok(nimb().length===2 && nimb()[0].pedido,'um Desfazer devolve os dois');
  UI.itemAgora=K1; renderMain(); renderRight();
  clicar('#rbody [data-it="respondido"]');
  ok(nimb().length===2 && !nimb()[0].pedido && !feito(K1) && !nimb().some(i=>i.tipo==='precisa'),'Já respondi tira só o aviso de resposta');
  // ---------- os itens de um trabalho ----------
  D.feitos={}; D.andamento={};
  const t1=nimbus.analise.tarefas[0], itens=()=>t1.itens.map(x=>x.texto+(x.feito?'✓':x.fazendo?'…':'')).join(', ');
  t1.itens=[{id:11,texto:'Criar o projeto',feito:1783500000,fazendo:null},{id:12,texto:'Migrar os guias',feito:null,fazendo:null},{id:13,texto:'Conferir o blog',feito:null,fazendo:null,novo:true}];
  UI.itemAgora=K1; UI.quadros=false; render(D);
  const doItem=()=>mensagens.filter(m=>m.action==='item'), ultima=()=>doItem().at(-1), nItem=n=>$$('#rbody .sub-item')[n];
  ok(nimb()[0].key===K1 && nimb()[0].grupo==='Item novo' && $('.grupo-fila .rotulo-fio').textContent.startsWith('Item novo') && $('.item-fila .tag-novo').textContent==='1 item novo',
    'um item novo leva o trabalho para o alto da lista');
  ok($('.item-fila small').textContent.startsWith('1 de 3 itens') && $('#rbody .prog-itens').textContent.trim()==='1 de 3' && nItem(0).matches('.feito') &&
    $$('#rbody .sub-item').length===3 && !$('#rbody .acoes-trabalho [data-it="concluir"]') && $('#rbody .titulo-trabalho .marcar-fila'),'o detalhe mostra os itens e o andamento; quem conclui é a bolinha');
  clicar('.item-fila .texto-fila');
  ok(ultima().op==='visto' && !t1.itens[2].novo && nItem(2).querySelector('.tag-novo') && nimb()[0].grupo==='Item novo','abrir conta como ver, e o selo fica enquanto ele está aberto');
  nItem(1).querySelector('[data-op="fazendo"]').click();
  ok(itens()==='Criar o projeto✓, Migrar os guias…, Conferir o blog' && ultima().fazendo===true && D.andamento[K1] && nItem(1).matches('.fazendo'),'marcar um item como fazendo começa o trabalho');
  nItem(1).querySelector('.marca-item').click();
  ok(itens()==='Criar o projeto✓, Migrar os guias✓, Conferir o blog' && ultima().feito===true && nItem(1).matches('.feito:not(.fazendo)') && $$('#rbody .sub-item').length===3,'marcar como feito risca e deixa no lugar');
  desfazerUltima();
  ok(itens()==='Criar o projeto✓, Migrar os guias…, Conferir o blog' && ultima().feito===false && ultima().fazendo===true,'Ctrl+Z volta para como estava');
  desfazerUltima();
  ok(!t1.itens[1].fazendo && !D.andamento[K1],'e o trabalho que começou junto também volta');
  // a ordem: pelas setas e arrastando os pontinhos
  const pega=n=>nItem(n).querySelector('.pega');
  pega(2).focus(); tecla(pega(2),'ArrowUp');
  ok(itens()==='Criar o projeto✓, Conferir o blog, Migrar os guias' && ultima().ids.join()==='11,13,12' && document.activeElement===pega(1),'as setas mudam a ordem e o foco acompanha');
  const puxar=(n,dy,fim='pointerup')=>{
    const p=pega(n), y=p.getBoundingClientRect().top+10, manda=(tipo,y)=>p.dispatchEvent(new PointerEvent(tipo,{pointerId:78,isPrimary:true,button:0,clientX:9,clientY:y,bubbles:true,cancelable:true}));
    p.setPointerCapture=()=>{}; manda('pointerdown',y); manda('pointermove',y+dy);
    const antes=nItem(n); render({...D}); const parada=nItem(n)===antes && antes.matches('.movendo');   // o que chega no meio espera
    manda(fim,y+dy); return parada;
  };
  const altura=nItem(0).offsetHeight;
  ok(puxar(2,-altura*2) && itens()==='Migrar os guias, Criar o projeto✓, Conferir o blog','arrastar leva o item para o lugar, sem a tela mudar no meio');
  ok(puxar(0,altura*2,'pointercancel') && itens()==='Migrar os guias, Criar o projeto✓, Conferir o blog' && !$('.movendo'),'arrasto cancelado não muda nada');
  ok(puxar(0,altura*2,'lostpointercapture') && itens()==='Migrar os guias, Criar o projeto✓, Conferir o blog' && !$('.movendo'),'perder o ponteiro no meio também solta, e a tela volta a mudar');
  desfazerUltima(); desfazerUltima();
  ok(itens()==='Criar o projeto✓, Migrar os guias, Conferir o blog','a ordem também se desfaz');
  // adicionar vários seguidos, reescrever e tirar
  const campo=()=>$('.campo-item'), escreve=(t,k)=>{ campo().value=t; campo().dispatchEvent(new Event('input',{bubbles:true})); if(k) tecla(campo(),k); };
  clicar('#rbody [data-op="abrir"]');
  ok(document.activeElement===campo(),'adicionar abre o campo já com o foco');
  escreve('  Avisar  a Lara ','Enter');
  ok(ultima().op==='novo' && ultima().texto==='Avisar a Lara' && t1.itens.at(-1).provisorio && campo().value==='' && document.activeElement===campo(),'Enter guarda e já espera o próximo');
  t1.itens.at(-1).id=14; delete t1.itens.at(-1).provisorio;
  escreve('Pela met'); campo().setSelectionRange(2,4); render({...D});
  ok(campo().value==='Pela met' && document.activeElement===campo() && campo().selectionStart===2,'uma atualização não apaga o que está sendo escrito');
  escreve('Pela metade','Escape');
  ok(!campo() && t1.itens.length===4 && document.activeElement.dataset.foco==='mais-item','Esc desiste');
  nItem(3).querySelector('[data-op="menu"]').click(); $$('#menu button').find(b=>b.textContent.includes('Editar')).click();
  escreve('Avisar a Lara e o Caio','Enter');
  ok(ultima().op==='texto' && ultima().item===14 && itens().endsWith('Avisar a Lara e o Caio') && !campo(),'editar no lugar');
  nItem(3).querySelector('[data-op="menu"]').click(); $$('#menu button').find(b=>b.textContent.includes('Tirar')).click();
  ok(ultima().op==='tirar' && t1.itens.length===3,'tirar da lista'); clicar('#toast [data-ti]');
  ok(ultima().op==='voltar' && itens().endsWith('Avisar a Lara e o Caio'),'e o Desfazer devolve no lugar'); desfazerUltima();
  // tudo marcado: continua na fila até você marcar a bolinha
  for(const n of [1,2,3]) if(!t1.itens[n].feito) nItem(n).querySelector('.marca-item').click();
  ok(t1.itens.every(x=>x.feito) && nimb().some(i=>i.key===K1) && !feito(K1) && $('#rbody .marcar-fila.pronto') && $('#rbody .prog-itens').textContent.includes('marque a bolinha'),'tudo feito não conclui sozinho: a bolinha avisa');
  ok(correspondeItem(nimb().find(i=>i.key===K1),'conferir blog') && pendenciasParaClaude().find(p=>p.k===K1).itens==='feito: Criar o projeto; Migrar os guias; Conferir o blog; '+t1.itens[3].texto,'a busca e o Claude enxergam os itens');
  clicar('#rbody .titulo-trabalho .marcar-fila'); await esperar(730);
  ok(feito(K1) && !nimb().some(i=>i.key===K1),'a bolinha conclui'); clicar('#toast [data-ti]');
  delete t1.itens; D.feitos={}; D.andamento={}; UI.itensNovos=null; UI.quadros=true; render(D);
  // ---------- "Parece que você assumiu" ----------
  D.pendencias={...D.pendencias,assumidas:[
    {key:'as:C7:1.0:2.0',modo:'passou',channel:'C7',root:'1.0',ts:'1783500000.0',texto:'@Rui consegue mover <b>as pastas</b>?',quem:'Rui Campos',quem_id:'U2',nota:'resolve?',disse:'sim',label:'#aurora'},
    {key:'as:D3::5.0',modo:'assumiu',channel:'D3',root:null,ts:'1783500100.0',texto:'revisa o guia?',quem:'Bia Nunes',quem_id:'U3',nota:'',disse:'vou fazer',label:'@Bia Nunes'}]}; render(D);
  const pilha=()=>$$('#main .oferta'), contaAntes=$('.resumo-fila').textContent;
  ok(pilha().length===2 && pilha()[0].textContent.includes('Rui te passou esta conversa') && pilha()[0].textContent.includes('<b>as pastas</b>') && pilha()[1].textContent.includes('Você respondeu “vou fazer”') &&
    !filaAgora().some(i=>i.key.startsWith('as:')),'o que parece ter ficado com você aparece no alto, sem contar como pendência');
  pilha()[1].querySelector('[data-oferta]:not([data-sim])').click();
  ok(pilha().length===1 && mensagens.at(-1).action==='assumida' && mensagens.at(-1).seguir===false && $('.resumo-fila').textContent===contaAntes,'Não tira da lista');
  clicar('#toast [data-ti]');
  ok(pilha().length===2 && mensagens.at(-1).desfazer===true,'e dá para desfazer');
  pilha()[0].querySelector('[data-sim]').click();
  ok(pilha().length===1 && mensagens.at(-1).seguir===true && mensagens.at(-1).key==='as:C7:1.0:2.0','Acompanhar pede ao Claude para ler');
  clicar('[data-sel="lista:prometeu"]'); ok(!pilha().length,'só em Tudo'); clicar('.filtros [data-sel="lista:agora"]');
  // pediram mais uma coisa depois do seu "pronto", ou você levou o pedido a um colega: com o que ele respondeu e o prazo
  { const amanha=diaLocal(new Date(Date.now()+86400e3)), base={channel:'C7',ts:'1783500000.0',texto:'Please add these files',quem:'Ana Prado',quem_id:'U1',label:'#aurora'};
    D.feitos={}; D.pendencias.assumidas=[{...base,key:'as:C7:8.0:1',modo:'voltou',root:'8.0',disse:'done!',nota:'',resposta:{quem:'Rui Campos',texto:'we deliver <b>tomorrow</b>',prazo:amanha}},
      {...base,key:'as:C7:9.0:1',modo:'levou',root:'9.0',disse:'',nota:'fica pra quinta',com:'Rui Campos',resposta:null}]; render(D);
    ok(pilha()[0].textContent.includes('Ana pediu depois que você terminou') && $('.resposta-oferta',pilha()[0]).textContent.includes('Rui respondeu: “we deliver <b>tomorrow</b>”') && $('.resposta-oferta>b',pilha()[0]).textContent==='amanhã' &&
      pilha()[1].textContent.includes('Você levou este pedido a Rui') && !$('.resposta-oferta',pilha()[1]),'pedido novo depois do seu pronto: quem pediu, a resposta do colega e o prazo'); }
  { // o cartão conta do que se trata ali mesmo: o resumo do Claude e cada fala, que abre a própria mensagem
    const x={key:'as:C7:8.0:1',modo:'voltou',channel:'C7',root:'8.0',ts:'1783500000.0',msg:'1783500000.0',texto:'Please use <b>these</b> photos\nand update the menu',quem:'Ana Prado',quem_id:'U1',label:'#aurora',
      disse:'done!',disse_ts:'1783490000.0',nota:'fica pra quinta',nota_ts:'1783503000.0',com:'Rui Campos',direta:'D2',resposta:{quem:'Rui Campos',ts:'1783502000.0',texto:'we deliver tomorrow',prazo:diaLocal(new Date(Date.now()+86400e3))}};
    D.pendencias.assumidas=[x]; D.contextos={}; render(D);
    const cartao=()=>$('#main .oferta'), falas=()=>$$('.origem-fila',cartao()), enviadas=()=>mensagens.filter(m=>m.action==='contexto_oferta').length, antes=enviadas(), sel=UI.sel;
    clicar('#main .texto-oferta');
    ok(UI.sel===sel && $('.texto-oferta',cartao()).getAttribute('aria-expanded')==='true' && $('.lendo-oferta',cartao()) && enviadas()===antes+1 && mensagens.at(-1).key===x.key,'clicar abre o cartão no lugar e pede o resumo ao Claude');
    ok(falas().map(f=>f.dataset.msg).join()==='1783490000.0,1783500000.0,1783502000.0,1783503000.0' && falas()[1].dataset.abrir==='C7' && falas()[1].dataset.thread==='8.0' && falas()[3].dataset.abrir==='D2' && !falas()[3].dataset.thread,
      'as falas vêm na ordem em que aconteceram, e cada uma abre a própria mensagem');
    ok(falas()[1].textContent.includes('Please use <b>these</b> photos\nand update the menu') && falas()[0].textContent.includes('terminou') && falas()[3].textContent.includes('para Rui'),'com o texto inteiro e quem falou com quem');
    ok($('.texto-oferta small>b',cartao()).textContent==='amanhã' && !$('.resposta-oferta',cartao()),'o prazo que o colega deu continua no alto do cartão');
    D.ocupado={}; D.contextos={[x.key]:{titulo:'Juntar os <i>arquivos</i> da Aurora',resumo:'Você já tinha terminado. A Ana pediu mais arquivos.',t:agora()}}; render(D);
    ok($('.texto-oferta>span',cartao()).textContent==='Juntar os <i>arquivos</i> da Aurora' && $('.resumo-oferta',cartao()).textContent.includes('A Ana pediu') && !$('.lendo-oferta',cartao()),'o resumo chega sozinho, e o título diz o que falta');
    clicar('#main .texto-oferta'); ok(!$('.abre-oferta') && $('.resposta-oferta',cartao()),'clicar de novo fecha');
    clicar('#main .texto-oferta'); ok($('.resumo-oferta') && enviadas()===antes+1,'aberto outra vez, não gasta outra leitura'); clicar('#main .texto-oferta');
    D.contextos={[x.key]:{erro:'Sem resposta',erro_t:1}}; D.config={...D.config,claude_auto:false}; render(D); clicar('#main .texto-oferta');
    ok(enviadas()===antes+1 && $('.abre-oferta .warn').textContent==='Sem resposta','com a leitura automática desligada, abrir não chama o Claude');
    clicar('[data-x="contexto-oferta"]'); ok(enviadas()===antes+2 && $('.lendo-oferta'),'o botão chama');
    D.config={...D.config,claude_auto:true}; D.ocupado={}; D.contextos={}; UI.ofertaAberta=null; }
  { // "Criar tarefa": só a tarefa, sem acompanhar a conversa; o Claude completa quando chegar
    const x={key:'as:C7:8.0:1',modo:'voltou',channel:'C7',root:'8.0',ts:'1783500000.0',msg:'1783500000.0',texto:'Please use <b>these</b> photos',quem:'Ana Prado',quem_id:'U1',label:'#aurora',disse:'done!',nota:'',
      resposta:{quem:'Rui Campos',texto:'we deliver tomorrow',prazo:diaLocal(new Date(Date.now()+86400e3))}}, K='local:'+x.key, antes=[D.pessoais,D.contextos,D.ocupado];
    D.pessoais={}; D.contextos={}; D.ocupado={}; D.pendencias.assumidas=[x]; render(D);
    const linha=()=>$(`.item-fila[data-item="${K}"]`), criar=()=>clicar('[data-x="oferta-tarefa"]');
    criar();
    ok(!$('.ofertas') && mensagens.at(-1).action==='assumida' && mensagens.at(-1).tarefa===true && !mensagens.at(-1).seguir && linha().textContent.includes('Please use <b>these</b> photos') && linha().textContent.includes('amanhã') && $('.spin',linha()),
      'Criar tarefa põe só a tarefa na lista, com o prazo, e mostra que o Claude está lendo');
    clicar('#toast [data-ti]'); ok(!linha() && $('.oferta') && mensagens.at(-1).desfazer===true && !D.pessoais[K],'desfazer tira a tarefa e devolve a oferta');
    D.ocupado={}; D.contextos={[x.key]:{titulo:'Juntar os arquivos',resumo:'A Ana mandou os arquivos.',itens:['Baixar as fotos','Atualizar o menu'],prazo:'2030-05-10'}}; render(D); criar();
    ok(D.pessoais[K].texto==='Juntar os arquivos' && D.pessoais[K].itens.length===2 && D.pessoais[K].prazo==='2030-05-10' && !$('.spin',linha()),'com o resumo já lido, a tarefa nasce pronta');
    escolherItem(K); const det=$('.det-fila.trabalho'); ok(det.textContent.includes('A Ana mandou os arquivos.') && det.textContent.includes('Baixar as fotos'),'e guarda o resumo da conversa'); UI.expandido=null;
    D.feitos={}; render(D); const n=mensagens.length; criar(); ok(mensagens.slice(n).every(m=>m.action!=='assumida'),'a mesma mensagem não vira duas tarefas');
    [D.pessoais,D.contextos,D.ocupado]=antes; }
  { // o Claude não sabe o que foi pedido: Incerto ao lado do título, na oferta e na tarefa, até você confirmar
    const x={key:'as:D7:1783500000.0',modo:'assumiu',channel:'D7',root:null,ts:'1783500000.0',texto:'📎 audio_message.m4a',quem:'Ana Prado',quem_id:'U1',label:'@Ana Prado',disse:'pode ser'}, K='local:'+x.key;
    const antes=[D.pessoais,D.contextos,D.ocupado,D.projeto_de,UI.quadros];
    D.pessoais={}; D.ocupado={}; D.projeto_de={'C7:8.0':{nome:'Aurora',em:1}}; UI.quadros='projeto'; D.contextos={[x.key]:{titulo:'Ver o que a Ana pediu no áudio',resumo:'A Ana mandou um áudio.',itens:[],prazo:null,incerto:'O pedido veio num <b>áudio</b>.'}};
    D.pendencias.assumidas=[x]; render(D);
    ok($('.oferta .tag-novo.incerto').textContent==='Incerto' && $('.oferta .incerto').title==='O pedido veio num <b>áudio</b>.','a oferta diz que não tem certeza e por quê');
    clicar('[data-x="oferta-tarefa"]'); const linha=()=>$(`.item-fila[data-item="${K}"]`);
    ok($('.texto-fila .incerto',linha())?.textContent==='Incerto','a tarefa nasce com o Incerto ao lado do título');
    escolherItem(K); const det=()=>$('.det-fila.trabalho');
    ok($('.aviso-incerto p',det()).textContent==='O pedido veio num <b>áudio</b>.','aberta, diz o que falta saber');
    $('.aviso-incerto [data-it="certa"]',det()).click();
    ok(mensagens.at(-1).action==='tarefa_certa' && mensagens.at(-1).key===K && !$('.incerto',linha()) && !$('.aviso-incerto'),'Está certo tira o aviso');
    desfazerUltima(); ok(mensagens.at(-1).motivo?.includes('áudio') && $('.incerto',linha()),'e dá para desfazer');
    // ---------- os três pontinhos: editar o título, o prazo e o projeto ----------
    $('.mais-tarefa',linha()).click();
    const menu=()=>$$('#menu .it').map(b=>b.textContent.trim());
    ok($('#menu').classList.contains('on') && menu()[0]==='Editar' && menu()[1]==='Mudar de projeto' && UI.itemAgora===K,'os três pontinhos abrem o menu, com Editar primeiro: '+menu());
    ok(JSON.stringify(itensPendencia(K).map(i=>i.t))===JSON.stringify(menuDireito(linha()).itens.map(i=>i.t)),'o mesmo menu do botão direito');
    $$('#menu .it')[0].click(); const P=$('#tarefa-projeto');
    ok(editorTarefa.open && $('#tarefa-texto').value==='Ver o que a Ana pediu no áudio' && P.value==='' && $$('option',P).some(o=>o.textContent==='Aurora') && $('#tarefa-projeto-novo').hidden,'o editor abre com o título e o projeto');
    P.value='=Aurora'; P.onchange(); $('#tarefa-texto').value='Trocar as fotos'; clicar('#salvar-tarefa');
    ok(mensagens.at(-1).action==='tarefa_salvar' && mensagens.at(-1).key===K && mensagens.at(-1).texto==='Trocar as fotos','salva o título');
    __resultado({acao:'tarefa_salvar',ok:true,key:K}); await esperar(0);
    const mudou=()=>mensagens.findLast(m=>m.action==='projeto_de');
    ok(!editorTarefa.open && mudou()?.projeto==='Aurora' && projetoDe(ITENS[K].item)==='Aurora','e o projeto vai junto');
    abrirEditorTarefa(ITENS[K].item); clicar('#salvar-tarefa'); const n=mensagens.length; __resultado({acao:'tarefa_salvar',ok:true,key:K}); await esperar(0);
    ok(mensagens.slice(n).every(m=>m.action!=='projeto_de'),'sem trocar o projeto, nada muda nele');
    menuProjetos(ITENS[K].item).at(-1).fn();
    ok(editorTarefa.open && P.value==='+' && !$('#tarefa-projeto-novo').hidden,'Outro projeto abre o campo do nome'); clicar('#salvar-tarefa');
    ok(editorTarefa.open && $('#erro-tarefa').textContent==='Escreva o nome do projeto.','sem o nome, avisa');
    $('#tarefa-projeto-novo').value='  Lumen  novo '; clicar('#salvar-tarefa'); __resultado({acao:'tarefa_salvar',ok:true,key:K}); await esperar(0);
    ok(mudou().projeto==='Lumen novo','o projeto novo é guardado');
    abrirEditorTarefa(); ok(P.value==='*' && $('#excluir-tarefa').hidden,'numa tarefa nova, o projeto é automático'); editorTarefa.close();
    [D.pessoais,D.contextos,D.ocupado,D.projeto_de,UI.quadros]=antes; UI.expandido=null; D.pendencias.assumidas=[]; D.feitos={}; render(D); }
  { // a tarefa que o Claude anotou também se edita, mas não se exclui
    const t=filaAgora().find(i=>i.kind!=='pessoal' && podeItens(i) && !i.c?.notas);
    if(t){ registrar('tarefa',t); abrirEditorTarefa(t); ok(editorTarefa.open && $('#tarefa-texto').value===tarefaViva(t.key).texto && $('#excluir-tarefa').hidden,'editar uma tarefa de uma conversa'); clicar('#salvar-tarefa');
      ok(mensagens.at(-1).key===t.key && mensagens.at(-1).action==='tarefa_salvar','vai para a mesma tarefa'); __resultado({acao:'tarefa_salvar',ok:true,key:t.key}); await esperar(0); } }
  { // parar de acompanhar e ficar com a tarefa
    const t=filaAgora().find(i=>i.kind!=='pessoal' && ehTrabalho(i) && D.seguidas?.[i.chave] && !D.seguidas[i.chave].notas);
    if(t){ UI.quadros=true; render(D); registrar('tarefa',t); const op=itensPendencia(t.key).find(x=>x.t==='Parar de acompanhar e manter a tarefa'); op?.fn();
      ok(op && mensagens.at(-1).action==='ficar_com_tarefas' && mensagens.at(-1).chave===t.chave,'o menu da tarefa para de acompanhar e fica com ela');
      clicar('#toast [data-ti]'); ok(mensagens.at(-1).action==='voltar_a_acompanhar','e dá para desfazer'); } }
  D.pendencias.assumidas=[]; D.feitos={}; render(D); ok(!$('.ofertas'),'sem nada, sem seção');
  { // ---------- pondo a lista em dia com o Slack: a tela diz o que está lendo e de quando é a lista ----------
    const antes=[D.volta,D.ultimo_ciclo,D.slack_ok,D.ocupado,D.seguidas];
    D.slack_ok=true; D.ultimo_ciclo=0; D.volta={passo:'mencoes',n:2,de:4,lista:agora()-7200}; render(D);
    const v=()=>$('.volta-slack');
    ok(v().textContent.includes('Lendo o que chegou no Slack') && v().textContent.includes('Suas menções · o que você vê é de ') && v().textContent.includes('2 de 4') && $('i',v()).style.width==='50%','ao abrir, diz que está lendo, o passo e de quando é a lista');
    D.volta={passo:'pendencias',n:4,de:4,lista:agora()-5}; render(D); ok(!v().textContent.includes('o que você vê'),'a lista de agora não ganha a hora');
    D.volta=null; D.ultimo_ciclo=agora(); render(D); ok(!v(),'em dia, o aviso some');
    const k=Object.keys(D.seguidas).find(k=>!D.seguidas[k].notas);
    if(k){ D.ocupado={[k]:'lendo'}; render(D); ok(document.body.textContent.includes('O Claude está lendo '),'e diz quando o Claude lê uma conversa'); }
    [D.volta,D.ultimo_ciclo,D.slack_ok,D.ocupado,D.seguidas]=antes; render(D); }
  { // ---------- o pedido que você tirou da fila fica em Concluídas com o texto e o projeto ----------
    const antes=[D.historico,D.feitos,D.projeto_de]; const t=agora()-60;
    D.feitos={'ok:aw:D3:5.0':t}; D.projeto_de={'C7:8.0':{nome:'Aurora',em:1}};
    D.historico={'re:aw:D3:5.0':{key:'re:aw:D3:5.0',tipo:'resposta',marcada:true,texto:'acho que sai rapidinho',channel:'D3',thread_ts:null,conv:'@Bia Nunes',quem:'Bia Nunes',origem:{ts:'5.0',de:'Bia Nunes',uid:'U3',texto:'acho que sai rapidinho'},
      sobre:{channel:'C7',thread_ts:'8.0',ts:'8.5',de:'Ana Prado',de_id:'U1',texto:'Please add these files',label:'#aurora'},feito_em:t,prova:null}}; render(D);
    const i=todasFechadas().find(i=>i.key==='re:aw:D3:5.0');
    ok(i && i.texto==='acho que sai rapidinho' && projetoDe(i)==='Aurora' && i.fechado.voltar.includes('ok:aw:D3:5.0'),'tirado da fila, guarda o texto, o projeto de que falavam e como reabrir');
    const det=document.createElement('div'); det.innerHTML=detalheFechado(i,true);
    ok(det.textContent.includes('Você tirou da fila') && det.textContent.includes('Please add these files'),'o cartão diz o que aconteceu e do que se falava');
    [D.historico,D.feitos,D.projeto_de]=antes; render(D); }
  { // ---------- a direta que fala de outra conversa: diz qual, e é do projeto dela ----------
    const antes=[D.pendencias,D.projeto_de,UI.quadros,D.recentes], voce=(x={})=>({key:'aw:D3',tipo:'dm',channel:'D3',thread_ts:null,root:null,desde:String(agora()-600),ultima_ts:String(agora()-600),de:'Bia Nunes',de_id:'U3',
      texto:'acho que sai rapidinho',n:1,contexto:[{ts:'1',text:'vamos ver o painel da Nimbus?'},{ts:'2',text:'acho que sai rapidinho'}],label:'@Bia Nunes',titulo:null,...x});
    const sobre={channel:'C7',thread_ts:'9.0',ts:'9.5',de:'Ana Prado',de_id:'U1',texto:'Please use <b>these</b> photos',label:'#aurora-docs'}, no=()=>filaAgora().find(i=>i.key==='aw:D3');
    D.projeto_de={'C7:9.0':{nome:'Aurora',em:1}}; D.pendencias={...D.pendencias,voce:[voce({sobre})]}; render(D);
    ok(no().meta.includes('sobre #aurora-docs') && projetoDe(no())==='Aurora' && detalheFila(no(),true).includes('Vocês falavam disto') && detalheFila(no(),true).includes('&lt;b&gt;these'),'a direta diz de que conversa se falava e mostra a mensagem');
    mudarProjeto(no(),'Nimbus');
    ok(projetoDe(no())==='Nimbus' && D.projeto_de['C7:9.0'].nome==='Aurora','mudar o projeto dela não muda o da conversa citada');
    D.projeto_de={}; UI._separou=null; let pediu=mensagens.length; UI.quadros='projeto'; selecionar('lista:agora'); renderMain();
    const pedido=()=>mensagens.slice(pediu).find(m=>m.action==='separar_projetos')?.itens||[];
    ok(pedido().some(x=>x.assunto==='C7:9.0' && x.onde==='#aurora-docs' && x.texto.includes('these')),'sem projeto ainda, a pergunta é sobre a conversa citada');
    D.pendencias={...D.pendencias,voce:[voce()]}; UI._separou=null; pediu=mensagens.length; render(D); renderMain();
    ok(pedido().some(x=>x.assunto.startsWith('D3:') && x.texto==='acho que sai rapidinho (vamos ver o painel da Nimbus?)'),'sem citação, vai junto o que foi dito logo antes');
    [D.pendencias,D.projeto_de,UI.quadros,D.recentes]=antes; UI._separou=null; $('#toast').classList.remove('on'); render(D);
  }
  { // ---------- concluídas: o mesmo cartão, que abre sem reabrir a tarefa ----------
    const antes={historico:D.historico,seguidas:D.seguidas,feitos:D.feitos,verConcluidas:UI.verConcluidas}, t0=agora();
    D.historico={x:{key:'as:C7:1.0:2.0',tipo:'passou',texto:'@Rui consegue mover <b>as pastas</b>?',autor:'Ana Prado',quem:'Rui Campos',channel:'C7',thread_ts:'1.0',conv:'#aurora',disse:'sim',
        origem:{ts:String(t0-9000),de:'Rui Campos',uid:'U2',texto:'resolve isso aí?'},feito_em:t0-60,prova:{ts:String(t0-60),texto:'@Ana Prado done!'}},
      y:{key:'re:aw:C1:9.0',tipo:'resposta',texto:'manda o link?',quem:'Bia Nunes',channel:'C1',thread_ts:null,conv:'#geral',origem:{ts:String(t0-9100),de:'Bia Nunes',uid:'U3',texto:'manda o link?'},feito_em:t0-50,prova:null},
      z:{key:'as:C7:3.0:4.0',tipo:'passou',texto:'reaberta',quem:'Rui',channel:'C7',thread_ts:'3.0',origem:{},feito_em:t0-40,reaberta:t0-30}};
    D.historico=Object.fromEntries(Object.values(D.historico).map(h=>[h.key,h]));
    D.seguidas={C5:{channel:'C5',name:'#nimbus',mensagens:[],analise:{titulo:'Nimbus',resumo:'O resumo.',tarefas:[{id:1,texto:'Trocar o logo',tipo:'pediram',origem:{ts:String(t0-9999),de:'Rui Campos',texto:'troca o logo?'},
        itens:[{id:2,texto:'Exportar',feito:t0-90},{id:3,texto:'Publicar',feito:null,novo:true}]}],
      feitas:[{id:4,texto:'Mandar as horas',dono:'eu',tipo:'pediram',origem:{ts:String(t0-9999),de:'Rui Campos',texto:'horas?'},prova:{ts:String(t0-20),de:'Rui Campos',texto:'recebi, valeu'},feita_em:t0-20},{id:5,texto:'De outra pessoa',dono:'Bia',prova:{},feita_em:t0}]}}};
    D.feitos={'tar:C5:t1':t0-10}; UI.verConcluidas=true; selecionar('lista:agora',{buscaFila:''}); render(D);
    const linhas=()=>$$('.item-fila.fechada'), textos=()=>linhas().map(l=>$('.texto-fila>span',l).textContent);
    ok(textos().join('|')==='Trocar o logo|Mandar as horas|manda o link?|@Rui consegue mover <b>as pastas</b>?','as concluídas de todo tipo, da mais nova para a mais antiga: '+textos().join('|'));
    ok(linhas()[0].textContent.includes('1 de 2') && !linhas()[0].textContent.includes('novo') && linhas()[3].textContent.includes('Rui te passou') && !$('.item-fila.fechada .etapas'),'o cartão diz quem pediu e o andamento');
    const nMsgs=mensagens.length, det=k=>{ escolherItem(k); return $('.det-fila.fechado')?.textContent||''; };
    let d=det('as:C7:1.0:2.0');
    ok(d.includes('Ana Prado') && d.includes('<b>as pastas</b>') && d.includes('Rui te passou: “resolve isso aí?”') && d.includes('Você respondeu “sim”') && d.includes('Feito: “@Ana Prado done!”'),'aberto, conta de onde veio e como terminou: '+d);
    d=det('tar:C5:t1');
    ok(d.includes('Exportar') && d.includes('Publicar') && d.includes('O resumo.') && $$('.det-fila.fechado .sub-item.feito').length===1 && !$('.det-fila.fechado [role=checkbox]') && mensagens.length===nMsgs,'os itens aparecem só para ler, sem reabrir nada');
    ok(det('tar:C5:t4').includes('Feito: Rui “recebi, valeu”') && !!$('.det-fila.fechado [data-reabrir]'),'a que o Claude concluiu mostra a mensagem');
    ok(!det('re:aw:C1:9.0').includes('Reabrir'),'pedido respondido não reabre');
    clicar('[data-sel="lista:precisa"]'); ok(textos().join()==='manda o link?','em Responder, só os respondidos'); clicar('.filtros [data-sel="lista:agora"]');
    linhas()[3].querySelector('.feita').click();
    ok(mensagens.at(-1).action==='dispensar' && mensagens.at(-1).desfazer && linhas().length===3,'reabrir tira das concluídas');
    { // ---------- por projeto: threads, canais e diretas do mesmo projeto num quadro só ----------
      const guardado={seguidas:D.seguidas,historico:D.historico,feitos:D.feitos,pessoais:D.pessoais,pendencias:D.pendencias}, t=(id,texto,ts)=>({id,texto,tipo:'pediram',origem:{ts,de:'Rui Campos',texto}});
      const conv=(channel,thread_ts,name,titulo,tarefas,mais={})=>({channel,thread_ts,name,titulo,mensagens:[],analise:{titulo,resumo:'',tarefas,feitas:[],outros:[],...mais}});
      D.pendencias={voce:[],outros:[],promessas:[]}; D.feitos={}; D.projeto_de={'D5:7.0':{nome:'Aurora',em:t0}}; D.ocupado={};
      D.pessoais={'ps:1':{key:'ps:1',texto:'Comprar <i>café</i>',criada:t0}};
      const prova={channel:'D5',thread_ts:null,ts:String(t0-20),de:'Rui Campos',texto:'Recebi o logo, valeu!'};
      D.seguidas={'C5:1.0':conv('C5','1.0','#ext-aurora-docs','Logo',[t(1,'Trocar o logo','1.0')],{outros:[{id:9,quem:'Bia Nunes',texto:'Revisar o logo'}],feitas:[{id:4,texto:'Mandar o logo antigo',dono:'eu',tipo:'pediram',origem:{ts:'1.5'},prova,feita_em:t0-20}]}),
        'C5:2.0':conv('C5','2.0','#ext-aurora-docs','Busca',[t(1,'Arrumar a busca','2.0')]), D5:conv('D5',null,'@Rui Campos','',[t(1,'Separar o app','7.0')]), C6:conv('C6',null,'#nimbus','Nimbus',[t(1,'Mandar as horas','8.0')])};
      D.historico={h:{key:'as:C9:1.0:2.0',tipo:'passou',texto:'trocar a capa',quem:'Rui Campos',channel:'C9',thread_ts:'1.0',conv:'#aurora-app',origem:{ts:String(t0-99)},feito_em:t0-10}};
      const alvo=alvoOrigem(D.seguidas['C5:1.0'],prova), logo=todasFechadas().find(i=>i.key==='tar:C5:1.0:t4');
      ok(alvo.channel==='D5' && !alvo.thread && alvo.msg===prova.ts,'a confirmação na direta não herda a thread do pedido');
      const detalhe=document.createElement('div'); detalhe.innerHTML=detalheFechado(logo,true);
      const link=detalhe.querySelector('.passo-fila[data-abrir="D5"]');
      ok(logo.alvo.channel==='C5' && logo.alvo.thread==='1.0' && link?.dataset.msg===prova.ts && !link.dataset.thread,
        'a tarefa continua na thread de origem e a confirmação abre na mensagem direta');
      const quantos=mensagens.length, quadros=(onde='.quadros')=>$$(onde+' .quadro').map(q=>$('.cab-quadro b',q).textContent+': '+$$('.texto-fila>span:first-child',q).map(x=>x.textContent).join(', '));
      clicar('[data-act="agrupar-fila"]'); $$('#menu button')[0].click();
      const abertas=()=>quadros('.agora>.quadros'), fechadas=()=>quadros('.concluidas-fila'), de=(n,l)=>l.find(x=>x.startsWith(n+': '))||'';
      ok(UI.quadros==='projeto' && D.config.vista.quadros==='projeto' && $('.agrupar').textContent.trim()==='Projeto','a opção Por projeto fica guardada');
      ok(abertas().length===3 && ['Trocar o logo','Arrumar a busca','Separar o app'].every(x=>de('Aurora',abertas()).includes(x)) && de('Nimbus',abertas())==='Nimbus: Mandar as horas' && $$('.agora>.quadros .quadro').some(q=>q.textContent.includes('Sem projeto') && q.textContent.includes('Comprar <i>café</i>')),
        'threads e direta do mesmo projeto num quadro só: '+abertas().join(' | '));
      const aurora=()=>$$('.agora>.quadros .quadro').find(q=>$('.cab-quadro b',q).textContent==='Aurora');
      ok($('.cab-quadro small',aurora()).textContent==='3 conversas · 3 em aberto' && aurora().textContent.includes('Mensagem direta') && aurora().querySelector('.outras-quadro').textContent.includes('Revisar o logo'),'o quadro soma as conversas e o que está com outros: '+$('.cab-quadro small',aurora()).textContent);
      ok(fechadas().length===1 && fechadas()[0]==='Aurora: trocar a capa, Mandar o logo antigo' && !$('.concluidas-fila .rotulo-fio'),'as concluídas seguem o mesmo agrupamento: '+fechadas().join(' | '));
      const botao=()=>$('[data-feitas]',aurora()), dela=()=>$$('.feitas-quadro .item-fila',aurora());
      ok($$('[data-feitas]').length===1 && botao().textContent.trim()==='2 concluídas' && !dela().length,'o projeto com coisa feita tem o botão no pé do quadro');
      botao().click();
      ok(botao().getAttribute('aria-expanded')==='true' && dela().map(l=>$('.texto-fila>span',l).textContent).join()==='trocar a capa,Mandar o logo antigo' && dela().every(l=>$('.feita',l)),'e mostra ali o que já foi feito');
      const enviadas=mensagens.length; escolherItem('no-quadro:as:C9:1.0:2.0');
      ok($$('.det-fila.fechado').length===1 && $('.det-fila.fechado').textContent.includes('trocar a capa') && $$('.item-fila.ativa').length===1 && mensagens.length===enviadas,'abrir uma não abre a mesma em Concluídas nem reabre nada');
      render(D); ok(UI.itemAgora==='no-quadro:as:C9:1.0:2.0' && dela().length===2,'e continua aberta quando chega novidade');
      botao().click(); ok(!dela().length && !$('.det-fila.fechado'),'o mesmo botão recolhe');
      const pedido=mensagens.slice(quantos).filter(m=>m.action==='separar_projetos');
      ok(pedido.length===1 && pedido[0].itens.some(i=>i.assunto==='C5:1.0' && i.onde==='#ext-aurora-docs' && i.titulo==='Logo') && !pedido[0].itens.some(i=>i.assunto==='D5:7.0'),'só o que falta vai para o Claude, uma vez: '+JSON.stringify(pedido).slice(0,300));
      render(D); ok(mensagens.slice(quantos).filter(m=>m.action==='separar_projetos').length===1,'redesenhar não pede de novo');
      D.ocupado={projetos:'separando'}; render(D); ok(!$('.separando') && claudeLendo().includes('separando por projeto'),'avisa que está separando, sem empurrar a lista');
      { const ditos=D.projeto_de; D.projeto_de={}; render(D); ok($('.separando')?.textContent.includes('separando por projeto'),'na primeira vez, a lista também diz'); D.projeto_de=ditos; } D.ocupado={};
      D.projeto_de['C6:8.0']={nome:'Aurora',em:t0}; render(D); ok(abertas().length===2 && de('Aurora',abertas()).includes('Mandar as horas'),'a resposta do Claude junta os quadros');
      escolherItem('tar:C6:t1'); $('.det-fila [data-it="mudar-projeto"]').click();
      ok($$('#menu button').map(b=>b.textContent).join('|')==='Aurora|Sem projeto|Outro projeto…' && $('#menu .cur').textContent==='Aurora','o menu tem os projetos da tela');
      $$('#menu button')[1].click();
      ok(mensagens.at(-1).action==='projeto_de' && mensagens.at(-1).assunto==='C6:8.0' && mensagens.at(-1).projeto==='' && !de('Aurora',abertas()).includes('Mandar as horas'),'mudar na mão vale na hora');
      clicar('#toast [data-ti]'); ok(mensagens.at(-1).projeto==='Aurora' && de('Aurora',abertas()).includes('Mandar as horas'),'e dá para desfazer');
      UI.quadros=true; render(D); ok(fechadas().length===2 && fechadas()[0].startsWith('#aurora-app: ') && fechadas()[1]==='Logo: Mandar o logo antigo','por conversa, um quadro para cada: '+fechadas().join(' | '));
      UI.quadros=false; render(D); ok(!fechadas().length && $$('.concluidas-fila .rotulo-fio').length>0,'por urgência, por dia');
      UI.quadros=true; D.config.vista.quadros='conversa'; vistaLida=JSON.stringify(D.config.vista); D.projeto_de={}; Object.assign(D,guardado); render(D);
    }
    D.historico=Object.fromEntries(Array.from({length:20},(_,n)=>['h'+n,{key:'as:C7:'+n+'.0:1',tipo:'passou',texto:'n'+n,quem:'Rui',channel:'C7',thread_ts:n+'.0',origem:{},feito_em:t0-n}])); D.feitos={}; render(D);
    ok(linhas().length===15,'as 15 mais novas primeiro'); clicar('[data-todas="concluidas"]'); ok(linhas().length===21,'e o resto a um clique: '+linhas().length);
    delete UI.todas.concluidas; UI.verConcluidas=antes.verConcluidas; delete antes.verConcluidas; Object.assign(D,antes); selecionar('lista:agora',{buscaFila:''}); render(D);
  }
  // o ✓ da lista do Slack, sem abrir o Fio
  D.feitos={};
  const lista=t=>montarPlacar(filaAgora()).listas.find(l=>l.tipo===t)?.itens.filter(i=>i.channel==='C5')||[], doSlack=x=>window.__feito(JSON.stringify(x));
  ok(lista('responder')[0]?.k===K1 && lista('responder')[0].ok==='Não preciso responder' && lista('responder')[0].pronto.includes('A tarefa continua'),'a linha que espera resposta diz o que o ✓ faz');
  doSlack({tipo:'responder',k:K1});
  ok(!feito(K1) && nimb().length===2 && !nimb()[0].pedido && !lista('responder').length,'não preciso responder: sai da lista e a tarefa continua');
  doSlack({tipo:'responder',k:K1,volta:true});
  ok(nimb()[0].pedido && lista('responder').length===1 && !Object.keys(D.feitos).length,'desfazer lá traz de volta');
  doSlack({tipo:'atrasadas',k:K1});
  ok(feito(K1) && nimb().length===1,'numa tarefa, o ✓ conclui'); doSlack({tipo:'atrasadas',k:K1,volta:true});
  ok(!feito(K1) && nimb().length===2 && nimb()[0].pedido,'e o desfazer devolve a tarefa e o pedido');
  { const n=mensagens.length; doSlack({tipo:'responder',k:'nao-existe'}); doSlack({tipo:'responder',k:'nao-existe',volta:true}); ok(mensagens.length===n,'item que já saiu: nada acontece'); }
  D.feitos={};
  nimbus.analise.pergunta='Qual cor vai no botão?';
  ok(nimb().length===3,'pergunta sobre outra coisa continua separada');
  nimbus.analise.pergunta_ts=pedidoTs;
  ok(nimb().length===2 && nimb()[0].pedido,'com a mensagem de origem informada, junta mesmo com outras palavras');
  delete nimbus.analise.pergunta_ts; nimbus.analise.pendente_resposta=false;
  const aw=(...ts)=>({key:'aw:C5:'+raizN,tipo:'mencao',channel:'C5',thread_ts:raizN,label:'#nimbus',de:'Lara Souza',de_id:'U9',texto:'abre o projeto?',
    desde:pedidoTs,ultima_ts:ts.at(-1),n:ts.length,marcacoes:ts.map(x=>({ts:x,texto:'?',de:'Lara Souza'}))});
  const junta=(...ts)=>juntarPedidos([itemFila('precisa',{kind:'aw',key:'aw:x',ok:'ok:aw:x',x:aw(...ts),de:'Lara Souza',onde:'#nimbus',texto:'?',desde:1,alvo:{channel:'C5',thread:raizN,msg:ts.at(-1)}}),
    ...tarefasAbertas().map(x=>itemFila('tarefas',x))]);
  ok(junta(pedidoTs).length===2 && junta(pedidoTs,'1783500300.000100').length===3,'menção sem tarefa não some dentro de outra');
  // ---------- colunas: quantas cabem, sem perder a ordem ----------
  D.seguidas=Object.fromEntries([1,2,3,4,5,6,7,8,9].map(n=>['C6'+n+':'+raizN,{...nimbus,channel:'C6'+n,analise:{...nimbus.analise,titulo:'Frente '+n,outros:[]}}]));
  render(D);
  const cols=()=>$$('.quadros>div').length;
  ok(cols()===colunasQuadros(9) && $$('.quadro').length===9 && $$('.item-fila').length===18,'todos os quadros aparecem nas colunas que cabem');
  // ---------- Acompanhadas: recolhe e rola ----------
  const S0=()=>$('#seguidas');
  ok($$('[data-seguida]').length===9 && S0().scrollHeight>S0().clientHeight+20 && S0().classList.contains('abaixo') && $('[data-seguida] .t1').textContent.startsWith('Frente'),
    'lista longa de acompanhadas rola no próprio espaço e mostra o assunto da thread');
  S0().scrollTop=90; D.seguidas['C61:'+raizN].analise.resumo='mudou'; render(D);
  ok(S0().scrollTop===90,'atualizar mantém a rolagem das acompanhadas');
  clicar('.recolher');
  ok(!S0().offsetHeight && S0().inert && UI.fechadas.acompanhadas && JSON.parse(localStorage.getItem('fio.fechadas')).acompanhadas && $('#btn-follow').offsetWidth &&
    $('.seg-titulo .n').textContent==='9','recolher esconde as conversas, mantém o total e o +');
  render(D);
  ok(!S0().offsetHeight && $('.recolher').getAttribute('aria-expanded')==='false','continua recolhida depois de atualizar');
  clicar('.recolher');
  ok(S0().offsetHeight>100 && !UI.fechadas.acompanhadas,'abrir de novo');
  // ---------- pedir ao Claude: perguntas sobre o Slack ----------
  for(const tela of ['','lista:agora','pessoas','dia']){ selecionar(tela||null); ok($('#status [data-x="consulta"]')?.offsetWidth,'o botão do Claude está em todas as telas'); }
  clicar('#status [data-x="consulta"]');
  ok(dialogoConsulta.open && document.activeElement.id==='consulta-q' && $('#consulta-enviar').disabled && $$('#consulta .exemplos button').length===4,'o botão abre a pergunta');
  filtrar('#consulta-q','Quando é a entrega?');
  ok(!$('#consulta-enviar').disabled && !mensagens.some(m=>m.action==='consultar'),'escrever não chama o Claude');
  clicar('#consulta-enviar');
  const cons=mensagens.at(-1);
  ok(cons.action==='consultar' && cons.q==='Quando é a entrega?' && !cons.historico.length && $('#consulta-enviar').textContent.includes('Parar'),'perguntar só por clique');
  ok(/^[a-f0-9]{32}$/.test(cons.conversa) && cons.id!==cons.conversa && criarIdConversa()!==cons.conversa,
    'cada janela inicia uma conversa com identificador aleatório separado do pedido');
  ok(cons.effort==='medium' && !('modo' in cons || 'chamadas' in cons || 'minutos' in cons) &&
    $('#consulta-agente').textContent.includes('sonnet'),'o padrão de perguntas é Sonnet com esforço médio, sem orçamentos por modo');
  window.__consulta({id:cons.id,fase:'buscando',q:'from:<@U1> entrega after:2026-07-01'});
  ok($('#consulta .trabalhando').textContent.includes('Procurando') && $('#consulta .procurou').textContent==='“entrega”, de Ana Prado, desde 01/07','mostra o que está procurando');
  dialogoConsulta.close();
  window.__consulta({id:cons.id,ok:true,texto:'Ficou para **sexta** [1].\n- <img src=x onerror=alert(1)> [2] [9]',buscas:['entrega'],
    fontes:[{n:1,channel:'C1',ts:origem.ts,label:'#aurora',userName:'Ana Prado',texto:'entrega na sexta'},{n:2,channel:'C5',ts:raizN+'1',thread_ts:raizN,label:'#nimbus',userName:'Lara Souza',texto:'ok'}]});
  ok($('#toast').textContent.includes('respondeu') && $('#status .pronta')?.textContent.includes('Resposta pronta'),'a resposta avisa quando o diálogo está fechado');
  clicar('#toast [data-ti]');
  ok(dialogoConsulta.open && $('#consulta .resposta b').textContent==='sexta' && !$('#consulta img') && $$('#consulta .resposta .fonte').length===2 &&
    $$('#consulta .linha-fonte').length===2 && !$('#status .pronta'),'a resposta traz as fontes e não aceita HTML');
  filtrar('#consulta-q','E quem cuida?');
  tecla($('#consulta-q'),'Enter');
  ok(mensagens.at(-1).historico.length===1 && mensagens.at(-1).historico[0].q==='Quando é a entrega?' &&
    mensagens.at(-1).conversa===cons.conversa && mensagens.at(-1).id!==cons.id,'reabrir o diálogo continua a mesma conversa com outro pedido');
  clicar('#consulta-enviar');
  ok(mensagens.at(-1).action==='consulta_parar' && $('#consulta .err').textContent.includes('Você parou'),'parar');
  clicar('#consulta .resposta .fonte');
  ok(!dialogoConsulta.open && chatAberto()==='C1' && $$('#msgs .msg').some(m=>m.textContent.includes(origem.texto)),'a fonte abre a conversa na mensagem');
  window.__consulta({id:cons.id,ok:true,texto:'atrasada'});
  ok(CONSULTA.itens[0].texto.startsWith('Ficou'),'resposta repetida não troca a que já veio');
  abrirConsulta();
  {
    const nivel=n=>clicar('#consulta-esforco [data-effort="'+n+'"]');
    const enviar=q=>{ filtrar('#consulta-q',q); clicar('#consulta-enviar'); return mensagens.at(-1); };
    const ultimo=s=>$('#consulta .consulta-item:last-child '+s);
    filtrar('#consulta-q','rascunho ao configurar');
    clicar('#consulta-agente');
    ok(dialogoConsulta.open && editorAgente.open,'atalho de agente sobre a conversa');
    clicar('#cancelar-agente');
    ok(dialogoConsulta.open && $('#consulta-q').value==='rascunho ao configurar','configurar não perde a pergunta');
    nivel('low');
    ok(mensagens.at(-1).mudancas.vista.esforco==='low','o esforço fica salvo para as duas telas');
    const ap=enviar('Conferir o período');
    ok(ap.action==='consultar' && ap.effort==='low' && ap.conversa===cons.conversa && !('modo' in ap) &&
      ap.historico.length===1 && ap.historico[0].q===cons.q && ap.itens.length===cons.itens.length && $('#consulta-opcoes').hidden,
      'mudar o esforço preserva o histórico, as pendências e o modelo');
    window.__consulta({id:ap.id,fase:'lendo',onde:'<img>'});
    ok(!ultimo('img') && ultimo('.pesquisa-dados').textContent.includes('Esforço baixo'),'o nível fica visível por pergunta');
    window.__consulta({id:ap.id,ok:true,texto:'Resposta da pesquisa.'});
    const outra=enviar('Alguma mudança?');
    ok(outra.historico.length===2 && outra.historico.at(-1).q===ap.q,'o histórico mantém a continuação');
    const pesquisa={chamadas:2,max_chamadas:3,minutos:3,paginas:4,mensagens:71,threads:1,projetos:0,falhas:0,cortes:2,segundos:63,motivo:''};
    window.__consulta({id:outra.id,fase:'pensando',pesquisa});
    consultaAndando().avisoEm-=3000; relogioPesquisa();
    const tempo=ultimo('.pesquisa-tempo').textContent;
    ok(tempo==='1 min 6 s' && ultimo('.pesquisa-dados').textContent.includes('71 mensagens'),'entre avisos, só o tempo avança');
    clicar('#consulta-enviar'); window.__consulta({id:outra.id,ok:true,texto:'resposta tardia'});
    ok(mensagens.at(-1).action==='consulta_parar' && mensagens.at(-1).id===outra.id && ultimo('.err') && !ultimo('.resposta') &&
      ultimo('.pesquisa-tempo').textContent===tempo,'parar descarta a resposta atrasada');
    nivel('high');
    const completa=enviar('Quantas páginas por projeto?');
    ok(completa.effort==='high' && completa.conversa===cons.conversa &&
      completa.historico.map(i=>i.q).join('|')===[cons.q,ap.q].join('|'),'esforço alto continua a conversa');
    const fim={...pesquisa,projetos:5,falhas:1,motivo:'tempo'};
    window.__consulta({id:completa.id,ok:true,pesquisa:fim,texto:'**Total geral**\n- 12 entregas [1]',fontes:CONSULTA.itens[0].fontes.slice(0,1)});
    const aviso=ultimo('.pesquisa-parcial').textContent;
    ok(aviso.includes('Cobertura parcial') && aviso.includes('O tempo acabou') && aviso.includes('2 itens') && aviso.includes('1 falha') &&
      ultimo('.pesquisa-dados').textContent.includes('5 projetos') && ultimo('.resposta b').textContent==='Total geral' &&
      ultimo('.resposta .fonte').dataset.abrir==='C1','o total mantém as evidências e explicita limites e cobertura parcial');
    const original=cfg();
    const testarPerfil=(url,modelo,perguntas)=>{
      render({...D,config:{...original,agente:{tipo:'api',url,modelo,modelos:{perguntas}}}});
      ok($('#consulta-esforco').hidden && $('#consulta-agente').textContent.includes(perguntas),'API mostra o modelo efetivo sem oferecer esforço');
      const p=enviar('Pergunta à API');
      ok(p.effort===null,'sem esforço para API genérica');
      window.__consulta({id:p.id,ok:true,texto:'Nova resposta'});
      return p.historico.length;
    };
    ok(testarPerfil('https://a.test','geral','especial')===0 && testarPerfil('https://a.test','outro','especial')===1 &&
      testarPerfil('https://a.test','outro','diferente')===0 && testarPerfil('https://b.test','outro','diferente')===0 &&
      $('#consulta .resposta b').textContent==='sexta','a troca de agente, modelo efetivo ou URL separa o histórico sem apagar a tela');
    render({...D,config:original});
    dialogoConsulta.close(); abrirConsulta();
    ok($('#consulta-esforco [data-effort="high"]').getAttribute('aria-pressed')==='true','a preferência acompanha a janela');
    nivel('medium');
    const volta=enviar('E agora?');
    ok(volta.conversa===cons.conversa && volta.historico.map(i=>i.q).join('|')===[cons.q,ap.q,completa.q].join('|'),
      'voltar ao mesmo agente recupera a sua sequência sem o histórico da API');
    window.__consulta({id:volta.id,ok:true,texto:'Confirmado.'});
    filtrar('#consulta-q','rascunho da conversa anterior');
    clicar('#consulta-nova');
    ok(mensagens.at(-1).action==='consulta_nova' && mensagens.at(-1).conversa===cons.conversa &&
      !CONSULTA.itens.length && !CONSULTA.rascunho && !$('#consulta-q').value && $('#consulta .exemplos'),
      'nova conversa limpa histórico e rascunho e avisa o núcleo mesmo sem pedido em andamento');
    const pendente=enviar('Pedido em andamento');
    ok(!pendente.historico.length && pendente.conversa!==cons.conversa,'o próximo pedido tem conversa nova e nenhum histórico');
    clicar('#consulta-nova');
    ok(mensagens.at(-2).action==='consulta_parar' && mensagens.at(-2).id===pendente.id && mensagens.at(-1).action==='consulta_nova' &&
      mensagens.at(-1).conversa===pendente.conversa,'nova conversa para o pedido antes de apagar seu contexto');
    window.__consulta({id:pendente.id,ok:true,texto:'atrasada'});
    ok(!CONSULTA.itens.length && !$('#consulta .resposta') && ![cons.conversa,pendente.conversa].includes(CONSULTA.conversa),
      'uma resposta atrasada não entra em outra conversa nem reaproveita o identificador');
    const antiga=enviar('Pesquisa em outra janela');
    filtrar('#consulta-q','rascunho que fica');
    render({...D,config:{...original,agente:{tipo:'claude',modelos:{escrita:'opus'}}}});
    ok(consultaAndando()?.id===antiga.id,'mudar só o modelo de escrita não cancela a consulta');
    render({...D,config:{...original,agente:{tipo:'codex',modelo:'teste'}}});
    window.__consulta({id:antiga.id,ok:true,texto:'atrasada'});
    ok(!consultaAndando() && !$('#consulta-opcoes').hidden && ultimo('.err') && !ultimo('.resposta') &&
      $('#consulta-q').value==='rascunho que fica' && $('#consulta-agente').textContent.includes('teste'),
      'a troca de modelo na outra janela libera o botão, preserva o rascunho e descarta a resposta antiga');
    render({...D,config:original});
    clicar('#consulta-nova');
  }
  // ---------- pedir ao Claude: o que ele propõe só vale com o clique ----------
  const toque=el=>el.click(), mandadas=mensagens.length, rotinasAntes=D.rotinas, tick=()=>new Promise(r=>setTimeout(r));
  const cartao=(n=0)=>$$('#consulta .consulta-item:last-child .acao')[n], noCartao=(x,n=0)=>cartao(n).querySelector('[data-x="consulta-acao-'+x+'"]');
  const pedir=(q,acoes,texto='Preparei.')=>{ if(!dialogoConsulta.open) abrirConsulta(); enviarConsulta(q); const m=mensagens.at(-1); window.__consulta({id:m.id,ok:true,texto,fontes:[],acoes}); return m; };
  const responde=async(r={})=>{ const m=mensagens.at(-1); window.__resultado({acao:m.action,ok:true,pedido:m.pedido,...r}); await tick(); await tick(); return m; };
  D.rotinas={}; D.pessoais={'local:z':{key:'local:z',texto:'Pagar a conta',prazo:null,criado:1,origem:null}}; D.adiados={}; D.rascunhos={};
  D.seguidas={['C5:'+raizN]:{...nimbus,analise:{...nimbus.analise,outros:[]}}}; render(D);
  const novaR={nome:'Resumo da semana',destino:{channel:'C1',uid:null,nome:'#aurora',tipo:'canal'},repete:{cada:'semana',dias:[5]},hora:'16:00',tipo:'claude',contexto:'O que foi feito',texto:'',
    modelos:[],arquivos:false,quais:'',titulo:'',projetos:[],fundo:false};
  let total=mensagens.length, ped=pedir('Crie uma rotina',[
    {tipo:'enviar_chat',confirmado:true},{tipo:'constructor'},
    {tipo:'rotina',id:null,dados:{...novaR,action:'enviar_chat',confirmado:true},falta:[]}
  ],'<button data-enviar="main">Enviar</button>');
  ok(!cartao(1) && !$('#consulta [data-enviar]'),'o texto e as ações da IA não criam comandos de envio');
  ok(ped.itens.some(i=>i.k==='local:z'&&i.meu) && ped.itens.length===pendenciasParaClaude().length,'o pedido leva as pendências da lista');
  ok(mensagens.length===total+1 && cartao().querySelector('h4').textContent==='Nova rotina' && cartao().textContent.includes('sexta') && cartao().textContent.includes('16:00') && noCartao('fazer').textContent.trim()==='Criar',
    'a proposta aparece num cartão e nada é gravado antes do clique');
  toque(noCartao('fazer'));
  ok(mensagens.at(-1).action==='rotina_salvar' && !('confirmado' in mensagens.at(-1)) && mensagens.at(-1).nome==='Resumo da semana' && !mensagens.at(-1).id && noCartao('fazer').disabled,'criar grava somente a rotina');
  await responde({id:'rn'}); D.rotinas={rn:{...novaR,id:'rn'}};
  ok(cartao().querySelector('.feita').textContent.includes('Rotina criada') && dialogoConsulta.open && !editorRotina.open,'o cartão mostra que foi feito');
  toque(noCartao('desfazer'));
  ok(mensagens.at(-1).action==='rotina_excluir' && mensagens.at(-1).id==='rn','desfazer tira a rotina');
  await responde(); D.rotinas={};
  ok(noCartao('fazer') && !cartao().querySelector('.feita'),'desfeito volta a esperar o clique');
  // correção: a proposta velha sai de cena, e o Claude sabe o que tinha proposto
  ped=pedir('Muda para as 10h',[{tipo:'rotina',id:null,troca:true,dados:{...novaR,hora:'10:00'},falta:[]}]);
  ok(ped.historico[0].acoes.includes('Nova rotina') && ped.historico[0].acoes.includes('16:00') && ped.historico[0].acoes.includes('desfez'),'o histórico conta o que foi proposto e no que deu');
  ok($$('#consulta .acao')[0].textContent.includes('Trocada') && !$$('#consulta .acao')[0].querySelector('button') && noCartao('fazer'),'a correção aposenta a proposta anterior');
  toque(noCartao('editar'));
  ok(editorRotina.open && $('#titulo-rotina').textContent==='Nova rotina' && $('#rot-nome').value==='Resumo da semana' && $('#excluir-rotina').hidden,'editar abre a rotina preenchida');
  $('#rot-nome').value='Resumo'; clicar('#salvar-rotina');
  ok(mensagens.at(-1).action==='rotina_salvar' && mensagens.at(-1).nome==='Resumo' && mensagens.at(-1).hora==='10:00','salvar pelo editor');
  window.__resultado({acao:'rotina_salvar',ok:true,id:'rn'});
  ok(!editorRotina.open && dialogoConsulta.open && cartao().querySelector('.feita'),'salvar no editor completa o cartão');
  // falta algo: o editor abre para completar
  pedir('Crie outra',[{tipo:'rotina',id:null,dados:{...novaR,destino:null},falta:['destino']}]);
  ok(cartao().textContent.includes('para quem') && noCartao('fazer').textContent.trim()==='Completar','diz o que falta');
  toque(noCartao('fazer')); ok(editorRotina.open,'completar abre o editor'); editorRotina.close();
  // mudar só o que foi pedido
  D.rotinas={rn:{...novaR,id:'rn'}};
  pedir('Muda a hora',[{tipo:'rotina',id:'rn',mudou:['hora'],dados:{...novaR,hora:'09:00'},falta:[]}]);
  ok(cartao().querySelectorAll('dt').length===1 && cartao().querySelector('s').textContent.includes('16:00'),'a mudança mostra o antes e o depois');
  D.rotinas.rn.contexto='mudou depois';
  toque(noCartao('fazer'));
  ok(mensagens.at(-1).hora==='09:00' && mensagens.at(-1).contexto==='mudou depois','não desfaz o que mudou depois da proposta');
  window.__resultado({acao:'rotina_salvar',ok:false,error:'Deu errado',pedido:mensagens.at(-1).pedido}); await tick(); await tick();
  ok(cartao().querySelector('.err').textContent==='Deu errado.' && noCartao('fazer') && !noCartao('fazer').disabled,'erro aparece no cartão e dá para tentar de novo');
  toque(noCartao('cancelar'));
  ok(cartao().textContent.includes('Cancelada') && !cartao().querySelector('button'),'cancelar');
  // adiar várias: escolher quais, fazer e desfazer
  const alvosAd=pendenciasParaClaude().map(i=>i.k), segunda=agora()+3*86400;
  pedir('Adia tudo',[{tipo:'adiar',keys:alvosAd,ate:segunda}]);
  const caixas=()=>[...cartao().querySelectorAll('[data-acao-item]')];
  ok(alvosAd.length>1 && caixas().length===alvosAd.length && caixas().every(x=>x.checked),'mostra a lista antes de adiar');
  toque(caixas().find(x=>x.dataset.acaoItem==='local:z'));
  ok(cartao().querySelector('h4').textContent.includes(alvosAd.length===2?'Adiar 1 ':'Adiar '+(alvosAd.length-1)+' '),'desmarcar tira da conta');
  toque(noCartao('fazer')); await tick(); await tick();
  ok(!D.adiados['local:z'] && alvosAd.filter(k=>k!=='local:z').every(k=>D.adiados[k]?.ate===segunda) && cartao().querySelector('.feita'),'adia só as marcadas');
  toque(noCartao('desfazer')); await tick(); await tick();
  ok(!Object.keys(D.adiados).length && !cartao().querySelector('.feita'),'desfazer traz de volta');
  // feito
  pedir('Já paguei',[{tipo:'feito',keys:['local:z']}]);
  toque(noCartao('fazer')); await tick(); await tick();
  ok(D.feitos['local:z'] && mensagens.some(m=>m.action==='dispensar'&&m.key==='local:z') && cartao().querySelector('.feita'),'marca como feita');
  toque(noCartao('desfazer')); await tick(); await tick();
  ok(!D.feitos['local:z'],'desfazer reabre');
  // tarefa nova e mudança de prazo
  pedir('Me lembra',[{tipo:'tarefa',key:null,texto:'Ligar para a Ana',prazo:diaLocal(new Date(Date.now()+86400000))+'T15:00',origem:null}]);
  ok(cartao().textContent.includes('15:00'),'o lembrete mostra a hora');
  toque(noCartao('fazer'));
  ok(mensagens.at(-1).action==='tarefa_salvar' && !mensagens.at(-1).key && mensagens.at(-1).texto==='Ligar para a Ana','cria a tarefa');
  await responde({key:'local:n'}); toque(noCartao('desfazer'));
  ok(mensagens.at(-1).action==='tarefa_excluir' && mensagens.at(-1).key==='local:n','desfazer tira a tarefa'); await responde();
  pedir('Muda o prazo',[{tipo:'tarefa',key:'local:z',antes:'Pagar a conta',prazo:'2030-01-02',mudou:['prazo']}]);
  toque(noCartao('fazer'));
  ok(mensagens.at(-1).key==='local:z' && mensagens.at(-1).prazo==='2030-01-02' && mensagens.at(-1).texto==='Pagar a conta','muda só o prazo'); await responde({key:'local:z'});
  // rascunho: fica na caixa, sem enviar, e não passa por cima do que a pessoa escreveu
  D.rascunhos={'c:C1':{texto:'meu texto',revisao:'r1',t:agora()}};
  selecionar(null); delete COMP['c:C1'];
  pedir('Responde',[{tipo:'rascunho',channel:'C1',uid:null,nome:'#aurora',thread_ts:null,texto:'Oi @Ana Prado\n- um\n- dois',mencoes:{'Ana Prado':'U1'}}]);
  ok(cartao().querySelectorAll('.lst').length===2,'o rascunho aparece como vai ficar no Slack');
  toque(noCartao('fazer')); await tick(); await tick();
  ok(dialogoConsulta.open && D.rascunhos['c:C1'].texto==='meu texto' && noCartao('fazer').textContent.trim()==='Trocar o que está lá','pergunta antes de trocar o rascunho');
  total=mensagens.length; toque(noCartao('fazer')); await tick(); await tick();
  ok(!dialogoConsulta.open && chatAberto()==='C1' && $('#resp-main').value==='Oi @Ana Prado\n• um\n• dois' && mensagens.slice(total).some(m=>m.action==='rascunho_chat'&&m.do_claude&&m.mencoes['Ana Prado']==='U1') &&
    !mensagens.slice(total).some(m=>['enviar_chat','agendar'].includes(m.action)),'o rascunho vai para a caixa e nada é enviado');
  abrirConsulta(); iniciarRascunho(COMP['c:C1'],'mexi nele'); toque(noCartao('desfazer')); await tick(); await tick();
  ok(rascunhoDe(COMP['c:C1']).texto==='mexi nele' && cartao().querySelector('.err'),'desfazer não apaga o que a pessoa mudou no rascunho');
  iniciarRascunho(COMP['c:C1'],'Oi @Ana Prado\n• um\n• dois'); toque(noCartao('desfazer')); await tick(); await tick();
  ok(rascunhoDe(COMP['c:C1']).texto==='meu texto' && $('#resp-main').value==='meu texto','desfazer devolve o texto anterior');
  // acompanhar uma pessoa sem conversa aberta e parar de acompanhar
  pedir('Acompanha',[{tipo:'seguir',channel:null,uid:'U77',nome:'@Caio Reis',thread_ts:null}]);
  toque(noCartao('fazer'));
  ok(mensagens.at(-1).action==='canal_de' && mensagens.at(-1).uid==='U77','sem conversa ainda: pede o canal'); await responde({channel:'D77'});
  ok(mensagens.at(-1).action==='seguir' && mensagens.at(-1).channel==='D77' && cartao().querySelector('.feita'),'acompanha');
  pedir('Para',[{tipo:'parar',chave:'C5:'+raizN,nome:'#nimbus',titulo:'Site'}]);
  toque(noCartao('fazer')); await tick();
  ok(mensagens.at(-1).action==='parar' && mensagens.at(-1).channel==='C5:'+raizN,'para de acompanhar');
  toque(noCartao('desfazer')); await tick();
  ok(mensagens.at(-1).action==='voltar_a_acompanhar','desfazer volta a acompanhar');
  pedir('Oi',[{tipo:'pausa',id:'rn',nome:'<img src=x>',sim:true}],'');
  ok(!$('#consulta img') && cartao().textContent.includes('<img'),'o cartão não aceita HTML');
  {
    const original=cfg(), anterior=CONSULTA.itens.at(-1).acoes[0];
    render({...D,config:{...original,agente:{tipo:'gemini',modelo:'flash'}}});
    const outro=pedir('Trocar a proposta',[{tipo:'pausa',id:'rn',nome:'Outra',sim:false,troca:true}]);
    ok(!outro.historico.length && !anterior.estado,'outro agente não recebe nem substitui cartões do histórico anterior');
    render({...D,config:original});
  }
  clicar('#consulta-nova'); dialogoConsulta.close();
  D.rotinas=rotinasAntes; selecionar(null); mensagens.length=mandadas; delete COMP['c:C1']; delete DMNOME.D77; D.rascunhos={};
  $('#toast').classList.remove('on');
  delete D.andamento; delete D.adiados;
  Object.assign(D,{feitos:feitosAntes,seguidas:seguidasAntes,pendencias:pendAntes,pessoais:{}});
  D.dia=diaAntes;
  render(D);
  }
  selecionar('p:U1');
  const favAntes=D.favoritos;
  D.favoritos=['C1','C404'];
  render(D);
  const favoritas=$('[data-sec="favoritas"]').nextElementSibling;
  ok(favoritas.querySelector('[data-abrir="C1"]') && !favoritas.querySelector('[data-abrir="C404"]'),'favorita fora das recentes continua na lateral');
  D.favoritos=favAntes;
  render(D);
  ok(!$('[data-resumo-pessoa]'),'sem ação de líder fora do modo líder');
  abrirChat('C1',{thread:origem.ts});
  ok($('#tmsgs') && UI.rtab==='thread','thread prioritária');
  ok(paineisParados(),'abrir uma conversa com thread mantém os painéis parados');
  ok(getComputedStyle($('#resp-thread')).cursor==='text','o campo da thread também permite selecionar como texto');
  const tamanho=compacta;
  compacta=()=>true;
  ajustarPainel();
  ok(getComputedStyle($('#main')).visibility==='hidden' && $('#tmsgs').offsetWidth>0,'thread na janela estreita');
  ok(!detalhes.offsetWidth && lado.offsetWidth,'na janela estreita a thread compartilha espaço com a conversa');
  clicar('#btn-painel');
  ok(!painelVisivel() && UI.painel && getComputedStyle($('#main')).visibility==='visible','volta ao chat sem alterar a preferência');
  clicar('#btn-painel');
  clicar('[data-act="fechar-thread"]');
  ok(!UI.thread && !painelVisivel(),'fechar a thread na janela estreita');
  compacta=tamanho;
  ajustarPainel();
  voltar();
  ok(UI.sel==='p:U1','voltar à pessoa');
  const oferta={estado:'nova',versao:'0.2.1',oferta:8,tamanho:2097152,
    link:'https://github.com/LucasLomiento/fio/releases/tag/v0.2.1',mudar_pasta:true};
  D.versao='0.2.0';
  D.atualizacao=oferta;
  const checagens=()=>mensagens.filter(m=>m.action==='checar').length;
  const [selAntes,checadas]=[UI.sel,checagens()];
  UI.sel='ajustes';
  renderMain(true);
  renderMain(true);
  ok(CHK===null && checagens()===checadas+1,'Ajustes aberto ao iniciar confere as conexões uma vez');
  UI.sel=selAntes;
  selecionar('ajustes');
  {
    const pedidos=()=>mensagens.filter(m=>m.action==='reiniciar_previa');
    ok(!$('#aj-previa'),'a instalação normal não tem controle para reiniciar o teste');
    D.previa_temporaria='false'; render(D);
    ok(!$('#previa-reiniciar'),'só o booleano verdadeiro libera o controle da prévia');
    D.previa_temporaria=true; render(D);
    ok($('#aj-previa').textContent.includes('Ao fechar a janela') && $('#previa-reiniciar').textContent.includes('Reiniciar teste'),
      'Geral avisa que fechar a janela da prévia apaga os dados do teste');
    clicar('#previa-reiniciar');
    ok(dialogoPrevia.open && document.activeElement===$('#previa-cancelar') && !pedidos().length &&
      dialogoPrevia.textContent.includes('rascunhos e análises') && dialogoPrevia.textContent.includes('escolha de IA') &&
      dialogoPrevia.textContent.includes('leitura automática') && dialogoPrevia.textContent.includes('ações no Slack'),
      'a confirmação explica o que muda e recebe o foco em Cancelar');
    render(D); clicar('#previa-cancelar'); clicar('#previa-confirmar');
    ok(!dialogoPrevia.open && !pedidos().length,'cancelar ou confirmar fora do diálogo não reinicia');
    clicar('#previa-reiniciar'); D.previa_temporaria=false; render(D); clicar('#previa-confirmar');
    ok(!dialogoPrevia.open && !pedidos().length && !$('#aj-previa'),'a saída da prévia invalida uma confirmação em aberto');
    DENTRO=true; D.previa_temporaria=true; render(D);
    clicar('#previa-reiniciar'); clicar('#previa-fechar');
    ok(!dialogoPrevia.open && !pedidos().length,'o X também cancela dentro do Slack');
    clicar('#previa-reiniciar'); clicar('#previa-confirmar'); clicar('#previa-confirmar');
    ok(!dialogoPrevia.open && pedidos().length===1 && Object.keys(pedidos()[0]).length===1,
      'confirmar na tela interna envia um único pedido, sem dados da conta');
    DENTRO=false; delete D.previa_temporaria; render(D);
  }
  const pedidosAtualizacao=()=>mensagens.filter(m=>m.action==='atualizacao_instalar');
  ok($('#main [data-act="atu-instalar"]')&&!$('[data-act="atu-pasta"]'),'atualizações no Linux sem a pasta do Windows');
  renderStatus();
  clicar('#status [data-act="atu-instalar"]');
  ok(dialogoAtualizacao.open && !pedidosAtualizacao().length && $('#atu-origem').textContent.includes('2,0 MB')
    && $('#atu-origem').textContent.includes('0.2.0') && $('#atu-destino').textContent.includes('~/.local/lib/fio')
    && $('#atu-origem button').dataset.url===oferta.link,'aviso informa a versão, o tamanho e a origem antes de baixar');
  clicar('#atu-dialogo [data-act="atu-fechar"]');
  ok(!dialogoAtualizacao.open && !pedidosAtualizacao().length,'fechar a confirmação não baixa');
  clicar('#main [data-act="atu-instalar"]');
  clicar('#atu-dialogo [data-act="atu-depois"]');
  ok(!dialogoAtualizacao.open && !pedidosAtualizacao().length && mensagens.at(-1).action==='atualizacao_depois'
    && mensagens.at(-1).oferta===8,'adiar dispensa só esta versão');
  __atualizacao(JSON.stringify({...oferta,depois:true}));
  ok(!$('#status .atu') && $('#aj-atualizacoes [data-act="atu-instalar"]'),'uma oferta adiada continua nos ajustes');
  clicar('#main [data-act="atu-instalar"]');
  __atualizacao({...oferta,oferta:9,versao:'0.2.2'});
  clicar('#atu-dialogo [data-act="atu-confirmar"]');
  ok(!pedidosAtualizacao().length,'uma oferta nova não reaproveita consentimento antigo');
  clicar('#main [data-act="atu-instalar"]');
  clicar('#atu-dialogo [data-act="atu-confirmar"]');
  clicar('#atu-dialogo [data-act="atu-confirmar"]');
  ok(pedidosAtualizacao().length===1 && pedidosAtualizacao()[0].oferta===9,'aceite único e vinculado à versão exibida');
  __atualizacao({...oferta,estado:'baixando',percentual:35});
  ok($('#status .atu').textContent.includes('35%') && $('#aj-atualizacoes [data-act="atu-procurar"]').disabled,
    'andamento do download e ações desabilitadas');
  __atualizacao({estado:'erro',falhou:true,texto:'O SHA-256 do download não confere.'});
  ok($('#aj-atualizacoes').textContent.includes('SHA-256') && $('#toast').textContent.includes('SHA-256'),
    'falha de instalação mostra o motivo sem fechar o Fio');
  clicar('#aj-atualizacoes [data-act="atu-procurar"]');
  ok(mensagens.at(-1).action==='atualizacao_procurar','é possível procurar de novo depois de uma falha');
  __atualizacao({...oferta,windows:true,mudar_pasta:false,pasta:'C:\\meus pacotes\\Fio',tamanho:null});
  clicar('#main [data-act="atu-instalar"]');
  ok(!$('#atu-origem button') && $('#atu-origem').textContent.includes('Pasta local')
    && $('[data-act="atu-confirmar"]').textContent==='Instalar e reiniciar','instalador já disponível em pasta no Windows');
  clicar('#atu-dialogo [data-act="atu-fechar"]');
  clicar('#aj-atualizacoes [data-act="atu-padrao"]');
  ok(mensagens.at(-1).action==='atualizacao_pasta_padrao','Windows pode voltar a procurar no GitHub');
  __atualizacao({estado:'em_dia',texto:'O Fio está atualizado.',windows:true});
  ok(!$('#status .atu') && $('#aj-atualizacoes').textContent.includes('GitHub') && !$('[data-act="atu-padrao"]'),
    'quando está em dia não tem aviso na barra');
  ok(!painelVisivel() && UI.painel,'Ajustes usa a largura de leitura sem mudar a preferência do painel');
  selecionar('dia');
  ok($('#main .fechamento'),'fechamento');
  const paraAmanha=paraFechar(filaAgora()), abertas=paraAmanha.length;
  clicar('[data-lote="escolher"]');
  ok($('.adiar-lote').disabled && $$('.para-amanha').length===abertas && !$('.para-amanha:checked'),
    'seleção começa vazia e só inclui pendências que dependem de você');
  clicar('[data-lote="todas"]');
  ok($$('.para-amanha:checked').length===abertas,'marcar todas seleciona as linhas visíveis');
  clicar('[data-lote="limpar"]');
  clicar('.para-amanha');
  render(D);
  ok($$('.para-amanha:checked').length===1 && $('.adiar-lote').textContent.includes('1 item') && $('#resumo-lote strong'),
    'a seleção e os riscos de um item sobrevivem à atualização');
  clicar('.adiar-lote');
  ok($('.adiar-lote[data-confirmar]') && !adiadosTodos().length,'confirma o risco do item selecionado');
  clicar('.para-amanha');
  ok(!$('.adiar-lote[data-confirmar]') && $('.adiar-lote').disabled,'mudar a seleção invalida a confirmação');
  const seguro=paraAmanha.findIndex(i=>i.tipo==='precisa');
  $$('.para-amanha')[seguro].click();
  ok(!$('#resumo-lote strong'),'prazo de uma tarefa fora da seleção não provoca alerta');
  const atualizacao=D.pendencias.voce[0], versaoAntes=atualizacao.ultima_ts;
  atualizacao.ultima_ts=String(Number(versaoAntes)+60);
  render(D);
  ok(!$('.para-amanha:checked') && $('.adiar-lote').disabled,'nova cobrança com a mesma chave exige uma nova escolha');
  atualizacao.ultima_ts=versaoAntes;
  render(D);
  $$('.para-amanha')[seguro].click();
  clicar('.adiar-lote');
  ok(adiadosTodos().length===1 && adiadosTodos()[0].key===paraAmanha[seguro].key &&
    mensagens.at(-1).itens?.length===1,'só o item selecionado volta amanhã');
  clicar('#toast [data-ti]');
  ok(!adiadosTodos().length && !$('.para-amanha:checked'),'desfazer restaura o item sem selecioná-lo de novo');
  clicar('[data-lote="sair"]');
  ok(!$('.para-amanha') && $$('.pendencia-dia[data-ir-item]').length>=abertas,'sair da seleção volta a abrir as pendências');
  clicar('[data-act="adiar-tudo"]');
  ok(!adiadosTodos().length && $('[data-act="adiar-tudo"][data-confirmar]'),'prazos em risco pedem confirmação antes de adiar');
  clicar('[data-act="adiar-tudo"]');
  ok(adiadosTodos().length===abertas && mensagens.at(-1).itens?.length===abertas,'fecha o dia em lote');
  clicar('#toast [data-ti]');
  ok(!adiadosTodos().length && paraFechar(filaAgora()).length===abertas,'desfazer o lote');
  D.seguidas.C1.mensagens.push({ts:'1783509500.123456',text:'Obrigado',userName:'Rui'});
  renderSide();
  ok($('.seg.novidade'),'mensagem nova realça a conversa');
  $('.seg.novidade').classList.remove('novidade');
  renderSide();
  ok(!$('.seg.novidade'),'a mesma mensagem não pisca de novo');
  selecionar('lista:agora');
  filtrar('#busca-fila','teclado');
  ok(!$('.item-fila') && $('[data-act="limpar-fila"]'),'busca vazia oferece limpar o filtro');
  clicar('[data-act="limpar-fila"]');
  ok($$('.item-fila').length===6,'recupera a lista toda');
  const ck='D1:'+origem.ts;
  D.pendencias.outros=[{key:'ao:D1',tipo:'dm',channel:'D1',ts:origem.ts,quem:'Ana Prado',texto:'Temos uma data para revisar?',label:'@Ana Prado'}];
  selecionar('lista:outros');
  clicar('.item-fila[data-item="ao:D1"] .texto-fila');
  clicar('#rbody [data-it="conferir"]');
  $$('#menu button').at(-1).click();
  ok(dialogoRetorno.open && $('#titulo-retorno').textContent==='Conferir resposta','lembrete de resposta com horário personalizado');
  clicar('#escolher-retorno [data-dia="1"]');
  clicar('#confirmar-retorno');
  ok(cobrancas()[ck] && outrosItens().filter(i=>i.alvo.channel==='D1').length===1,'mesma pergunta e lembrete aparecem juntos');
  D.cobrar[ck].ate=agora()-10;
  render(D);
  ok($('#rbody').textContent.includes('Aguardando verificação'),'não presume que ninguém respondeu');
  D.cobrar[ck].avisado=agora();
  D.cobrar[ck].inconclusivo=true;
  render(D);
  ok($('#main').textContent.includes('Hora de conferir') && $('#rbody').textContent.includes('Confira se responderam'),'falha de verificação diferenciada');
  selecionar(null);
  ok($('.foco-dia').textContent.includes('Hora de conferir'),'lembrete vencido no início');
  selecionar('lista:outros');
  clicar('#rbody [data-it="tirar-lembrete"]');
  ok(!cobrancas()[ck] && outrosItens().some(i=>i.key==='ao:D1'),'cancelar o lembrete mantém a pergunta');
  D.pendencias.outros=[];
  const raiz={ts:origem.ts,user:'U1',userName:origem.de,text:'[Portal] @Lucas pode conferir o contrato?'};
  const nova={ts:'1783509900.111111',user:'U2',userName:'Rui Campos',text:'@Lucas tem novidades sobre a revisão?'};
  D.pendencias.voce=[{key:'aw:G1:'+raiz.ts,channel:'G1',label:'Projeto',tipo:'mencao',
    desde:raiz.ts,ultima_ts:nova.ts,thread_ts:raiz.ts,root:raiz.ts,titulo:raiz.text,
    de:nova.userName,texto:nova.text,marcacoes:[raiz,nova]}];
  selecionar('lista:precisa');
  ok($$('.item-fila').length===1 && $('.texto-fila small').textContent.includes('2 menções'),'duas marcações, uma pendência');
  ok($('.texto-fila small').textContent.includes('última menção '+quandoCurto(nova.ts)),'identifica quando marcaram de novo');
  const pedidos=D.pendencias.voce;
  D.pendencias.voce=[{...pedidos[0],desde:hoje0()-1},{...pedidos[0],key:'aw:G2',channel:'G2',desde:hoje0()+1}];
  UI.quadros=false;   // os grupos por dia são da lista por urgência
  renderMain();
  ok($$('.agora .rotulo-fio').map(el=>el.textContent).join(' ').match(/Desde ontem ou antes.*Pedidos de hoje/),'agrupa pedidos pelo dia local da primeira marcação');
  D.pendencias.voce=pedidos; UI.quadros=true;
  renderMain();
  ok($('#rbody h2').textContent==='Portal' && $('#rbody .origem-fila').dataset.msg===nova.ts,'assunto curto e mais recente primeiro');
  ok($('#rbody [data-it="abrir"]').textContent==='Responder na thread','resposta no lugar certo');
  filtrar('#busca-fila','contrato Ana');
  ok($$('.item-fila').length===1,'busca também encontra marcações anteriores');
  filtrar('#busca-fila','');
  clicar('#rbody [data-it="adiar"]'); clicar('#menu button');
  ok(adiadosTodos().length===1 && !precisaItens().length,'adiar a thread inteira');
  D.pendencias.voce[0].ultima_ts=String(Number(nova.ts)+1);
  ok(!adiadosTodos().length && precisaItens().length===1,'nova marcação na mesma rajada reabre a thread');
  D.pendencias.voce[0].ultima_ts=nova.ts;
  desadiar(adiadosTodos()[0].key);
  $$('#rbody .origem-fila')[1].click();
  ok(UI.thread.ts===raiz.ts && UI.irMsg.ts===raiz.ts,'a marcação anterior abre na própria mensagem');
  const thread=ms=>window.__chat({channel:'G1',thread_ts:raiz.ts,ok:true,mensagens:ms});
  thread([raiz]);
  const primeira=$('#tmsgs .msg');
  thread([raiz,nova]);
  ok(primeira && primeira===$('#tmsgs .msg') && $('#tmsgs .day').textContent==='1 resposta','atualiza as respostas e preserva a raiz');

  const paralelo={...pedidos[0],key:'aw:G1:30.0001',thread_ts:'30.0001',root:'30.0001',texto:'Outro assunto',desde:String(hoje0()-1)};
  D.pendencias.voce=[paralelo,pedidos[0]];
  render(D);
  ok(UI.avisoItem.key===pedidos[0].key,'aviso segue a thread em vez da primeira pendência do grupo');
  abrirThread('G1',paralelo.thread_ts);
  ok(UI.avisoItem.key===paralelo.key && $('#cav').textContent.includes('Outro assunto'),'trocar de thread atualiza a pergunta do aviso');
  abrirThread('G1','42.001');
  ok(!UI.avisoItem && !$('#cav').textContent,'uma thread sem pedido não sugere responder a outra');
  D.pendencias.voce=pedidos;
  abrirChat('C2',{foco:false});
  const lista=Array.from({length:90},(_,j)=>({ts:String(1783509000+j),user:'U'+j%2,userName:'Pessoa '+j%2,text:'Mensagem '+j}));
  const receber=(ms,opcoes={})=>window.__chat({channel:'C2',ok:true,mensagens:ms,mais:true,...opcoes});
  receber(lista.slice(10,89),{sobre:{lido:lista[40].ts}});
  const painel=$('#msgs'), antiga=$$('#msgs .msg')[10];
  ok(!chegouAoFim(painel) && Math.abs($('.newsep').getBoundingClientRect().top-painel.getBoundingClientRect().top)<10,'ao abrir a conversa, vai para a primeira não lida');
  clicar('[data-act="fim-chat"]');
  const focoAnterior=document.hasFocus;
  document.hasFocus=()=>true;
  conferirLeitura();
  ok(leituraPendente?.ts===lista[88].ts,'ao abrir no fim espera para confirmar a leitura');
  painel.scrollTop=500;
  const pos=painel.scrollTop;
  const trecho=antiga.querySelector('.body').firstChild;
  getSelection().setBaseAndExtent(trecho,0,trecho,8);
  receber([...lista.slice(59,88),{...lista[88],reacoes:[{nome:'wave',n:1}]},lista[89]],{leve:true});
  ok(getSelection().toString()==='Mensagem','seleção no histórico permanece com a chegada de outra mensagem');
  getSelection().removeAllRanges();
  ok(pos>0 && painel.scrollTop===pos && antiga===$$('#msgs .msg')[10],'chegada de mensagem preserva a leitura');
  ok($('#msgs .reacoes') && $$('#msgs .msg').length===80 && $$('#msgs .newsep').length===1,'reação, mensagem nova e divisor de não lidas');
  ok(!leituraPendente && !$('#novas-main').hidden && $('#novas-main').textContent.includes('1 nova mensagem'),'mensagem abaixo da tela fica não lida e ganha botão');
  ok($('#novas-main').getBoundingClientRect().top>=painel.getBoundingClientRect().bottom,'o botão de novidades não cobre o texto');
  const y=antiga.getBoundingClientRect().top;
  receber(lista.slice(0,10),{antes:lista[10].ts,mais:false});
  ok(antiga===$$('#msgs .msg')[20] && Math.abs(antiga.getBoundingClientRect().top-y)<=1,'carregar anteriores mantém a posição');
  const leu=()=>mensagens.filter(m=>m.action==='marcar_lida'&&m.channel==='C2');
  ok(!leu().length && !$('#novas-main').hidden,'carregar o histórico conserva o aviso');
  document.hasFocus=()=>false;
  clicar('#novas-main');
  conferirLeitura();
  ok(chegouAoFim(painel) && $('#novas-main').hidden && !leituraPendente,'ir até a mensagem com a janela sem foco não confirma leitura');
  document.hasFocus=()=>true;
  conferirLeitura();
  painel.scrollTop=440;
  rolouChat('C2');
  ok(!leituraPendente,'rolar para cima cancela a leitura em andamento');
  painel.scrollTop=painel.scrollHeight;
  rolouChat('C2');
  await esperar(1650);
  ok(leu().length===1 && leu()[0].ts===lista[89].ts,'marca uma vez ao permanecer no fim da conversa');
  document.hasFocus=focoAnterior;
  D.config.expediente=null;
  D.config.fuso_extra='Asia/Tokyo';
  D.reunioes=[{titulo:'Virada',inicio_iso:'2026-07-07T23:30',fim_iso:hora('00:30')},
    {titulo:'Tarde',inicio_iso:hora('23:00'),fim_iso:'2026-07-09T01:30'}];
  data.setHours(21,5);
  const noite=agendaDoDia();
  ok(noite.reunioes[0].ini===noite.inicio && noite.reunioes[1].fim===noite.fim,'reuniões nos dois limites do dia');
  ok(noite.fecha===noite.fim && !noite.personalizado && sugestaoDia(noite).item,'há sugestões depois das 18h');
  ok(compararHora(Date.parse('2026-07-08T20:00Z')/1000).includes('09/07'),'dia seguinte no fuso extra');
  const meiaNoite=Date.parse('2026-07-08T00:00');
  ok(horaParalela(segundoFuso(),Date.parse('2026-07-08T20:00Z')/1000,meiaNoite/1000)==='05:00 +1','régua indica o dia seguinte no outro país');
  selecionar(null);
  ok($$('.hora-dia').length===25 && $('.dois-fusos') && $$('.hora-dia').at(-1).textContent.startsWith('24:00'),'linha do dia local completo com dois fusos');
  D.config.expediente=[22,6];
  ok(limitesDia().intervalos.length===2 && new Date(agendaDoDia().abre*1000).getHours()===22,'intervalo da noite atravessa a meia-noite');
  // De madrugada o turno ainda é o que começou ontem. O retorno é o turno desta noite.
  const [agendaAntes,reunioesAntes]=[D.agenda,D.reunioes];
  const noDia=(ts,h)=>new Date(ts*1000).getDate()===8 && new Date(ts*1000).getHours()===h;
  data.setHours(5,30);
  D.agenda={estado:'ok',atualizada:agora()};
  ok(noDia(proximoRetorno(),22) && noDia(loteDoDia(filaAgora()).ate,22) && retornosRapidos()[0].t==='Hoje às 22:00' &&
    opcoesAdiar({}).every(o=>o.t!=='Hoje às 14:00'),'fechar o turno de madrugada volta na mesma noite');
  ok(opcoesCobrar().map(o=>o.t).join('|')==='Daqui a 1 hora|Daqui a 3 horas|Hoje às 22:00|Amanhã às 22:00',
    'lembrar se ninguém responder também oferece o turno desta noite');
  ok(agendaDoDia().livres.reduce((s,[a,b])=>s+b-a,0)===1800,'tempo livre só do turno atual');
  data.setHours(5,57);
  ok(sugestaoDia(agendaDoDia()).motivo==='Confira o que fica para mais tarde.','fim do turno da madrugada');
  data.setHours(6,30);
  D.agenda.atualizada=agora();
  ok(sugestaoDia(agendaDoDia()).rotulo==='Fim do intervalo' && noDia(proximoRetorno(),22),'depois do turno sugere fechar o dia');
  data.setHours(23,57);
  D.agenda.atualizada=agora();
  D.reunioes=[];
  const turno=agendaDoDia();
  ok(turno.fecha===limitesDia().virada && sugestaoDia(turno).titulo!=='Fechar o dia' && new Date(proximoRetorno()*1000).getDate()===9,
    'turno da noite segue depois da meia-noite');
  ok(!opcoesCobrar().some(o=>o.t.startsWith('Hoje')),'já no turno, o lembrete não oferece um "Hoje" que é amanhã');
  data.setHours(21,0,0);
  const maisTarde=opcoesMaisTarde();
  ok(maisTarde.filter(o=>noDia(o.quando,22)).length===1 && maisTarde.some(o=>o.t==='Daqui a 1 hora'),'enviar mais tarde não repete o mesmo horário');
  data.setHours(21,59,30);
  ok(!opcoesMaisTarde().some(o=>o.t.startsWith('Hoje') || o.quando-agora()<120),'enviar mais tarde não oferece um horário a segundos de agora');
  data.setSeconds(0);
  D.config.expediente=null;
  data.setHours(0,40);
  ok(noDia(proximoRetorno(),9) && retornosRapidos()[0].t==='Hoje às 09:00','fechar o dia de madrugada volta na mesma manhã');
  data.setHours(10,0);
  ok(opcoesAdiar({}).some(o=>o.t==='Hoje às 14:00' && noDia(o.ate,14)),'de manhã dá para adiar para o início da tarde');
  data.setHours(15,0);
  ok(opcoesAdiar({}).some(o=>o.t==='Hoje às 18:00' && noDia(o.ate,18)),'à tarde dá para adiar para o fim do dia');
  data.setHours(21,5);
  Object.assign(D,{agenda:agendaAntes,reunioes:reunioesAntes});
  D.config.expediente=[22,6];
  D.config.fuso_extra='Cidade/Invalida';
  ok(!segundoFuso(),'fuso indisponível preserva o horário local');
  D.config.fuso_extra='';
  selecionar('lista:precisa');
  clicar('#rbody [data-it="anotar"]');
  ok(editorTarefa.open && edicaoTarefa.origem.ts===nova.ts && edicaoTarefa.origem.thread_ts===raiz.ts,'tarefa apontando para a marcação certa');
  ok($('#tarefa-texto').value==='Portal','aproveita o assunto da thread como título editável');
  const anotada={key:'local:portal',texto:'Revisar o portal',origem:edicaoTarefa.origem};
  clicar('#cancelar-tarefa');
  D.pessoais={[anotada.key]:anotada};
  selecionar('lista:tarefas');
  filtrar('#busca-fila','Revisar o portal');
  ok($('#rbody .pedido-vinculado')?.textContent.includes('Rui Campos'),'Tarefas ainda identifica quem espera uma resposta');
  clicar('#btn-painel');
  ok($('.item-fila.ativa .pedido-vinculado')?.textContent.includes('Ver pedido'),'o vínculo também fica no detalhe aberto na linha');
  clicar('.item-fila.ativa .pedido-vinculado');
  ok(UI.itemAgora===pedidos[0].key && $('.item-fila.ativa .resposta-fila'),'o vínculo abre o pedido certo fora do filtro');
  clicar('#btn-painel');
  D.pessoais={};
  D.config.expediente={de:9};
  ok(!limitesDia().personalizado,'configuração de horário inválida volta ao dia inteiro');
  D.config.expediente=null;
  D.dia={data:diaLocal(),respondidas:[{titulo:'Resposta de ontem',t:agora()}],prioridades:['local:1']};
  abrirEditorTarefa();
  data.setHours(24,0,0,0);
  clicar('#editor-tarefa [data-dia="0"]');
  ok(dataTarefa.value===diaLocal(),'Hoje usa a data do clique mesmo com o editor aberto desde ontem');
  clicar('#cancelar-tarefa');
  selecionar('dia');
  ok(!$('#main').textContent.includes('Resposta de ontem') && !noFoco({key:'local:1'}) && prazoInfo('2026-07-08').cls==='late','virada local antes da sincronização');
  const transicoes={
    'America/New_York':[[2,8,2],[10,1]],
    'Europe/Lisbon':[[2,29,1],[9,25]]
  }[fusoLocal()];
  if(transicoes){
    const [[mes,dia,salto],[mesFim,diaFim]]=transicoes;
    data.setFullYear(2026,mes,dia);
    data.setHours(0,5,0,0);
    let limites=limitesDia();
    ok(limites.fim-limites.inicio===23*3600 && !linhaDoDia(agendaDoDia()).includes('>'+horaCheia(salto)+'</span>'),'dia com 23 horas');
    AGD.picker={onde:'main',dia:0,hora:horaCheia(salto)};
    pintarEscolha();
    ok($('[data-x="agp-ok"]').disabled && $('#menu').textContent.includes('não existe'),'impede agendar mensagem na hora inexistente');
    AGD.picker=null; fecharPop('#menu'); $('#menu').classList.remove('largo');
    abrirEditorTarefa();
    $('#tarefa-texto').value='Conferir';
    clicar('#editor-tarefa [data-dia="0"]');
    horaTarefa.value=horaCheia(salto);
    clicar('#salvar-tarefa');
    ok(editorTarefa.open && $('#erro-tarefa').textContent.includes('não existe'),'recusa prazo durante o salto do relógio');
    clicar('#cancelar-tarefa');
    data.setDate(dia-1);
    D.config.expediente=[salto,18];
    ok(opcoesMaisTarde().find(o=>o.t.startsWith('Amanhã')).t.endsWith(horaCheia(salto+1)) && opcoesCobrar().at(-1).ate===retornoEm(),'opções rápidas mostram o horário real');
    D.config.expediente=null;
    data.setFullYear(2026,mesFim,diaFim);
    limites=limitesDia();
    ok(limites.fim-limites.inicio===25*3600 && (linhaDoDia(agendaDoDia()).match(/class="hora-dia/g)||[]).length===26,'dia com 25 horas');
  }
  window.Date=Real;
  // As operações abaixo passam pelo núcleo real sem iniciar a ponte ou acessar a conta.
  send=m=>{
    mensagens.push(m);
    if(['tarefa_salvar','tarefa_excluir','priorizar','adiar','dispensar','item','config','rascunho_chat'].includes(m.action)) enviarLocal(m);
  };
  const ate=async(fn,desc)=>{
    for(let n=0;n<100&&!fn();n++) await esperar(20);
    ok(fn(),desc+' '+$('#erro-tarefa').textContent);
  };
  selecionar('ajustes');
  clicar('[data-tema="grafite"]');
  await ate(()=>document.documentElement.style.colorScheme==='dark','tema grafite');
  clicar('[data-tema="claro"]');
  await ate(()=>document.documentElement.style.colorScheme==='light','tema claro');
  clicar('[data-exp="ajustar"]');
  await ate(()=>!!$('#exp-de'),'intervalo personalizado');
  clicar('[data-exp="dia"]');
  await ate(()=>!$('#exp-de') && !limitesDia().personalizado,'voltar ao dia inteiro');
  // Salva na pasta temporária do teste. Sem chamar o agente nem consultar as contas.
  abrirSecaoAjustes('conexoes');
  for(const tipo of ['api','gemini','claude']){
    clicar('#main [data-act="agente"]');
    if(tipo==='claude'){
      clicar('#agente-tipo input[value=api]');
      ok(modeloAgente.value==='teste' && urlAgente.value==='https://example.test/v1' && $('#modelo-leitura').value==='rapido' &&
        $('#modelo-escrita').value==='provedor/autor:1','ao voltar à API, a janela recupera o endereço e os modelos salvos');
    }
    clicar('#agente-tipo input[value="'+tipo+'"]');
    if(tipo==='api'){
      filtrar('#agente-modelo','teste');
      clicar('#agente-modelos summary');
      filtrar('#modelo-leitura','rapido');
      filtrar('#modelo-escrita',' provedor/autor:1 ');
      urlAgente.value='http://example.test/v1'; clicar('#salvar-agente');
      await ate(()=>editorAgente.open && erroAgente.textContent.includes('HTTPS') && cfg().agente.tipo==='claude','uma URL remota sem HTTPS mantém a escolha anterior');
      urlAgente.value='https://example.test/v1/';
    }else ok(!modeloAgente.value && modelosFuncao.every(campo=>!campo.value),'os modelos da API não passam para '+tipo);
    clicar('#salvar-agente');
    await ate(()=>!editorAgente.open && cfg().agente.tipo===tipo,'salvou o agente '+tipo);
    if(tipo==='api'){
      ok(cfg().agente.modelo==='teste' && cfg().agente.url==='https://example.test/v1','a janela usa a configuração validada pelo núcleo');
      const m=cfg().agente.modelos;
      ok(m?.leitura==='rapido' && m.escrita==='provedor/autor:1' && Object.keys(m).length===2,'o núcleo salvou só as funções preenchidas');
    }
  }
  selecionar('lista:tarefas');
  clicar('.nova-tarefa');
  const antesDeSalvar=mensagens.length;
  clicar('#salvar-tarefa');
  ok(editorTarefa.open && $('#erro-tarefa').textContent && !mensagens.slice(antesDeSalvar).some(m=>m.action==='tarefa_salvar'),'tarefa sem título não salva');
  filtrar('#tarefa-texto','Revisar proposta <teste>');
  filtrar('#tarefa-passo','Ligar para a Lúcia');
  const wk=document.documentElement.classList.contains('webkitgtk');
  ok(wk===!!window.webkit?.messageHandlers?.fio && dataTarefa.classList.contains('vazio')===wk && horaTarefa.classList.contains('vazio')===wk,
    'sem prazo esconde a data falsa do campo só no WebKitGTK');
  dataTarefa.classList.toggle('vazio',!wk);
  dataTarefa.dispatchEvent(new FocusEvent('focusout'));
  ok(dataTarefa.classList.contains('vazio')===wk,'sair do campo de data refaz a marca (data pela metade não dispara input)');
  clicar('#editor-tarefa [data-dia="1"]');
  ok(!dataTarefa.classList.contains('vazio'),'a data escolhida aparece no campo');
  const amanha=dataTarefa.value;
  horaTarefa.value='13:25';
  clicar('#tarefa-foco');
  render(D);
  ok($('#tarefa-passo').value==='Ligar para a Lúcia','sincronização não apaga a edição');
  clicar('#salvar-tarefa');
  await ate(()=>!editorTarefa.open && tarefasPessoais().length===1,'criar tarefa pessoal');
  const pessoal=tarefasPessoais()[0];
  ok(pessoal.prazo===amanha+'T13:25' && noFoco(pessoal) && !pessoal.origem && !D.slack_ok,'prazo e foco salvos offline');
  ok(filaAgora()[0].grupo==='Foco de hoje' && filaAgora()[0].pi.grupo==='Amanhã','prioridade não altera o prazo');
  ok(!$('#main teste') && !$('#main [data-it="abrir"]'),'título escapado e sem ação de chat para tarefa avulsa');
  selecionar(null);
  ok(agendaDoDia().prioridades.length===1 && paraFechar(filaAgora()).length===1,'prioridade no planejamento e no fechamento');
  selecionar('lista:tarefas');
  filtrar('#busca-fila','lucia');
  ok($$('.item-fila').length===1,'busca pelo próximo passo');
  filtrar('#busca-fila','');
  clicar('.texto-fila'); clicar('#rbody [data-it="editar-tarefa"]');
  filtrar('#tarefa-texto','Enviar a proposta');
  clicar('#editor-tarefa [data-dia=""]');
  clicar('#salvar-tarefa');
  await ate(()=>!editorTarefa.open && tarefasPessoais()[0].texto==='Enviar a proposta','editar no lugar');
  ok(!tarefasPessoais()[0].prazo && tarefasPessoais()[0].key===pessoal.key,'tirar prazo sem duplicar');
  clicar('#rbody [data-it="foco"]');
  await ate(()=>!noFoco(pessoal),'desmarcar o foco');
  // de ponta a ponta, na tarefa que você criou: o número vem do núcleo
  clicar('#rbody [data-op="abrir"]');
  { const c=$('.campo-item'); c.value='Juntar os números'; c.dispatchEvent(new Event('input',{bubbles:true})); tecla(c,'Enter'); tecla($('.campo-item'),'Escape'); }
  await ate(()=>tarefasPessoais()[0].itens?.[0]?.id===1,'o item criado volta guardado');
  clicar('#rbody .marca-item');
  await ate(()=>D.pessoais[pessoal.key].itens[0].feito && !D.pessoais[pessoal.key].itens[0].provisorio,'marcar o item é guardado');
  clicar('.marcar-fila'); await esperar(720);
  clicar('[data-act="concluidas"]');
  ok(!tarefasAbertas().length && $('.item-fila.fechada'),'concluída fica no histórico');
  filtrar('#q','proposta lucia');
  ok(!$('#list [data-x="buscar-q"]') && $('.achado'),'busca local pelo próximo passo sem Slack');
  clicar('[data-act="achar-concluida"]');
  ok($('.item-fila.fechada.achado-ativo') && !tarefasAbertas().length,'a busca encontra o histórico sem reabrir a tarefa');
  clicar('.item-fila.fechada .feita[data-desfazer]');
  filtrar('#busca-fila','');
  await ate(()=>tarefasAbertas().length===1,'reabrir do histórico');
  clicar('.texto-fila'); clicar('#rbody [data-it="editar-tarefa"]'); clicar('#excluir-tarefa');
  ok(editorTarefa.open && tarefasPessoais().length===1,'exclusão pede confirmação');
  clicar('#excluir-tarefa');
  await ate(()=>!editorTarefa.open && !tarefasPessoais().length,'excluir tarefa');
  abrirChat('G1',{thread:raiz.ts,foco:false});
  clicar('#tmsgs .msg:last-child [data-mact="tarefa"]');
  clicar('#salvar-tarefa');
  await ate(()=>!editorTarefa.open && !!$('#tmsgs .ref-fila'),'tarefa na thread sem seguir a conversa');
  clicar('[data-rtab="claude"]');
  ok($('.pendencias-locais [data-ir-item]').dataset.irItem===tarefasPessoais()[0].key,'a tarefa pessoal fica acessível no painel da thread sem acompanhamento');
  ok($('.pendencias-locais .quando').getBoundingClientRect().width>155,'o prazo no painel ocupa a largura do texto');
  ok($('#rbody [data-resumir]').dataset.raiz===raiz.ts && $('#rbody [data-seguir-thread]'),'resumo e acompanhamento apontam para a thread aberta');
  clicar('[data-rtab="thread"]');
  clicar('#tmsgs .msg:last-child [data-mact="tarefa"]');
  ok(!editorTarefa.open && tarefasPessoais().length===1 && UI.itemAgora===tarefasPessoais()[0].key,'segundo clique encontra a tarefa original');
  clicar('#rbody .origem-fila');
  ok(UI.thread.ts===raiz.ts && $('#tmsgs .msg.flash[data-ts="'+nova.ts+'"]'),'volta exata para a resposta');
  // Três caixas digitadas e trocadas antes do fim do intervalo de gravação.
  filtrar('#resp-thread','Vou revisar os valores da implantação.');
  filtrar('#resp-main','Mensagem geral <anexo>');
  abrirChat('D1',{foco:false});
  filtrar('#resp-main','Oi @Ana Prado, vamos revisar?');
  UI.comp.main.mencoes={'Ana Prado':'U1'};
  digitou('main');
  selecionar('lista:rascunhos');
  ok($$('.linha-rascunho').length===3 && !$('#main anexo'),'texto e thread separados mesmo na troca instantânea');
  await ate(()=>Object.values(COMP).every(c=>!c.edicao),'o núcleo confirmou os rascunhos');
  // A sincronização abaixo relê o estado gravado pelo núcleo em perfil temporário.
  const antesRasc=D.rascunhos;
  send({action:'config',mudancas:{texto:'normal'}});
  await ate(()=>D.rascunhos!==antesRasc && listaRascunhos().length===3,'três rascunhos gravados offline');
  filtrar('#q','implantacao');
  ok($('.achado[data-thread]') && !$('#list anexo'),'busca de rascunho na thread');
  clicar('.achado[data-abrir="G1"][data-thread]');
  ok(UI.thread.ts===raiz.ts && $('#resp-thread').value.includes('implantação') && $('#resp-main').value==='Mensagem geral <anexo>','retomar na thread exata');
  selecionar('lista:rascunhos');
  clicar('.linha-rascunho [data-abrir="D1"]');
  ok(UI.comp.main.mencoes['Ana Prado']==='U1','preserva menção escolhida ao retomar');
  selecionar('lista:rascunhos');
  clicar('[data-descartar="c:G1"]');
  ok(listaRascunhos().length===3,'descarte precisa de segundo clique');
  clicar('[data-descartar="c:G1"]');
  await ate(()=>listaRascunhos().length===2,'descarte afeta só a caixa escolhida');
  ok(!mensagens.some(m=>/enviar|^agendar$|editar_msg|analisar|rascunhar|perguntar|resumir|reler|seguir/.test(m.action)),'sem envio nem Claude automáticos');
  // A partir daqui nem as ações locais saem da simulação.
  const pedidosSimulados=[];
  send=m=>{ if(escritaSlack.permitida(m)) pedidosSimulados.push(m); };
  // Simula só a origem do evento, durante um único clique e sem acesso à ponte.
  const cliqueSlack=s=>{
    const botao=typeof s==='string'?$(s):s, nativo=cliqueNativo;
    if(!botao) throw Error('Faltou '+s);
    try{ cliqueNativo=e=>e.target===botao; botao.click(); }
    finally{ cliqueNativo=nativo; }
  };
  for(const action of ['enviar_chat','agendar','desagendar','editar_msg','apagar_msg','reagir']) send({action,confirmado:true});
  ok(!pedidosSimulados.length,'a confirmação no conteúdo não autoriza uma escrita no Slack');
  D.slack_ok=true;
  abrirChat('D1',{foco:false});
  clicar('#comp-main [data-x="mais-tarde"]');
  const agendamentoAberto=$('#menu button');
  abrirChat('G1',{thread:raiz.ts,foco:false});
  filtrar('#resp-main','Texto de outro projeto');
  cliqueSlack(agendamentoAberto); cliqueSlack(agendamentoAberto);
  ok(!pedidosSimulados.some(m=>m.action==='agendar'),'um menu antigo não agenda na conversa nova');
  abrirChat('D1',{foco:false});
  tecla($('#resp-main'),'Enter');
  $('#resp-main').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true,cancelable:true}));
  clicar('#env-main');
  await enviar('main');
  ok(!pedidosSimulados.some(m=>m.action==='enviar_chat'),'Enter e Ctrl+Enter no texto, clique sintético e chamada direta não enviam');
  cliqueSlack('#env-main'); await esperar(0);
  const envio=pedidosSimulados.find(m=>m.action==='enviar_chat');
  ok(envio.confirmado===true && envio.texto.includes('<@U1>') && envio.channel==='D1','envio simulado usa a menção e o destino certos');
  ok(!escritaSlack.permitida(envio),'cada clique autoriza um único envio');
  filtrar('#resp-main','Outra ideia');
  window.__resultado({acao:'enviar_chat',pedido:envio.pedido,ok:true});
  ok($('#resp-main').value==='Outra ideia','confirmação tardia não apaga a próxima mensagem');
  clicar('#comp-main [data-x="mais-tarde"]');
  $$('#menu button').at(-1).click();
  filtrar('#resp-main','Texto revisto');
  cliqueSlack('[data-x="agp-ok"]');
  ok(!pedidosSimulados.some(m=>m.action==='agendar'),'horário personalizado não agenda um texto que mudou');
  clicar('#comp-main [data-x="mais-tarde"]');
  cliqueSlack('#menu button');
  clicar('#menu button');
  ok($('#menu button').textContent.includes('Agendar') && !pedidosSimulados.some(m=>m.action==='agendar'),'escolher um horário e um clique sintético não agendam');
  cliqueSlack($$('#menu button')[1]);
  ok(!$('#menu button').dataset.armado && $$('#menu button')[1].dataset.armado,'ao escolher outro horário só ele aguarda confirmação');
  cliqueSlack('#menu button');
  cliqueSlack('#menu button');
  const agenda=pedidosSimulados.find(m=>m.action==='agendar');
  ok(agenda.confirmado===true && agenda.texto==='Texto revisto','agendar confirma o texto revisto');
  filtrar('#resp-main','Mudei de ideia mais uma vez');
  window.__resultado({acao:'agendar',pedido:agenda.pedido,id:'AG1',ok:true});
  ok($('#resp-main').value==='Mudei de ideia mais uma vez','confirmação tardia de agendamento preserva edição');
  D.agendadas.itens.push({id:'AG2',channel:'G1',thread_ts:raiz.ts,post_at:agora()+7200,text:'Reunião adiada'});
  selecionar('lista:rascunhos');
  cliqueSlack('[data-x="desagendar"][data-id="AG2"]');
  clicar('[data-x="desagendar"][data-id="AG2"]');
  ok(!pedidosSimulados.some(m=>m.action==='desagendar'),'cancelamento não é automático');
  cliqueSlack('[data-x="desagendar"][data-id="AG2"]');
  ok(pedidosSimulados.at(-1).action==='desagendar' && pedidosSimulados.at(-1).confirmado===true,'confirma cancelar a agendada selecionada');
  window.__resultado({acao:'desagendar',channel:'G1',id:'AG2',ok:true});
  clicar('#toast [data-ti]');
  ok(UI.thread.ts===raiz.ts && $('#resp-thread').value.endsWith('Reunião adiada') && $('#resp-thread').value.startsWith('Vou revisar'),'recupera o texto no destino original sem apagar rascunho');
  const threadC=UI.comp.thread;
  salvarRascunho(threadC);
  const rev=threadC.edicao.revisao;
  window.__resultado({acao:'rascunho_chat',key:'t:G1:'+raiz.ts,revisao:rev,ok:false});
  ok(threadC.erroSalvar && $('#resp-thread').value.includes('Reunião adiada'),'falha ao salvar conserva texto em memória');
  clicar('#toast [data-ti]');
  ok(pedidosSimulados.at(-1).revisao===rev && pedidosSimulados.at(-1).action==='rascunho_chat','tenta salvar novamente sem enviar');
  D.estilo={guia:'Seja breve.',atualizado:agora()-3600,n_mensagens:120};
  selecionar('estilo');
  const campoGuia=$('#guia');
  filtrar('#guia','Seja breve. Use frases curtas.');
  render(D);
  ok($('#guia')===campoGuia && $('#meta-guia').textContent.endsWith('Editado por você'),'editar o guia mostra a marca sem refazer o campo');
  {
    const edicoes=()=>pedidosSimulados.filter(m=>m.action==='estilo_editar').map(m=>m.guia);
    filtrar('#guia','Sem emojis.');
    abrirConsulta();
    ok(edicoes().join('|')==='Sem emojis.','abrir a consulta já salva a última edição do guia');
    dialogoConsulta.close();
    filtrar('#guia','Só minúsculas.');
    selecionar('ajustes');
    ok(edicoes().join('|')==='Sem emojis.|Só minúsculas.','trocar de tela salva o guia imediatamente e uma única vez');
    selecionar('estilo');
    filtrar('#guia','  '); $('#guia').blur();
    ok(edicoes().length===2,'sair do guia em branco preserva o último texto salvo');
  }
  // Texto para o Slack: & < > escapados; menções, canais e links continuam sequências do Slack.
  ok(paraSlack('a < b & c > d @Ana Prado <https://x.com/?a=1&b=2|R&D> <#C1|geral> @here',{'Ana Prado':'U1'})===
    'a &lt; b &amp; c &gt; d <@U1> <https://x.com/?a=1&amp;b=2|R&amp;D> <#C1|geral> <!here>','envio escapa o texto e mantém menções e links');
  const editada=textoEditavel('List&lt;String&gt; &amp;&amp; <@U1|Ana Prado> <https://x.com|doc>');
  ok(paraSlack(editada.texto,editada.mapa,editada.seqs)==='List&lt;String&gt; &amp;&amp; <@U1> <https://x.com|doc>','salvar uma edição devolve o que não mudou');
  const semMudar=t=>{ const e=textoEditavel(t); return paraSlack(e.texto,e.mapa,e.seqs); };
  ok(['veja <https://x.com/a|fluxo A -&gt; B> depois','<https://x.com|a &lt; b>','código `&lt;!here&gt;` e `&lt;@U1&gt;` no exemplo']
    .every(t=>semMudar(t)===t),'salvar sem mudar não quebra link com > e não transforma texto citado em @here ou menção');
  const comLink=textoEditavel('ver <https://x.com|doc>');
  ok(paraSlack(comLink.texto.replace('|doc','|docs'),comLink.mapa,comLink.seqs)==='ver <https://x.com|docs>','mudar o rótulo de um link na edição mantém o link');
  ok(textoCopiar('ver <https://x.com|doc> com <@U1|Ana Prado> em <#C1|geral>\n&amp;lt;b&amp;gt;')==='ver doc (https://x.com) com @Ana Prado em #geral\n&lt;b&gt;',
    'copiar tira a marcação, mantém o endereço e decodifica uma vez');
  const emojisAntes=ESC.emojis;
  ESC.emojis={partyparrot:'https://x.com/p.png', shipit:'alias:rocket'};
  ok(textoPlano('deploy às 10:30:00 :partyparrot: :shipit: :tada: :constructor: :naoexiste:')==='deploy às 10:30:00 🚀 🎉 :constructor: :naoexiste:' &&
    textoPlano(':partyparrot:')===':partyparrot:','texto plano troca o código pelo emoji e tira o de imagem');
  ESC.emojis=emojisAntes;
  ok(['fotos.zip','livro.epub','config.yml','pacote.tar.gz'].every(abrivel) && !['setup.exe','desenho.svg','pagina.html','x.sh'].some(abrivel),
    'download oferece Abrir para compactados e visualizadores, não para programas nem páginas');
  const euAntes=D.me; D.me={userId:'U0',nomeCompleto:'Lucas'};
  for(const [quem,frase] of [['Lucas','Rui pediu a você: enviar'],['Bia Lima','Rui pediu à Bia: enviar'],['Caio Reis','Rui pediu a Caio: enviar']]){
    const d=document.createElement('div'); d.innerHTML=esperaLinha({quem,tarefa:'Enviar',desde:agora()-600,oks:['z']},'Rui Campos',{nome:'Rui Campos'});
    ok(d.textContent.replace(/\s+/g,' ').includes(frase),'na página da pessoa, '+frase+' · '+quem+' · '+d.textContent.trim()); }
  D.me=euAntes;
  ok(fmtSlack('&gt; *Nota:* _amanhã_')==='<span class="cit"><b>Nota:</b> <i>amanhã</i></span>','negrito e itálico dentro da citação');
  {
    // listas e parágrafos como o Slack mostra
    const caixa=document.createElement('div'); caixa.className='body'; document.body.append(caixa);
    caixa.innerHTML=fmtSlack('Oi\n\n• *um* &amp; dois\n    ◦ dentro\n\n1. a\n2. b\n- só texto\n```\n• código\n```\nfim');
    const lst=$$('.lst',caixa);
    ok(lst.length===4 && lst[1].getBoundingClientRect().left-lst[0].getBoundingClientRect().left===26 && $$('.vao',caixa).length===2 &&
      $('.vao',caixa).offsetHeight===8 && $('pre',caixa).textContent==='• código\n' && caixa.textContent.includes('- só texto'),'lista, níveis e respiro de parágrafo: '+caixa.innerHTML);
    caixa.innerHTML=fmtSlack('a\nb'); const alto=caixa.offsetHeight;
    caixa.innerHTML=fmtSlack('a\n\nb'); ok(caixa.offsetHeight-alto===8,'a linha em branco é menor que uma linha de texto');
    ok(fmtSlack('• x',true)==='• x','numa linha só, sem blocos'); caixa.remove();
    ok(emListas('- a\n  - b\n* c\n•\n1. d\n```\n- e\n```\n-f')==='• a\n    ◦ b\n• c\n1. d\n```\n- e\n```\n-f','o traço vira o marcador do Slack, menos no código: '+emListas('- a\n  - b\n* c\n•\n1. d\n```\n- e\n```\n-f'));
    // digitando
    const ta=document.createElement('textarea'); ta.className='edt'; document.body.append(ta); ta.focus();
    const digita=t=>{ for(const x of t) if(x==='\n'||x==='\t'||x==='\b'){ const e=new KeyboardEvent('keydown',{key:{'\n':'Enter','\t':'Tab','\b':'Backspace'}[x],bubbles:true,cancelable:true}); if(ta.dispatchEvent(e) && x==='\n') document.execCommand('insertText',false,'\n'); }
      else{ ta.setRangeText(x,ta.selectionStart,ta.selectionEnd,'end'); ta.dispatchEvent(new InputEvent('input',{inputType:'insertText',data:x,bubbles:true})); } };
    digita('oi - tudo\n- um\ndois\n\tdentro\n\n');
    ok(ta.value==='oi - tudo\n• um\n• dois\n    ◦ dentro\n• ','hífen e espaço no começo da linha, Enter e Tab: '+JSON.stringify(ta.value));
    digita('\nfim'); ok(ta.value.endsWith('    ◦ dentro\nfim'),'Enter num item vazio sai da lista: '+JSON.stringify(ta.value));
    ta.value=''; digita('1. a\nb'); ok(ta.value==='1. a\n2. b','a numerada continua a conta: '+ta.value);
    ta.value=''; digita('- \b'); ok(ta.value==='','Backspace depois do marcador tira o marcador');
    ta.value=''; digita('```\n- a'); ok(ta.value==='```\n- a','no código, o hífen fica'); ta.remove();
  }
  ok(fmtSlack('*_negrito e itálico_*')==='<b><i>negrito e itálico</i></b>' && fmtSlack('_*x*_')==='<i><b>x</b></i>' &&
    fmtSlack('~*x*~')==='<s><b>x</b></s>' && fmtSlack('meu_arquivo_de_config')==='meu_arquivo_de_config','marcas uma dentro da outra sem sobrar sublinhado');
  ok(textoPlano('*Atenção*: revisa o `config.yml` ~ignora a de ontem~ e _obs:_ sem *_ênfase_*')==='Atenção: revisa o config.yml ignora a de ontem e obs: sem ênfase' &&
    textoPlano('o build quebra quando count < 0 ou > 10')==='o build quebra quando count < 0 ou > 10' &&
    textoPlano('quando count &lt; 0 ou &gt; 10')==='quando count < 0 ou > 10' &&
    textoPlano('<!subteam^S01|@design> e <!subteam^S02> e <!channel>: <https://x.com|doc> e __init__')==='@design e @grupo e @channel: doc e __init__',
    'texto plano tira a marcação do Slack e mantém o < e o > da pessoa');
  ok(textoPlano('2 * 3 = 6 e 4 * 5')==='2 * 3 = 6 e 4 * 5' && textoPlano('a * b * c')==='a * b * c' && textoPlano('use _ e _ aqui')==='use _ e _ aqui' &&
    textoPlano('x ~ y ~ z')==='x ~ y ~ z' && fmtSlack('2 * 3 = 6 e 4 * 5')==='2 * 3 = 6 e 4 * 5' && fmtSlack('*a* e _b_')==='<b>a</b> e <i>b</i>',
    'marca solta entre espaços (uma conta) não é formatação');
  ok(['grin','heart_hands','one','arrow_forward','brown_heart','smiling_face_with_3_hearts'].every(n=>EMOJI[n]),'emojis padrão comuns na tabela');
  ok(erroSlack('is_archived')==='A conversa foi arquivada.' && erroSlack('o Slack não está conectado')==='O Slack não está conectado.' &&
    erroSlack('')==='Confira a conexão.','erros do Slack em português simples');
  // o relógio já é o de verdade aqui: hoje às 15:00 e daqui a 3 dias às 09:00
  const pausaHoje=new Real(); pausaHoje.setHours(15,0,0,0);
  const pausaDepois=new Real(pausaHoje); pausaDepois.setDate(pausaDepois.getDate()+3); pausaDepois.setHours(9,0,0,0);
  const semana=['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
  ok(frasePausa(pausaHoje/1000).endsWith('sozinho às 15:00.') &&
    frasePausa(pausaDepois/1000).endsWith('sozinho '+semana[pausaDepois.getDay()]+' às 09:00.'),'limite do plano que volta em outro dia mostra o dia');
  ok(!arquivosHTML({ts:'1',arquivos:[{id:'F9',nome:'x',tipo:'<img src=x>'}]}).includes('<IMG') &&
    !anexosHTML({anexos:[{titulo:'Relatório',link:'file:///etc/passwd'}]}).includes('data-url') &&
    anexosHTML({anexos:[{titulo:'PR',link:'https://x.com/pr/1'}]}).includes('data-url'),'tipo de arquivo escapado e link de anexo só da web');
  const quebradas=document.createElement('div');
  quebradas.innerHTML=avatar('data:image/png;base64,AAAA','Ana Prado')+anexosHTML({anexos:[{titulo:'Foto',imagem:'data:image/png;base64,AAAA'}]});
  document.body.append(quebradas);
  for(let n=0;n<50 && quebradas.querySelector('img');n++) await esperar(20);
  ok(quebradas.querySelector('.av').textContent==='AP' && !quebradas.querySelector('img'),'foto que não carrega vira iniciais ou some, sem onerror no HTML');
  quebradas.remove();
  // Conversa guardada: ir a uma mensagem nova espera a leitura, e a leitura sem ligação com o guardado não deixa buraco.
  const b9=1783600000, ms9=(a,z)=>Array.from({length:z-a},(_,j)=>({ts:(b9+a+j)+'.000100',user:'U1',userName:'Ana Prado',text:'Mensagem '+(a+j)}));
  CH.C9={mensagens:ms9(0,50),mais:true};
  abrirChat('C9',{msg:(b9+2010)+'.000100',foco:false});
  ok(UI.irMsg && CH.C9.carregando,'ir a uma mensagem mais nova que a guardada espera a leitura');
  const nova9=ms9(2000,2050);
  nova9[5]={ts:nova9[5].ts,user:'U2',userName:'Bia Nunes',sistema:'entrou no canal',text:''};
  window.__chat({channel:'C9',ok:true,mais:true,mensagens:nova9});
  ok(CH.C9.mensagens.length===50 && CH.C9.mensagens[0].ts===nova9[0].ts && CH.C9.mais && !UI.irMsg && $('#msgs .msg.flash'),
    'a leitura nova acha a mensagem sem deixar buraco no histórico');
  const sis=$('#msgs .msg.sis'), letra=document.createRange();
  letra.setStart(sis.firstChild,0); letra.setEnd(sis.firstChild,1);
  ok(Math.abs(letra.getBoundingClientRect().left-$('#msgs .msg:not(.sis) > .tx').getBoundingClientRect().left)<1.5,'entrou no canal alinhado ao texto das mensagens');
  ok($('#chead [data-seguir]').textContent==='Acompanhar com o Claude','rótulo do botão com um espaço só');
  filtrar('#resp-main','Pode ser <amanhã>');
  cliqueSlack('#env-main'); await esperar(0);
  const envio9=pedidosSimulados.filter(m=>m.action==='enviar_chat').at(-1), ts9=(b9+2100)+'.000100';
  ok(envio9.channel==='C9' && envio9.texto==='Pode ser &lt;amanhã&gt;','o envio escapa os sinais');
  window.__resultado({acao:'enviar_chat',pedido:envio9.pedido,ok:true,ts:ts9});
  ok(ENVIOS[envio9.pedido] && $('#msgs .msg.pend'),'a mensagem enviada continua à vista até a releitura');
  window.__chat({channel:'C9',ok:true,mais:true,leve:true,mensagens:[...nova9.slice(20),{ts:ts9,user:'U0',userName:'Lucas',eu:true,text:'Pode ser &lt;amanhã&gt;'}]});
  ok(!ENVIOS[envio9.pedido] && !$('#msgs .msg.pend') && $$('#msgs .msg').at(-1).textContent.includes('Pode ser <amanhã>'),'a releitura troca a bolha pela mensagem');
  // Voltar a uma conversa guardada mostra o guardado na hora; a ida a uma mensagem que já está nele não espera a leitura.
  selecionar(null);
  abrirChat('C9',{msg:nova9[10].ts,foco:false});
  ok(CH.C9.carregando && !$('#msgs').textContent.includes('Carregando a conversa') && $$('#msgs .msg').length>=50 &&
    !UI.irMsg && $(`#msgs .msg.flash[data-ts="${nova9[10].ts}"]`),'conversa guardada abre na hora e já vai à mensagem');
  window.__chat({channel:'C9',ok:true,mais:true,leve:true,mensagens:CH.C9.mensagens.slice(-30)});
  {
    const ultima=()=>$$('#msgs .msg').at(-1);
    comecarEdicao(acharMsg(ultima()));
    filtrar('#edit-main','Pode ser hoje');
    tecla($('#edit-main'),'Enter'); clicar('[data-edsalvar="main"]');
    ok(!pedidosSimulados.some(m=>m.action==='editar_msg') && UI.editando,'Enter na edição e clique sintético não salvam');
    cliqueSlack('[data-edsalvar="main"]');
    ok(pedidosSimulados.at(-1).action==='editar_msg' && pedidosSimulados.at(-1).ts===ts9 &&
      pedidosSimulados.at(-1).confirmado===true && !UI.editando,'Salvar confirma apenas a edição escolhida');
    ultima().querySelector('[data-mact="mais"]').click();
    const apagar=$$('#menu button').find(b=>b.textContent.includes('Apagar mensagem'));
    cliqueSlack(apagar); apagar.click();
    ok(!pedidosSimulados.some(m=>m.action==='apagar_msg') && ultima().dataset.ts===ts9,'só armar a exclusão não apaga');
    cliqueSlack(apagar);
    ok(pedidosSimulados.at(-1).action==='apagar_msg' && pedidosSimulados.at(-1).confirmado===true &&
      pedidosSimulados.at(-1).ts===ts9 && ultima().dataset.ts!==ts9,'só o segundo clique apaga a mensagem');
    const envios=()=>pedidosSimulados.filter(m=>m.action==='enviar_chat'), antes=envios().length;
    porRascunho(UI.comp.main,'Segue a planilha',{},true);
    clicar('#env-main');
    ok(!UI.comp.main.armado && envios().length===antes,'um clique sintético nem confirma a revisão da IA');
    cliqueSlack('#env-main');
    ok(UI.comp.main.armado && envios().length===antes,'o texto da IA aguarda a revisão');
    ok(!$('#env-main').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',repeat:true,bubbles:true,cancelable:true})),
      'manter Enter pressionado não confirma a revisão da IA');
    adicionarArquivos('main',[new File(['1,2'],'teste.csv')]);
    ok(!UI.comp.main.armado && envios().length===antes,'anexar um arquivo exige nova revisão');
    cliqueSlack('#env-main'); clicar('#env-main');
    ok(envios().length===antes && !UI.comp.main.enviando,'o arquivo fica aguardando o clique de confirmação');
    cliqueSlack('#env-main');
    await ate(()=>envios().length===antes+1,'envia o anexo após a confirmação');
    const enviado=envios().at(-1);
    ok(enviado.confirmado===true && enviado.arquivos[0].nome==='teste.csv' && enviado.texto==='Segue a planilha' &&
      enviado.channel==='C9','o envio leva apenas o texto, o destino e o anexo revistos');
    window.__resultado({acao:'enviar_chat',pedido:enviado.pedido,ok:true,ts:ts9});
  }
  // Soltar um link ou uma imagem fora de um campo de texto não faz nada; num campo de texto, o texto entra.
  const soltar=(tipo,alvo)=>{
    const ev=new MouseEvent(tipo,{bubbles:true,cancelable:true});
    Object.defineProperty(ev,'dataTransfer',{value:{types:['text/uri-list','text/plain'],dropEffect:'copy'}});
    alvo.dispatchEvent(ev); return ev;
  };
  ok(soltar('dragover',$('#msgs')).dataTransfer.dropEffect==='none' && soltar('dragover',$('#msgs')).defaultPrevented && soltar('drop',$('#msgs')).defaultPrevented &&
    !soltar('dragover',$('#resp-main')).defaultPrevented && !soltar('drop',$('#resp-main')).defaultPrevented,
    'link solto fora de um campo de texto não troca a página');
  // Arquivo baixado: "Abrir" só para documento, imagem ou mídia; programa e atalho só na pasta.
  const acoesBaixado=nome=>{ window.__resultado({acao:'baixar',ok:true,nome,caminho:'/tmp/Downloads/'+nome}); return $$('#toast [data-ti]').map(b=>b.textContent).join('|'); };
  ok(acoesBaixado('relatorio.PDF')==='Abrir|Mostrar na pasta' && acoesBaixado('foto.jpeg')==='Abrir|Mostrar na pasta' &&
    acoesBaixado('instalar.exe')==='Mostrar na pasta' && acoesBaixado('fatura.pdf.exe. ')==='Mostrar na pasta' &&
    acoesBaixado('atalho.lnk')==='Mostrar na pasta' && acoesBaixado('script.sh')==='Mostrar na pasta' && acoesBaixado('LEIAME')==='Mostrar na pasta',
    'arquivo baixado só oferece abrir quando é documento ou imagem');
  clicar('#toast [data-ti]');
  ok(pedidosSimulados.at(-1).action==='abrir_arquivo' && pedidosSimulados.at(-1).pasta===true,'programa baixado só aparece na pasta');
  Object.assign(ESC,{pedido:true,carregado:false});
  window.__escrita({ok:false});
  const pedidosEscrita=()=>pedidosSimulados.filter(m=>m.action==='escrita').length, escritaAntes=pedidosEscrita();
  ok(!ESC.pedido && !ESC.carregado,'sem o Slack a resposta vazia libera o pedido de pessoas e emojis');
  render(D);
  ok(ESC.pedido && pedidosEscrita()===escritaAntes+1,'com o Slack conectado o Fio pede de novo');
  window.__escrita({usuarios:ESC.usuarios,emojis:ESC.emojis});
  const escritaLida=pedidosEscrita();
  render(D);
  ESC.t-=3601e3;
  render(D);
  ok(pedidosEscrita()===escritaLida+1 && ESC.pedido,'depois de uma hora o Fio lê de novo as pessoas e os emojis do espaço');
  window.__escrita({usuarios:ESC.usuarios,emojis:ESC.emojis});
  const lote={};
  for(let j=0;j<320;j++) lote['FT'+j]='data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  window.__imagens(lote);
  ok(IMG.FT319 && !IMG.FT0 && Object.keys(IMG).length<=300+$$('.img[data-fid]').length,'guarda só as últimas 300 miniaturas');
  // thread longa (o número é o do Slack), reação com tom de pele, imagem ampliada e envio que demorou
  abrirChat('G1',{thread:raiz.ts,foco:false});
  const tom={...nova,ts:'1783509950.000001',reacoes:[{nome:'+1::skin-tone-3',n:1,eu:true,quem:['Lucas']}],
    arquivos:[{id:'FG1',nome:'tela.png',imagem:true,thumb:'http://t/480',grande:'http://t/1024',largura:480,altura:300}]};
  thread([{...raiz,respostas:250},tom]);
  ok($('#tmsgs .day').textContent==='250 respostas','thread longa mostra quantas respostas tem no Slack');
  // janela escondida ou minimizada: a ponte para de reler a conversa e a thread a cada 6 s
  const vivos=()=>pedidosSimulados.filter(m=>m.action==='chat_vivo').at(-1).abertos;
  Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});
  document.dispatchEvent(new Event('visibilitychange'));
  const vivosEscondida=vivos(), leiturasEscondida=pedidosSimulados.filter(m=>m.action==='abrir_chat').length;
  delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
  ok(!vivosEscondida.length && vivos().some(a=>a.channel==='G1' && a.thread_ts===raiz.ts) &&
    pedidosSimulados.slice(-4).some(m=>m.action==='abrir_chat' && m.thread_ts===raiz.ts) &&
    pedidosSimulados.filter(m=>m.action==='abrir_chat').length>leiturasEscondida,'janela escondida para de reler a conversa aberta e relê ao aparecer');
  clicar('#tmsgs [data-reacao="+1::skin-tone-3"]');
  ok(!pedidosSimulados.some(m=>m.action==='reagir'),'clique sintético não tira a reação');
  cliqueSlack('#tmsgs [data-reacao="+1::skin-tone-3"]');
  const reacao=pedidosSimulados.at(-1);
  ok(reacao.action==='reagir' && reacao.confirmado===true && reacao.nome==='+1::skin-tone-3' && reacao.tirar,'tirar a reação com tom de pele usa o nome exato');
  // a última coisa usada (clique ou tecla) decide se o foco entra no diálogo e nos menus
  const usarMouse=()=>document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
  const usarTeclado=()=>tecla(document.body,'Tab');
  usarMouse(); clicar('#tmsgs [data-ver="FG1"]');
  ok(pedidosSimulados.some(m=>m.action==='imagens' && m.itens.some(i=>i.id==='FG1:g' && i.url==='http://t/1024')),'ampliar pede a versão grande');
  const gif=c=>'data:image/gif;base64,R0lGODlhAQABAAAAACw'+c+'=';
  window.__imagens({FG1:gif('A')});
  window.__imagens({'FG1:g':gif('B')});
  window.__imagens({FG1:gif('C')});
  ok($('#lb .lbimg img').getAttribute('src')===gif('B'),'a grande fica no lugar da miniatura');
  ok($('#app').inert && document.activeElement===$('#lb') && $('#lb').getAttribute('role')==='dialog' &&
    $('#'+$('#lb').getAttribute('aria-labelledby')).textContent==='tela.png','a foto ampliada pelo mouse é um diálogo com o foco nele, sem contorno');
  // o #lb fica no fim da página: o Tab circula pelos botões dele, sem sair da página
  $('#toast').classList.remove('on');
  tecla($('#lb'),'Tab');
  const baixarLb=document.activeElement;
  tecla(baixarLb,'Tab'); tecla(document.activeElement,'Tab'); const fecharLbBtn=document.activeElement; tecla(fecharLbBtn,'Tab');
  ok(baixarLb===$('#lb [data-baixar]') && fecharLbBtn===$('#lb [data-fecharlb]') && document.activeElement===baixarLb,'o Tab circula pelos botões da foto');
  tecla(baixarLb,'Tab',true);
  ok(document.activeElement===fecharLbBtn,'Shift+Tab do primeiro vai ao último');
  toast('Salvo em Downloads',[{t:'Abrir',fn:()=>{}}]); tecla(fecharLbBtn,'Tab');
  ok(document.activeElement===$('#toast [data-ti="0"]'),'na foto, o Tab também passa pelo aviso que está por cima dela');
  $('#toast').classList.remove('on');
  fecharLb();
  const miniatura=$('#tmsgs [data-ver="FG1"]');
  miniatura.focus(); usarTeclado(); miniatura.click();
  ok(document.activeElement===$('#lb [data-fecharlb]'),'aberta pelo teclado, o foco entra no Fechar');
  fecharLb();
  ok(!$('#app').inert && document.activeElement===miniatura,'fechar a foto devolve o foco à miniatura');
  // depois do Esc, um clique do mouse na mesma miniatura não age como teclado
  usarMouse(); miniatura.click();
  ok(document.activeElement===$('#lb'),'aberta pelo mouse depois do teclado, o Fechar não ganha o foco');
  tecla(document.activeElement,'Escape');
  ok(!$('#lb').classList.contains('on') && document.activeElement===miniatura,'Esc fecha a foto e devolve o foco à miniatura');
  filtrar('#resp-thread','Mando já');
  cliqueSlack('#env-thread'); await esperar(0);
  const demorou=pedidosSimulados.filter(m=>m.action==='enviar_chat').at(-1);
  window.__resultado({acao:'enviar_chat',pedido:demorou.pedido,ok:false,incerto:true,
    error:'O Slack demorou para responder. Confira a conversa antes de enviar de novo.'});
  ok(!$('#toast').textContent.includes('Não foi enviada') && $('#toast').textContent.includes('Confira a conversa') &&
    $('#resp-thread').value==='Mando já','tempo esgotado não diz que não foi e guarda o texto');
  // erros técnicos (ligação com o Slack, rede, código entre parênteses) viram frase simples
  ok(erroSlack('timeout em Runtime.evaluate')==='O Slack demorou para responder. Tente de novo.' &&
    erroSlack('não conectado')==='O Slack não está conectado ao Fio.' && erroSlack('net::ERR_CONNECTION_RESET').startsWith('A conexão falhou') &&
    erroSlack('http 403')==='O Slack não liberou este arquivo.' && erroSlack('JS: TypeError: x')==='Algo deu errado. Tente de novo.' &&
    erroSlack('o Slack recusou foto.png (file_too_large)')==='O Slack recusou foto.png. O arquivo é grande demais para o Slack.' &&
    erroSlack('o Slack recusou foto.png (None)')==='O Slack recusou foto.png.' && erroSlack('constructor')==='O Slack recusou o pedido.' &&
    erroSlack('não consegui subir foto.png')==='Não consegui subir foto.png.' &&
    erroSlack('http_502')==='O Slack não respondeu direito. Tente de novo daqui a pouco.' &&
    erroSlack('http_429')==='O Slack pediu uma pausa. Tente de novo daqui a pouco.' && erroSlack('timed out')==='O Slack demorou para responder. Tente de novo.' &&
    erroSlack('Expecting value: line 1 column 1 (char 0)')==='Algo deu errado. Tente de novo.','erros técnicos em português simples');
  // pelo teclado, o menu recebe o foco e o devolve ao botão de origem (o #menu fica no fim da página)
  const origemMenu=document.createElement('button'); origemMenu.textContent='Origem'; $('#main').append(origemMenu);
  let escolhas=0;
  origemMenu.focus(); usarTeclado();
  abrirMenu(origemMenu,[{t:'Um',fn:()=>escolhas++},{t:'Dois',fn:()=>{}}],'Teste');
  ok(document.activeElement===$('#menu [data-mi="0"]'),'menu aberto pelo teclado recebe o foco');
  tecla(document.activeElement,'Tab'); tecla(document.activeElement,'Tab');
  ok(document.activeElement===$('#menu [data-mi="0"]') && $('#menu').classList.contains('on'),'o Tab circula pelas opções, sem sair do menu');
  // no WebKitGTK o Shift+Tab chega com key "Unidentified" e code "Tab"
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Unidentified',code:'Tab',shiftKey:true,bubbles:true,cancelable:true}));
  ok(document.activeElement===$('#menu [data-mi="1"]'),'Shift+Tab da primeira opção vai à última');
  $('#menu [data-mi="0"]').click();
  ok(escolhas===1 && !$('#menu').classList.contains('on') && document.activeElement===origemMenu,'escolher no menu devolve o foco ao botão');
  abrirMenu(origemMenu,[{t:'Um',fn:()=>{}}],'Teste');
  tecla(document.activeElement,'Escape');
  ok(!$('#menu').classList.contains('on') && document.activeElement===origemMenu,'Esc fecha o menu e devolve o foco');
  // depois do Esc o botão continua focado: o clique do mouse nele não age como teclado
  usarMouse(); abrirMenu(origemMenu,[{t:'Um',fn:()=>{}}],'Teste');
  ok(!$('#menu').contains(document.activeElement),'aberto pelo mouse, o menu não puxa o foco');
  fecharPop('#menu');
  origemMenu.blur(); usarTeclado();
  abrirMenu(origemMenu,[{t:'Um',fn:()=>{}}],'Teste');
  ok(!$('#menu').contains(document.activeElement),'sem foco no botão, o menu não puxa o foco');
  fecharPop('#menu'); origemMenu.remove();
  // o ⋯ da mensagem fica numa barra que só aparece com o mouse ou o foco na mensagem: o foco volta a ele
  {
    const mais=$('#tmsgs .msg [data-mact="mais"]'), barra=mais.closest('.mbar');
    barra.classList.add('on'); mais.focus(); barra.classList.remove('on'); usarTeclado();
    mais.click();
    ok($('#menu').contains(document.activeElement) && getComputedStyle(barra).display==='none','o menu do ⋯ recebe o foco e a barra da mensagem some');
    tecla(document.activeElement,'Escape');
    ok(document.activeElement===mais && getComputedStyle(barra).display!=='none','Esc no menu do ⋯ devolve o foco ao ⋯ e a barra volta');
    mais.click();
    const copias=pedidosSimulados.filter(m=>m.action==='copiar').length;
    $('#menu [data-mi="1"]').click();
    ok(pedidosSimulados.filter(m=>m.action==='copiar').length===copias+1 && document.activeElement===mais,'Copiar o texto pelo teclado devolve o foco ao ⋯');
  }
  // links das mensagens e canais citados entram no Tab e abrem com Enter
  const comLinks=document.createElement('div'); comLinks.innerHTML=fmtSlack('veja <https://exemplo.com/a|a página> em <#C9|geral>');
  $('#main').append(comLinks);
  const [linkUrl,linkCanal]=comLinks.querySelectorAll('[role=link]');
  ok(linkUrl?.tabIndex===0 && linkCanal?.tabIndex===0,'links e canais citados entram no Tab');
  linkUrl.focus(); tecla(linkUrl,'Enter');
  ok(pedidosSimulados.at(-1).action==='abrir' && pedidosSimulados.at(-1).url==='https://exemplo.com/a','Enter abre o link');
  comLinks.remove();
  // o aviso longo fica mais tempo e não some com o mouse em cima
  toast('Salvo'); const msCurto=toast._ms;
  toast('Não foi agendada. O Slack pediu uma pausa. Tente de novo daqui a pouco. O texto continua na caixa.');
  ok(msCurto>=2500 && toast._ms>=msCurto+3000,'aviso longo fica mais tempo na tela');
  toast('Teste',null,60);
  $('#toast').dispatchEvent(new MouseEvent('mouseenter'));
  await esperar(150);
  ok($('#toast').classList.contains('on'),'o aviso não some com o mouse em cima');
  $('#toast').dispatchEvent(new MouseEvent('mouseleave'));
  await esperar(150);
  ok(!$('#toast').classList.contains('on'),'o aviso some depois que o mouse sai');
  // Conexões: porta aberta e a ponte ainda sem ler a página é "Conectando"; só a página sem sessão pede o login
  {
    const chkAntes=CHK, antes={slack_ok:D.slack_ok,ultimo_ciclo:D.ultimo_ciclo,claude_pausa:D.claude_pausa};
    CHK={slack:true,slack_aberto:true,slack_porta:true,claude:true,claude_logado:true}; D.slack_ok=false;
    ok(conexoesHTML().includes('Conectando ao Slack') && !conexoesHTML().includes('Entre na sua conta'),'porta aberta: conectando');
    CHK.slack_sem_login=true;
    ok(conexoesHTML().includes('Entre na sua conta na janela do Slack'),'a página sem sessão: pede o login');
    // a barra: Slack sem resposta há 10 min e o Claude sem login
    D.slack_ok=true; D.ultimo_ciclo=agora()-600; D.claude_pausa={ate:agora()+600,t:agora(),conta:true}; renderStatus();
    ok($('#status').textContent.includes('Slack sem resposta desde') && !$('#status .dot.ok'),'sem resposta do Slack: a barra avisa');
    ok($('#status [data-act="entrar-claude"]') && !$('#status').textContent.includes('limite do plano'),'sem login no Claude: a barra oferece entrar');
    renderTop();
    ok($('#team .dot.warn') && $('#team').title.includes('não responde desde'),'sem resposta do Slack: o espaço no canto também fica amarelo');
    // a barra repinta a cada leitura: o link com o foco continua com ele
    $('#status [data-act="entrar-claude"]').focus(); renderStatus();
    ok(document.activeElement===$('#status [data-act="entrar-claude"]'),'repintar a barra mantém o foco no link');
    // sem o Claude Code instalado: a barra manda instalar (Ajustes), não abre um terminal que não acha o claude
    D.claude_pausa={...D.claude_pausa,instalar:true}; renderStatus();
    ok($('#status').textContent.includes('Instale o Claude Code') && $('#status [data-sel="ajustes"]') && !$('#status [data-act="entrar-claude"]'),
      'sem o Claude Code: a barra leva aos Ajustes');
    D.claude_pausa={ate:agora()+600,t:agora(),conta:true};
    // acabou de conectar (ultimo_ciclo 0): "Slack conectado", sem o aviso de sem resposta
    D.ultimo_ciclo=0; renderStatus();
    ok($('#status .dot.ok') && $('#status').textContent.includes('Slack conectado') && !$('#status').textContent.includes('sem resposta'),
      'recém-conectado: sem o aviso');
    D.ultimo_ciclo=agora()-20; renderStatus();
    ok($('#status .dot.ok') && $('#status').textContent.includes('Slack lido'),'leitura recente: tudo verde');
    CHK=chkAntes; Object.assign(D,antes); renderStatus(); renderTop();
  }
  // as suas notas: o projeto aparece junto da tarefa e, na dúvida, você escolhe
  {
    const antes={seguidas:D.seguidas,feitos:D.feitos,adiados:D.adiados}, envio=send, idas=[], n=(id,texto,x)=>({id,texto,tipo:'minha',prazo:null,origem:{ts:(agora()-60).toFixed(6),de:'Você',texto:'nota'},...x});
    send=m=>idas.push(m); D.feitos={}; D.adiados={};
    D.seguidas={D0EU:{channel:'D0EU',name:'Suas notas',notas:true,mensagens:[],analise:{titulo:'Suas notas',tarefas:[n(1,'Atualizar o login',{projeto:'site-novo'}),n(2,'Conferir o rodapé',{duvida:['site-novo','loja']})]}}};
    const daNota=id=>tarefasAbertas().map(t=>itemFila('tarefas',t)).find(t=>t.id===id), [a,b]=[1,2].map(daNota);
    ok(a.onde==='site-novo · Suas notas' && !detalheFila(a).includes('data-it="projeto"'),'a nota diz o projeto: '+a.onde);
    ok(b.onde==='Suas notas' && b.notas.includes('de qual projeto?'),'na dúvida, a linha pergunta');
    const caixa=document.createElement('div'); caixa.innerHTML=detalheFila(b);
    const bt=[...caixa.querySelectorAll('[data-it="projeto"]')];
    ok(bt.map(x=>x.textContent).join()==='site-novo,loja,Nenhum','um botão por projeto possível e Nenhum');
    registrar('tarefa',b); acaoItem(b.key,'projeto',bt[1]);
    ok(idas.some(m=>m.action==='projeto_da_nota'&&m.chave==='D0EU'&&m.id===2&&m.projeto==='loja') && daNota(2).onde==='loja · Suas notas' && !daNota(2).duvida,'escolher grava e a pergunta some');
    const cab=l=>{ caixa.innerHTML=quadroHTML({k:'D0EU:1.0',itens:l},false); return $('.cab-quadro',caixa).textContent.replace(/\s+/g,' ').trim(); };
    ok(cab([daNota(1)])==='site-novoSuas notas' && cab([daNota(1),daNota(2)]).startsWith('Suas notas') && !cab([daNota(1)]).includes('thread'),'o cartão da nota tem o projeto no título: '+cab([daNota(1)]));
    send=envio; Object.assign(D,antes); render(D);
  }
  // o primeiro dia: conferindo, entrar no Slack, instalar o Claude e as rotinas de exemplo
  {
    const chaves=['slack_ok','slack_fase','ultimo_ciclo','feitos','dia','adiados','rotinas','sistema'];
    const antes=Object.fromEntries(chaves.map(k=>[k,D[k]])), chk=CHK, sel=UI.sel, envio=send, idas=[]; send=m=>idas.push(m);
    const fila=filaAgora; filaAgora=()=>[];
    Object.assign(D,{slack_ok:true,ultimo_ciclo:0,rotinas:{},adiados:{},feitos:{}});
    selecionar('lista:agora',{buscaFila:''}); renderMain();
    ok($('#main .trabalhando')?.textContent.includes('Procurando suas pendências') && !$('#main').textContent.includes('Tudo em dia'),'antes da primeira busca, a lista vazia diz que está procurando');
    ok(montarPlacar([]).vazio==='Conferindo…','a barra do Slack também');
    D.ultimo_ciclo=agora(); renderMain();
    ok($('#main').textContent.includes('Tudo em dia') && !$('#main .trabalhando') && montarPlacar([]).vazio==='Nada para hoje','depois dela, tudo em dia');
    D.dia={data:diaLocal(),resolvidas:[{key:'ok:aw:C1:7',titulo:'Ana em #aurora',t:agora()}]}; D.feitos={'ok:aw:C1:7':agora()}; renderMain();
    ok($('#main .sem-itens')?.textContent.includes('Tudo em dia') && $('.concluidas-fila'),'com tudo fechado, diz que está em dia e mostra as concluídas');
    D.feitos={};
    Object.assign(D,{slack_ok:false,slack_fase:'conferindo'}); CHK=null;
    ok(avisoConexao().includes('Conferindo o Slack') && !avisoConexao().includes('não está conectado'),'o Fio acabou de abrir: conferindo, sem alarme');
    D.slack_fase='login';
    ok(avisoConexao().includes('Falta entrar no Slack') && avisoConexao().includes('É só na primeira vez'),'sem conta: diz o que falta');
    CHK={slack:true,slack_porta:true,slack_sem_login:true,slack_login_fora:'espera',claude:true,claude_logado:true};
    ok(avisoConexao().includes('Só um instante') && conexoesHTML().includes('Só um instante') && !conexoesHTML().includes('data-act="slack"'),'a conta entrou no outro Slack: espera gravar');
    CHK.slack_login_fora='pronto'; selecionar('ajustes'); CHK={slack:true,slack_porta:true,slack_sem_login:true,slack_login_fora:'pronto',claude:true,claude_logado:true}; abrirSecaoAjustes('conexoes');
    ok(avisoConexao().includes('data-act="trazer-login"') && $('#main [data-act="trazer-login"]'),'e oferece usar essa conta');
    clicar('#main [data-act="trazer-login"]');
    ok(idas.some(m=>m.action==='trazer_login') && aguardando('slack') && !$('#main [data-act="trazer-login"]'),'um clique só: '+JSON.stringify([idas.slice(-2),aguardando('slack'),CHK]));
    delete ESPERA.slack; clearInterval(vigia); vigia=null; CHK=null; selecionar('lista:agora');
    D.slack_fase='';
    ok(avisoConexao().includes('não está conectado'),'fechado de verdade: o aviso de sempre');
    // o Claude: instalar com um clique ou à mão
    D.sistema='windows'; UI.comoClaude=false; selecionar('ajustes'); CHK={slack:false,claude:false}; abrirSecaoAjustes('conexoes');
    ok($('#main [data-act="instalar-claude"]') && $('#main [data-url="https://slack.com/downloads/windows"]') && !$('.comando'),'oferece baixar o Slack e instalar o Claude');
    ok($('#main').textContent.includes('Abrir o Slack já conectado') && !ajustesConexoes(cfg()).includes('undefined'),'no Windows, a opção de abrir o Slack junto');
    D.sistema='linux'; ok(!ajustesConexoes(cfg()).includes('já conectado'),'no Linux não precisa: o atalho do Slack já abre conectado'); D.sistema='windows';
    clicar('#main [data-act="como-claude"]');
    ok($('.comando code')?.textContent==='irm https://claude.ai/install.ps1 | iex' && $('#main .como-claude').textContent.includes('PowerShell'),'o passo a passo do Windows');
    clicar('#main [data-act="copiar-comando"]');
    ok(idas.at(-1).action==='copiar' && idas.at(-1).texto==='irm https://claude.ai/install.ps1 | iex','copia o comando');
    D.sistema='linux'; ok(comoInstalarHTML().includes('install.sh | bash') && !comoInstalarHTML().includes('PowerShell'),'e o do Linux');
    clicar('#main [data-act="instalar-claude"]');
    ok(idas.at(-1).action==='instalar_claude' && !$('#main [data-act="instalar-claude"]') && conexoesHTML().includes('Instalando na janela'),'instalando: mostra o que esperar');
    window.__resultado({acao:'instalar_claude',ok:false});
    ok($('#main [data-act="instalar-claude"]') && $('#toast').textContent.includes('passo a passo'),'sem terminal: volta e mostra os passos');
    CHK={slack:true,claude:true,claude_logado:false};
    ok(conexoesHTML().includes('Falta entrar na sua conta do Claude') && conexoesHTML().includes('entrar-claude'),'instalado: pede o login');
    aguardar('login',1); ok(conexoesHTML().includes('Esperando você entrar'),'e espera por ele');
    delete ESPERA.login; clearInterval(vigia); vigia=null;
    // A escolha só muda quando o núcleo confirma a gravação.
    { const original=D.config;
      D.config={...original,perfis_agentes:{},padroes_claude:{leitura:'teste-leitura',estilo:'teste-estilo'},
        padroes_agentes:{codex:{leitura:'gpt-rapido',perguntas:'gpt-pesquisa'},gemini:{notas:'pro'}}}; render(D);
      ok($('#aj-cruzar_tarefas').getAttribute('aria-checked')==='true','confirmações entre conversas começam ligadas');
      clicar('#aj-cruzar_tarefas');
      ok(idas.at(-1).mudancas?.cruzar_tarefas===false,'desliga a conferência entre conversas');
      const escolher=tipo=>clicar('#agente-tipo input[value="'+tipo+'"]');
      const sugestoes=()=>{
        modeloAgente.focus(); modeloAgente.click();
        const modelos=listaModelo.hidden?[]:$$('[role=option]',listaModelo).map(o=>o.dataset.modelo).filter(Boolean);
        tecla(modeloAgente,'Escape');
        return modelos;
      };
      clicar('#main [data-act="agente"]');
      ok(editorAgente.open && $('#agente-tipo input:checked').value==='claude' && $$('#agente-tipo input').length===4,
        'Claude é o padrão, com quatro opções de agente');
      clicar('#agente-modelos summary');
      ok(modelosFuncao.length===6 && modelosFuncao.every(campo=>campo.getAttribute('aria-controls')===listaModelo.id && campo.maxLength===160)
        && sugestoes().includes('haiku') && $('#modelo-estilo').placeholder==='teste-estilo' && $('#modelo-leitura').placeholder==='teste-leitura',
        'os seis campos têm sugestões editáveis e os padrões enviados pelo núcleo');
      filtrar('#agente-modelo','son');
      ok(listaModelo.children.length===1 && modeloAgente.getAttribute('aria-expanded')==='true','digitar filtra as sugestões de modelo');
      tecla(modeloAgente,'ArrowDown');
      ok(document.getElementById(modeloAgente.getAttribute('aria-activedescendant')).dataset.modelo==='sonnet',
        'a seta indica o modelo para o leitor de tela');
      tecla(modeloAgente,'Enter');
      ok(modeloAgente.value==='sonnet' && listaModelo.hidden && editorAgente.open,'Enter aplica a sugestão sem fechar o editor');
      ok(modelosFuncao.every(campo=>campo.placeholder==='sonnet' && !campo.value),'o modelo geral aparece em cada função sem virar uma exceção');
      clicar('#modelo-perguntas'); clicar('#agente-sugestoes [data-modelo=opus]');
      ok($('#modelo-perguntas').value==='opus' && $('#agente-contagem').textContent==='(1)','clique muda apenas uma função');
      clicar('#modelo-perguntas'); clicar('#agente-sugestoes [data-modelo=""]');
      ok(!$('#modelo-perguntas').value && $('#modelo-perguntas').placeholder==='sonnet','escolher o padrão restaura o modelo herdado');
      filtrar('#modelo-perguntas','nome inválido');
      clicar('#agente-modelos summary'); clicar('#salvar-agente');
      ok(erroAgente.textContent.includes('modelo') && $('#agente-modelos').open && document.activeElement===$('#modelo-perguntas'),
        'um modelo inválido abre a seção e mostra qual função corrigir');
      filtrar('#modelo-perguntas','opus');
      escolher('codex');
      ok(!modeloAgente.required && $('#agente-api').hidden && $('#agente-info').textContent.includes('codex') &&
        $('#modelo-leitura').placeholder==='gpt-rapido' && $('#modelo-perguntas').placeholder==='gpt-pesquisa' &&
        sugestoes().includes('gpt-pesquisa') && !sugestoes().includes('haiku'),'o Codex oferece os modelos por função do núcleo');
      escolher('gemini');
      ok(sugestoes().includes('flash') && $('#modelo-notas').placeholder==='pro','o Gemini sugere os próprios modelos');
      escolher('claude');
      ok($('#modelo-perguntas').value==='opus' && modeloAgente.value==='sonnet','trocar de agente preserva os campos até fechar o editor');
      clicar('#cancelar-agente');
      ok(!editorAgente.open && tipoAgente==='claude','cancelar mantém o agente anterior');
      clicar('#main [data-act="agente"]');
      ok(!modeloAgente.value && !$('#modelo-perguntas').value,'cancelar descarta as edições');
      escolher('api');
      clicar('#salvar-agente');
      ok(modeloAgente.required && erroAgente.textContent && urlAgente.value===URL_API && sugestoes().length,'a API pede o modelo e sugere o endereço padrão');
      filtrar('#agente-modelo','modelo-teste'); filtrar('#agente-url','');
      escolher('gemini'); escolher('api'); clicar('#salvar-agente');
      ok(!urlAgente.value && erroAgente.textContent.includes('endereço'),'apagar o endereço e trocar de agente não substitui o provedor pela OpenAI');
      filtrar('#agente-url','https://example.test/v1');
      ok(!sugestoes().length,'a lista de exemplos da OpenAI não aparece em outro endereço');
      clicar('#agente-modelos summary');
      filtrar('#modelo-resumos','teste'); filtrar('#modelo-resumos','');
      render(D); clicar('#salvar-agente');
      const p=idas.at(-1);
      ok(p.action==='config' && p.pedido && JSON.stringify(p.mudancas)===JSON.stringify({agente:{tipo:'api',modelo:'modelo-teste',url:'https://example.test/v1'}}),
        'a sincronização preserva os campos, apagar restaura o geral e só o agente ativo segue para o núcleo');
      window.__resultado({acao:'config',pedido:p.pedido,ok:false,error:'Ajuste inválido'}); await esperar(0);
      ok(editorAgente.open && erroAgente.textContent==='Ajuste inválido','o erro do núcleo mantém o editor aberto');
      escolher('codex'); clicar('#salvar-agente');
      const q=idas.at(-1);
      ok(q.mudancas.agente.tipo==='codex' && !q.mudancas.agente.url && !q.mudancas.agente.modelo,'trocar de agente descarta a configuração da API');
      render({...D,config:{...D.config,...q.mudancas}});
      window.__resultado({acao:'config',pedido:q.pedido,ok:true}); await esperar(0);
      window.__resultado({acao:'checar',agente:{tipo:'codex',ok:true,logado:null},claude:true,claude_logado:true});
      ok(!editorAgente.open && $('#main').textContent.includes('execute codex') && !$('#main [data-act="entrar-claude"]') && $('#titulo-consulta').textContent==='Pedir ao Codex',
        'a conta do Codex dispensa o login do Claude e o título acompanha a escolha');
      ok(T`O Claude está lendo ${'Claude'}`==='O Codex está lendo Claude' && comNomeAgente('Claude Code')==='Claude Code','preserva nomes vindos do Slack e a fonte de histórico');
      const ultima=D.ultimo_agente, chamada={tipo:'claude',funcao:'escrita',modelo:'modelo<teste>',guia:true,ok:true,t:agora()};
      render({...D,ultimo_agente:chamada});
      const status=()=>$('#main .ultima-chamada').textContent;
      ok(status().includes('Última chamada concluída') && status().includes('Claude · modelo<teste> · Escrita · Com guia de escrita') &&
        !$('#main .ultima-chamada teste'),'o histórico indica o agente usado, mesmo após a troca, e escapa o modelo');
      render({...D,ultimo_agente:{...chamada,ok:false,guia:false,erro:'Falhou <teste>'}});
      ok(status().includes('Falha na última chamada') && status().includes('Sem guia de escrita') && status().includes('Falhou <teste>'),
        'a última falha informa se o guia foi incluído e escapa o erro');
      render({...D,config:original,ultimo_agente:ultima});
      ok($('#titulo-consulta').textContent==='Pedir ao Claude','voltar ao Claude restaura os rótulos');
      // No Slack, só o endereço fica restrito à janela. Os modelos continuam editáveis.
      DENTRO=true;
      D.config={...original,perfis_agentes:{}};
      abrirEditorAgente(); escolher('api');
      ok(!$('#agente-janela').hidden && salvarAgente.hidden && !urlAgente.value && $('#agente-geral').hidden,
        'sem API cadastrada, o Slack oferece abrir a janela e não sugere um endereço');
      clicar('#cancelar-agente');
      D.config.perfis_agentes.api={tipo:'api',url:'https://example.test/v1',modelo:'modelo-local'};
      abrirEditorAgente(); escolher('api'); filtrar('#agente-modelo','novo-modelo');
      ok(!salvarAgente.hidden && urlAgente.readOnly && urlAgente.value==='https://example.test/v1' &&
         agenteDoEditor().modelo==='novo-modelo','no Slack, permite trocar o modelo da API sem editar o endereço');
      clicar('#cancelar-agente');
      DENTRO=false; D.config=original;
    }
    // rotinas: exemplos
    D.slack_ok=true; selecionar('lista:rotinas');
    ok($$('.exemplo-rotina').length===3,'sem rotina, três exemplos');
    clicar('[data-x="rotina-exemplo"][data-id="status"]');
    ok(editorRotina.open && $('#rot-nome').value==='Status do projeto' && $('#rot-hora').value==='16:00' && ER.dias.has(5) && !ER.id,'o exemplo abre o editor preenchido');
    const contexto=$('#rot-contexto');
    clicar('#salvar-rotina');
    ok(!idas.some(m=>m.action==='rotina_salvar') && $('#erro-rotina').textContent.includes('[nome do projeto]') &&
      contexto.value.slice(contexto.selectionStart,contexto.selectionEnd)==='[nome do projeto]','não salva com o nome do exemplo, e já seleciona o trecho');
    contexto.value=''; contexto.dispatchEvent(new Event('input',{bubbles:true}));
    ok($$('[data-rot-exemplo]').length===2,'contexto vazio: oferece os exemplos');
    clicar('[data-rot-exemplo="resumo"]');
    ok(contexto.value.startsWith('Resumo da minha semana') && !$('[data-rot-exemplo]'),'e o clique preenche');
    contexto.value='Tudo certo [interno]'; clicar('#salvar-rotina');
    ok(idas.at(-1).action==='rotina_salvar','colchetes que são da pessoa não travam');
    ER.salvando=false; editorRotina.close();
    filaAgora=fila; send=envio; CHK=chk; UI.comoClaude=false; Object.assign(D,antes); selecionar(sel);
  }
  // Ctrl+Z, o lugar das concluídas e o aviso de que o Claude está trabalhando
  {
    const antes={seguidas:D.seguidas,feitos:D.feitos,adiados:D.adiados,dia:D.dia,config:D.config,equipe:D.equipe,equipe_dados:D.equipe_dados,ocupado:D.ocupado,sel:UI.sel,busca:UI.buscaFila}, envio=send, idas=[];
    const z=alvo=>{ const e=new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}); alvo.dispatchEvent(e); return e.defaultPrevented; };
    send=m=>idas.push(m); VOLTAS.length=0; D.feitos={}; D.adiados={}; D.dia={data:diaLocal()};
    D.seguidas={C1:{channel:'C1',name:'#aurora',mensagens:[],analise:{titulo:'Portal',tarefas:[1,2].map(id=>({id,texto:'Tarefa '+id,tipo:'minha',prazo:null,origem:null}))}}};
    ok(z(document.body) && $('#toast').textContent.includes('Nada para desfazer'),'sem nada feito, o Ctrl+Z avisa');
    const lista=()=>tarefasAbertas().map(t=>t.texto).join();
    selecionar('lista:agora',{buscaFila:''});
    for(const t of tarefasAbertas()) resolver(t.key,t.texto,'Tarefa concluída');
    ok(lista()==='' && $('#toast').textContent.includes('Ver concluídas') && fechadasFila('agora').filter(x=>x.key.startsWith('tar:')).length>=2 && !!$('.concluidas-fila'),'as concluídas aparecem no pé de Tudo');
    z(document.body); ok(lista()==='Tarefa 2' && $('#toast').textContent.includes('Desfeito: Tarefa 2'),'Ctrl+Z desfaz a última: '+lista());
    desfazer(todasTarefas()[0].key); D.feitos={};
    ok(z(document.body) && $('#toast').textContent.includes('Nada para desfazer'),'o que já foi reaberto por outro caminho não conta');
    const i=itemFila('tarefas',tarefasAbertas()[0]);
    marcarFazendo(i); ok(fazendoDesde(i)>0,'marcada como fazendo'); z(document.body); ok(!fazendoDesde(i),'Ctrl+Z desmarca');
    const campo=document.createElement('input'); document.body.append(campo); marcarFazendo(i);
    ok(!z(campo) && fazendoDesde(i)>0,'num campo de texto, o Ctrl+Z é do campo'); campo.remove(); z(document.body);
    D.dia={data:diaLocal(),resolvidas:[{key:'ok:aw:C1:9',titulo:'Ana em #aurora',t:agora()}]}; D.feitos={'ok:aw:C1:9':agora()};
    ok(fechadasFila('agora').some(x=>x.texto==='Ana em #aurora') && fechadasFila('precisa').length===1 && !fechadasFila('tarefas').length && !fechadasFila('prometeu').length,'a resposta dispensada hoje também dá para reabrir');
    // a página de alguém enquanto o Claude lê
    const bia='U0BIA01';
    D.config={...D.config,modo_lider:true}; D.equipe=[{id:bia,nome:'Bia Nunes'}]; D.ocupado={['pe:'+bia]:'entendendo'};
    D.equipe_dados={[bia]:{atualizado:agora(),info:{nome:'Bia Nunes'},promessas:[{key:'pr:C9:1.0',channel:'C9',ts:(agora()-600).toFixed(6),texto:'Mando amanhã',mensagem:'Mando amanhã',prazo:diaLocal(),label:'#lumen'}],esperam:[],espera:[]}};
    selecionar('p:'+bia);
    const aviso=$('#main .trabalhando');
    ok(aviso && aviso.offsetHeight>50 && aviso.offsetWidth>300 && aviso.textContent.includes('O Claude está lendo'),'o aviso é um cartão que se vê');
    D.ocupado={}; renderMain();
    ok(!$('#main .trabalhando') && $('#toast').textContent.includes('Pronto'),'e avisa quando termina');
    send=envio; VOLTAS.length=0; const {sel,busca,...d}=antes; Object.assign(D,d); selecionar(sel,{buscaFila:busca||''}); UI.buscaFila=busca||'';
  }
  // Ajustes sem bandeja: no Windows o fechar é explicado sem falar de bandeja indisponível
  {
    const antes={bandeja:D.bandeja,sistema:D.sistema};
    D.bandeja=false; D.sistema='windows';
    ok(ajustesJanela({}).includes('No Windows, fechar a janela encerra o Fio e os avisos de tarefas.') &&
      !ajustesJanela({}).includes('indisponível'),'no Windows, a nota diz que fechar encerra o Fio');
    D.sistema='linux';
    ok(ajustesJanela({}).includes('A bandeja do sistema está indisponível'),'no Linux sem bandeja, a nota da bandeja');
    Object.assign(D,antes);
  }
  // página da pessoa: a espera dela é da conversa; com duas entregas abertas, nenhuma diz "Esperando a Lara"
  {
    const g={espera:[{quem:'Lara Souza'}], esperam:[]}, ent=(p)=>({feita:false, prazo:p});
    ok(etapaEntrega(ent(null), g, true).txt.startsWith('Esperando'),'uma entrega aberta: a espera é a etapa dela');
    ok(etapaEntrega(ent(null), g, false).txt==='Em andamento' && etapaEntrega(ent('2020-01-01'), g, false).txt==='Atrasada',
      'duas entregas abertas: cada uma com a etapa própria');
    // e a conversa com duas entregas e uma espera continua no alto da página (o peso da espera fica)
    const antesS=D.seguidas, uid='U0PESSOA';
    const tf=(id,texto,dono_id,extra)=>({id,texto,dono:dono_id===uid?uid:'Lara Souza',dono_id,tipo:'outros',status:'aberta',prazo:null,origem:null,...extra});
    D.seguidas={'C0TESTE:1.000001':{channel:'C0TESTE',thread_ts:'1.000001',name:'#teste',mensagens:[],caderno:{tarefas:[
      tf(1,'Entregar a migração',uid,{para:'Lara Souza'}), tf(2,'Investigar a página diferente',uid,{para:'Lara Souza'}),
      tf(3,'Configurar o QA','U0LARA',{para:uid})]}}};
    const fg=frentesDe(uid)[0];
    ok(fg && fg.entregas.length===2 && fg.espera.length===1 && fg.entregas.every(e=>e.etapa.txt==='Em andamento') && fg.peso===3,
      'duas entregas e uma espera: etapas próprias, a espera em "Também nesta conversa" e o peso de travada');
    // ---- o que o líder marca na página de alguém ----
    const antesL={equipe:D.equipe,equipe_dados:D.equipe_dados,feitos:D.feitos,config:D.config,dia:D.dia,me:D.me,sel:UI.sel}, eu='U0LARA01', envio=send;
    D.me={...D.me,userId:eu,id:eu};
    send=m=>mensagens.push(m);
    const h=n=>(agora()-n*3600).toFixed(6), dataEm=n=>{ const x=new Date(); x.setDate(x.getDate()+n); return diaLocal(x); };
    const [p1,p2,p3,p4,p5]=[30,29,28,27,26].map(h), bia='U0BIA01', rui='U0RUI01';
    const pr=(ts,texto,thread_ts,prazo=dataEm(2))=>({key:'pr:C9:'+ts,channel:'C9',thread_ts,ts,texto,mensagem:texto,prazo,label:'#lumen'});
    const aw=(ts,de,de_id)=>({key:'aw:C9:'+ts,tipo:'mencao',channel:'C9',thread_ts:null,root:ts,ultima_ts:ts,desde:ts,n:1,de,de_id,texto:'Alguém confere o rodapé?',label:'#lumen',pessoas:[de]});
    const ficha=(dados,tarefas=[],feitos={})=>{ D.equipe=[{id:bia,nome:'Bia Nunes'},{id:rui,nome:'Rui Campos'}]; D.config={...D.config,modo_lider:true}; D.feitos=feitos; D.dia={};
      D.equipe_dados={[bia]:{atualizado:agora(),info:{nome:'Bia Nunes'},...dados},[rui]:{atualizado:agora(),info:{nome:'Rui Campos'},...dados}};
      D.seguidas=tarefas.length?{C9:{channel:'C9',name:'#lumen',mensagens:[],caderno:{tarefas}}}:{}; return frentesDe(bia); };
    const dela=()=>frentesDe(bia).flatMap(g=>g.entregas), tb=(id,texto,ts,x)=>({id,texto,dono:'Bia Nunes',dono_id:bia,tipo:'outros',status:'aberta',prazo:null,origem:{ts,de:'Ana Prado',texto},...x});
    ficha({esperam:[aw(p1,'Ana Prado','U0ANA01')]},[],{['ok:aw:C9:'+p1+':'+p1]:agora()});
    ok(frentesDe(bia)[0]?.esperam.length===1 && frentesDe(rui)[0]?.esperam.length===1,'resolver a sua menção não diz que a equipe respondeu');
    selecionar('p:'+bia);
    ok($('#main .linha-espera .btn')?.textContent.trim()==='Já respondeu','quem espera resposta dela tem botão');
    clicar('#main .linha-espera .btn');
    ok(!frentesDe(bia).length && frentesDe(rui).length===1 && $('#toast').textContent.includes('Marcado como respondido'),'marcar na página dela vale só para ela');
    clicar('#toast [data-ti]');
    ok(frentesDe(bia).length===1,'e dá para desfazer');
    ficha({esperam:[aw(p1,'Lara Souza',eu)]},[],{['ok:ao:C9:'+p1+':'+p1]:agora()});
    ok(!frentesDe(bia).length,'a sua pergunta que você já deu por respondida sai da página dela');
    ficha({espera:[{key:'ao:C9:'+p2,channel:'C9',thread_ts:p1,ts:p2,texto:'Cadê o logo?',quem:'Ana Prado',label:'#lumen'}]});
    renderMain(); clicar('#main .linha-espera .btn');
    ok(!frentesDe(bia).length && mensagens.at(-1).key==='eq:'+bia+':ao:C9:'+p2+':'+p2,'o que ela esperava: Já recebeu');
    // cada entrega é uma: nem o dia nem um número parecido juntam duas
    ficha({promessas:[pr(p2,'Mando o guia da Aurora sexta'),pr(p3,'Mando o guia da Nimbus sexta')]});
    ok(dela().length===2,'duas promessas para o mesmo dia são duas entregas');
    ficha({promessas:[pr(p3,'Mando o guia 14 sexta')]},[tb(1,'Entregar o guia 12',p1,{prazo:dataEm(2)})]);
    ok(dela().length===2,'guia 12 e guia 14 são dois');
    ficha({promessas:[pr(p3,'Mando o guia da Aurora sexta')]},[tb(1,'Entregar o guia da Aurora',p1)]);
    ok(dela().length===1 && dela()[0].keys.length===2,'a tarefa e a promessa da mesma coisa são uma, com as duas chaves');
    ficha({promessas:[pr(p3,'Mando até sexta',p1)],esperam:[{...aw(p1,'Ana Prado','U0ANA01'),thread_ts:p1}]},[tb(1,'Revisar o rodapé',p1)]);
    ok(frentesDe(bia).length===1 && dela().length===1 && dela()[0].prom && dela()[0].semResposta,'o pedido no canal e a promessa na thread dele são uma entrega');
    renderMain(); clicar('#main .ent [data-it="resolver"]');
    ok(dela().length===1 && dela()[0].feita && !frentesDe(bia)[0].esperam.length,'marcada como entregue, o pedido não reaparece');
    clicar('#main .ent [data-it="desfazer"]');
    ok(dela().length===1 && !dela()[0].feita && !Object.keys(D.feitos).length,'desfazer devolve a tarefa e a promessa');
    ficha({promessas:[pr(p4,'Mando a planilha hoje',undefined,dataEm(0))]},[tb(1,'Entregar a planilha',p1,{status:'feita',feita_em:Number(p2),prova:{ts:p2,de:'Bia Nunes',texto:'pronto'}})]);
    ok(dela().filter(e=>!e.feita).length===1,'o que já estava entregue não esconde uma promessa nova');
    ficha({promessas:[pr(p5,'Mando a planilha sexta')]}); renderMain(); clicar('#main .ent [data-it="resolver"]');
    ok(dela()[0]?.feita && $('#main .ent [data-it="desfazer"]'),'a promessa entregue fica na página, com Desfazer');
    ficha({promessas:[pr(p5,'Mando a planilha',undefined,dataEm(-1))]});
    ok(statusPessoa(bia).cls==='err' && diretorioPessoas().lista[0].id===bia,'promessa vencida também conta como atraso');
    // Pessoas reúne prazos e bloqueios sem abrir fichas nem pedir leituras.
    {
      const antes={sel:UI.sel,buscaPessoas:UI.buscaPessoas,filtroPessoas:UI.filtroPessoas,
        filtroEntregasEquipe:UI.filtroEntregasEquipe,maisEntregasEquipe:UI.maisEntregasEquipe};
      const recentes=D.recentes, envios=mensagens.length;
      D.recentes=[{id:'DSEMID',tipo:'dm',label:'@Bia Nunes'},{id:'DOUTRA',tipo:'dm',label:'@Bia Nunes',user:rui}];
      ok(!dmDe(bia) && dmDe(rui)?.id==='DOUTRA' && !uidDaDM(D.recentes[0]),'nem o destino da direta nem o arrasto são deduzidos pelo nome');
      const homonimos=pessoasDaFila(['DSEMID','DOUTRA'].map(channel=>({tipo:'precisa',quem:'Bia Nunes',alvo:{channel}})));
      ok(!homonimos.get(bia).minhas.length && homonimos.get(rui).minhas.length===1,'o diretório atribui as diretas pelo ID confirmado');
      D.recentes=recentes;
      ficha({promessas:[pr(p1,'Guia da Aurora',null,dataEm(-1))],
        espera:[{key:'ao:C9:'+p5,channel:'C9',thread_ts:p4,ts:p5,texto:'Cadê a arte?',quem:'Ana Prado'}]},[
        tb(1,'Guia da Aurora',p1,{bloqueante:true}),
        tb(2,'Rever resumo',p2,{prazo:dataEm(0),dono:'Rui Campos',dono_id:rui}),
        tb(3,'Rever tabela',p3,{prazo:dataEm(0)}),
        tb(4,'Fechar capa',p4,{origem:{ts:p4,thread_ts:p4},prazo:dataEm(2)}),
        tb(5,'Enviar versão antiga',p5,{prazo:dataEm(-2),status:'feita',feita_em:Number(p5),bloqueante:true}),
        tb(6,'Para depois',h(24),{prazo:dataEm(2)})]);
      D.equipe_dados[rui]={atualizado:agora()};
      D.seguidas.C9.analise={aguardando_de:[{id:7,quem:'Rui Campos',quem_id:rui,o_que:'Rever resumo',desde:Number(p2)}]};
      Object.assign(UI,{sel:'pessoas',buscaPessoas:'',filtroPessoas:'todas',filtroEntregasEquipe:'todas',maisEntregasEquipe:false});
      const linhas=()=>$$('#main .entregas-equipe .atalho-fila'), filtrar=id=>clicar(`[data-entregas-equipe="${id}"]`);
      renderMain();
      ok(linhas().length===3 && linhas()[0].dataset.abrir==='C9' && linhas()[0].dataset.msg===p1 && linhas()[0].querySelector('.quando.late'),
        'a primeira entrega preserva o prazo da promessa e leva à mensagem vencida');
      filtrar('mais');
      ok(linhas().length===4 && linhas().filter(b=>b.dataset.msg===p1).length===1,'uma linha por entrega mesmo vencida, bloqueante e prometida');
      filtrar('bloqueios');
      ok(linhas().length===2 && linhas()[1].dataset.thread===p4 && linhas()[1].textContent.includes('Esperando a Ana'),'bloqueios incluem a espera ligada à entrega');
      filtrar('today'); UI.buscaPessoas='Rui'; renderMain();
      ok(linhas().length===1 && linhas()[0].dataset.msg===p2,'o filtro de hoje respeita a busca por pessoa');
      UI.buscaPessoas=''; UI.filtroPessoas='dela'; renderMain();
      ok(linhas().length===1 && linhas()[0].dataset.msg===p2 && mensagens.length===envios,'Você aguarda também filtra as entregas sem pedir leituras');
      D.seguidas.C9.caderno.tarefas[0].seu=['prazo'];
      ok(!dela().find(e=>e.origem.ts===p1).prazo,'a promessa não repõe um prazo retirado pelo usuário');
      ok(statusPessoa(bia).cls==='warn','uma entrega que bloqueia outra merece atenção mesmo sem prazo');
      UI.filtroPessoas='todas'; D.config.modo_lider=false; renderMain();
      ok(!$('#main .entregas-equipe'),'o resumo da equipe só aparece no modo líder');
      Object.assign(UI,antes);
    }
    // o Claude leu a página: conversas diferentes do mesmo trabalho num cartão só, sem repetir a frase
    { const d1='D0BIA01', no=mensagens.length, cru={promessas:[pr(p2,'If so, we deliver it on the start of the week'),{...pr(p3,'Falei que entregamos amanhã'),key:'pr:'+d1+':'+p3,channel:d1,label:'@Bia Nunes'}],
        espera:[{key:'ao:C9:'+p4,channel:'C9',ts:p4,texto:'Qual branch?',quem:'Ana Prado',label:'#lumen'}]};
      ficha(cru); UI.entendeu=null; renderMain(); renderMain();
      ok(mensagens.slice(no).filter(m=>m.action==='entender_pessoa'&&m.id===bia).length===1,'abrir a página pede a leitura uma vez');
      ok($$('#main .frente').length===2 && !$('#main').textContent.includes('assumiu:'),'enquanto ele não leu, a frase do título não se repete embaixo');
      const ks=cru.promessas.map(p=>p.key), assuntos=[{titulo:'Guia da Lumen',resumo:'Sai na segunda.',entregas:[{texto:'Entregar o guia revisado',prazo:dataEm(5),keys:ks}],outros:['eq:'+bia+':ao:C9:'+p4+':'+p4]}];
      ficha({...cru,entendido:{t:agora(),lidos:[...ks,...assuntos[0].outros],assuntos}}); renderMain();
      const f=$$('#main .frente'), tx=f[0]?.textContent||'';
      ok(f.length===1 && $('.fh b',f[0]).textContent==='Guia da Lumen' && tx.includes('Sai na segunda.') && tx.includes('mensagem direta') && tx.includes('#lumen'),'um cartão por assunto, com resumo e de onde veio');
      ok($$('.ent',f[0]).length===1 && $('.et .a',f[0]).textContent==='Entregar o guia revisado' && dela()[0].prazo===dataEm(5) && tx.includes('Esperando a Ana'),'uma entrega clara, com o prazo certo');
      ok($$('.evento-pessoa .cita',f[0]).length===3,'as mensagens de verdade ficam em O que aconteceu');
      clicar('#main .ent .acts [data-it="resolver"]');
      ok(ks.every(k=>D.feitos[k]) && dela().length===1 && dela()[0].feita,'entregue marca as duas promessas');
      ficha({...cru,promessas:[...cru.promessas,pr(p5,'Mando o logo sexta')],entendido:{t:agora(),lidos:ks,assuntos}},[],{[ks[0]]:agora()});
      ok(dela().filter(e=>!e.feita).length===2 && dela().filter(e=>e.feita).length===1,'a que já saiu não esconde a que falta, e a nova aparece como está');
      ficha({...cru,entendido:{lidos:[],erro:'sem conexão',erro_t:agora()}}); renderMain();
      ok($('#main [data-entender]')?.textContent.includes('Tentar de novo'),'se falhou, dá para tentar de novo');
    }
    // filtros, projeto e resumo
    { const chips=()=>Object.fromEntries($$('#main [data-tipo-pessoa]').map(b=>[b.dataset.tipoPessoa,Number($('span',b).textContent)])), quadros=()=>$$('#main .projeto-pessoa .cab-quadro b').map(b=>b.textContent), menu=()=>$('#menu')._itens.filter(x=>x.t);
      const antesP=D.projeto_de, em=(ch,ts,texto,prazo,label)=>({...pr(ts,texto,undefined,prazo),key:'pr:'+ch+':'+ts,channel:ch,label});
      const dados={promessas:[em('C9',p2,'Entrego o guia',dataEm(5),'#lumen'),em('C8',p3,'Subo os vídeos',dataEm(-1),'#nimbus-docs'),em('D0BIA01',p4,'Mando o texto da Lumen',dataEm(0),'@Bia Nunes')],
        espera:[{key:'ao:C8:'+p5,channel:'C8',ts:p5,texto:'Tem os originais?',quem:'Ana Prado',label:'#nimbus-docs'}],
        esperam:[{key:'aw:C9:'+p5,tipo:'mencao',channel:'C9',thread_ts:'7.0',de:'Ana Prado',de_id:'U1',texto:'Bia, e a capa?',ts:p5,ultima_ts:p5,desde:p5,n:1,label:'#lumen',contexto:[]}]};
      D.projeto_de={['D0BIA01:'+p4]:{nome:'Lumen',em:1}}; UI.ordemPessoa='projeto'; UI.ficha=null; UI._viu=null; UI._separou=null;
      const no=mensagens.length; ficha(dados); renderMain(); renderMain();
      ok(mensagens.slice(no).filter(m=>m.action==='ver_pessoa' && m.id===bia).length===1,'abrir a página pede os dados novos dela uma vez');
      ok(!mensagens.slice(no).some(m=>m.action==='separar_projetos'),'o projeto só é perguntado depois que o Claude leu a página');
      ok(quadros().slice().sort().join()==='Lumen,Nimbus' && $$('#main .frente').length===4,'um quadro por projeto, com a direta no projeto certo: '+quadros());
      const c=chips(); ok(c.tudo===4 && c.prometeu===3 && c.precisa===1 && c.outros===1 && !('tarefas' in c),'um filtro por tipo, só os que têm algo: '+JSON.stringify(c));
      ok($('#main .cab-frentes .resumo-fila').textContent==='3 entregas · 1 atrasada · 1 para hoje · 1 pedido sem resposta','o resumo de tudo numa linha: '+$('#main .cab-frentes .resumo-fila').textContent);
      ok($$('#main .frente [data-seguir-frente]').length>=2 && $$('#main .ent .acts [data-it="abrir"]').length===3 && $$('#main .ent .acts [data-it="resolver"]').length===3,'Ver conversa, Marcar como entregue e Acompanhar com o Claude continuam lá');
      clicar('#main [data-tipo-pessoa="precisa"]');
      ok($$('#main .frente').length===1 && $('#main .frente').textContent.includes('e a capa?') && $('#main [data-tipo-pessoa="precisa"]').getAttribute('aria-pressed')==='true','Responder: só o que esperam dela');
      ok(D.config.vista.fichas[bia].tipo==='precisa' && (UI.ficha=null,fichaPessoa(bia).tipo)==='precisa' && fichaPessoa('U1').tipo==='tudo','o filtro da página fica guardado para cada pessoa'); UI.ficha=null; renderMain();
      clicar('#main [data-tipo-pessoa="outros"]');
      ok($$('#main .frente').length===1 && $('#main .frente').textContent.includes('Tem os originais?') && quadros().join()==='Nimbus','Aguardando: o que ela espera');
      clicar('#main [data-tipo-pessoa="tudo"]'); clicar('#main [data-act="projeto-pessoa"]');
      ok(menu().map(x=>x.t+' '+x.d).join()==='Todos os projetos 4,Nimbus 1,Lumen 3'||menu().length===3,'a lista de projetos: '+menu().map(x=>x.t+' '+x.d)); menu().find(x=>x.t==='Lumen').fn();
      ok(D.config.vista.fichas[bia].projeto==='projeto:lumen','e o projeto escolhido também');
      ok(quadros().join()==='Lumen' && chips().tudo===3 && !('outros' in chips()),'um projeto só, e os filtros contam o que há nele');
      clicar('#main [data-act="projeto-pessoa"]'); menu()[0].fn(); ok(!D.config.vista.fichas[bia],'ver tudo de novo não guarda nada'); clicar('#main [data-act="ordem-pessoa"]'); menu()[1].fn();
      ok(!quadros().length && $$('#main .frente').length===4 && D.config.vista.pessoa==='urgencia' && $('#main .frente .projeto-frente').textContent.includes('Nimbus') && $('#main .frente').textContent.includes('Subo os vídeos'),'por urgência: a atrasada primeiro, com o nome do projeto');
      clicar('#main .frente [data-projeto-frente]'); menu().find(x=>x.t==='Lumen').fn();
      ok(mensagens.at(-1).action==='projeto_de' && mensagens.at(-1).projeto==='Lumen' && $('#main .frente .projeto-frente').textContent.includes('Lumen'),'dá para trocar o projeto ali mesmo');
      const ks=[...dados.promessas.map(p=>p.key),'eq:'+bia+':aw:C9:'+p5+':'+p5,'eq:'+bia+':ao:C8:'+p5+':'+p5]; D.projeto_de={}; UI._separou=null; const n2=mensagens.length;
      ficha({...dados,entendido:{t:agora(),lidos:ks,assuntos:[{titulo:'Guia da Lumen',resumo:'Sai na segunda.',entregas:[{texto:'Entregar o guia',prazo:dataEm(5),keys:[ks[0]]}],outros:[]}]}}); renderMain();
      const quer=mensagens.slice(n2).find(m=>m.action==='separar_projetos')?.itens||[];
      ok(quer.length===4 && quer.some(x=>x.titulo==='Guia da Lumen' && x.texto.includes('Sai na segunda.') && x.onde==='#lumen'),'depois de lida, o Claude diz o projeto com o título e o resumo: '+quer.length);
      UI.ordemPessoa='projeto'; guardarVista({pessoa:'projeto'}); UI.ficha=null; D.projeto_de=antesP; UI._separou=null; fecharMenu(); }
    // o resumo é de um dia: fica à parte, com a data
    ficha({resumo:{texto:'**Entregou:**\n- 08/12: guia',t:agora()-18*86400}},[tb(1,'Entregar a planilha',p1,{status:'feita',feita_em:Number(p2),prova:{ts:p2,de:'Bia Nunes',texto:'pronto'}})]);
    { const el=document.createElement('div'); el.innerHTML=painelPessoa(bia);
      const r=$('.resumo-pessoa',el);
      ok(r && !r.open && r.textContent.includes('Resumo de '+diaMes(new Date((agora()-18*86400)*1000))) && r.textContent.includes('não aparece aqui'),'resumo antigo: fechado, com a data');
      ok(!painelVisivel() || el.textContent.includes('Entregar a planilha'),'e não toma o lugar das entregas da semana'); }
    Object.assign(D,{equipe:antesL.equipe,equipe_dados:antesL.equipe_dados,feitos:antesL.feitos,config:antesL.config,dia:antesL.dia,me:antesL.me}); send=envio;
    D.seguidas=antesS; selecionar(antesL.sel??null);
  }
  // rotinas: o Fio lembra; escrever e enviar só por clique
  {
    const envioAntes=send; send=m=>mensagens.push(m);
    const recAntes=D.recentes; D.recentes=[{id:'D1',tipo:'dm',user:'U1',label:'@Ana Prado',latest:origem.ts}];
    const antes=[D.rotinas,D.rascunhos,D.slack_ok,UI.sel,D.ocupado], dest={channel:'C1',uid:null,nome:'#aurora',tipo:'canal'};
    const dia=n=>{ const x=new Date(); x.setDate(x.getDate()+n); return diaLocal(x); };
    const nova=(id,extra)=>({id,nome:'Rotina '+id,destino:dest,repete:{cada:'semana',dias:[3]},hora:'09:00',tipo:'claude',texto:'',contexto:'',modelos:[],
      arquivos:false,quais:'',pausada:false,criada:1,desde:1,vezes:{},vez:null,atrasada:false,proxima:dia(7),...extra});
    Object.assign(D,{slack_ok:true,rascunhos:{},ocupado:{},rotinas:{
      a:nova('a',{vez:dia(0),arquivos:true,quais:'a planilha',contexto:'Para o cliente'}),
      b:nova('b',{vez:dia(-1),atrasada:true,repete:{cada:'uteis'},tipo:'texto',texto:'Bom dia! Horas até meio-dia.'}),
      c:nova('c',{repete:{cada:'mes',dia:31}}), d:nova('d',{pausada:true,repete:{cada:'semana',dias:[0,1,5]}}),
      e:nova('e',{tipo:'lembrete',vez:dia(0)})}});
    const pedidas=()=>mensagens.filter(m=>/^rotina_|enviar_chat|agendar/.test(m.action)), n0=pedidas().length;
    selecionar(null);
    ok($$('#meu-dia .rotinas-dia .linha-rotina,#meu-dia .proximo-passo [data-sel^="rotina:"]').length===3 &&
      $('.nav[data-sel="lista:rotinas"] .n').textContent==='3','Meu dia e a lateral mostram as rotinas que esperam sem duplicar a sugerida');
    const diaLivre={...agendaDoDia(),atual:null,abre:agora()-60,fecha:agora()+3600,reunioes:[],minhas:[],conferir:[]};
    ok(sugestaoDia(diaLivre).rotina?.id==='b','a rotina mais antiga vem antes de dizer que está tudo em dia');
    ok(sugestaoDia({...diaLivre,minhas:[{key:'p',prioridade:true,pi:prazoInfo(null),texto:'Revisar'}]}).item?.key==='p',
      'a rotina não tira o lugar da prioridade explícita');
    const agendada=vezRotina(nova('s',{vezes:{[dia(0)]:{como:'agendada',quando:agora()+3600}}}));
    ok(agendada.includes('lista:rascunhos') && !agendada.includes('rotina-desfazer'),'o registro local não cancela um agendamento');
    selecionar('dia');
    ok($$('#fechamento .rotinas-dia .linha-rotina').length===3 && !$('#fechamento .rotinas-dia .para-amanha'),
      'o fechamento inclui as rotinas e as mantém fora do adiamento em lote');
    selecionar('lista:rotinas');
    ok($$('.rotinas .rotulo-fio').map(x=>x.textContent.trim()).join()==='Esperando você 3,Próximas 1,Pausadas 1','a lista separa as que esperam');
    ok(/último dia do mês · 09:00/.test($('.rotinas').textContent) && /segunda, sexta e domingo · 09:00/.test($('.rotinas').textContent) &&
      $('.linha-rotina .quando.late').textContent==='ontem','a repetição por extenso e o atraso');
    clicar('.linha-rotina[data-sel="rotina:a"]');
    ok($('#resp-rotina') && !$('#resp-rotina').value && pedidas().length===n0,'abrir a rotina não escreve nem pede nada');
    ok($('#rot-arq').textContent.includes('a planilha') && !$('#cl-rotina button'),'pede os arquivos de sempre');
    const notas=$('#rot-notas'); notas.value='Fechamos a API'; notas.dispatchEvent(new Event('input',{bubbles:true}));
    clicar('[data-x="rotina-escrever"]');
    let ped=pedidas().at(-1);
    ok(ped.action==='rotina_escrever' && ped.id==='a' && ped.notas==='Fechamos a API' && $('[data-x="rotina-escrever"]').disabled,'o Claude só escreve por clique');
    D.ocupado={}; D.rascunhos={'r:a':{texto:'Oi! Fechamos a API. [[horas da semana]]',do_claude:true,t:agora(),revisao:'v1'}};
    render(D);
    ok($('#rot-notas')===notas && notas.value==='Fechamos a API' && $('#resp-rotina').value.startsWith('Oi!'),'o texto chega sem mexer no que foi digitado');
    ok(!listaRascunhos().some(x=>x.texto.startsWith('Oi!')) && !D.rascunhos['c:C1'],'o rascunho é da rotina, não da conversa');
    const n1=pedidas().length;
    cliqueSlack('#env-rotina');
    ok(pedidas().length===n1 && $('#toast').textContent.includes('horas da semana') &&
      $('#resp-rotina').value.slice($('#resp-rotina').selectionStart,$('#resp-rotina').selectionEnd)==='[[horas da semana]]','não sai com lacuna');
    $('#resp-rotina').value='Oi! Fechamos a API.'; $('#resp-rotina').dispatchEvent(new Event('input',{bubbles:true}));
    cliqueSlack('#env-rotina');
    ok(pedidas().length===n1 && $('#toast').textContent.includes('nenhum foi anexado'),'lembra do arquivo antes de enviar');
    cliqueSlack('#env-rotina'); await esperar(20);
    ped=pedidas().at(-1);
    ok(pedidas().length===n1+1 && ped.action==='enviar_chat' && ped.confirmado===true && ped.rotina==='a' && ped.data===dia(0) && ped.channel==='C1','envia só no clique e marca a vez certa');
    D.rotinas.a=nova('a',{vezes:{[dia(0)]:{como:'enviada',t:agora(),texto:'Oi! Fechamos a API.',ts:origem.ts}}}); D.rascunhos={};
    render(D); window.__resultado({acao:'enviar_chat',pedido:ped.pedido,ok:true,ts:origem.ts});
    ok(!$('#resp-rotina') && $('#rot-estado').textContent.includes('Enviada hoje') && $('.vez-rotina[data-msg]'),'depois de enviada, mostra quando e a próxima');
    clicar('[data-x="rotina-adiantar"]');
    ok($('#resp-rotina') && !$('#resp-rotina').value,'dá para adiantar a próxima, com a caixa vazia');
    // relatório de um projeto: abrir só lê o que foi feito aqui no computador; a pessoa tira o que não entra
    {
      D.rotinas.p=nova('p',{vez:dia(0),projetos:['/home/lara/Projetos/nimbus-docs'],titulo:'[Relatório - 2026-12-18] <@U1|Ana Prado>',titulo_hoje:'[Relatório - 2026-12-22] <@U1|Ana Prado>'});
      selecionar('rotina:p');
      let c=pedidas().at(-1);
      ok(c.action==='rotina_conferir' && c.desde===null && $('#rot-feito .spin'),'abrir a rotina lê os projetos');
      const compRelatorio=UI.comp.rotina, mensagemRelatorio=$('#resp-rotina');
      ok(threadRevisada(compRelatorio)===false && !conferirRotina(compRelatorio,'oi') && $('#rot-thread .spin'),'a leitura pendente não autoriza abrir o título');
      const itens=['Rodapé igual ao do site','Menu do topo','Conversa <b>interna</b>','Tabelas','Busca','Página inicial'].map((titulo,i)=>({id:'i'+i,t:agora()-i*3600,tipo:i===1?'commit':'pedido',titulo,onde:'nimbus-docs',autor:i===1?'Rui Campos':null}));
      window.__resultado({acao:'rotina_conferir',id:'p',pedido:'velho',ok:true,itens:[],desde:agora()});
      ok($('#rot-feito .spin'),'a resposta de outra leitura não vale');
      window.__resultado({acao:'rotina_conferir',id:'p',pedido:c.pedido,ok:true,itens:[],desde:agora(),thread:null,thread_erro:'timeout'});
      ok(threadRevisada(compRelatorio)===false && !conferirRotina(compRelatorio,'oi') && $('#rot-thread').textContent.includes('Não consegui conferir'),'a leitura falhou, sem prometer abrir outra thread');
      clicar('[data-x="rotina-rever-thread"]');
      const novaLeitura=pedidas().at(-1);
      ok(novaLeitura.action==='rotina_conferir' && novaLeitura.pedido!==c.pedido,'conferir de novo só relê');
      c=novaLeitura;
      window.__resultado({acao:'rotina_conferir',id:'p',pedido:c.pedido,ok:true,itens,desde:agora()-3*86400,faltam:['/home/lara/sumiu'],cortados:0,thread:null});
      ok($$('.item-feito').length===5 && $('.item-feito small').textContent.includes('nimbus-docs') && /commit · Rui Campos/.test($$('.item-feito')[1].textContent) &&
        !$('.itens-feito b') && $('#rot-feito').textContent.includes('~/sumiu'),'mostra os mais novos, de quem é o commit e a pasta que sumiu');
      ok($('#rot-thread').textContent.includes('abre a thread “[Relatório - 2026-12-22] @Ana Prado”'),'diz que vai abrir a thread');
      ok(threadRevisada(compRelatorio)===null,'a ausência conferida permite abrir o título');
      const revisaoNova=revisaoEnvio(compRelatorio,mensagemRelatorio);
      clicar('[data-x="rotina-feitos"]'); ok($$('.item-feito').length===6,'ver todos');
      const caixa=$('[data-feito="i2"]'); caixa.checked=false; caixa.dispatchEvent(new Event('change',{bubbles:true}));
      ok($('.cab-feito .rotulo-fio').textContent.includes('5 de 6'),'conta os que ficam');
      render(D); ok(!$('[data-feito="i2"]').checked && pedidas().at(-1).pedido===c.pedido,'atualizar a tela não relê nem esquece');
      const d=$('#rot-desde'); d.value=dia(-9); d.dispatchEvent(new Event('change',{bubbles:true}));
      c=pedidas().at(-1); ok(c.action==='rotina_conferir' && c.desde===dia(-9),'dá para voltar mais no tempo');
      window.__resultado({acao:'rotina_conferir',id:'p',pedido:c.pedido,ok:true,itens,desde:agora()-9*86400,faltam:[],cortados:0,thread:{ts:'1783000000.9',de:'Bia Nunes',eu:false,t:agora()-60}});
      ok($('#rot-thread').textContent.includes('Bia Nunes abriu') && $('#rot-thread [data-thread="1783000000.9"]') && !$('[data-feito="i2"]').checked,'a thread que alguém já abriu');
      ok(threadRevisada(compRelatorio)==='1783000000.9' && revisaoEnvio(compRelatorio,mensagemRelatorio)!==revisaoNova,'uma thread nova invalida a confirmação anterior');
      clicar('[data-x="rotina-escrever"]'); c=pedidas().at(-1);
      ok(c.action==='rotina_escrever' && c.fora.join()==='i2' && c.desde===dia(-9),'só o que ficou marcado vai para o Claude');
      // os projetos desta vez: um clique tira um inteiro, e o que só teve arquivo mexido pede uma linha
      D.ocupado={};
      const varios=itens.map((x,i)=>({...x,projeto:i<4?'nimbus':'aurora'})), base={pedidos:0,commits:0,raiz:false,solto:false,novo:false,t:agora()-60};
      const projetos=[{...base,nome:'nimbus',pedidos:3,commits:1},{...base,nome:'aurora',pedidos:2,novo:true},{...base,nome:'<b>dunas</b>',arquivos:12,ultimo:'guia/dois.md'}];
      const volta=(p,x={})=>window.__resultado({acao:'rotina_conferir',id:'p',pedido:UI.rotFeito.p.pedido=p,ok:true,itens:varios,projetos,desde:agora()-9*86400,faltam:[],cortados:0,thread:null,...x});
      const proj=n=>$$('[data-feito-projeto]').find(x=>x.dataset.feitoProjeto===n), marcar=(el,v)=>{ el.checked=v; el.dispatchEvent(new Event('change',{bubbles:true})); };
      volta('v1');
      ok($$('.projeto-vez').length===3 && $$('.projeto-vez i').length===1 && proj('aurora').closest('label').textContent.includes('novo') && proj('nimbus').indeterminate && !proj('aurora').indeterminate,
        'mostra os projetos, o novo e o que está em parte');
      ok($('.so-arquivos').textContent.includes('<b>dunas</b>') && $('.so-arquivos').textContent.includes('12 arquivos mexidos') && !$('.so-arquivos input'),'avisa dos arquivos mexidos');
      marcar(proj('nimbus'),false);
      ok($('.cab-feito .rotulo-fio').textContent.includes('2 de 6') && !proj('nimbus').checked && !$('[data-feito="i0"]').checked,'desmarcar o projeto tira tudo dele');
      varios.push({id:'i9',t:agora(),tipo:'pedido',titulo:'Mais um',onde:'nimbus-docs',projeto:'nimbus',autor:null}); volta('v2');
      ok(!$('[data-feito="i9"]').checked,'o trabalho novo de um projeto desmarcado chega desmarcado');
      render(D); clicar('[data-x="rotina-escrever"]'); ok(pedidas().at(-1).fora.includes('nimbus') && pedidas().at(-1).fora.includes('i9'),'o Claude não recebe o projeto desmarcado');
      D.ocupado={}; marcar(proj('nimbus'),true);
      ok($('.cab-feito .rotulo-fio').textContent.trim().endsWith('7') && !UI.rotFeito.p.semProjeto.size,'marcar devolve tudo');
      $('#rot-notas').value='Falta a Ana aprovar';
      clicar('[data-x="rotina-contar"]');
      ok($('#rot-notas').value==='Falta a Ana aprovar\n<b>dunas</b>: ' && document.activeElement.id==='rot-notas','contar o que foi feito começa a linha do projeto');
      clicar('[data-x="rotina-contar"]'); ok($('#rot-notas').value.split('dunas').length===2,'sem repetir a linha');
      $('#rot-notas').value='';
      volta('v3',{projetos:[{...base,nome:'nimbus-docs',raiz:true,pedidos:5}]}); ok(!$('.projeto-vez'),'uma pasta que é um projeto só não precisa da lista');
      volta('v4',{itens:[{...varios[0],revisar:true,agente:'Codex CLI'},varios[1]],fontes:['Codex CLI']});
      marcar(proj('nimbus'),false);
      marcar(proj('nimbus'),true);
      ok(!$('.item-feito input').checked && $('#rot-feito').textContent.includes('Codex CLI') && !selecaoTrabalho(UI.rotFeito.p).incluir.length,'menção fora da pasta só entra com autorização');
      marcar($('.item-feito input'),true);
      ok(selecaoTrabalho(UI.rotFeito.p).incluir.join()==='i0','incluir a menção marcada');
      marcar($('.item-feito input'),false);
      ok(!selecaoTrabalho(UI.rotFeito.p).incluir.length,'desmarcar retira a autorização da menção');
      D.ocupado={}; window.__resultado({acao:'rotina_conferir',id:'p',pedido:UI.rotFeito.p.pedido='x1',ok:true,itens:[],desde:agora()-86400,faltam:[],cortados:0,thread:null});
      ok($('#rot-feito').textContent.includes('Nenhum pedido ou commit do projeto'),'sem trabalho, diz que não achou');
      window.__resultado({acao:'rotina_conferir',id:'p',pedido:UI.rotFeito.p.pedido='x2',ok:false,error:'disco'});
      ok($('#rot-feito .warn').textContent.includes('disco'),'o erro aparece no lugar da espera');
      // editor: o projeto pela lista ou pelo caminho, quanto ler e o título com as pessoas
      const usuarios=ESC.usuarios; ESC.usuarios=[{id:'U7',nome:'Bia Nunes',apelido:'bia'}];
      clicar('[data-x="rotina-editar"]');
      ok($('#rot-na-thread').checked && $('#rot-titulo').value==='[Relatório - 2026-12-18] @Ana Prado' && $('.projeto-rotina small').textContent==='~/Projetos/nimbus-docs','abre com o título legível e a pasta');
      clicar('[data-rot-acao="projeto"]'); ok(pedidas().at(-1).action==='rotina_pastas','procura as pastas do Claude Code');
      window.__resultado({acao:'rotina_pastas',ok:true,pastas:[{pasta:'/home/lara/Projetos/nimbus-docs',t:2},{pasta:'/home/lara/Projetos/aurora',t:1}]});
      ok($$('[data-rotpasta]').length===1 && $('[data-rotpasta]').textContent.includes('aurora'),'a que já está não aparece de novo');
      clicar('[data-rotpasta]');
      clicar('[data-rot-acao="projeto"]'); filtrar('#rot-pasta','~/guias'); $('#rot-pasta').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      ok(ER.projetos.join()==='/home/lara/Projetos/nimbus-docs,/home/lara/Projetos/aurora,~/guias','a pasta também entra pelo caminho');
      // a pasta escolhida na janela do sistema
      clicar('[data-rot-acao="pasta"]'); c=pedidas().at(-1);
      ok(c.action==='rotina_procurar_pasta' && $('[data-rot-acao="pasta"]').disabled,'abre a janela do sistema uma vez só');
      window.__resultado({acao:'rotina_procurar_pasta',pedido:'outro',pasta:'/tmp/x'});
      ok(ER.projetos.length===3,'resposta de outro pedido não entra');
      window.__resultado({acao:'rotina_procurar_pasta',pedido:c.pedido,pasta:null});
      ok(ER.projetos.length===3 && !$('[data-rot-acao="pasta"]').disabled,'cancelar não muda nada');
      clicar('[data-rot-acao="pasta"]'); window.__resultado({acao:'rotina_procurar_pasta',pedido:pedidas().at(-1).pedido,pasta:'/home/lara/Projetos/site'});
      ok(ER.projetos.at(-1)==='/home/lara/Projetos/site','a pasta escolhida entra na rotina');
      clicar('[data-rottira="3"]');
      clicar('[data-rottira="1"]'); clicar('[data-rot="fundo"]');
      $('#rot-titulo').value='[Relatório - 2026-12-18] @Ana Prado e @Bia Nunes'; clicar('#salvar-rotina'); c=pedidas().at(-1);
      ok(c.projetos.length===2 && c.fundo===true && c.titulo==='[Relatório - 2026-12-18] <@U1|Ana Prado> e <@U7|Bia Nunes>' && c.tipo==='claude','salva com quem o título marca');
      editorRotina.close(); await esperar(0);
      // o modelo escolhido foi numa thread de título com data: a rotina faz igual
      rotinaDaMensagem({m:{ts:'1783000000.2',thread_ts:'1783000000.1',text:'Nimbus: <@U7|Bia Nunes> aprovou'},ch:'D1'}); c=pedidas().at(-1);
      ok(c.action==='rotina_modelo' && c.th==='1783000000.1' && c.ts==='1783000000.2' && ER.modelos[0].mencoes['Bia Nunes']==='U7','pergunta de que thread é o modelo');
      window.__resultado({acao:'rotina_modelo',pedido:c.pedido,ok:true,titulo:'[Relatório - 2026-12-15] <@U1|Ana Prado>',texto:'*Nimbus*: <@U7|Bia Nunes> aprovou'});
      ok(ER.modelos[0].texto==='*Nimbus*: @Bia Nunes aprovou' && $('#rot-na-thread').checked && !$('#rot-campo-titulo').hidden && $('#rot-titulo').value==='[Relatório - 2026-12-15] @Ana Prado','e já preenche o título');
      editorRotina.close(); await esperar(0);
      ESC.usuarios=usuarios; delete D.rotinas.p; delete COMP['r:p']; UI.rotFeito=null; $('#toast').classList.remove('on');
    }
    // texto pronto: também só por clique, e o que a pessoa digitou pede confirmação
    selecionar('rotina:b');
    ok(!$('#rot-notas') && !$('#resp-rotina').value,'o texto pronto não entra sozinho');
    clicar('[data-x="rotina-escrever"]');
    ok($('#resp-rotina').value==='Bom dia! Horas até meio-dia.','usa o texto pronto');
    $('#resp-rotina').value='Mudei'; $('#resp-rotina').dispatchEvent(new Event('input',{bubbles:true}));
    clicar('[data-x="rotina-escrever"]');
    ok($('#resp-rotina').value==='Mudei' && $('[data-x="rotina-escrever"]').textContent.includes('Trocar'),'o que você digitou não some num clique');
    selecionar('rotina:e');
    ok(!$('#resp-rotina') && $('[data-x="rotina-feita"]').classList.contains('primary'),'só lembrar: sem caixa de texto');
    clicar('[data-x="rotina-pular"]');
    ok(pedidas().at(-1).como==='pulada' && pedidas().at(-1).data===dia(0),'pular vale para a vez');
    // editor: destino, dias, modelos antigos e o arquivo que eles levavam
    ESC.usuarios=[{id:'U9',nome:'Lara Souza',apelido:'lara'}];
    selecionar('lista:rotinas'); clicar('[data-x="rotina-nova"]');
    ok(editorRotina.open && $('[data-rot-acao="procurar"]').disabled,'sem destino não há onde procurar');
    filtrar('#rot-busca','lara');
    ok($$('.achado-rotina').length===1 && $('.achado-rotina').textContent.includes('Lara'),'acha pessoa sem conversa aberta');
    clicar('.achado-rotina');
    ok(ER.destino.uid==='U9' && !ER.destino.channel && $('#rot-busca').hidden,'escolhe a pessoa');
    clicar('[data-rot="mes"]'); $('#rot-dia').value='31'; $('#rot-dia').dispatchEvent(new Event('change',{bubbles:true}));
    ok($('#rot-dias').hidden && !$('#campo-rot-dia').hidden && !$('#rot-mes-curto').hidden,'todo mês pede o dia');
    clicar('[data-rot-acao="procurar"]');
    ped=pedidas().at(-1);
    window.__resultado({acao:'rotina_antigas',pedido:'velho',ok:true,itens:[]});
    ok(ped.action==='rotina_antigas' && ER.achadas==='lendo','resposta de outra busca não vale');
    window.__resultado({acao:'rotina_antigas',pedido:ped.pedido,ok:true,itens:[{ts:'1783000000.1',texto:'Oi <@U1|Ana>!\n• horas &amp; notas',arquivos:['h.xlsx']},{ts:'1782000000.1',texto:'Outra',arquivos:[]}]});
    ok($$('.opcao-modelo').length===2 && !$('#rot-arquivos').checked,'mostra as mensagens suas');
    clicar('.opcao-modelo input');
    ok($('#rot-arquivos').checked && !$('#rot-quais').hidden && ER.modelos[0].texto==='Oi @Ana!\n• horas & notas','o modelo com arquivo já marca a opção, e guarda as linhas');
    $('#rot-nome').value='Relatório'; clicar('#salvar-rotina');
    ped=pedidas().at(-1);
    ok(ped.action==='rotina_salvar' && ped.repete.cada==='mes' && ped.repete.dia===31 && ped.modelos.length===1 && ped.arquivos && ped.hora==='09:00','salva o que foi escolhido');
    window.__resultado({acao:'rotina_salvar',ok:false,error:'Confira a hora do lembrete.'});
    ok(editorRotina.open && $('#erro-rotina').textContent.includes('hora') && !$('#salvar-rotina').disabled,'o erro fica no editor');
    editorRotina.close(); await esperar(0);
    rotinaDaMensagem({m:{ts:'1783000000.2',text:'Segue a planilha',arquivos:[{nome:'horas.xlsx'}]},ch:'D1'});
    ok(ER.destino.uid==='U1' && ER.modelos[0].arquivos[0]==='horas.xlsx' && $('#rot-arquivos').checked,'criar a partir de uma mensagem já vem preenchido');
    editorRotina.close(); await esperar(0);
    filtrar('#q','rotina c');
    ok($('#list .achado[data-sel="rotina:c"]'),'a busca da lateral acha a rotina');
    clicar('#list .achado[data-sel="rotina:c"]');
    ok(UI.sel==='rotina:c' && !UI.q,'e abre');
    D.foco={chave:'rotina:b',t:UI.focoVisto+1}; render(D);
    ok(UI.sel==='rotina:b','o aviso abre a rotina');
    delete D.foco; $('#toast').classList.remove('on');
    [D.rotinas,D.rascunhos,D.slack_ok,,D.ocupado]=antes; UI.rotNotas=null; UI.rotAdiantar=null; delete COMP['r:a']; delete COMP['r:b']; ESC.usuarios=[];
    D.recentes=recAntes; selecionar(antes[3]); send=envioAntes;
  }
  // botão direito: as ações de cada coisa da lateral, sem abrir antes
  {
    const envioAntes=send; send=m=>(m.action==='placar'?placares:mensagens).push(m);
    const antes=[D.seguidas,D.rascunhos,D.recentes,D.rotinas,D.favoritos,D.slack_ok,D.ocupado,UI.sel,D.adiados,D.agendadas];
    const conv=(id,label,extra)=>({id,tipo:'canal',label,latest:origem.ts,...extra});
    Object.assign(D,{slack_ok:true,ocupado:{},favoritos:[],adiados:{},agendadas:null,rotinas:{r1:{id:'r1',nome:'Resumo da semana',destino:{channel:'C1',uid:null,nome:'#aurora',tipo:'canal'},
        repete:{cada:'dia'},hora:'09:00',tipo:'texto',texto:'Oi',modelos:[],vezes:{},vez:diaLocal(),proxima:diaLocal()}},
      recentes:[conv('C1','#aurora'),conv('C2','#nimbus',{unread:true}),{id:'D1',tipo:'dm',user:'U1',label:'@Ana Prado',latest:origem.ts}],
      rascunhos:{'c:C2':{texto:'Oi, pessoal',nome:'#nimbus',t:agora()-60,revisao:'1'},'t:C1:1783000000.1':{texto:'Vou ver',nome:'#aurora',t:agora()-90,revisao:'2'}},
      seguidas:{C1:{name:'#aurora',channel:'C1',mensagens:[],analise:{titulo:'Portal da Aurora',tarefas:[{id:1,tipo:'minha',texto:'Conferir o portal'},{id:2,tipo:'minha',texto:'Mandar as horas'}]}},
        'C2:1783000000.7':{name:'#nimbus',channel:'C2',thread_ts:'1783000000.7',titulo:'Deploy de sexta',mensagens:[],analise:null}}});
    for(const k in COMP) delete COMP[k];
    Object.assign(UI,{q:'',fechadas:{},todas:{}}); selecionar('lista:rotinas'); render(D);
    const M=$('#menu');
    const direito=(el,x=90,y=200,button=2)=>{ const e=new MouseEvent('contextmenu',{button,clientX:x,clientY:y,bubbles:true,cancelable:true}); el.dispatchEvent(e); return e; };
    const itens=()=>$$('[data-mi]>span:first-of-type',M).map(x=>x.textContent);
    const escolher=t=>{ const b=$$('[data-mi]',M).find(x=>x.textContent.includes(t)); if(!b) throw Error('menu sem '+t+': '+itens()); b.click(); };
    ok(direito($('[data-seguida="C1"]')).defaultPrevented && M.classList.contains('on') && $('.t',M).textContent==='#aurora','a conversa acompanhada tem menu');
    ok(itens().join()==='Abrir a conversa,Abrir no Slack,Ler agora com o Claude,Parar de acompanhar,Criar rotina,Fixar nos favoritos','com tudo o que dá para fazer com ela: '+itens());
    ok(Math.abs(M.getBoundingClientRect().left-90)<2 && Math.abs(M.getBoundingClientRect().top-200)<2,'o menu abre onde o mouse está');
    escolher('Parar de acompanhar');
    ok(mensagens.at(-1).action==='parar' && mensagens.at(-1).channel==='C1' && $('#toast').textContent.includes('As 2 tarefas dela saíram'),'para de acompanhar e diz o que sai da lista');
    $('#toast [data-ti="0"]').click();
    ok(mensagens.at(-1).action==='voltar_a_acompanhar' && mensagens.at(-1).chave==='C1','dá para desfazer');
    direito($('[data-seguida="C2:1783000000.7"]'));
    ok(itens()[0]==='Abrir a thread' && !itens().includes('Fixar nos favoritos'),'a thread acompanhada abre a thread');
    escolher('Abrir no Slack');
    ok(mensagens.at(-1).action==='abrir_conversa' && mensagens.at(-1).thread_ts==='1783000000.7','e no Slack também');
    const slack=id=>$$('#list .conv[data-abrir]:not([data-seguida])').find(x=>x.dataset.abrir===id);
    direito(slack('C2'));
    ok(itens().join()==='Continuar escrevendo,Abrir no Slack,Marcar como lida,Acompanhar com o Claude,Criar rotina,Fixar nos favoritos,Descartar o rascunho','conversa do Slack: '+itens());
    escolher('Marcar como lida');
    ok(mensagens.at(-1).action==='marcar_lida' && mensagens.at(-1).ts===origem.ts,'marca como lida sem abrir');
    direito(slack('C2')); escolher('Acompanhar com o Claude');
    ok(mensagens.at(-1).action==='seguir' && mensagens.at(-1).channel==='C2' && mensagens.at(-1).name==='#nimbus','começa a acompanhar');
    direito(slack('D1')); escolher('Criar rotina');
    ok(editorRotina.open && ER.destino.channel==='D1' && ER.destino.uid==='U1' && !ER.modelos.length,'a rotina já vem com a conversa');
    ok(!direito($('#rot-nome')).defaultPrevented,'num campo de texto fica o menu do sistema');
    editorRotina.close(); await esperar(0);
    direito(slack('C2')); escolher('Fixar nos favoritos');
    ok(mensagens.at(-1).action==='favorito' && D.favoritos.includes('C2'),'fixa nos favoritos');
    // rascunhos: pela lateral e pela lista
    const nav=$('.nav[data-sel="lista:rascunhos"]');
    direito(nav);
    ok(itens().join()==='#nimbus,Thread em #aurora,Descartar os 2 rascunhos','a lateral mostra cada rascunho: '+itens());
    const nr=mensagens.filter(m=>m.action==='rascunho_chat').length;
    escolher('Descartar os 2 rascunhos');
    ok(M.classList.contains('on') && listaRascunhos().length===2 && itens().at(-1)==='Clique de novo para descartar','descartar pede confirmação');
    escolher('Clique de novo');
    const apagados=mensagens.filter(m=>m.action==='rascunho_chat').slice(nr);
    ok(apagados.length===2 && apagados.every(m=>m.texto===''),'e apaga os dois');
    for(const m of apagados) resultadoRascunho({key:chaveRasc(m.channel,m.thread_ts),revisao:m.revisao,ok:true});
    ok(!listaRascunhos().length,'a lista esvazia');
    fecharMenu(); direito($('.nav[data-sel="lista:rascunhos"]'));
    ok(!M.classList.contains('on'),'sem rascunho não há menu vazio');
    // rotinas, mensagem e teclado
    direito($('.nav[data-sel="lista:rotinas"]'));
    ok(itens().join()==='Resumo da semana,Nova rotina','as rotinas do dia e uma nova');
    direito($('.linha-rotina[data-sel="rotina:r1"]')); escolher('Pausar');
    ok(mensagens.at(-1).action==='rotina_pausar' && mensagens.at(-1).sim===true,'pausa sem abrir');
    const foco=$('[data-seguida="C1"]'); foco.focus(); UI.teclado=true;
    direito(foco,0,0,0);
    ok(M.contains(document.activeElement) && M.getBoundingClientRect().top>=foco.getBoundingClientRect().top,'pela tecla de menu, abre junto do item e leva o foco');
    fecharMenu();
    ok(document.activeElement===foco,'e o foco volta');
    abrirChat('C1',{foco:false});
    CH.C1={...CH.C1,mensagens:[{ts:'1783000000.3',user:'U0',userName:'Lucas',text:'Segue o relatório',eu:true}],carregando:false,sobre:{}};
    pintarMensagens('main');
    ok(direito($('#msgs .msg[data-ts="1783000000.3"]')).defaultPrevented && itens().includes('Criar rotina com esta mensagem'),'a mensagem abre o menu do ⋯');
    fecharMenu();
    const s=getSelection(); s.selectAllChildren($('#msgs .msg[data-ts="1783000000.3"] .txt')||$('#msgs .msg[data-ts="1783000000.3"]'));
    ok(!direito($('#msgs .msg[data-ts="1783000000.3"]')).defaultPrevented,'com um trecho selecionado fica o menu de copiar');
    s.removeAllRanges(); $('#toast').classList.remove('on');

    // o placar do Slack: a mesma conta da lateral, mandada só quando muda
    selecionar('lista:agora');
    const n0=placares.length, em=n=>{ const x=new Date(); x.setDate(x.getDate()+n); return diaLocal(x); }; renderSide();
    ok(placares.length===n0,'sem mudança, nada vai para o Slack');
    D.seguidas={...D.seguidas,C1:{...D.seguidas.C1,mensagens:[{ts:origem.ts,userName:'Ana Prado',text:'Qual a data?'}],
      analise:{pendente_resposta:true,pergunta:'Ana Prado: qual a data?',tarefas:[{id:1,tipo:'minha',texto:'Conferir o portal',prazo:em(0)},
        {id:2,tipo:'minha',texto:'Mandar as horas',prazo:em(-1)},{id:3,tipo:'minha',texto:'Sem data',prazo:null},{id:4,tipo:'minha',texto:'Semana que vem',prazo:em(7)}]}}};
    render(D);
    const pl=placares.at(-1).dados, fila=totaisFila(filaAgora()).minhas;
    ok(pl.partes[0].tipo==='responder' && pl.partes[0].n===fila.filter(pedeResposta).length && pl.partes[0].txt===pl.partes[0].n+' para responder','conta quem espera resposta');
    ok(pl.partes.map(p=>p.tipo+p.n).join()===`responder${pl.partes[0].n},atrasadas1,hoje1,rotinas1` && pl.partes.slice(1).map(p=>p.txt).join()==='1 atrasada,1 para hoje,1 rotina','um assunto por vez: '+JSON.stringify(pl.partes));
    ok(pl.listas.slice(1).map(l=>l.itens[0].ok||'').join()==='Marcar como feita,Marcar como feita,','tarefa tem ✓; rotina, não');
    ok(pl.listas.slice(1).map(l=>l.itens.map(i=>i.t).join('+')).join()==='Mandar as horas,Conferir o portal,Resumo da semana','cada item num assunto só: '+JSON.stringify(pl.listas));
    ok(pl.listas[1].itens[0].tarde && pl.listas[1].itens[0].channel==='C1' && !pl.listas[3].itens[0].channel,'a rotina não tem conversa para abrir lá');
    window.__ir(JSON.stringify({k:'rotina:r1'})); ok(UI.sel==='rotina:r1','o clique lá abre a rotina aqui');
    window.__ir(JSON.stringify({k:pl.listas[1].itens[0].k})); ok(naFila(UI.sel) && UI.itemAgora===pl.listas[1].itens[0].k,'ou a tarefa');
    window.__ir(JSON.stringify({k:pl.listas[3].ir})); ok(UI.sel==='lista:rotinas','Abrir no Fio, na lista das rotinas, leva a elas');
    window.__ir('{}'); ok(!UI.sel,'ou Meu dia');
    D.config={...D.config,mostrar_no_slack:false}; render(D);
    ok(placares.at(-1).dados===null,'desligado nos Ajustes, some do Slack');
    D.config={...D.config,mostrar_no_slack:true};
    window.__contar(JSON.stringify({...D,ultimo_ciclo:agora(),seguidas:{},pendencias:{},rotinas:{},pessoais:{},cobrar:{}}));
    ok(placares.at(-1).dados.partes.length===0 && placares.at(-1).dados.vazio==='Nada para hoje','na bandeja a conta continua, sem desenhar a janela');
    delete CH.C1;
    [D.seguidas,D.rascunhos,D.recentes,D.rotinas,D.favoritos,D.slack_ok,D.ocupado,,D.adiados,D.agendadas]=antes; selecionar(antes[7]); send=envioAntes;
  }
  ok(!erros.length,erros.join(', '));
  window.Date=Real;
  return 'OK · '+total+' verificações de interface · '+fusoLocal();
})().catch(e=>'FALHOU · '+e.message+' '+e.stack).then(s=>resultado(s));
