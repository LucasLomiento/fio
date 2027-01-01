"use strict";
// ======================================================================
// estado novo vindo do app
// ======================================================================
const LOGO='<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--action)"/><path d="M8 23c0-10 16-4 16-14" fill="none" stroke="var(--on-action)" stroke-width="2.3"/><g fill="var(--on-action)"><circle cx="8" cy="23" r="2.7"/><circle cx="24" cy="9" r="2.7"/></g></svg>';
let primeiraVez=true;
function applyTheme(t){
  const r=document.documentElement.style;
  r.colorScheme=t.esquema||'light';
  const map={bg:'--bg',fg:'--fg',muted:'--muted',accent:'--accent',elem:'--elem',elemHover:'--elemHover',sel:'--sel',
    border:'--border',hair:'--hair',ok:'--ok',warn:'--warn',err:'--err',elevated:'--elevated',bar:'--bar',ghostHover:'--ghostHover'};
  for(const k in map) if(t[k]) r.setProperty(map[k], t[k]);
  r.setProperty('--fonte-tema', t.uiFont?`"${t.uiFont}"`:'var(--fonte-base)');
  r.setProperty('--mono-tema', t.monoFont?`"${t.monoFont}"`:'"Geist Mono"');
}
function render(data){
  if(movendo){ movendo.depois=data; return; }
  D=data;
  if(dialogoPrevia.open && D.previa_temporaria!==true) dialogoPrevia.close();
  if(idiomaMudou(cfg().idioma)) return;
  if(nomeAgenteMudou(cfg().agente?.tipo)){
    CHK=null; chkPedido=salvarAgente.disabled; // ao salvar, a confirmação pede a nova checagem
    delete ESPERA.instalar; delete ESPERA.login;
    UI.comoClaude=false;
  }
  lerVista();
  atualizarPerfilConsulta();
  if(data.theme) applyTheme(data.theme);
  // seleções do Fio antigo viram conversas
  if(UI.sel && /^(seg|rec):/.test(UI.sel)) UI.sel='c:'+UI.sel.slice(4).split(':')[0];
  if(UI.sel && /^(aw|men):/.test(UI.sel)) UI.sel=null;
  if(primeiraVez && cfg().boas_vindas===false) abrirBoasVindas();
  // "Acompanhar" (aqui ou no Slack) abre direto a conversa
  if(D.foco && D.foco.t > UI.focoVisto){
    UI.focoVisto=D.foco.t; localStorage.setItem('fio.foco', String(D.foco.t));
    if(!$('#bv').classList.contains('on')){
      const [ch, th]=String(D.foco.chave).split(':');
      if(ch==='rotina'){ primeiraVez=false; selecionar('rotina:'+th); renderStatus(); return; }
      const ja = UI.sel==='c:'+ch && ((UI.thread&&UI.thread.ts)||undefined)===th;
      if(!ja) abrirChat(ch, {thread:th, painel:true});
    }
  }
  // O Slack voltou: um pedido de pessoas e emojis feito com ele fora pode ter ficado sem resposta.
  if(D.slack_ok && UI.slackAntes===false) ESC.pedido=false;
  // O Slack caiu (ou começou fora): uma conferência diz se ele está aberto sem a porta do Fio (o aviso muda o botão).
  if(!D.slack_ok && UI.slackAntes!==false) send({action:'checar'});
  UI.slackAntes=!!D.slack_ok;
  // A janela fica aberta por dias: pessoas novas, nomes e emojis do espaço são lidos de novo a cada hora.
  if(D.slack_ok && (!ESC.carregado || Date.now()-(ESC.t||0)>3600e3) && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
  if(primeiraVez){
    primeiraVez=false;
    if(chatAberto() && !$('#msgs')){ abrirChat(chatAberto(), {foco:false}); return; }
  }
  renderTop(); renderSide(); renderMain(); renderRight(); renderStatus();
  if($('#pal').classList.contains('on')) renderPal();
  if($('#bv').classList.contains('on') && BV.passo!==1) pintarBV();
}

// ---------- respostas do app ----------
window.__render = function(json){ try{ render(typeof json==='string'?JSON.parse(json):json); }catch(e){ console.log('render err', e && e.stack || e); } };
window.__chat = function(json){
  try{
    const r=typeof json==='string'?JSON.parse(json):json;
    const k=chaveCH(r.channel, r.thread_ts);
    const c=CH[k] || (CH[k]={mensagens:[]});
    c.carregando=false;
    if(!r.ok){ c.erro=r.error||'erro'; c.antigas=false; }
    else {
      c.erro=null;
      const novas=r.mensagens||[];
      if(r.antes){
        const vistas=new Set(c.mensagens.map(m=>m.ts));
        c.mensagens=novas.filter(m=>!vistas.has(m.ts)).concat(c.mensagens);
        c.mais=r.mais; c.antigas=false; c.prepend=true;
      } else {
        const ini=novas.length?Number(novas[0].ts):Infinity;
        let velhas=c.mensagens.filter(m=>Number(m.ts)<ini);
        const tinha=c.mensagens.length;
        // A leitura nova não encosta no que estava guardado (a conversa andou muito desde
        // a última vez): o guardado sai, senão ficaria um buraco no meio do histórico.
        const buraco=r.mais && !r.thread_ts && !c.antigas && tinha && novas.length && velhas.length===tinha;
        if(buraco) velhas=[];
        c.mensagens=velhas.concat(novas);
        if(buraco) c.mais=true;
        else if(!r.leve || !tinha) c.mais = r.thread_ts ? false : (velhas.length ? c.mais : r.mais);
        if(!tinha) c.irFim=true;
        tirarEnviados(k);
      }
      if(r.sobre){ c.sobre=r.sobre; if(c.lidoAoAbrir===undefined) c.lidoAoAbrir=r.sobre.lido||0; }
    }
    const naTela = chatAberto()===r.channel && !r.thread_ts;
    const naThread = UI.thread && UI.thread.channel===r.channel && UI.thread.ts===r.thread_ts && UI.rtab==='thread';
    if(naTela){
      if(!(UI.editando && UI.editando.onde==='main')) pintarMensagens('main');
      pintarCabecalho(r.channel);
      if(UI.rtab==='detalhes') renderRight();
    }
    if(naThread && !(UI.editando && UI.editando.onde==='thread')) pintarMensagens('thread');
  }catch(e){ console.log('chat err', e && e.stack || e); }
};
window.__imagens = function(json){
  const r=typeof json==='string'?JSON.parse(json):json;
  for(const [id,url] of Object.entries(r||{})){
    delete IMG[id]; IMG[id]=url;   // a ordem de IMG é a da chegada: a mais nova por último
    $$(`.img[data-fid="${CSS.escape(id)}"]`).forEach(el=>{ el.innerHTML=`<img src="${url}" alt="">`; });
    // ampliada: a versão grande (id:g) troca a miniatura; a miniatura só entra se a grande ainda não veio
    if(UI.lb && (id===UI.lb+':g' || (id===UI.lb && !IMG[id+':g']))){ const b=$('#lb .lbimg'); if(b) b.innerHTML=`<img src="${url}" alt="">`; }
  }
  // A janela fica aberta por dias: guarde só as últimas 300 miniaturas, fora as que estão
  // na tela. As outras a conversa pede de novo quando voltarem a aparecer.
  const ids=Object.keys(IMG);
  if(ids.length>300){
    const naTela=new Set($$('.img[data-fid]').map(el=>el.dataset.fid).concat(UI.lb?[UI.lb, UI.lb+':g']:[]));
    for(const id of ids.slice(0,ids.length-300)) if(!naTela.has(id)) delete IMG[id];
  }
};
window.__escrita = function(json){
  const r=typeof json==='string'?JSON.parse(json):json;
  ESC.pedido=false;
  // Slack fora: nada chegou. O pedido sai de novo quando o Slack voltar (render).
  if(r.ok===false) return;
  // a releitura de hora em hora sem novidade não repinta a conversa aberta
  const chave=JSON.stringify([r.usuarios||[], r.emojis||{}]);
  if(ESC.carregado && chave===ESC.chave){ ESC.t=Date.now(); return; }
  ESC.chave=chave;
  ESC.usuarios=r.usuarios||[]; ESC.emojis=r.emojis||{}; ESC.carregado=true; ESC.t=Date.now();
  ESC.versao=(ESC.versao||0)+1;
  if($('#emo').classList.contains('on')) pintarEmojis(($('#emo-q')||{}).value||'');
  if($('#men').classList.contains('on') && $('#men')._onde) sugerirMencao($('#men')._onde);
  // emojis do espaço que já estavam na tela
  if(chatAberto() && !UI.editando) pintarMensagens('main');
  renderSide();
  // a paleta de pessoas e a página da pessoa usam a lista do espaço (nomes e fotos)
  if($('#pal').classList.contains('on')) renderPal();
  if(UI.sel==='pessoas'||UI.sel?.startsWith('p:')){ renderMain(); renderRight(); }
};
window.__resumo = function(json){
  const r=typeof json==='string'?JSON.parse(json):json;
  RESUMO[r.chave]={texto:r.texto, erro:r.erro, t:r.t};
  if(D && D.ocupado) delete D.ocupado[r.chave];
  renderRight();
};
// arquivo baixado que o Fio oferece abrir (o resto só aparece na pasta); o Windows ignora pontos e espaços no fim do nome
const ABRIVEIS=new Set(('pdf txt md csv tsv log json rtf odt ods odp doc docx xls xlsx ppt pptx '+
  'png jpg jpeg gif webp bmp heic heif avif tif tiff mp3 m4a wav ogg opus flac mp4 m4v mov webm mkv '+
  'zip 7z rar tar gz tgz epub psd ai yaml yml').split(' '));   // svg, xml e html ficam de fora: abrem no navegador com conteúdo ativo
function abrivel(nome){ const m=/\.([a-z0-9]+)$/i.exec(String(nome||'').replace(/[. ]+$/,'')); return !!m && ABRIVEIS.has(m[1].toLowerCase()); }
window.__resultado = function(json){
  const r=typeof json==='string'?JSON.parse(json):json;
  if(r.pedido && ESPERANDO[r.pedido]){ ESPERANDO[r.pedido](r); return; }
  if(r.acao==='lembrar'){ toast(r.ok?T`Lembrete criado no sino da barra`:r.error); return; }
  if(r.acao==='rascunho_chat'){ resultadoRascunho(r); return; }
  if(['adiar','dispensar','cobrar','descobrar'].includes(r.acao) && !r.ok){ toast(r.error); return; }
  if(['tarefa_salvar','tarefa_excluir','priorizar'].includes(r.acao)){ resultadoPlanejamento(r); return; }
  if(['agendar','desagendar','abrir_dm'].includes(r.acao)){ resultadoExtra(r); return; }
  if(r.acao==='agenda_dia'){ resultadoAgenda(r); return; }
  if(r.acao==='enviar_chat'){ enviou(r); return; }
  if(r.acao?.startsWith('rotina_')){ resultadoRotina(r); return; }
  if(['reagir','editar_msg','apagar_msg'].includes(r.acao)){
    if(!r.ok){
      toast({reagir:T`A reação não foi`,editar_msg:T`A edição não foi`,apagar_msg:T`A mensagem não foi apagada`}[r.acao]+(r.acao==='apagar_msg'?'':T` salva`)+'. '+erroSlack(r.error));
      const ch=chatAberto(); if(ch) send({action:'abrir_chat', channel:ch});
      if(UI.thread) send({action:'abrir_chat', channel:UI.thread.channel, thread_ts:UI.thread.ts});
    }
    return;
  }
  if(r.acao==='baixar'){
    // "Abrir" só para documento, imagem ou mídia comum; programa, script ou atalho fica só na pasta
    if(r.ok) toast(T`Salvo em Downloads: ${r.nome}`, [...(abrivel(r.nome)?[{t:T`Abrir`, fn:()=>send({action:'abrir_arquivo', caminho:r.caminho})}]:[]),
      {t:T`Mostrar na pasta`, fn:()=>send({action:'abrir_arquivo', caminho:r.caminho, pasta:true})}]);
    else toast(T`Não consegui baixar. ${erroSlack(r.error)}`);
    return;
  }
  if(r.acao==='checar'){
    if(r.agente && r.agente.tipo!==tipoAgente) return; // resposta do agente anterior
    CHK=r;
    if(UI.sel==='ajustes') renderAjustes($('#main'));
    // sem o Slack, o aviso e os primeiros passos trocam o botão quando ele está aberto sem a porta do Fio
    else if(D && !D.slack_ok){ renderMain(); renderRight(); }
    if($('#bv').classList.contains('on') && BV.passo===1) pintarBV(false);
    return;
  }
  if(r.acao==='instalar_claude' || r.acao==='entrar_claude'){
    if(r.ok) return;
    delete ESPERA.instalar; delete ESPERA.login; UI.comoClaude=true; pintarConexoes();
    toast(r.acao==='instalar_claude'?T`Não consegui abrir o terminal. Siga o passo a passo.`:T`Não consegui abrir o terminal. Abra um e rode: claude auth login`);
    return;
  }
  if(r.acao==='slack_sozinho'){
    toast(r.chamada?T`O Slack está em uma chamada. Quando ela terminar, clique em “Fechar e reabrir o Slack”.`:T`Abrindo o Slack de novo, já conectado ao Fio…`);
    return;
  }
  if(r.acao==='abrir_slack'){
    // o Slack já estava aberto do jeito normal: o clique só trouxe esse Slack para a frente
    if(r.aberto_sem_porta) delete ESPERA.slack, toast(T`O Slack já estava aberto sem a conexão do Fio`,
      [{t:T`Fechar e reabrir`, fn:()=>{ send({action:'reabrir_slack'}); toast(T`Fechando o Slack e abrindo pelo Fio…`); }}]);
    return;
  }
};

// ======================================================================
// cliques
// ======================================================================
function claudeEscrever(onde, instrucao){
  const c=UI.comp[onde], ta=$('#resp-'+onde); if(!c||!ta) return;
  if(c.rotina){ escreverRotina(instrucao); return; }
  if(!D.slack_ok){ toast(T`O Slack não está conectado ao Fio`); return; }
  if(onde==='main' && compacta() && painelVisivel()) alternarPainel();
  salvarRascunho(c);
  send({action:'rascunhar_chat',revisao:rascunhoDe(c)?.revisao||'', channel:c.ch, thread_ts:c.th, instrucao:instrucao||null, texto:ta.value});
  D.ocupado=D.ocupado||{}; D.ocupado[chaveRasc(c.ch,c.th)]='escrevendo';
  pintarComposer(onde);
}
function menuAjustar(el, onde){
  const op=(t,i)=>({t, ic:ICON.spark, fn:()=>claudeEscrever(onde, i)});
  abrirMenu(el, [op(T`Outra versão`,'Escreva de novo, de outro jeito.'), op(T`Mais curta`,'Deixe mais curta e direta.'),
    op(T`Mais formal`,'Deixe mais formal e cuidadosa.'), op(T`Mais simpática`,'Deixe mais calorosa e simpática, sem exagero.'),
    op(T`Corrigir o português`,'Só corrija ortografia e gramática, sem mudar o tom.'), op(T`Em inglês`,'Traduza para inglês, mesmo tom.')], T`Pedir ao Claude`);
}
function perguntar(txt){
  txt=(txt||'').trim(); const ch=chatAberto(); if(!txt||!ch) return;
  const c=seguidaDoChat(ch, UI.thread&&UI.thread.channel===ch?UI.thread.ts:null); if(!c) return;
  send({action:'perguntar',chave:c.k,texto:txt});
  const s=D.seguidas[c.k]; if(s){ s.chat=(s.chat||[]).concat([{papel:'eu',texto:txt,t:agora()}]); D.ocupado=D.ocupado||{}; D.ocupado[c.k]='pensando'; }
  const i=$('#askin'); if(i) i.value='';
  renderRight(); const R=$('#rbody'); R.scrollTop=R.scrollHeight;
}
function baixar(fid){
  const f=ARQ[fid]; if(!f||!f.url){ toast(T`Este arquivo não pode ser baixado por aqui`); return; }
  send({action:'baixar', url:f.url, nome:f.arquivo||f.nome}); toast(T`Baixando ${f.nome}…`);
}
function seguirConversa(ch){
  const r=conversa(ch); send({action:'seguir', channel:ch, name:r?r.label:ch});
  mostrarPainel('claude');
  toast(T`O Claude está lendo ${r?r.label:T`a conversa`}`); renderTop(); renderRight();
}

const SELETOR='[data-bv],[data-bvesc],[data-ti],[data-mi],[data-emoji],[data-mencao],[data-it],[data-act],[data-sel],[data-abrir],[data-sec],[data-todas],[data-feitas],'+
  '[data-ir-item],[data-descartar],[data-desadiar],[data-readiar],[data-desfazer],[data-seguir],[data-seguir-thread],[data-fav],[data-noslack],[data-rtab],[data-mact],[data-reacao],'+
  '[data-ver],[data-baixar],[data-arqslack],[data-fecharlb],[data-edsalvar],[data-edcancelar],[data-fer],[data-claude],[data-enviar],[data-rmanx],'+
  '[data-av],[data-tar],[data-lembrar],[data-pend],[data-ask],[data-parar],[data-analisar],[data-resumir],[data-estilo],[data-cfg],[data-texto],[data-tema],[data-idioma],[data-exp],'+
  '[data-antigas],[data-recarregar],[data-thread],[data-url],[data-canal],[data-pi],#team,'+
  '[data-oferta],[data-reler],[data-reabrir],[data-tirar],[data-dm],[data-resumo-pessoa],[data-entender],[data-pequipe],[data-seguir-frente],[data-x]';
function favoritar(ch){
  const sim=!(D.favoritos||[]).includes(ch);
  send({action:'favorito', id:ch, sim});
  D.favoritos=sim?(D.favoritos||[]).concat([ch]):(D.favoritos||[]).filter(x=>x!==ch);
  toast(sim?T`Fixado nos favoritos`:T`Tirado dos favoritos`); renderSide(); if(chatAberto()) pintarCabecalho(chatAberto()); renderRight();
}
// confirmação de dois cliques que sobrevive a um redesenho da tela: armado('tirar:U1') -> true por 4 s
function armado(k){ return !!(UI.armado && UI.armado.k===k && Date.now()<UI.armado.ate); }
function armar(k, repintar){ UI.armado={k, ate:Date.now()+4000}; repintar(); setTimeout(()=>{ if(UI.armado && UI.armado.k===k){ UI.armado=null; repintar(); } }, 4100); }
document.addEventListener('click', e=>{
  const t=e.target.closest(SELETOR); if(!t) return;
  const ds=t.dataset;
  if(UI.q && t.closest('#list') && (ds.abrir||ds.irItem||ds.sel?.startsWith('rotina:'))){ limparFiltro(); renderSide(); }
  // boas-vindas
  if(ds.x){ acaoExtra(ds.x, t, e); return; }
  if(ds.bv!==undefined){ bvAcao(ds.bv); return; }
  if(ds.bvesc){ BV.escolhidas.has(ds.bvesc)?BV.escolhidas.delete(ds.bvesc):BV.escolhidas.add(ds.bvesc); pintarBV(); return; }
  // menus e popovers
  if(ds.ti!==undefined){
    const aviso=$('#toast'), a=aviso._acoes?.[+ds.ti];
    const confirmar=a?.slack && escritaSlack.peloBotao(e,t,a.slack);
    if(a?.slack && (!confirmar || !aviso.contains(t))) return;
    aviso.classList.remove('on');
    if(a?.fn) a.slack?a.fn(confirmar):a.fn();
    return;
  }
  if(ds.mi!==undefined){ escolherMenu(+ds.mi, t, e); return; }
  if(ds.emoji && t.closest('#emo')){ escolherEmoji(ds.emoji, escritaSlack.peloBotao(e,t,'reagir')); return; }
  if(ds.mencao){ escolherMencao(ds.onde, ds.mencao, ds.nome); return; }
  // linhas das listas
  if(ds.it){ e.stopPropagation(); const row=t.closest('[data-item]'); if(row) acaoItem(row.dataset.item, ds.it, t); return; }
  // ações gerais
  if(ds.oferta){ responderOferta(ds.oferta,!!ds.sim); return; }
  if(ds.act){
    const a=ds.act;
    if(a==='voltar') voltar();
    else if(a==='avancar') avancar();
    else if(a==='ver-novas') irAteNovas(t);
    else if(a==='fim-chat'){ const p=$('#msgs'); if(p) p.scrollTop=p.scrollHeight; }
    else if(a==='mais-busca'){ UI.maisBusca=!UI.maisBusca; renderSide(); }
    else if(a==='achar-adiado'||a==='achar-concluida') irAoResultado(a,ds.key);
    else if(a==='ajustar-horarios'){ UI.ajFoco='horarios'; selecionar('ajustes'); }
    else if(a==='aj-secao') abrirSecaoAjustes(ds.secao);
    else if(a==='reiniciar-previa' && D.previa_temporaria===true && !dialogoPrevia.open) dialogoPrevia.showModal();
    else if(a==='agente') abrirEditorAgente();
    else if(a==='ver-linha'||a==='ver-lista'){
      UI.agendaLista=a==='ver-lista';
      localStorage.setItem('fio.agendaLista',UI.agendaLista?'1':'0');
      renderMain(); renderRight();
    }
    else if(a==='agenda-dia') verDiaAgenda(ds.dia);
    else if(a==='agenda-semana'){ UI.diaAgenda=null; UI.semanaAgenda=true; renderMain(); }
    else if(a==='mais-cedo'){ UI.maisCedo=UI.maisCedo===diaLocal()?null:diaLocal(); renderMain(); }
    else if(a==='dia-completo'){ UI.diaCompleto=UI.diaCompleto===diaLocal()?null:diaLocal(); renderMain(); }
    else if(a==='ir-agenda') $('.agenda-dia')?.scrollIntoView({block:'start'});
    else if(a==='adiar-passo'){
      const i=filaAgora().find(x=>x.key===ds.key);
      if(i) menuAdiar(t,i);
    }
    else if(a==='agora-dia') $('.agora-dia')?.scrollIntoView({block:'center'});
    else if(a==='nova-tarefa') abrirEditorTarefa();
    else if(a==='agrupar-fila') organizarFila(t);
    else if(a==='ordem-pessoa') menuOrdemPessoa(t);
    else if(a==='projeto-pessoa') menuProjetoPessoa(t);
    else if(a==='concluidas'){ UI.verConcluidas=t.getAttribute('aria-expanded')!=='true'; renderMain(); }
    else if(a==='pal') abrirPal();
    else if(a==='pal-pessoas') abrirPal('pessoas');
    else if(a==='slack'){ send({action:'abrir_slack'}); if(D.slack_fase==='login') aguardar('slack',15); else { toast(T`Abrindo o Slack…`); aguardar('slack',1); render(D); } }
    else if(a==='reabrir-slack'){ send({action:'reabrir_slack'}); toast(T`Fechando o Slack e abrindo pelo Fio…`); }
    else if(a==='trazer-login'){ send({action:'trazer_login'}); CHK={...CHK,slack_login_fora:'',slack_sem_login:false}; aguardar('slack',2); toast(T`Fechando o Slack e abrindo pelo Fio…`); render(D); pintarConexoes(); }
    else if(a==='entrar-claude'){ send({action:'entrar_claude'}); aguardar('login',10); toast(T`Abri um terminal: entre na sua conta do Claude e volte aqui`); pintarConexoes(); }
    else if(a==='instalar-claude'){ send({action:'instalar_claude'}); aguardar('instalar',15); aguardar('login',25); pintarConexoes(); }
    else if(a==='como-claude'){ UI.comoClaude=!UI.comoClaude; pintarConexoes(); }
    else if(a==='copiar-comando'){ send({action:'copiar',texto:ds.comando}); toast(T`Comando copiado`); }
    else if(a==='checar'){ CHK=null; renderAjustes($('#main')); send({action:'checar'}); }
    else if(a.startsWith('atu-')) acaoAtualizacao(a);
    else if(a==='boas-vindas') abrirBoasVindas();
    else if(a==='esconder-passos'){ UI.passosEscondidos=true; localStorage.setItem('fio.passos','0'); renderMain(); renderRight(); }
    else if(a==='painel') alternarPainel();
    else if(a==='limpar-fila'){ UI.buscaFila=''; UI.verConcluidas=null; renderMain(); renderRight(); $('#busca-fila')?.focus(); }
    else if(a==='mais-pessoas'){ UI.limPessoas=(UI.limPessoas||60)+60; renderMain(); }
    else if(a==='fechar-thread') fecharThread();
    else if(a==='perguntar') perguntar(($('#askin')||{}).value);
    else if(a==='escolher-lote') escolherAdiamentos(ds.lote);
    else if(a==='adiar-tudo') revisarAdiamento(t);
    return;
  }
  if(t.id==='team'){ UI.ajFoco='conexoes'; selecionar('ajustes'); return; }
  if(ds.sel!==undefined){
    if(ds.sel==='ajustes' && t.closest('.aviso,#status')) UI.ajFoco='conexoes';
    if(UI.q && t.id==='brand') limparFiltro();
    const menu=t.matches('.nav,.aba,.ver-fila');   // "Pendências" abre na aba em que você deixou; escolher uma aba guarda
    if(!menu && naFila(ds.sel) && naFila(UI.sel)){ UI.filtroFila=ds.sel.slice(6); guardarVista({fila:UI.filtroFila}); }
    selecionar(menu && ds.sel==='lista:agora'?'lista:'+UI.filtroFila:ds.sel||null); return;
  }
  if(ds.abrir){ if(t.classList.contains('bres')) limparFiltro(); abrirChat(ds.abrir, {thread:ds.thread||null, msg:ds.msg||null}); return; }
  if(ds.sec){ alternarSecao(t); return; }
  if(ds.feitas){ alternarFeitas(ds.feitas); return; }
  if(ds.todas){ UI.todas[ds.todas]=true; renderSide(); if(ds.todas.startsWith('feitas:')) renderRight(); if(ds.todas.startsWith('quadro:')||ds.todas==='concluidas') renderMain(); return; }
  if(ds.irItem){ irItem(ds.irItem); return; }
  if(ds.descartar){ descartarRascunho(ds.descartar); return; }
  if(ds.desadiar){ desadiar(ds.desadiar); return; }
  if(ds.readiar){ const i=adiadosTodos().find(x=>x.key===ds.readiar); if(i) menuAdiar(t,i); return; }
  if(ds.desfazer){ desfazer(ds.desfazer); return; }
  if(ds.seguir){ seguirConversa(ds.seguir); return; }
  if(ds.seguirFrente){ const [ch, th]=ds.seguirFrente.split('|'); const r=conversa(ch);
    send(th ? {action:'seguir', channel:ch, ts:th, thread_ts:th} : {action:'seguir', channel:ch, name:r?r.label:ch});
    toast(T`O Claude vai ler ${th?T`a thread`:(r?label(r.label):T`a conversa`)} e marcar a entrega quando ela acontecer`); return; }
  if(ds.seguirThread){ if(UI.thread){ send({action:'seguir', channel:UI.thread.channel, ts:UI.thread.ts, thread_ts:UI.thread.ts}); toast(T`O Claude está lendo a thread`); } return; }
  if(ds.fav){ favoritar(ds.fav); return; }
  if(ds.noslack){ send({action:'abrir_conversa', channel:ds.noslack}); return; }
  if(ds.rtab){ mostrarPainel(ds.rtab); renderTop(); if(!UI.sel) renderMain(); renderRight(); return; }
  // mensagens
  if(ds.mact){
    const alvo=acharMsg(t); if(!alvo) return;
    if(ds.mact==='tarefa') tarefaDoChat(alvo);
    else if(ds.mact==='reagir') abrirEmojis(t, {tipo:'reagir', alvo});
    else if(ds.mact==='thread') abrirThread(alvo.ch, alvo.m.ts);
    else if(ds.mact==='copiar'){ send({action:'copiar', texto:textoCopiar(alvo.m.text)}); toast(T`Texto copiado`); }
    else if(ds.mact==='mais') menuMensagem(alvo, t);
    return;
  }
  if(ds.reacao){ const alvo=acharMsg(t); if(alvo) alternarReacao(alvo,ds.reacao,escritaSlack.peloBotao(e,t,'reagir')); return; }
  if(ds.ver){ verImagem(ds.ver); return; }
  if(ds.baixar){ baixar(ds.baixar); return; }
  if(ds.arqslack){ const f=ARQ[ds.arqslack]; if(f&&f.permalink) send({action:'abrir', url:f.permalink}); return; }
  if(ds.fecharlb){ fecharLb(); return; }
  if(ds.edsalvar){ salvarEdicao(e); return; }
  if(ds.edcancelar){ cancelarEdicao(); return; }
  if(ds.antigas){ carregarAntigas(ds.antigas); return; }
  if(ds.recarregar){ const [ch,th]=ds.recarregar.split(':'); const c=CH[ds.recarregar]; if(c){ c.erro=null; c.carregando=true; }
    send({action:'abrir_chat', channel:ch, thread_ts:th||null}); pintarMensagens(th?'thread':'main'); return; }
  // caixa de escrever
  if(ds.fer){
    const o=ds.onde;
    if(ds.fer==='anexar') $('#file-'+o).click();
    else if(ds.fer==='emoji') abrirEmojis(t, {tipo:'inserir', onde:o});
    else if(ds.fer==='mencao'){ const ta=$('#resp-'+o); const v=ta.value, p=ta.selectionStart; inserir(o, (p>0&&!/\s/.test(v[p-1])?' ':'')+'@'); }
    else formatar(o, ds.fer);
    return;
  }
  if(ds.claude){ const o=ds.onde||'main';
    if(o==='thread' && UI.thread && UI.rtab!=='thread'){
      mostrarPainel('thread'); renderTop(); renderRight();
    }
    if(ds.claude==='ajustar') menuAjustar(t, o); else claudeEscrever(o, null); return; }
  if(ds.enviar){ enviar(ds.enviar,e); return; }
  if(ds.rmanx){ const c=UI.comp[ds.onde]; if(c){ const a=c.arquivos.find(x=>x.id===ds.rmanx); if(a&&a.url) URL.revokeObjectURL(a.url);
    c.arquivos=c.arquivos.filter(x=>x.id!==ds.rmanx); pintarAnexos(ds.onde); pintarComposer(ds.onde); renderSide(); if(c.rotina) renderMain(); } return; }
  // aviso "fulano espera sua resposta" no topo do chat
  if(ds.av){
    const i=UI.avisoItem; if(!i) return;
    if(ds.av==='escrever'){
      if(i.alvo.thread){ abrirThread(i.alvo.channel, i.alvo.thread); claudeEscrever('thread', null); }
      else claudeEscrever('main', null);
    }
    else if(ds.av==='resolvido') resolver(i.ok||i.key, i.de+' · '+i.onde);
    else if(ds.av==='adiar') menuAdiar(t,{...i,tituloAdiar:i.de+' · '+i.onde});
    return;
  }
  // painel do Claude
  if(ds.tar){
    if(feito(ds.tar)) desfazer(ds.tar);
    else{
      const titulo=t.closest('.task')?.querySelector('.tt')?.textContent||T`Tarefa`;
      const pedido=filaAgora().find(i=>i.key===ds.tar)?.pedido;   // o pedido de resposta da mesma mensagem vai junto
      if(pedido) resolverVarios([ds.tar,pedido.ok],titulo,T`Tarefa concluída`);
      else resolver(ds.tar,titulo);
    }
    return;
  }
  if(ds.lembrar){ lembrarTarefa(ds.lembrar); return; }
  if(ds.pend){
    // O mesmo título do aviso no topo do chat, para entrar em "O que você fechou".
    const pedido=precisaTodos().find(x=>x.ok===ds.pend||x.key===ds.pend);
    resolver(ds.pend, pedido?pedido.de+' · '+pedido.onde:t.closest('.rs')?.querySelector('.ask')?.textContent||T`Pedido`);
    return;
  }
  if(ds.ask){ perguntar(ds.ask); return; }
  if(ds.parar){
    if(armado('parar:'+ds.parar)){ UI.armado=null; pararDeAcompanhar(ds.parar); }
    else armar('parar:'+ds.parar, renderRight);
    return;
  }
  if(ds.reler){
    const k=ds.reler;
    if(armado('reler:'+k)){ UI.armado=null; send({action:'reler_zero', chave:k}); D.ocupado=D.ocupado||{}; D.ocupado[k]='lendo';
      toast(T`O Claude vai reler a conversa e refazer o resumo. As tarefas continuam.`); renderRight(); renderSide(); }
    else armar('reler:'+k, renderRight);
    return;
  }
  if(ds.reabrir){
    const k=ds.reabrir, id=/^\d+$/.test(ds.id||'')?Number(ds.id):ds.id, s=(D.seguidas||{})[k];
    send({action:'reabrir_tarefa', chave:k, id});
    if(s && s.analise && s.analise.feitas) s.analise.feitas=s.analise.feitas.filter(f=>String(f.id)!==String(id));
    if(s && s.caderno) for(const x of s.caderno.tarefas||[]) if(String(x.id)===String(id)){ x.status='aberta'; x.prova=null; }
    toast(T`A tarefa voltou para a lista. O Claude não vai mais contar aquela mensagem.`); render(D); return;
  }
  // modo líder
  if(ds.dm){ abrirDM(ds.dm); return; }
  if(ds.resumoPessoa){ const uid=ds.resumoPessoa; send({action:'resumo_pessoa', id:uid}); D.ocupado=D.ocupado||{}; D.ocupado['p:'+uid]='resumindo'; renderMain(); return; }
  if(ds.entender){ send({action:'entender_pessoa', id:ds.entender, clique:true}); (D.ocupado??={})['pe:'+ds.entender]='entendendo'; renderMain(); return; }
  if(ds.pequipe){ const i=infoPessoa(ds.pequipe); addEquipe({id:ds.pequipe, nome:i.nome, avatar:i.avatar}); return; }
  if(ds.tirar){
    const uid=ds.tirar;
    if(armado('tirar:'+uid)){ UI.armado=null; tirarEquipe(uid); }
    else armar('tirar:'+uid, ()=>renderMain());
    return;
  }
  if(ds.analisar){ send({action:'analisar_agora', chave:ds.analisar}); D.ocupado=D.ocupado||{}; D.ocupado[ds.analisar]='lendo'; renderRight(); renderSide(); return; }
  if(ds.resumir){ const k=chaveRasc(ds.resumir,ds.raiz); delete RESUMO[k]; send({action:'resumir_chat', channel:ds.resumir,thread_ts:ds.raiz||null}); D.ocupado=D.ocupado||{}; D.ocupado[k]='resumindo'; renderRight(); return; }
  // estilo
  if(ds.estilo==='aprender'){
    if(UI.sel==='estilo' && D.estilo?.guia && D.estilo.editado && !armado('reaprender')){
      armar('reaprender',()=>{ if(UI.sel==='estilo') renderEstilo($('#main'),true); });
      return;
    }
    UI.armado=null;
    cancelarEdicaoGuia();
    send({action:'estilo_aprender'}); D.ocupado=D.ocupado||{}; D.ocupado.__estilo=T`começando`;
    if(UI.sel==='estilo') renderEstilo($('#main'),true);
    renderTop(); pintarBV(); return;
  }
  if(ds.estilo==='esquecer'){
    if(armado('esquecer')){ UI.armado=null; cancelarEdicaoGuia(); send({action:'estilo_esquecer'}); }
    else armar('esquecer', ()=>{ if(UI.sel==='estilo') renderEstilo($('#main'), true); });
    return;
  }
  // ajustes
  if(ds.cfg){ const on=!t.classList.contains('on'); D.config[ds.cfg]=on; send({action:'config', mudancas:{[ds.cfg]:on}}); renderAjustes($('#main')); renderStatus();
    if(ds.cfg==='modo_lider'){
      renderSide(); renderRight();
      if(on){ if(!ESC.usuarios.length && !ESC.pedido){ ESC.pedido=true; send({action:'escrita'}); }
        toast(equipe().length?T`Sua equipe está em Pessoas`:DENTRO?T`Escolha de quem você quer ver as entregas.`:T`Modo líder ligado. Arraste os nomes para “Pessoas”, na lateral`,
          equipe().length?[]:[{t:T`Escolher pessoas`, fn:()=>abrirPal('pessoas')}]); }
    }
    return; }
  if(ds.texto){ D.config.texto=ds.texto; send({action:'config', mudancas:{texto:ds.texto}}); renderTop(); renderAjustes($('#main')); return; }
  if(ds.idioma){ trocarIdioma(ds.idioma); return; }
  if(ds.tema){ ajustarPreferencias({aparencia:ds.tema}); return; }
  if(ds.exp){ ajustarPreferencias({expediente:ds.exp==='dia'?null:(limitesDia().personalizado?cfg().expediente:[9,18])}); return; }
  // links
  if(ds.thread){ const ch=chatAberto(); if(ch) abrirThread(ch, ds.thread); return; }
  if(ds.canal){ abrirChat(ds.canal); return; }
  if(ds.url){ e.preventDefault(); send({action:'abrir',url:ds.url}); return; }
  if(ds.pi!==undefined){ escolherPal(+ds.pi); return; }
});
document.addEventListener('mouseover', e=>{ const b=e.target.closest && e.target.closest('#emo [data-emoji]'); const n=$('#emo-n'); if(b && n) n.textContent=':'+b.dataset.emoji+':'; });
// fechar menus ao clicar fora
document.addEventListener('mousedown', e=>{
  for(const s of ['#menu','#emo','#men']){ const p=$(s); if(p.classList.contains('on') && !e.target.closest(s)) p.classList.remove('on'); }
});
$('#fechar-pal').onclick=fecharPal;
$('#pal').addEventListener('mousedown', e=>{ if(e.target.id==='pal') fecharPal(); });
$('#lb').addEventListener('mousedown', e=>{ if(e.target.classList.contains('lbimg')) fecharLb(); });

// ======================================================================
// digitação
// ======================================================================
// Guarde o texto mesmo se a tela for refeita. Uma edição atrasada não pode substituir um guia novo.
let edicaoGuia=null;
function cancelarEdicaoGuia(){
  clearTimeout(edicaoGuia?.timer);
  edicaoGuia=null;
}
function salvarGuia(){
  if(!edicaoGuia) return;
  const {guia,versao}=edicaoGuia;
  cancelarEdicaoGuia();
  if(D.estilo?.guia && D.estilo.atualizado===versao) send({action:'estilo_editar',guia});
}
document.addEventListener('input', e=>{
  const t=e.target;
  if(t.id==='q'){ UI.maisBusca=false; UI.q=t.value.trim().toLowerCase(); t.parentNode.classList.toggle('tem', !!t.value); renderSide(); return; }
  if(t.id==='pq'){ UI.palIdx=0; renderPal(); return; }
  if(t.id==='emo-q'){ pintarEmojis(t.value); return; }
  if(t.id==='guia'){
    t.style.height='auto'; t.style.height=(t.scrollHeight+4)+'px';
    cancelarEdicaoGuia();
    t.setAttribute('aria-invalid',String(!t.value.trim()));
    if(!t.value.trim()) return;
    if(D.estilo){ D.estilo.guia=t.value; D.estilo.editado=true; }
    edicaoGuia={guia:t.value,versao:D.estilo?.atualizado,timer:setTimeout(salvarGuia,900)};
    return;
  }
  if(comListaNaCaixa(t)) virarLista(t,e);
  if(t.classList.contains('resp')){ digitou(t.dataset.onde); return; }
  if(t.classList.contains('edt')){ if(UI.editando) UI.editando.texto=t.value; autoAltura(t); return; }
});
document.addEventListener('click', e=>{ if(e.target.closest('.search .x')){ const q=$('#q'); q.value=''; UI.q=''; q.parentNode.classList.remove('tem'); renderSide(); } });
document.addEventListener('keyup', e=>{ if(e.target.classList && e.target.classList.contains('resp') && /Arrow|Home|End/.test(e.key) && !$('#men').classList.contains('on')) sugerirMencao(e.target.dataset.onde); });
document.addEventListener('change', e=>{
  if(e.target.id==='dia-agenda'){ if(e.target.value) verDiaAgenda(e.target.value); return; }
  const t=e.target;
  if(t.matches('.para-amanha') && UI.sel==='dia') renderDia($('#main'));
  if(t.type==='file' && t.dataset.onde){ adicionarArquivos(t.dataset.onde, [...t.files]); t.value=''; }
});
document.addEventListener('keydown', e=>{
  const t=e.target;
  if(editorTarefa.open||editorRotina.open||editorAgente.open||dialogoRetorno.open||dialogoAtualizacao.open||dialogoPrevia.open) return;
  // Segurar Enter no botão não conta como um segundo clique de confirmação.
  if(e.key==='Enter' && e.repeat && t.matches?.('button[data-enviar],button[data-mi][data-armado],button[data-x="desagendar"]')){
    e.preventDefault(); return;
  }
  // num campo de texto, o Ctrl+Z é do próprio campo
  if((e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey && /^z$/i.test(e.key) && D && !t.closest?.('input:not([type=checkbox],[type=radio]),textarea,[contenteditable]')){
    e.preventDefault(); desfazerUltima(); return;
  }
  // a foto ampliada e o #menu ficam no fim da página: o Tab circula pelos botões deles em vez de sair da página
  // (na foto, também pelos do aviso por cima dela; no WebKitGTK o Shift+Tab chega como "Unidentified", só o code diz Tab)
  if((e.key==='Tab'||e.code==='Tab') && !e.ctrlKey && !e.altKey){
    const M=$('#menu'), caixas=$('#lb').classList.contains('on') ? [$('#lb'),$('#toast')] : M.classList.contains('on') && M.contains(t) ? [M] : [];
    const fs=caixas.flatMap(c=>$$('button:not([disabled]),select:not([disabled]),input:not([disabled])',c)).filter(x=>x.getClientRects().length);
    if(fs.length){ const i=fs.indexOf(t), n=fs.length; fs[e.shiftKey?(i<=0?n-1:i-1):(i+1)%n].focus(); e.preventDefault(); return; }
  }
  // links sem href (para não navegar): Enter abre como o clique
  if(e.key==='Enter' && t.matches?.('[role=link]')){ t.click(); e.preventDefault(); return; }
  // sugestões de @menção abertas
  const men=$('#men');
  if(men.classList.contains('on') && t.classList && t.classList.contains('resp')){
    const its=$$('#men .it');
    if(its.length && (e.key==='ArrowDown'||e.key==='ArrowUp')){
      let i=its.findIndex(x=>x.classList.contains('cur')); its.forEach(x=>x.classList.remove('cur'));
      i=(i+(e.key==='ArrowDown'?1:-1)+its.length)%its.length; its[i].classList.add('cur'); its[i].scrollIntoView({block:'nearest'}); e.preventDefault(); return;
    }
    if(its.length && (e.key==='Enter'||e.key==='Tab')){ const c=$('#men .it.cur')||its[0]; escolherMencao(c.dataset.onde, c.dataset.mencao, c.dataset.nome); e.preventDefault(); return; }
    if(e.key==='Escape'){ fecharPop('#men'); e.preventDefault(); return; }
  }
  if(comListaNaCaixa(t) && teclaNaLista(t,e)){ e.preventDefault(); return; }
  if(t.classList && t.classList.contains('edt')){
    if(e.key==='Escape'){ cancelarEdicao(); e.preventDefault(); return; }
  }
  if(t.id==='emo-q'){
    if(e.key==='Escape'){ fecharPop('#emo'); e.preventDefault(); return; }
  }
  if($('#pal').classList.contains('on')){
    if(e.key==='Escape'){ fecharPal(); e.preventDefault(); }
    else if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      UI.palIdx+=e.key==='ArrowDown'?1:-1;
      renderPal();
      if(t.id!=='pq') $('#plist .sel')?.focus();
      e.preventDefault();
    }
    return;
  }
  if(e.key==='Escape'){
    if($('#menu').classList.contains('on')) return fecharMenu();
    if($('#emo').classList.contains('on')) return fecharPop('#emo');
    if($('#lb').classList.contains('on')) return fecharLb();
    if(t.id==='q'){ t.value=''; UI.q=''; t.parentNode.classList.remove('tem'); renderSide(); t.blur(); return; }
    if(t.matches && t.matches('input,textarea')) t.blur();
  }
});

// ======================================================================
// arrastar e soltar arquivos, colar imagens
// ======================================================================
let arrastoN=0;
function ondeSoltar(e){
  if(editorTarefa.open || editorRotina.open) return null;
  if($('#resp-rotina')) return 'rotina';
  if(UI.thread && UI.rtab==='thread' && painelVisivel() && e.target.closest && e.target.closest('#right')) return 'thread';
  return chatAberto() ? 'main' : (UI.thread && UI.rtab==='thread' ? 'thread' : null);
}
// arquivos de fora; arrastar uma pessoa dentro do Fio (equipe.js) não conta
function temArquivos(e){ const ty=[...((e.dataTransfer&&e.dataTransfer.types)||[])]; return !ARR.p && ty.includes('Files') && !ty.includes('text/x-fio-pessoa'); }
function mostrarSolta(onde){
  ['main','thread','rotina'].forEach(o=>{ const s=$('#solta-'+o); if(s) s.classList.toggle('on', o===onde); const b=$('#cbox-'+o); if(b) b.classList.toggle('arrastando', o===onde); });
}
// o resto (link, imagem, texto) só cai num campo de texto. Fora dele não acontece nada: no Windows
// não há guarda de navegação, e soltar um link trocaria a página do Fio
function soltaLivre(e){
  const t=e.target, ty=[...((e.dataTransfer&&e.dataTransfer.types)||[])];
  return !!(ARR.p || ty.includes('text/x-fio-pessoa') || t && (t.isContentEditable || t.tagName==='TEXTAREA' ||
    t.tagName==='INPUT' && /^(text|search|url|email|tel|number|password)$/.test(t.type)));
}
document.addEventListener('dragenter', e=>{ if(!temArquivos(e)) return; arrastoN++; e.preventDefault(); mostrarSolta(ondeSoltar(e)); });
document.addEventListener('dragover', e=>{
  if(!temArquivos(e)){ if(!soltaLivre(e)){ e.preventDefault(); if(e.dataTransfer) e.dataTransfer.dropEffect='none'; } return; }
  e.preventDefault(); const o=ondeSoltar(e); e.dataTransfer.dropEffect=o?'copy':'none'; mostrarSolta(o);
});
document.addEventListener('dragleave', e=>{ if(!temArquivos(e)) return; arrastoN=Math.max(0,arrastoN-1); if(!arrastoN) mostrarSolta(null); });
document.addEventListener('drop', e=>{
  if(!temArquivos(e)){ if(!soltaLivre(e)) e.preventDefault(); return; }
  e.preventDefault(); arrastoN=0;
  const o=ondeSoltar(e); mostrarSolta(null);
  const fs=[...e.dataTransfer.files];
  if(!o){ toast(T`Abra uma conversa para mandar arquivos`); return; }
  if(fs.length) adicionarArquivos(o, fs); else toast(T`Não consegui ler o que foi solto. Use o botão de anexar.`);
});
document.addEventListener('paste', e=>{
  const t=e.target; if(!(t.classList && t.classList.contains('resp'))) return;
  const fs=[...(e.clipboardData&&e.clipboardData.files||[])];
  if(fs.length){ e.preventDefault(); adicionarArquivos(t.dataset.onde, fs); }
});

// ======================================================================
// barra de cima e relógio
// ======================================================================
$('#btn-painel').innerHTML=ICON.panel;
$('#btn-refresh').innerHTML=ICON.refresh;
$('.search .x').innerHTML=ICON.x;
$('.nova-tarefa').insertAdjacentHTML('afterbegin',ICON.plus);
$('#btn-estilo').onclick=()=>selecionar(UI.sel==='estilo'?null:'estilo');
$('#btn-ajustes').onclick=()=>selecionar(UI.sel==='ajustes'?null:'ajustes');
function ajustarPainel(){
  if(!D) return;
  renderTop();
  if(naFila(UI.sel) && !painelVisivel()) UI.expandido=UI.itemAgora;
  if(!UI.sel || naFila(UI.sel) || UI.sel.startsWith('p:')) renderMain();
  renderRight(); conferirLeitura();
}
function alternarPainel(){
  if(compacta()) UI.painelCompacto=!UI.painelCompacto;
  else {
    UI.painel=!UI.painel;
    UI.painelCompacto=UI.painel && !!UI.thread;
    localStorage.setItem('fio.painel',UI.painel?'1':'0');
  }
  ajustarPainel();
}
$('#btn-painel').onclick=alternarPainel;
window.addEventListener('resize',()=>{
  if(D && $('#app').classList.contains('sem-painel')===!!painelVisivel()) ajustarPainel();
  else if(D) renderTop();
});
document.addEventListener('input',e=>{
  if(e.target.id==='busca-fila'){
    UI.buscaFila=e.target.value; UI.verConcluidas=null;
    renderMain(); renderRight();
  } else if(e.target.id==='busca-pessoas'){
    UI.buscaPessoas=e.target.value; UI.limPessoas=60; renderMain(); renderRight();
  } else return;
  const el=$('#main .home'); if(el) el.scrollTop=0;
});
$('#btn-refresh').onclick=()=>{ send({action:'refresh'}); send({action:'recentes'}); const ch=chatAberto(); if(ch) send({action:'abrir_chat', channel:ch}); toast(T`Lendo o Slack agora`); };
$('#brand').innerHTML=LOGO+'<span>Fio</span>';
$('#btn-ajustes').innerHTML=ICON.gear;
setInterval(()=>{ if(!D || document.hidden) return; renderStatus(); renderSide(); renderTop();
  if(!$('#menu').classList.contains('on') && (!UI.sel || UI.sel.startsWith('lista:') || UI.sel.startsWith('p:') || ['dia','pessoas'].includes(UI.sel))){
    renderMain(); renderRight();
  }
}, 30000);
send({action:'pronto'});

// os botões do lado do mouse também voltam e avançam
document.addEventListener('mouseup', e=>{ if(e.button===3){ e.preventDefault(); voltar(); } else if(e.button===4){ e.preventDefault(); avancar(); } });
