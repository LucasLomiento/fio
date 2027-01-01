// As telas em inglês ou espanhol: nada em português, nada cortado. Os dados são fictícios, sem palavras do dicionário.
(async()=>{
  const erros=[], achados=new Map(), visto=new Set(), agoraS=Date.now()/1000, D1=86400;
  send=()=>{};
  window.addEventListener('error',e=>erros.push(e.message));
  const esperar=ms=>new Promise(r=>setTimeout(r,ms));
  const iso=s=>{ const d=new Date((agoraS+s)*1000); return diaLocal(d)+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); };
  const ts=s=>(agoraS+s).toFixed(6);
  const ditos=new Set(Object.values(DIC).map(v=>v.replace(/\s+/g,' ').trim()));
  const PT=IDIOMA==='en'?/[ãõçáéíóúâêô]|\b(não|você|para|hoje|uma|(?<!-)dos|das|com|sem|seu|sua|mais)\b/i:/[ãõç]|\b(não|você|hoje|uma|das|seu|sua|mais|em|ou)\b/i;
  let telas=0;
  function ver(tela){
    telas++;
    const olhar=t=>{
      t=(t||'').replace(/\s+/g,' ').trim();
      if(!/\p{L}{2}/u.test(t) || visto.has(t)) return; visto.add(t);
      const chave=Object.hasOwn(DIC,t) && DIC[t]!==t && !ditos.has(t);
      if((chave || PT.test(t) || /\{\d\}/.test(t)) && !/Português|São Paulo|Bogotá/.test(t)) achados.set(t,tela);
    };
    const w=document.createTreeWalker(document.body,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
    for(let n=w.nextNode();n;n=w.nextNode()){
      if(n.nodeType===3){ if(!/^(SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) olhar(n.data); }
      else for(const a of ['title','aria-label','placeholder']) olhar(n.getAttribute(a));
    }
    for(const el of $$('button,h1,h2,.segm,.tabs,.abas')) if(el.offsetParent && getComputedStyle(el).overflowX==='visible' && el.scrollWidth>el.clientWidth+2)
      achados.set('não cabe: '+el.textContent.trim().slice(0,60),tela);
    if($('#main').scrollWidth>$('#main').clientWidth+1) achados.set('a tela rola para o lado',tela);
  }
  const origem={ts:ts(-7200),texto:'Zed kilo?',de:'Ana Prado'};
  const tarefas=[{id:1,tipo:'pediram',texto:'Zulu 1',prazo:iso(3600),origem,para:'Ana Prado'},{id:2,tipo:'prometi',texto:'Zulu 2',prazo:iso(-D1),para:'Rui Campos'},
    {id:3,tipo:'minha',texto:'Zulu 3',prazo:null,bloqueante:true},{id:4,tipo:'minha',texto:'Zulu 4',prazo:iso(9*D1)}];
  const rotina=(id,extra)=>({id,nome:'Kilo '+id,destino:{channel:'C1',uid:null,nome:'#aurora',tipo:'canal'},repete:{cada:'semana',dias:[0,2]},hora:'09:00',tipo:'claude',
    texto:'',contexto:'Tango',modelos:[],arquivos:true,quais:'x.pdf',pausada:false,criada:agoraS,desde:agoraS,vezes:{},vez:diaLocal(),atrasada:false,proxima:iso(5*D1).slice(0,10),...extra});
  const dados={slack_ok:true,ultimo_ciclo:agoraS,agenda:{estado:'ok',atualizada:agoraS},me:{userId:'U0',nomeCompleto:'Lara Souza'},versao:'1.0.0',bandeja:true,
    config:{boas_vindas:true,modo_lider:true,expediente:[9,18],fuso_extra:'Asia/Tokyo',idioma:IDIOMA},
    equipe:[{id:'U1',nome:'Ana Prado',avatar:null}],estilo:{guia:'- Tango',t:agoraS-D1,n:40,frases:['Kilo']},
    seguidas:{C1:{name:'#aurora',channel:'C1',since:agoraS-5*D1,analise_t:agoraS-600,mensagens:[{ts:origem.ts,user:'U1',userName:'Ana Prado',text:origem.texto}],
      analise:{titulo:'Tango',resumo:'Zulu kilo',tarefas,decisoes:[],aguardando_de:[{id:5,quem:'Ana Prado',quem_id:'U1',o_que:'Zulu 5'}]}}},
    reunioes:[{inicio_iso:iso(-600),fim_iso:iso(1200),titulo:'Kilo',inicio:'x'},{inicio_iso:iso(5400),fim_iso:iso(9000),titulo:'Tango',inicio:'x'}],
    recentes:[{id:'D1',tipo:'dm',user:'U1',label:'@Ana Prado',latest:ts(-900),unread:true,mentions:1},{id:'C1',tipo:'canal',label:'#aurora',latest:ts(-900)},{id:'C2',tipo:'privado',label:'#nimbus',latest:ts(-9000),unread:true}],
    pessoais:{'local:1':{key:'local:1',texto:'Zulu 6',prazo:iso(D1).slice(0,10),passo:'Zulu 7',origem:null,criada:agoraS-D1}},
    rotinas:{a1:rotina('a1'),b2:rotina('b2',{tipo:'texto',texto:'Zulu',repete:{cada:'mes',dia:31},vez:iso(-2*D1).slice(0,10),atrasada:true}),
      c3:rotina('c3',{tipo:'lembrete',repete:{cada:'uteis'},vez:null}),d4:rotina('d4',{pausada:true,repete:{cada:'dia'}})},
    pendencias:{voce:[{key:'aw:D1',tipo:'dm',channel:'D1',label:'@Ana Prado',de:'Ana Prado',de_id:'U1',texto:'Zed?',desde:ts(-900),ultima_ts:ts(-900)}],
      eles:[{key:'cb:C2',channel:'C2',label:'#nimbus',quem:'Rui Campos',texto:'Kilo?',desde:ts(-3*D1),ts:ts(-3*D1)}]},
    adiados:{'tar:C1:t4':{ate:agoraS+7200,titulo:'Zulu 4',t:agoraS}},eventos:[]};
  try {
    ESC.pedido=true; render(dados); await esperar(250); ver('Meu dia');
    for(const f of ['tudo','responder','tarefas','prometi','esperando']){ UI.filtro=f; selecionar('lista:agora'); await esperar(60); ver('Pendências '+f); }
    { const antes=UI.quadros; UI.quadros='projeto'; UI.verConcluidas=true; D.ocupado={...D.ocupado,projetos:'separando'}; render(D); await esperar(60); ver('Pendências por projeto');
      $('[data-act="agrupar-fila"]').click(); await esperar(60); ver('Organizar pendências'); fecharMenu(); delete D.ocupado.projetos; UI.quadros=antes; UI.verConcluidas=undefined; render(D); }
    { // o que chegou depois do seu "pronto", a direta sobre outra conversa e a página de alguém com filtros
      const antes=[D.pendencias,D.equipe_dados,UI.quadros], oferta=(n,x)=>({key:'as:C8:'+n+'.0:1',channel:'C8',root:n+'.0',ts:ts(-900),texto:'Zed '+n,quem:'Rui Campos',quem_id:'U2',label:'#nimbus',nota:'',disse:'kilo',...x});
      D.pendencias={...D.pendencias,assumidas:[oferta(1,{modo:'voltou',resposta:{quem:'Ana Prado',texto:'Kilo tango',prazo:iso(5*D1).slice(0,10)}}),oferta(2,{modo:'levou',com:'Ana Prado'}),oferta(3,{modo:'levou',com:null})],
        voce:[{key:'aw:D1',tipo:'dm',channel:'D1',label:'@Ana Prado',de:'Ana Prado',de_id:'U1',texto:'Zed?',desde:ts(-900),ultima_ts:ts(-900),contexto:[],sobre:{channel:'C8',thread_ts:'1.0',ts:ts(-5000),de:'Rui Campos',de_id:'U2',texto:'Zed 1',label:'#nimbus'}}]};
      for(const q of ['projeto',false]){ UI.quadros=q; render(D); selecionar('lista:agora'); await esperar(60); ver('ofertas novas'); }
      escolherItem('aw:D1'); await esperar(60); ver('direta sobre outra conversa');
      { const k='as:C8:1.0:1', mais={ocupado:D.ocupado,volta:D.volta,historico:D.historico}; Object.assign(D.pendencias.assumidas[0],{disse_ts:ts(-9000),nota:'Kilo',nota_ts:ts(-100),com:'Ana Prado',direta:'D1'});
        D.volta={passo:'mencoes',n:2,de:4,lista:agoraS-9000}; D.ocupado={['of:'+k]:'resumindo'}; UI.ofertaAberta=k; render(D); await esperar(60); ver('oferta aberta, lendo');
        { const p=D.pessoais, f=D.feitos; D.pessoais={...p}; D.feitos={...f}; tarefaDaOferta(k); await esperar(60); ver('tarefa criada da oferta'); D.pessoais=p; D.feitos=f; D.ocupado={['of:'+k]:'resumindo'}; UI.ofertaAberta=k; }
        for(const passo of ['seguidas','recentes','pendencias']){ D.volta={...D.volta,passo}; render(D); ver('lendo o Slack '+passo); }
        D.volta=null; D.ocupado={}; D.contextos={[k]:{erro:'Zed'}}; render(D); ver('oferta aberta, com erro'); D.contextos={[k]:{titulo:'Zed',resumo:'Kilo'}}; render(D); ver('oferta aberta');
        D.contextos={}; render(D); ver('oferta aberta, sem resumo'); UI.ofertaAberta=null; D.contextos={};
        D.historico={'re:aw:D1:9.0':{key:'re:aw:D1:9.0',tipo:'resposta',marcada:true,texto:'Zed',channel:'D1',conv:'@Ana Prado',quem:'Ana Prado',origem:{ts:ts(-900),de:'Ana Prado',uid:'U1',texto:'Zed'},feito_em:agoraS-10,prova:null}};
        UI.verConcluidas=true; render(D); escolherItem('re:aw:D1:9.0'); await esperar(60); ver('tirado da fila'); UI.verConcluidas=undefined; UI.expandido=null; Object.assign(D,mais); render(D); }
      const p=(ch,s,prazo,label)=>({key:'pr:'+ch+':'+s,ts:ts(-s),channel:ch,label,texto:'Zulu '+s,mensagem:'Zulu '+s,prazo,thread_ts:null});
      D.equipe_dados={U1:{atualizado:agoraS,info:{nome:'Ana Prado'},promessas:[p('C8',4000,iso(-2*D1).slice(0,10),'#nimbus'),p('C9',5000,iso(0).slice(0,10),'#tango'),p('C9',6000,iso(-3*D1).slice(0,10),'#tango'),p('C10',7000,iso(6*D1).slice(0,10),'#kilo')],
        esperam:[7,8].map(n=>({key:'aw:C9:'+n,tipo:'mencao',channel:'C9',thread_ts:n+'.0',de:'Rui Campos',de_id:'U2',texto:'Zed?',ts:ts(-3000),ultima_ts:ts(-3000),desde:ts(-3000),n:1,label:'#tango',contexto:[]})),
        espera:[{key:'ao:C8:1',channel:'C8',ts:ts(-9000),texto:'Kilo?',quem:'Rui Campos',label:'#nimbus'}]}};
      for(const o of ['projeto','urgencia']){ UI.ordemPessoa=o; selecionar('p:U1'); renderMain(); await esperar(60); ver('página de alguém '+o); }
      for(const t of ['precisa','prometeu','outros']){ $('#main [data-tipo-pessoa="'+t+'"]').click(); await esperar(30); ver('filtro '+t); }
      for(const a of ['projeto-pessoa','ordem-pessoa']){ $('#main [data-act="'+a+'"]').click(); await esperar(40); ver('menu '+a); fecharMenu(); }
      UI.ordemPessoa='projeto'; UI.ficha=null; [D.pendencias,D.equipe_dados,UI.quadros]=antes; selecionar('lista:agora'); render(D); }
    for(const b of $$('#main .linha-fila,#main [data-ir-item]').slice(0,6)){ b.click(); await esperar(60); ver('pendência aberta'); }
    for(const s of ['lista:rotinas','rotina:a1','rotina:b2','rotina:c3','rotina:d4','lista:adiados','lista:rascunhos','pessoas','p:U1','estilo','busca']){ selecionar(s); await esperar(80); ver(s); }
    for(const s of ['geral','avisos','escrita','conexoes']){ selecionar('ajustes'); abrirSecaoAjustes(s); await esperar(60); ver('ajustes '+s); }
    D.previa_temporaria=true;
    abrirSecaoAjustes('geral'); $('#previa-reiniciar').click(); ver('reiniciar prévia');
    $('#previa-cancelar').click(); delete D.previa_temporaria; abrirSecaoAjustes('conexoes');
    abrirEditorAgente();
    $('#agente-modelos').open=true;
    for(const tipo of ['claude','codex','gemini','api']){
      $('#agente-tipo input[value="'+tipo+'"]').click();
      $('#modelo-leitura').click(); ver('agente '+tipo);
      fecharSugestoesModelo();
      const area=$('#editor-agente .corpo-editor');
      if(area.scrollWidth>area.clientWidth+1) throw Error('o editor de modelos rola para o lado');
    }
    editorAgente.close();
    const chamada={tipo:'claude',modelo:'sonnet',guia:true,funcao:'escrita',ok:true,t:agoraS};
    render({...dados,config:{...dados.config,agente:{tipo:'api',modelo:'test'}},ultimo_agente:chamada});
    window.__resultado({acao:'checar',agente:{tipo:'api',ok:true,logado:null},claude:true,claude_logado:true});
    ver('conexões com API');
    render({...dados,ultimo_agente:{...chamada,guia:false,ok:false,erro:'Error'}}); ver('última falha do agente');
    render(dados);
    abrirChat('C2'); window.__chat({channel:'C2',ok:true,mais:true,mensagens:[{ts:ts(-3*D1),user:'U1',userName:'Ana Prado',text:'Zulu'},
      {ts:ts(-2*D1),user:'U1',userName:'Ana Prado',sistema:'mudou o tema para “Kilo”',text:''},{ts:ts(-D1),user:'U1',userName:'Ana Prado',text:'Kilo?',respostas:3,arquivos:[{id:null,oculto:true}]},
      {ts:ts(-900),user:'U0',userName:'Lara Souza',eu:true,editada:true,text:'Tango'}]}); await esperar(150); ver('conversa');
    abrirChat('C1',{painel:true}); await esperar(150); ver('conversa acompanhada');
    selecionar(null); abrirEditorTarefa(); await esperar(80); ver('nova tarefa'); $$('dialog[open]').forEach(d=>d.close());
    for(const r of [null,dados.rotinas.a1,dados.rotinas.b2]){ abrirEditorRotina(r); await esperar(80); ver('editor de rotina'); $$('dialog[open]').forEach(d=>d.close()); }
    abrirConsulta(); await esperar(80); ver('perguntar ao Claude');
    for(const nivel of ['low','medium','high']){
      $('#consulta-esforco [data-effort="'+nivel+'"]').click();
      ver('esforço '+nivel);
      for(const el of [$('#consulta .rodape-editor'),$('#consulta-opcoes'),$('#consulta-esforco')]){
        if(el.scrollWidth>el.clientWidth+1) throw Error('os controles de esforço rolam para o lado');
      }
      enviarConsulta('Zulu');
      const id=consultaAndando().id;
      const pesquisa={chamadas:2,max_chamadas:3,minutos:3,paginas:2,mensagens:17,threads:1,projetos:2,falhas:1,cortes:2,segundos:71,motivo:''};
      window.__consulta({id,fase:'buscando',q:'Zulu',pesquisa}); ver('pesquisando '+nivel);
      window.__consulta({id,ok:true,texto:'**Zulu**',pesquisa:{...pesquisa,motivo:'chamadas'}}); ver('limite atingido '+nivel);
    }
    novaConsulta(); ver('nova conversa sem histórico');
    $$('dialog[open]').forEach(d=>d.close());
    const pediu=quem=>{ const d=document.createElement('div'); d.innerHTML=esperaLinha({quem,tarefa:'Zulu',desde:agoraS-600,oks:['z']},'Ana Prado',{nome:'Ana Prado'}); return d.textContent.replace(/\s+/g,' '); };
    for(const [quem,frase] of Object.entries(IDIOMA==='en'?{'Lara Souza':'Ana asked you: zulu','Rui Campos':'Ana asked Rui: zulu'}:{'Lara Souza':'Ana te pidió: zulu','Rui Campos':'Ana pidió a Rui: zulu'}))
      if(!pediu(quem).includes(frase)) throw Error('quem pediu a quem: '+pediu(quem));
    for(let p=0;p<5;p++){ if(!p) abrirBoasVindas(); irBV(p); await esperar(50); ver('boas-vindas '+p); }
    fecharBoasVindas();
    render({slack_ok:false,config:{boas_vindas:true,idioma:IDIOMA},agenda:{estado:'ausente'},pessoais:{}}); await esperar(80); ver('sem o Slack');
    if(erros.length) throw Error(erros.join(' | '));
    if(SEM_TRADUCAO.size) throw Error('sem tradução: '+[...SEM_TRADUCAO].slice(0,20).join(' | '));
    if(achados.size) throw Error([...achados].slice(0,40).map(([t,q])=>`[${q}] ${t}`).join('\n'));
    responder({action:'resultado',texto:`OK · ${IDIOMA} · ${telas} telas, ${visto.size} textos`});
  } catch(e){ responder({action:'resultado',texto:`FALHOU · ${IDIOMA} · ${e.message} ${e.stack?.split('\n')[0]||''}`}); }
})();
