"use strict";
// A consulta não interrompe o trabalho. O download depende da confirmação desta oferta.
const dialogoAtualizacao=$('#atu-dialogo');
function progressoAtualizacao(a){
  if(a?.estado==='baixando') return T`Baixando o Fio ${esc(a.versao)} · ${a.percentual||0}%`;
  if(a?.estado==='instalando') return T`Instalando o Fio…`;
  return '';
}
function avisoAtualizacao(a){
  const progresso=progressoAtualizacao(a);
  if(progresso) return `<span class="atu" role="status">${progresso}</span>`;
  if(a?.estado!=='nova'||a.depois) return '';
  return `<span class="atu"><span class="dot ok"></span>${T`Fio ${esc(a.versao)} disponível`}
    <button class="btn sm" data-act="atu-instalar">${T`Ver atualização`}</button>
    <button class="btn sm ghost" data-act="atu-depois">${T`Depois`}</button></span>`;
}
function atualizacoesHTML(a){
  const nova=a.estado==='nova', progresso=progressoAtualizacao(a);
  const verificando=!a.estado||a.estado==='procurando';
  const titulo=nova?T`Fio ${esc(a.versao)} disponível${a.tamanho?' · '+tamanho(a.tamanho):''}`:
    progresso||(verificando?T`Verificando atualizações…`:esc(a.texto));
  const origem=a.pasta?T`a pasta local`:T`o GitHub`;
  const quando=a.t&&!progresso?T` Última verificação ${haQuanto(a.t)}.`:'';
  const desativado=progresso||verificando?' disabled':'';
  return `<section class="grupo" id="aj-atualizacoes"><h2>${T`Atualizações`}</h2>
    <div class="opt"><div class="tx" role="status"><div class="a">${titulo}</div>
      ${progresso?`<div class="b">${T`O Fio vai reiniciar assim que terminar.`}</div>`:
        `<div class="b">${T`O Fio consulta ${origem} ao abrir e a cada 30 minutos.${quando}`}</div>`}</div>
      ${nova?`<button class="btn sm" data-act="atu-instalar">${T`Ver atualização`}</button>`:
        `<button class="btn sm ghost" data-act="atu-procurar"${desativado}>${ICON.refresh} ${T`Verificar agora`}</button>`}</div>
    ${a.windows?`<div class="opt"><div class="tx"><div class="a">${T`Origem das atualizações`}</div>
      <div class="b">${a.pasta?esc(a.pasta):'GitHub · LucasLomiento/fio'}</div></div>
      <div class="row">${a.pasta?`<button class="btn sm" data-act="atu-padrao"${desativado}>${T`Usar GitHub`}</button>`:''}
        <button class="btn sm ghost" data-act="atu-pasta"${desativado}>${T`Escolher pasta`}</button></div></div>`:''}
  </section>`;
}
function abrirAtualizacao(a){
  if(a?.estado!=='nova'||dialogoAtualizacao.open) return;
  const d=dialogoAtualizacao;
  d.dataset.oferta=String(a.oferta);
  $('#atu-titulo').textContent=T`Atualizar para o Fio ${a.versao}?`;
  $('[data-act="atu-fechar"]',d).innerHTML=ICON.x;
  const atual=D.versao?T`Versão atual ${esc(D.versao)} · `:'';
  const fonte=a.pasta?T`Pasta local`:`${tamanho(a.tamanho)} · <button data-url="${esc(a.link)}">${T`Novidades no GitHub`} ${ICON.ext}</button>`;
  $('#atu-origem').innerHTML=atual+fonte;
  $('#atu-destino').textContent=a.mudar_pasta?
    T`O atalho do Fio passará a abrir a versão instalada em ~/.local/lib/fio. A pasta de desenvolvimento fica intacta.`:'';
  const anexos=Object.values(COMP).some(c=>c.arquivos?.length);
  $('#atu-aviso').textContent=anexos?T`Há anexos ainda não enviados. Eles serão perdidos ao reiniciar.`:'';
  const confirmar=$('[data-act="atu-confirmar"]',d);
  confirmar.textContent=a.pasta?T`Instalar e reiniciar`:T`Baixar e instalar`;
  confirmar.disabled=false;
  d.showModal();
}
function acaoAtualizacao(acao){
  const a=D.atualizacao, d=dialogoAtualizacao;
  if(acao==='atu-instalar') abrirAtualizacao(a);
  if(acao==='atu-fechar') d.close();
  if(acao==='atu-depois'||acao==='atu-confirmar'){
    const confirmar=acao==='atu-confirmar';
    if(confirmar&&!d.open) return;
    const oferta=d.open?Number(d.dataset.oferta):a?.oferta;
    if(d.open) d.close();
    if(!oferta||oferta!==a?.oferta||a.estado!=='nova'){
      toast(T`A atualização mudou. Confira a versão disponível de novo.`);
      return;
    }
    if(confirmar) salvarCaixas();
    send({action:confirmar?'atualizacao_instalar':'atualizacao_depois',oferta});
  }
  if(acao==='atu-procurar') send({action:'atualizacao_procurar'});
  if(acao==='atu-pasta') send({action:'atualizacao_pasta'});
  if(acao==='atu-padrao') send({action:'atualizacao_pasta_padrao'});
}
window.__atualizacao=function(json){
  if(!D) return;   // a página ainda não recebeu nada: a situação vem junto com o resto
  const a=typeof json==='string'?JSON.parse(json):json;
  D.atualizacao=a;
  renderStatus();
  const secao=$('#aj-atualizacoes');
  if(secao) secao.outerHTML=atualizacoesHTML(a);
  if(a.falhou) toast(a.texto,null,9000);
};
