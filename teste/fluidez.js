// Conta callbacks de animação durante rolagem simulada e mede o custo de cada atualização.
(async()=>{
  send=()=>{};
  const inicio=Math.floor(Date.now()/1000)-4000;
  const msg=i=>({ts:String(inicio+i*17)+'.123456',user:'U'+i%3, userName:['Ana Prado','Rui Campos','Bia Nunes'][i%3],text:[
    'Precisamos revisar os itens do projeto antes da entrega, você consegue conferir os últimos ajustes?',
    'Atualizei o relatório de *dezembro* e deixei os dados da equipe no documento. Obrigado!',
    'A revisão do onboarding já está pronta. Falta a validação do cliente.',
    'Tudo certo, vou conferir assim que terminar a reunião.',
    'Ajustei o prazo da entrega para quinta às 17h. Como ficou a revisão dos textos?'
  ][Math.abs(i%5)]});
  const ms=Array.from({length:50},(_,i)=>msg(i));
  const t=Array.from({length:12},(_,i)=>({id:i,texto:'Revisar a seção '+(i+1)+' do documento',tipo:'pediram',origem:{de:'Ana Prado',ts:ms[i].ts,texto:ms[i].text}}))
  const d={slack_ok:true,teamName:'Dados simulados',me:{userId:'U5',nomeCompleto:'Lucas'},config:{boas_vindas:true,modo_lider:true},
    seguidas:{C1:{name:'#projeto',channel:'C1',mensagens:ms,analise:{titulo:'Revisão da entrega',resumo:'Teste local com dados fictícios. A janela se fechará automaticamente.',tarefas:t}}},
    recentes:[{id:'C1',label:'#projeto',tipo:'canal'}],pendencias:{voce:[]}};
  UI.sel=null; UI.passosEscondidos=true;
  render(d); abrirChat('C1',{foco:false});
  const recebe=(msgs,antes=false)=>window.__chat({channel:'C1',ok:true,mensagens:msgs,antes,mais:true,leve:!antes});
  recebe(ms);
  const P=$('#msgs');
  const raf=()=>new Promise(r=>requestAnimationFrame(()=>r(performance.now())));
  const esperar=ms=>new Promise(r=>setTimeout(r,ms));
  const med=(l,q=.5)=>+l.slice().sort((a,b)=>a-b)[Math.min(l.length-1,Math.floor(l.length*q))].toFixed(2);
  const r={}; await esperar(600);
  async function rolar(duracao){
    const a=await raf();let b=a,intervalos=[];
    while(b-a<duracao){
      P.scrollTop=300+Math.round((b-a)*1.3);
      const t=await raf(); intervalos.push(t-b); b=t;
    }
    return {quadros:intervalos.length,fps:Math.round(1000*intervalos.length/(b-a)),intervaloMs:med(intervalos),p95:med(intervalos,.95),max:med(intervalos,1)};
  }
  let proxima=50;
  for(const n of [50,200]){
    if(n===200){
      for(let k=0;k<3;k++){
        const a=Number(CH.C1.mensagens[0].ts.split('.')[0]);
        const lote=Math.min(50,n-CH.C1.mensagens.length);
        const antigas=Array.from({length:lote},(_,i)=>({...msg(i),ts:String(a-(lote-i)*17)+'.123456'}));
        recebe(antigas,CH.C1.mensagens[0].ts);
        await raf();
      }
      await esperar(120);
    }
    if(P.querySelectorAll('.msg').length!==n) throw Error('Número errado de mensagens no chat');
    const normal=await rolar(1250);
    const tempos=[],pausas=[];
    for(let j=0;j<7;j++){
      const b=await raf();
      const lista=CH.C1.mensagens.slice(-29).concat(msg(proxima++));
      const antes=performance.now(); recebe(lista); void P.scrollHeight; tempos.push(performance.now()-antes);
      const c=await raf(); pausas.push(c-b);
      await esperar(65);
    }
    r[n]={normal,atualizarMedianaMs:med(tempos),atualizarMaxMs:med(tempos,1),intervaloComAtualizacao:med(pausas),amostras:tempos.map(Math.round)};
  }
  return 'OK · '+JSON.stringify(r);
})().catch(e=>'FALHOU · '+e.message+' '+e.stack).then(resultado);
