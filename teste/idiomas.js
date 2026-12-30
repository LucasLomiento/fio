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
    for(const b of $$('#main .linha-fila,#main [data-ir-item]').slice(0,6)){ b.click(); await esperar(60); ver('pendência aberta'); }
    for(const s of ['lista:rotinas','rotina:a1','rotina:b2','rotina:c3','rotina:d4','lista:adiados','lista:rascunhos','pessoas','p:U1','estilo','busca']){ selecionar(s); await esperar(80); ver(s); }
    for(const s of ['geral','avisos','escrita','conexoes']){ selecionar('ajustes'); abrirSecaoAjustes(s); await esperar(60); ver('ajustes '+s); }
    abrirChat('C2'); window.__chat({channel:'C2',ok:true,mais:true,mensagens:[{ts:ts(-3*D1),user:'U1',userName:'Ana Prado',text:'Zulu'},
      {ts:ts(-2*D1),user:'U1',userName:'Ana Prado',sistema:'mudou o tema para “Kilo”',text:''},{ts:ts(-D1),user:'U1',userName:'Ana Prado',text:'Kilo?',respostas:3,arquivos:[{id:null,oculto:true}]},
      {ts:ts(-900),user:'U0',userName:'Lara Souza',eu:true,editada:true,text:'Tango'}]}); await esperar(150); ver('conversa');
    abrirChat('C1',{painel:true}); await esperar(150); ver('conversa acompanhada');
    selecionar(null); abrirEditorTarefa(); await esperar(80); ver('nova tarefa'); $$('dialog[open]').forEach(d=>d.close());
    for(const r of [null,dados.rotinas.a1,dados.rotinas.b2]){ abrirEditorRotina(r); await esperar(80); ver('editor de rotina'); $$('dialog[open]').forEach(d=>d.close()); }
    abrirConsulta(); await esperar(80); ver('perguntar ao Claude'); $$('dialog[open]').forEach(d=>d.close());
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
