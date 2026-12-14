# Redesenho do Fio: seis ideias

> Este documento guarda a proposta inicial. Veja as [telas atuais e o guia do Fio](../../README.md) para conhecer a versão implementada.

Proposta para deixar as telas do Fio mais fáceis de ler e de organizar. Hoje o mesmo pedido aparece em
quatro listas (Precisa de você, Você prometeu, Esperando dos outros, Tarefas), nos cartões do Início e no
painel da direita. Cada linha corta o texto numa linha só e repete três botões, então fica difícil ver o
que é cada coisa e o que fazer primeiro.

Os desenhos estão em `quadros/`, um arquivo por ideia (detalhes no fim deste documento). As pessoas, os
canais e as mensagens deles são inventados.

## Antes de mexer: o que não pode mudar

- **Visual integrado, sem caixas.** Nada de borda, faixa colorida de um lado só ou bloco colado. É o
  mesmo fundo da janela, separado por espaço e títulos pequenos, no estilo do Zed. O único "fundo" aceito
  é o realce leve do item escolhido ou sob o mouse (`rgba(255,255,255,.05–.08)` com cantos arredondados),
  que o Fio já usa.
- **Preto, branco e cinza.** A cor aparece só para urgência (ver a ideia 6). Sem emoji, sem gradiente.
- **Sem atalhos de teclado.** O dono do Fio não quer atalhos; os botões laterais do mouse (voltar e
  avançar) continuam.
- **O Claude só roda por clique**, mais a leitura das conversas acompanhadas que já existe. Nenhuma
  ideia daqui pode criar chamada nova automática ao Claude: tudo o que aparece vem do que já está em `D`
  (análise das conversas acompanhadas, pendências calculadas por `fio/pendencias.py`).
- **Nada vai para o Slack sem clique.**
- **As cores vêm do tema.** `fio/tema.py` lê o tema do Zed e preenche as variáveis de `ui/fio.css`
  (`--bg`, `--fg`, `--muted`, `--warn`, `--err`, `--ok`, `--elem`…). Use as variáveis, não os hex dos
  quadros. Nos quadros: `#e2deba` = `--warn` (vence hoje), `#e08a8a` = `--err` (atrasado),
  `#99d399` = `--ok` (feito, em dia), `#8a8a8a` ≈ `--muted`. Fontes: `var(--ui)` (IBM Plex Sans) e
  `var(--mono)` para horas e prazos.

## Onde fica cada coisa no código

A interface é HTML, CSS e JavaScript puro, sem framework, em `ui/`. Cada tela é montada por uma função
`render*` que escreve `innerHTML`. O estado chega do Python em `D`.

| O quê | Onde |
|---|---|
| Escolher a tela (`selecionar(sel)`: `null` = Início, `lista:precisa`, `lista:prometeu`, `lista:outros`, `lista:tarefas`, `c:<canal>` abre a conversa, `p:<uid>` a página da pessoa) | `ui/js/telas.js` |
| Início (`renderInicio`) e as listas (`renderLista`, com `linhaPrecisa`, `linhaPromessa`, `linhaOutro`, `linhaTarefaLista`) | `ui/js/telas.js` |
| Dados das listas (`precisaItens`, `promessasItens`, `outrosItens`, `tarefasAbertas`, `todasTarefas`, `prazoInfo`, `contagem`, `seguidas`) | `ui/js/base.js` |
| Barra de cima (`renderTop`), lateral (`renderSide`), barra de baixo (`renderStatus`) | `ui/js/lateral.js` |
| Painel da direita (`renderRight`, com as abas Thread, Claude, Detalhes e Hoje; `linhaTarefa`, `origemTxt`) | `ui/js/painel.js` |
| Página da pessoa (`renderPessoa`, frentes, resumo da semana) | `ui/js/equipe.js` |
| Conversa (`renderChat`) | `ui/js/chat.js` |
| Cliques (`data-act`, `data-it`, `data-sel`…) | `ui/js/eventos.js` |
| Estilos | `ui/fio.css` |

Há uma mudança pequena sem commit em `ui/js/telas.js` e `ui/fio.css` (a classe `.lin.longa`): a lista de
Tarefas e a de promessas passam a mostrar o texto inteiro, com a conversa e o assunto embaixo. É o começo
da ideia 2; pode aproveitar ou refazer.

## As seis ideias

Ordem sugerida: 6 → 2 → 1 → 3 → 5 → 4. A 6 dá as regras que as outras usam; a 2 resolve a queixa mais
direta; a 1 é a mudança maior.

### 1. Agora: uma fila só, com o detalhe ao lado (`quadros/1-agora.dc.html`)

- As quatro listas viram uma tela só, **Agora**, separada por tempo: Atrasado, Hoje, Amanhã, (depois)
  Sem prazo e, por último, Esperando dos outros. As quatro listas antigas viram filtros de texto no topo
  ("Tudo 7 · Responder 2 · Tarefas 2 · Prometi 1 · Esperando 2"), sem caixas.
- Cada linha: a forma do tipo (ideia 6), o **título inteiro** (quebra linha), embaixo a origem
  ("#canal › assunto · pedido de Fulano") e, à direita, o prazo em fonte fixa com a cor da urgência.
- **Sem botões nas linhas.** Clicar escolhe o item e abre o detalhe à direita: o tipo, o título grande, o
  prazo, a conversa, a pessoa, "O que o Claude entendeu" (o resumo que já existe), "A mensagem" (o texto
  de origem com o avatar), "Até aqui" (as etapas) e os botões (Responder ou Abrir a conversa, Feita,
  Adiar).
- Ao marcar como feita, a linha sai para a direita e fecha o espaço (cerca de 0,65 s) e o próximo item é
  escolhido.
- Na lateral, Agora tem um número só: o que pede ação sua (não conta o que espera dos outros).
- Dados: junta `precisaItens()`, `promessasItens()`, `outrosItens()` e `tarefasAbertas()` numa lista,
  com os grupos de `prazoInfo`. "Feita" e "Adiar" usam as mesmas funções de hoje.

### 2. A tarefa abre por inteiro (`quadros/2-tarefa.dc.html`)

A queixa: na lista de Tarefas o título é cortado ("Passar à equipe o report do que foi finalizado após o
export (quinta ou sexta, p…") e não dá para ver o que o Claude anotou. Na lateral aparece bem.

- O título aparece inteiro (15 px, quebrando linha).
- Embaixo: a conversa, o assunto dela (o `analise.titulo` da conversa acompanhada) e quem pediu (como o
  `origemTxt` do painel: "pedido de Rui · ontem 12:56").
- A bolinha da esquerda marca como feita, como na lateral (com o risco no texto e o verde de `--ok`).
- Um clique abre a tarefa ali mesmo, abrindo para baixo (`grid-template-rows` de `0fr` para `1fr`,
  0,4 s): o resumo do Claude, a mensagem de origem, as etapas à direita (como as etapas da página da
  pessoa) e os botões Abrir a conversa, Adiar e Lembrar no sino (este só quando `D.tem_lembrete`).
- Os botões só aparecem na tarefa aberta.

### 3. Lateral em três partes (`quadros/3-lateral.dc.html`)

- **Para você:** Início, Agora (com o número e uma segunda linha "2 para hoje · 1 atrasada"), Pessoas.
- **Conversas que o Claude lê:** cada uma com um ponto de cor e o estado em palavras ("precisa de você ·
  Rui: consegue revisar…", "em dia · orçamento amanhã", "o Claude está lendo…"). Quando chega mensagem
  nova, o ponto pisca uma vez e a linha acende de leve (cerca de 2 s), sem repetir.
- **Slack:** fechado por padrão. Grupos "Favoritas", "Diretas" e "Canais e projetos" (as seções do Slack
  do usuário ficam dentro deste último, como já são lidas hoje). Cada grupo mostra quantas novidades tem
  e abre e fecha com a seta (0,35 s). O que tem novidade aparece em negrito.
- **Minha equipe** sai da lateral e vira a página **Pessoas**, com todo mundo e o que cada um tem em
  aberto (a página da pessoa de `equipe.js` continua sendo o destino de cada nome).

### 4. Início como a linha do dia (`quadros/4-inicio.dc.html`)

- No lugar dos quatro cartões e das listas repetidas: uma frase curta ("Uma coisa atrasada, dois prazos
  ainda hoje e duas reuniões pela frente. O resto do dia tem 2,5 h livres.") e o dia na vertical, das 8h
  às 19h, com as reuniões da agenda (blocos), os prazos (losangos na hora) e os horários livres.
- Uma linha branca marca a hora atual e anda com o relógio; reuniões que já passaram ficam apagadas;
  prazos vencidos ficam com a cor de atrasado.
- À direita, **uma sugestão do que dá para fazer agora**, montada por regra (sem Claude): se está
  livre, o item mais urgente que cabe até o próximo compromisso; se está em reunião, qual e até quando.
  Embaixo, "Ainda hoje", com o resto.
- Dados: as reuniões já vêm da agenda (`fio/calendario.py`); os prazos de `prazoInfo`.
- No quadro o relógio corre rápido só para demonstrar; no app é a hora de verdade.

### 5. Painel da direita segue o que está aberto (`quadros/5-painel.dc.html`)

Hoje o painel tem abas (Claude, Detalhes, Hoje) e a pessoa escolhe. A proposta é ele mostrar sozinho o
que importa para o que está no meio:

- **Início:** o dia (reuniões e prazos de hoje).
- **Uma conversa:** o resumo do Claude, "Esperam de você" com o botão Escrever a resposta, e as suas
  tarefas daquela conversa.
- **Uma pessoa:** o que ela espera de você, o que você espera dela e o que aconteceu na semana.

Ao trocar de tela, filtro ou item, o conteúdo muda de imediato. O centro e o painel ficam no lugar.
Se o filtro mantiver o mesmo detalhe ou a agenda, o painel conserva a rolagem. A thread aberta
continua tendo prioridade no painel.

### 6. Regras do visual (`quadros/6-regras.dc.html`)

1. **Três níveis de texto:** o que fazer em 15 px, peso 600 quando for título, cor `--fg`, inteiro; a
   origem em 12,5 px, `--muted`; hora e prazo em 12 px, `var(--mono)`, à direita.
2. **Uma forma por tipo** (9 px):
   - precisa de você: círculo cheio `--warn`;
   - você prometeu: losango vazado;
   - tarefa: quadrado vazado de canto 3 px;
   - esperando dos outros: círculo tracejado `--muted`.
3. **Cor só para urgência, sempre com uma palavra junto:** `--err` atrasado, `--warn` vence hoje, `--ok`
   feito ou em dia; o resto em cinza.
4. **Botões só no item escolhido** ou sob o mouse.
5. **Espaço no lugar de caixa:** grupos separados por 22–24 px e um título de 12 px em maiúsculas,
   `--muted`, com espaçamento de letra de 0,06em.
6. **Movimento curto, uma vez.** Ao concluir uma tarefa, a linha sai para a direita e fecha o espaço.
   Uma mensagem nova destaca a conversa uma vez. A navegação é imediata.

## Sobre os arquivos em `quadros/`

São quadros de uma ferramenta de design (formato `.dc.html`). Use-os como referência de layout, medidas,
cores e textos, mas não como código para copiar.

- **Eles não abrem sozinhos no navegador:** dependem de um `support.js` que só existe na ferramenta.
- **Formato:** o HTML fica dentro de `<x-dc>`. `{{ nome }}` é um valor calculado em `renderVals()`, no
  `<script>` do fim. `<sc-for>` repete um bloco e `<sc-if>` mostra ou esconde.
- **Estilos:** ficam inline em cada elemento, e as animações (`@keyframes`) ficam no `<style>` do começo.
- **Comportamento:** cada quadro tem uma demonstração que anda sozinha, um `setInterval` no
  `componentDidMount`. A demonstração não faz parte da proposta: no app tudo acontece pelo clique ou pelo
  dado real.

Os quadros foram feitos numa largura fixa (1440 × 900 ou 1280 × 900). No app tudo precisa continuar
funcionando com a janela estreita e com o painel da direita fechado, como já funciona hoje (as regras
`@container centro` de `ui/fio.css`).

## Testes

Rode `python3 teste/unidade.py` e `python3 teste/ponta.py`. Para ver a tela, use `teste/rodar.sh` ou
`teste/fotos.sh`: eles usam um Slack falso e um Claude falso.

Nunca use o Slack de verdade, a porta 9271 ou o comando `claude` de verdade nos testes. Os scripts já
ligam `FIO_SEM_AVISO=1` e `FIO_AGENDA_FALSA=1` e um `FIO_APP_ID` de teste.
