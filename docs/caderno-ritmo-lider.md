# Ritmo, caderno e modo líder (dez/2026)

Pedido do Lucas (dono do Fio) em 10/12/2026: o Claude não pode ler a cada mensagem
(gasta o limite do plano), o resumo tem que se manter bom sem reler a conversa toda,
e líderes querem acompanhar as entregas da equipe. Este arquivo é o contrato entre
a ponte (Python) e a janela (ui/js).

## 1. Ritmo: quando o Claude lê

- O Fio olha o Slack a cada ~20 s com UMA consulta (`window.__FIO.ultimas()`, a mesma
  que a lateral do Slack usa) e só relê as conversas acompanhadas que mudaram (ou a cada
  2 min, para pegar respostas em threads; 1 min para thread acompanhada). Sem Claude.
- No canal ou DM, `c.threads` conserva o último ts lido de cada thread com tarefa aberta,
  mesmo depois de 8 dias. Na consulta da semana, `history` confere também uma raiz de
  tarefa por vez entre as que não apareceram na página do canal. O rodízio exclui notas
  e threads acompanhadas separadamente. Essas respostas entram na fila normal do caderno.
- Mensagem nova vira "pendente" (`c.pendentes`: lista de ts ainda não lidos pelo Claude).
- O Claude lê uma conversa quando há pendente de OUTRA pessoa e:
  - **calma**: ninguém escreveu nos últimos 3 min e até ~2 msg/min nos últimos 5 min,
    e já passaram 10 min desde a última leitura dela; ou
  - **urgente** (DM ou te marcaram): 1 min de calma, sem esperar os 10 min; ou
  - **teto**: a primeira pendente tem 20 min (conversa que não acalma lê assim mesmo).
- Suas próprias mensagens não disparam leitura (vão junto na próxima). As de app (GitHub, CI,
  alerta: `bot` no `history()`) também não, a não ser que te marquem. Numa leitura vão só as 20
  mais novas delas (`APP_POR_LEITURA`; as que te marcam vão todas); as mais antigas saem de
  `pendentes` como lidas, e no corte de 150 mensagens elas não ficam guardadas por estarem pendentes.
- Mensagem já lida pelo Claude e editada depois no Slack (só as do canal, não as respostas em
  thread): o texto guardado muda, ela ganha `editada` (a hora da edição, que conta como
  mensagem nova para a calma e o teto) e volta para `pendentes`; o Claude a vê marcada "(editada)".
- No máximo 2 leituras por vez, menções/DM primeiro. Elas correm numa thread à parte (`_ler_fila`): o ciclo segue.
- **Senhas e chaves não vão para o Claude** (`fio/segredos.py`): `claude._run`, o único ponto por onde qualquer texto sai,
  troca o valor por `[escondido]` (`[hidden]`, `[oculto]`) e deixa o nome. Pega `NOME=valor` em maiúsculas (várias linhas
  seguidas: a linha toda), "a senha é / the password is / la contraseña es", campos como `client_secret`, endereços com senha,
  chaves de formato conhecido, chave privada e a mensagem que é só uma palavra com cara de senha. Senha solta no meio de uma
  frase não tem como reconhecer. Sempre ligado, sem opção. O que vai ser cortado passa antes do corte. Em "reescrever", a senha
  do próprio rascunho sai numerada (`[escondido 1]`) e volta aqui. Arquivo mandado na conversa: só o nome, nunca o conteúdo.
- `conversations.history` só com `oldest` devolve as mais ANTIGAS do período: nenhuma leitura usa `oldest` sozinho.
- O que pede você não espera o Claude. A mesma consulta leve traz `diretas` (última mensagem de cada DM e grupo) e
  `marcas` (marcações não lidas por canal, e `threads`): DM nova roda já a varredura de pendências (`rapida`, com as suas
  mensagens da última completa); marcação nova procura a menção já, e por mais 3 ciclos se a busca do Slack demorar.
- Na conversa acompanhada, `c.esperando = {desde, ultima_ts, n, de, avatar, texto, thread_ts, pessoas}` é o pedido que o
  Claude ainda não leu (`pendencias.esperando`, só com as mensagens guardadas). A janela o mostra em Responder com a mesma
  chave de depois da leitura; lido, some e vale `analise.pendente_resposta`.
- Pergunta sua sem resposta há 30 min (`SEM_RESPOSTA`) entra em Aguardando. Na conversa acompanhada, enquanto o Claude não a
  leu, ela vem de `pendencias.perguntas_seguidas` (em `pendencias.outros`, com `seguida` = a chave da conversa).
- **Suas notas** (`c.notas`): a sua conversa com você mesmo entra sozinha nas acompanhadas (`bridge._ver_notas`; `config.notas`
  desliga, e parar de acompanhá-la também). Só as da última semana para cá. Aqui a sua mensagem conta: lê depois de 1 min sem
  você escrever, como numa DM; arquivo ou link sem comentário não chama o Claude. Quem lê é o Sonnet (`claude.ler_notas`), sem
  exigir verbo nem prazo, e devolve o formato do caderno mais `projeto` em cada tarefa nova. Os nomes possíveis saem de
  `_projetos_das_notas` (os já usados, conversas acompanhadas, pastas das rotinas e canais). Na dúvida entre dois ou três, a
  tarefa vem com `duvida: [nomes]` e a janela pergunta: `{action:'projeto_da_nota', chave, id, projeto}` (vazio: nenhum).
- Leitura automática desligada (Ajustes): só marca `analise_pendente` e espera o clique.
- Falhou: espera 5, 10, 20 min… (até 2 h). Depois de 3 falhas seguidas (`c.falhas`) para de
  tentar sozinho (`ritmo.motivo:'parou'`, só pelo clique), menos quando a última foi passageira
  (`c.erro_passageiro`: `"rede"` para rede, Claude sobrecarregado/529 e erro 5xx; `"tempo"` para o
  tempo esgotado do próprio Fio): aí espera mais, até 8 falhas seguidas (`FALHAS_MAX_QUEDA`). Uma
  leitura que dá certo zera as conversas que esperavam por uma queda de rede; o tempo esgotado
  fica (pode ser só daquela conversa). A Atividade avisa na primeira falha da série e quando para.
  Sem login no Claude (ou sem ele instalado) não conta como falha: ver a seção 5.
- Tempos multiplicados por `FIO_RITMO_ESCALA` (testes usam 0.05 ou menos).

## 2. Caderno da conversa

`D.seguidas[k].caderno`:

```
{assunto, decisoes:[{texto,data:'dd/mm',ts}], prox, atualizado, leituras, regras,
 tarefas:[{id, texto, dono:'eu'|'Nome', dono_id:'U…'|null,
           tipo:'pediram'|'prometi'|'minha'|'pedi'|'outros',     # 'equipe' = nome antigo de 'outros'
           prazo:'YYYY-MM-DD'|'YYYY-MM-DDTHH:MM'|null, bloqueante, para,
           status:'aberta'|'feita', criada, visto, feita_em,           # feita_em: quando o Fio fechou
           origem:{ts,de,texto,permalink,thread_ts}|null,
           prova:{ts,de,texto,permalink,thread_ts,channel?}|null,   # channel na prova de outra conversa
           nao_por:[ts]}]}                                    # "desfazer": essa mensagem não conta
```

O caderno fica em `state.json` e vale para qualquer `config.agente` (tipo, modelo, URL e
modelos por função). O Fio recupera as escolhas anteriores de `config.perfis_agentes`.
A tela no Slack e a janela local usam o mesmo editor. O Slack pode escolher o modelo
da API já cadastrada. Apenas a janela local pode mudar o endereço da API.
A ordem de escolha é modelo da função,
modelo geral e padrão do agente. A API exige modelo geral. Para o Claude, `FIO_MODELO`
vale em `leitura` e `FIO_MODELO_CHAT` nas outras funções.
`D.ultimo_agente` acompanha o estado da janela e dura só até encerrar a sessão.
Guarda a função, o agente, o modelo, a presença do guia, o horário, o resultado e
um erro resumido quando necessário. Não guarda o texto enviado ou recebido.

Em leituras incrementais, o Fio acrescenta ao caderno até 1.000 caracteres do último
`analise.resumo`, até 8 mensagens de contexto e as novidades. O estado das tarefas prevalece
sobre o resumo. Em perguntas sobre a conversa, o agente recebe o caderno e até 80 mensagens do
Slack. Com 6 mensagens ou mais no chat, a mesma chamada devolve a resposta e `resumo_chat`.
Na primeira compactação entra o chat ainda guardado (até 40 mensagens). Nas próximas, entram
`resumo_chat` (até 1.000 caracteres) e as 6 mensagens mais recentes. O Fio guarda essa memória
só para perguntas naquela conversa e a exclui das leituras que atualizam tarefas.

Com `config.cruzar_tarefas` (padrão ligado), `entregas.candidatas` seleciona tarefas abertas
de outras conversas acompanhadas por link, encaminhamento ou ID do responsável no Slack.
Notas pessoais ficam de fora. A leitura recebe até 24 pares de mensagem e tarefa e até
12.000 caracteres de descrições. Se o conjunto de uma mensagem excede o espaço restante,
ele fica inteiro de fora. A resposta opcional `entregas_externas` traz `ref` (E1, E2…),
`msg`, `assunto` (trecho da confirmação que identifica o trabalho sem link) e `itens`.
Cada referência vale para uma mensagem dessa leitura. Antes de concluir, o Fio confere
de novo a mensagem e o estado da tarefa. A origem continua no pedido e `prova.channel`
leva à confirmação. Desfazer bloqueia a mesma prova também nas releituras.

Tipos: `pediram` (pediram a você), `prometi` (você disse que faria), `minha` (sua, sem
compromisso), `pedi` (você pediu a alguém: é o "você espera de outros"),
`outros` (entre outras pessoas: "We can deliver by Tuesday", "Could you set up the QA?").

Regras 2 (11/12/2026): o caderno anota as tarefas de TODO mundo na conversa, esteja a
pessoa na sua equipe ou não. Quem é da equipe se vê na hora de mostrar, pelo `dono_id`
(a equipe muda e o caderno não precisa ser relido). Antes, o Claude ignorava "tarefas
entre outras pessoas", e quem entrava na equipe depois da leitura nunca aparecia: foi
assim que uma entrega combinada numa thread (de alguém da equipe, para 15/12) ficou de fora. `regras` guarda a versão
(`caderno.REGRAS`): caderno de regras antigas é relido UMA vez (modo `rever`: as últimas
~150 mensagens com o caderno como está; as tarefas que já estão ficam com o mesmo
número, as que faltam entram). Vem na fila do ritmo depois das conversas com novidade,
respeita a leitura automática desligada, o limite do plano e as falhas; "Ler agora" e
"Reler do zero" também anotam o que faltou.

Regras 3 (19/12/2026): cada leitura confere, uma por uma, as tarefas abertas. O Claude
devolve `tarefas_conferidas` (uma linha por tarefa aberta: `aberta`, ou `feita` com a
mensagem que mostra) no lugar de `tarefas_concluidas`, que só listava o que lhe ocorria.
Antes, um "all done! … all 602 pages pass" do próprio dono ficou no resumo e nas decisões,
mas a entrega combinada ("até terça") e a investigação que ele tinha assumido continuaram
abertas, e a página dele mostrava "atrasada". Conta como feita: quem devia fazer (ou quem
esperava) diz que fez ou que não precisa mais; quem escreveu diz que o trabalho inteiro
terminou (fecha as tarefas DELE desse trabalho; de outra pessoa, só se a mensagem falar
dela); ou o passo seguinte, que dependia dela, já aconteceu. Andamento não é feito, e a
mensagem de onde a tarefa saiu não prova. Depois de um Desfazer só conta mensagem
posterior à recusada (o caderno avisa o Claude: "reaberta por ele"). A releitura única
das regras 3 e o "Reler do zero" também avisam na Atividade o que foi concluído.
`aplicar()` ainda aceita `tarefas_concluidas` (respostas de antes).

`D.seguidas[k].analise` continua existindo, agora derivado do caderno:

```
{titulo, resumo, me_envolve, pendente_resposta, pergunta, prioridade,
 tarefas:[{id,texto,prazo,bloqueante,tipo,para,origem}],      # suas, abertas
 aguardando_de:[{id,quem,quem_id,o_que,desde,prazo,origem}],   # tipo 'pedi', abertas
 outros:[{id,quem,quem_id,texto,para,prazo,bloqueante,desde,origem}],  # tipo 'outros', abertas
 feitas:[{id,texto,dono,prova,feita_em}],                      # concluídas pelo Claude (com prova)
 decisoes:[…últimas 6], assunto, permalink, ultima_msg, ultima_de}
```

Outros campos da conversa: `pendentes:[ts]`, `lido_claude_em`, `analise_pendente`,
`ritmo: null | {n, motivo:'agitada'|'espaco'|'falhou', ate}` (n = mensagens de outros
esperando o Claude, sem as de app que não te marcam; `ate` = quando ele lê no máximo).

Chaves de "feito" (D.feitos): tarefa `tar:<k>:t<id>`, espera `ag:<k>:t<id>`
(sem id, o antigo `hash(texto)`).

Ações da janela:
- `{action:'analisar_agora', chave}`: lê as pendentes agora.
- `{action:'reler_zero', chave}`: refaz assunto e decisões lendo as últimas ~150
  mensagens e anota as tarefas que faltarem; as que estão ficam (só fecham com prova).
- `{action:'reabrir_tarefa', chave, id}`: desfaz uma conclusão do Claude.
- `{action:'dispensar', key, desfazer}`: você marca/desmarca (já existia).

## 3. Modo líder

- `D.config.modo_lider` (padrão false). `D.equipe = [{id, nome, avatar}]`.
- `D.equipe_dados[uid]` (atualizado a cada ~5 min, sem Claude):
  ```
  {info:{id,nome,avatar,email,cargo,status,status_emoji,status_ate,presenca:'active'|'away'|null},
   atualizado,
   promessas:[{key,texto,mensagem,prazo,label,channel,thread_ts,ts,permalink}],   # o que ela prometeu com prazo
     # frase a frase, em português e inglês ("We can deliver the migration by Tuesday, December 15";
     # datas escritas: "15/12", "12/15", "December 15", "dia 15"); a busca só traz as últimas 100
     # mensagens, então uma promessa que sai dela fica até o prazo passar há 2 dias
   esperam:[{key,tipo,channel,thread_ts,root,desde,ultima_ts,de,de_id,avatar,texto,n,pessoas,label,titulo,permalink}],  # pedem a ela, sem resposta
   espera:[{key,tipo,channel,thread_ts,ts,texto,quem,label,permalink}],          # perguntas dela sem resposta
   ultima:{ts,label,channel,texto}|null, msgs_hoje,
   resumo:{texto,erro,t}|null}
  ```
- Entregas da pessoa = tarefas abertas dos cadernos com `dono_id == uid` (a janela calcula).
- Agenda: `D.reunioes` tem só as suas reuniões de hoje, lidas do app Google Calendar do Slack. Outro dia:
  `{action:'agenda_dia', dia:'AAAA-MM-DD'}` → `{acao:'agenda_dia', dia, ok, eventos}`.
- `entendido: {assuntos:[{titulo, resumo, entregas:[{texto, prazo, keys}], outros:[keys]}], lidos, t, erro, erro_t}`: o que o
  Claude entendeu do que está em aberto. Ao abrir a página da pessoa com algo novo, `{action:'entender_pessoa', id, clique}`
  faz uma leitura (Sonnet, `D.ocupado['pe:'+uid]`): até 25 itens e 8 conversas. Sem novidade não lê de novo; com a leitura
  automática desligada, só pelo clique ("Resumir por assunto"); se falhar, espera 5 min e guarda o anterior.
- Ações: `{action:'equipe_add', id, nome, avatar}`, `{action:'equipe_remover', id}`,
  `{action:'resumo_pessoa', id}` (Claude por clique; enquanto isso `D.ocupado['p:'+uid]='resumindo'`).
- O Fio só vê o que você vê no Slack: canais em que você está; não as DMs dela com outras pessoas.

Com `entendido`, `juntarAssuntos` põe no mesmo cartão as conversas do mesmo assunto, com o resumo, e as mensagens de verdade
ficam em "O que aconteceu". O que o Claude ainda não leu aparece como sempre.

Página da pessoa (ui/js/equipe.js, `frentesDe`): tudo o que ela tem numa mesma conversa
(canal, ou canal + thread) fica junto, uma "frente" por conversa. Dentro dela, cada entrega
mostra a etapa — `Assumiu`/`<Nome> pediu` → `Em andamento` | `Esperando a <Nome>` |
`Atrasada` | `sem resposta` → `Entregue` — e a linha do tempo com as mensagens que provam
cada passo. Juntam numa entrega só: a tarefa do caderno (dono = a pessoa), a promessa com
prazo que ela escreveu (mesma mensagem, mesmo dia de prazo ou mesmas palavras), o pedido sem
resposta que originou a tarefa e o que ela espera de alguém na mesma conversa (a pergunta sem
resposta e a tarefa do caderno "para" ela). "Entregue" marca todas as chaves juntas; o Claude
marca sozinho (com a mensagem que prova) nas conversas que acompanha, e uma frente de conversa
não acompanhada oferece "Acompanhar com o Claude".

## 3b. Pendências: um pedido, um quadro por conversa (22/12/2026)

- **Um pedido, uma pendência** (`juntarPedidos`, ui/js/agora.js): o pedido de resposta (`precisa`) e a
  tarefa que saíram da mesma mensagem viram um item só: fica a tarefa, com `i.pedido` = o pedido. Junta pela
  mensagem de origem (`analise.pergunta_ts`, do campo `pergunta_msg` do Claude) ou, nas leituras antigas, pelo
  texto parecido dentro da mesma conversa. Várias menções sem resposta só juntam se cada uma virou tarefa.
  Concluir e adiar valem para as duas chaves; "Já respondi" tira só o pedido.
- **Quadros** (`quadrosFila`, `UI.quadros`): um por thread ou conversa, na ordem da pendência mais urgente, em até
  três colunas. "Por prazo" continua como alternativa. O que está com outras pessoas aparece apagado, sem contar.
- **Etapas** (`etapasDe`): quem pediu → (falta responder) → fazendo → feito. "Fazendo" é marcado por você:
  `{action:'etapa', key, fazendo}` → `D.andamento = {chave: quando}`.

## 3b2. Um trabalho e os itens dele (30/12/2026)

- Tarefa sua (do caderno ou criada por você) pode ter `itens: [{id, texto, feito, fazendo, novo?, prova?, nao_por?, origem?, seu?}]`
  e `tirados` (`fio/itens.py`). Os números saem da mesma contagem das tarefas: para o Claude, `  T6 · parte de T5 · texto (feita)`.
- **Leitura** (regras 5): `tarefas_novas[].itens` cria as partes (só com duas ou mais, só nas suas); `itens_novos: [{tarefa, texto,
  msg}]` acrescenta a um trabalho aberto ou feito; `tarefas_conferidas` tem uma linha por parte aberta. O Claude marca partes, com a
  mensagem que prova; nunca conclui um trabalho que tem itens. Na releitura, `trabalhos: [{id, texto, partes:[{id, texto}]}]` junta
  tarefas soltas do mesmo trabalho (`_juntar`), sem perder o que já estava marcado e sem misturar prazos diferentes. Nenhum
  item pode ser uma lista: na tarefa que já tem itens, a releitura divide o que junta várias coisas, no lugar (`_partir`).
- **Reabrir** (`_mais_uma`): um item novo num trabalho concluído só o traz de volta se a mensagem ainda não tinha sido lida ou é de
  depois da conclusão. As partes de antes ficam feitas; a chave sai de `feitos`, `adiados` e `dia.resolvidas` (`store.tarefa_voltou`).
- **Na janela**: `{action:'item', key, op, …}` com `op` = `novo{texto}`, `marcar{item, feito?, fazendo?}`, `ordem{ids}`,
  `texto{item, texto}`, `tirar{item}`, `voltar{item}` ou `visto`. A tela (`ui/js/itens.js`) muda na hora e o estado chega depois; durante um
  arrasto nada é redesenhado. Seu texto e sua ordem valem nas leituras seguintes; o que você tirou não volta por um pedido antigo.
- Quem conclui é a bolinha do título. Com tudo marcado ela fica verde e o cartão continua na fila.

## 3b3. "Parece que você assumiu" (30/12/2026)

- `fio/assumidas.py`, chamado no fim da varredura, sem Claude. Duas origens: `modo:'passou'` (numa direta ou grupo, alguém encaminhou uma
  mensagem em que ele mesmo está marcado, ou pediu algo junto; o seu "sim" é opcional) e `modo:'assumiu'` ("deixa comigo", "tô fazendo",
  "I'm on it" numa thread de canal; ou isso, ou um "sim", logo depois de um pedido numa direta). Frase com prazo já é promessa.
- `modo:'apontou'`: depois de te passar uma conversa, a pessoa fala de outra mensagem ("olhou a última lá, sem o q3?"). O Fio lê o canal e a
  thread daquela conversa uma vez (cache `as:ap:<canal>:<ts>`) e fica com a mensagem que tem as mesmas palavras raras ("q3"), a mais nova;
  sem palavra em comum, só se ela disse "o último" e ele pede algo.
- `modo:'voltou'`: pedido novo numa thread em que você já tinha dito que terminou ("done!"), sem marcar você (com marcação, está em Responder). As
  threads vêm das suas mensagens e do histórico; até 8, dos últimos 7 dias, relidas a cada 10 min no primeiro dia e depois a cada hora (cache
  `vo:<canal>:<raiz>`). Não oferece quando outra pessoa já fez ou disse que faz. `resposta:{quem, texto, prazo}` é o que um colega respondeu por vocês.
- `modo:'levou'`: você encaminhou um pedido a um colega e falou de quando vão fazer ("fica pra quinta"), ou é de uma thread em que você já
  trabalha. Pedir que ele faça, ou ele dizer que faz, não conta. `com` = o colega. Com um `voltou` da mesma thread, vira uma oferta só.
- O "Não" vale para tudo o que já estava naquela thread; um pedido posterior volta a ser oferta.
- `D.pendencias.voce[].sobre = {channel, thread_ts, ts, de, texto, label}`: numa direta, a mensagem de outra conversa de que se falava até 2 h antes.
  O cartão diz "sobre #canal", e o projeto da direta é o daquela conversa (`assuntoDe`).
- `D.pendencias.assumidas = [{key:'as:<canal>:<raiz>:<ts>', modo, channel, root|null, ts, texto, quem, quem_id, avatar, nota, disse, label}]`, até 5,
  dos últimos 2 dias. Some quando você acompanha, diz que não ou recusa na conversa; se avisa que está pronto, vai para o histórico. Mensagem solta num canal não entra
  (acompanhar seria o canal inteiro).
- Gasto: uma `conversations.history` por direta que mudou, no máximo a cada 5 min, dentro do orçamento da varredura (cache `as:<canal>`).
- Abrir o cartão (`abrirOferta`) manda `{action:'contexto_oferta', key}`: `bridge.contexto_oferta` lê a thread (a primeira e as 39 últimas) e uma
  chamada do Haiku devolve `D.contextos[key] = {titulo, resumo, itens, prazo, incerto, t}` ou `{erro, erro_t}`, guardado até a oferta sair. Com a leitura automática
  desligada, só no botão. `falasOferta` monta as falas com `disse_ts`, `nota_ts`, `msg`, `resposta.ts` e `direta` (o canal da direta).
- `{action:'assumida', key, tarefa:true, texto}`: só a tarefa pessoal, de chave `local:<key da oferta>` e campo `oferta`. Sem resumo ainda, nasce
  `crua` (a mensagem no lugar do título) e `pessoais.completar` põe título, itens, prazo e `resumo` quando ele chega; editar a tarefa tira a marca.
- `{action:'ficar_com_tarefas', chave}`: para de acompanhar e copia as suas tarefas abertas do caderno para as pessoais (`store.ficar_com_tarefas`);
  `voltar_a_acompanhar` desfaz os dois.
- `{action:'assumida', key, seguir}` ou `{…, desfazer:true}`. Ao acompanhar, `seguida.passada = {modo, quem, nota, disse, ts, texto, com, resposta}` vai em toda leitura como
  "Como chegou a …" (`claude.ler_conversa(passada=…)`): sem isso o Claude daria a tarefa a quem foi marcado.

## 3b3b. Incerto e editar qualquer tarefa (30/12/2026)

- `incerto` (texto: o que falta saber) vem do Claude em `tarefas_novas[]` e no resumo de uma oferta, e fica na tarefa do caderno (só nas
  suas), na pessoal e em `D.contextos[key]`. `itens.incerto` limpa ("null" escrito vira vazio). Some quando você muda o título, com
  `{action:'tarefa_certa', key}` (com `motivo`, o Desfazer põe de volta) ou quando `tarefas_alteradas` traz um texto novo.
- Mensagem que é só arquivo vai para o Claude com "(só o arquivo: o que ele diz não aparece aqui)" (`caderno.sem_fala`), para ele não ligar um
  áudio ao pedido que veio antes. `agent.js` põe entre aspas o que o Slack transcreveu (`files[].transcription`), quando há.
- `tarefa_salvar` com chave `tar:` edita a do caderno (`store._editar_do_caderno`): `passo`, `era` (o título que o Claude tinha dado, para ele
  reconhecer a tarefa ao reler) e `seu: ['texto','prazo']`. O título seu não muda mais; o prazo seu só cede a uma mensagem nova, não à releitura.
- O projeto do editor sai depois de salvar, pelo mesmo caminho de "Mudar de projeto" (`guardarProjeto` → `mudarProjeto`). Numa tarefa nova o
  padrão é Automático (nada é mandado). Os três pontinhos (`botaoMais`) abrem `itensPendencia`, o mesmo menu do botão direito.

## 3b4. Histórico e concluídas (30/12/2026)

- `D.historico = {key: {key, tipo:'passou'|'apontou'|'assumiu'|'resposta'|'prometi'|'tarefa', texto, channel, thread_ts, conv, quem, autor, origem, prova,
  itens?, feito_em, reaberta?}}` (`fio/historico.py`): 60 dias, até 150. Só o que não tem caderno: ofertas que você avisou que terminou (`as:`), pedidos
  respondidos (`re:<pedido>:<ts>`; conversa solta não entra), promessas (`pr:`) e as feitas de uma conversa que você parou de acompanhar (`hist:`).
- Reabrir é `{action:'dispensar', key, desfazer:true}`; a `as:` fica com `reaberta` e volta a ser oferta até você avisar de novo que terminou.
- O pedido tirado da fila com um clique (`ok:<pedido>:<ts>`) entra como `re:<pedido>:<ts>` com `marcada:true` e `sobre`, na hora
  (`store.dispensar`) e na varredura (`historico.marcadas`, para o que foi tirado antes disso existir). Reabrir usa a chave `ok:`.
- `ui/js/concluidas.js` junta isso às tarefas feitas e monta itens com `fechado:{t, prova, voltar…}`; `linhaFila` e `detalheFila` desenham os dois casos.

## 3b4b. Em dia com o Slack (30/12/2026)

- `D.volta = {passo:'seguidas'|'mencoes'|'recentes'|'pendencias', n, de, lista}` do momento em que o Slack conecta (ou mais de 10 min sem ciclo) até
  a varredura não deixar nada por ler; `null` em dia. `lista` é a hora da lista que ainda está na tela. Nessa volta todos os passos rodam, a
  janela recebe o que cada um trouxe, e a varredura lê até 15 conversas por vez (8 no resto do tempo), por no máximo 6 ciclos.
- `voltaHTML` (faixa), `claudeLendo` e, dentro do Slack, `sinalFaixa` ao lado das abas.

## 3b5. Por projeto (30/12/2026)

- `UI.quadros`: `false` (urgência), `true` (conversa) ou `'projeto'`, o padrão. As concluídas usam o
  mesmo agrupamento (`concluidasFila`); por urgência, continuam por dia.
- Como a pessoa deixou as listas fica em `config.vista` = `{quadros, fila, pessoa, pessoas, fichas: {uid: {tipo, projeto}}}` (`lerVista` e
  `guardarVista`, em `ui/js/base.js`), e não no `localStorage`: dentro do Slack ele some a cada recarga. O menu *Pendências* abre na aba guardada;
  ir a um item ou a uma lista por outro caminho não muda o que está guardado.
- `D.projeto_de = {assunto: {nome, em, seu?}}` (`fio/porprojeto.py`), com assunto = `canal:thread`, `canal:mensagem` fora de thread, ou a chave da
  tarefa anotada no Fio. Nome vazio = não é de projeto nenhum. 120 dias, até 800.
- Ordem do que vale (`projetoDe`, ui/js/porprojeto.js): o projeto das suas notas, `projeto_de` (o seu não é trocado pelo Claude) e, sem resposta, o nome do
  canal sem as palavras comuns ("ext-aurora-docs" → Aurora). Nomes com as mesmas palavras são o mesmo projeto (`idProjeto`).
- `{action:'separar_projetos', itens:[{assunto, onde, titulo, texto}]}`: a janela manda, com essa tela aberta, até 60 assuntos sem resposta. Uma chamada
  ao Haiku por vez (`D.ocupado.projetos`), com os nomes que já existem; falha espera 5 min; nada com a leitura automática desligada ou em pausa.
- No pé do quadro, `feitasDoQuadro` repete as concluídas do projeto. Lá a chave é `no-quadro:<chave>` (a de verdade em `i.original`), para abrir uma
  sem abrir a outra; reabrir usa a chave de verdade (`fechado.voltar`).
- Na página de alguém (`ui/js/pessoafiltros.js`), cada frente vira um item (`itemDaFrente`) e usa as mesmas contas. O pedido ao Haiku só sai depois que
  o Claude leu a página (`entender_pessoa`), com o título e o resumo. `localStorage['fio.pessoa.ordem']`: `projeto` (padrão) ou `urgencia`.
  `{action:'ver_pessoa', id}` atualiza aquela pessoa ao abrir a página, se o último dado tem mais de 1 min.
- `{action:'projeto_de', assunto, projeto}` ou `{…, desfazer:true}`; nas suas notas, `projeto_da_nota`.

## 3c. Pedir ao agente

`{action:'consultar', conversa, id, q, historico:[{q, r, acoes?}], itens, effort?}`
→ `window.__consulta({id, fase:'pensando'|'buscando'|'lendo'|'escrevendo', q?, onde?, pesquisa?})`
a cada passo. No fim chegam `{id, ok:true, texto, fontes, buscas, acoes, pesquisa?}` ou
`{id, ok:false, error, pesquisa?}`. Cada fonte inclui `n, channel, thread_ts, ts, label, userName, texto`.
`{action:'consulta_parar', id}` interrompe a pergunta. O identificador `conversa` permanece
igual entre perguntas e mudanças de esforço. `{action:'consulta_nova', conversa}` libera o processo e o
histórico mesmo se não houver pergunta ativa. O novo identificador começa com contexto
e regras iniciais. A preferência de esforço fica em `config.vista.esforco` e vale para as duas telas.

`fio/sessoes.py` separa as sessões da janela e da tela dentro do Slack. O Codex roda
`app-server --stdio` com um `thread/start` efêmero por conversa e um `turn/start` por rodada.
O Claude usa `stream-json` sem persistência. Em ambos, cada lote de mensagens chega
uma única vez ao processo. O esforço pode ser `low`, `medium` (padrão) ou `high`.
O Codex recebe `effort` em cada `turn/start`. O Claude inicia com `--effort` e recebe
`apply_flag_settings` ao trocar de nível. O modelo continua sendo o de `perguntas`.
O Fio informa o resultado das somas locais no pedido seguinte. Números de fonte e códigos de ação
valem só dentro de uma pergunta. Para recuperar uma sessão após queda do processo, o
Fio guarda em memória até quatro pares recentes. Na API e no Gemini, ele reenvia os
turnos em memória e descarta os pares mais antigos ao passar de 180 mil caracteres.

O Fio faz as leituras permitidas e entrega texto aos modelos. O Codex precisa confirmar
`isolatedDynamicTools` com a lista de ferramentas vazia antes de receber a pergunta.
O Claude roda sem ferramentas ou servidores MCP. O Gemini recebe uma política que nega
ferramentas. A API recebe `tool_choice` desativado e o Fio rejeita chamadas de ferramenta.
As credenciais do Slack ficam fora do ambiente fornecido aos programas de IA.

Em `ui/js/base.js`, `escritaSlack` libera uma operação por ativação nativa do botão.
O núcleo exige `confirmado: true` nas ações de `ESCRITA_SLACK` antes de abrir uma thread,
preparar anexos ou chamar a ponte. A resposta de uma IA nunca é uma mensagem desse protocolo.

Cada tela controla a própria pergunta em andamento. Mudar o agente, o modelo efetivo de
perguntas ou o endereço da API encerra as perguntas afetadas. O histórico continua na
tela. O próximo pedido ao novo destino começa uma sessão independente.

O Fio usa até três chamadas ao agente. A última fica reservada à resposta. Em
`fio/consulta.py`, o diretório é ordenado pelas pessoas, assuntos, canais e projetos da
pergunta. A cada etapa o agente pode pedir até três buscas e três threads. Se o
primeiro resultado for parte de uma thread, o Fio pode lê-la na mesma etapa. Buscas
repetidas e mensagens com o mesmo canal e timestamp entram uma vez só.

Para solicitações explícitas de totais, `fio/pesquisa.py` intercala páginas de buscas
e threads. A leitura tem até três minutos e doze páginas, no máximo cinco por busca
ou thread. Os eventos `pesquisa` indicam tempo, chamadas, páginas, mensagens, threads,
projetos, falhas, cortes e motivo de interrupção. O agente devolve contagens com
unidade, categoria, escopo, trecho literal e fonte. A busca complementa projetos sem
total. `fio/contagens.py` confere a quantidade e a unidade na mensagem, exclui conflitos
e calcula os valores por categoria, evitando somar duas vezes um total e seus componentes.
Para uma contagem, o relatório vem do cálculo local. Um resumo anterior ou do caderno
não comprova um número. A cobertura depende dos termos, do acesso no Slack e dos limites.

**O que ele propõe fazer** (`acoes`). O Claude só propõe; quem grava é o clique da pessoa.

- A janela manda `itens` = as pendências como aparecem nela (`[{k, t, tipo, quem, onde, prazo, meu, ate}]`). O Python dá um
  código a cada uma (`P1`…) e a cada rotina (`R1`…); o Claude usa os códigos, nunca as chaves. As pastas do computador só
  vão quando o pedido fala de projeto ou relatório.
- `fio/acoes.py` confere cada proposta: resolve a pessoa ou o canal, a data, os códigos e as mensagens `[n]` (modelo de rotina
  só vale se for mensagem da própria pessoa naquela conversa). O que não dá vira uma frase na resposta, sem cartão. O que
  falta numa rotina vai em `falta`, e o botão abre o editor.
- Chegam à janela: `rotina {id, dados, mudou?, falta}`, `pausa {id, sim}`, `tarefa {key?, texto, prazo, origem?, mudou?}`,
  `adiar {keys, ate}`, `feito {keys}`, `seguir {channel|uid, thread_ts}`, `parar {chave}` e `rascunho {channel|uid, thread_ts,
  texto, mencoes}`. `troca: true` aposenta a proposta anterior do mesmo tipo que ainda esperava.
- `ui/js/acoes.js` grava pelas ações que já existiam (`rotina_salvar`, `tarefa_salvar`, `adiar`, `dispensar`, `seguir`,
  `rascunho_chat`…), com `pedido` para casar a resposta, e guarda como desfazer. `{action:'canal_de', uid}` devolve a conversa
  com alguém com quem ainda não se falou. Nenhuma ação envia mensagem nem apaga rotina.

## 3d. Rotinas (22/12/2026)

Lembretes de mensagens que a pessoa manda de tempos em tempos. **Nada é escrito nem enviado sozinho**: a ponte só avisa
(`_avisar_rotinas`), e o Claude só é chamado pelo clique em *Escrever com o Claude*.

- `D.rotinas = {id: {id, nome, destino:{channel, uid, nome, tipo}, repete:{cada:'uteis'|'dia'|'semana'|'mes', dias?, dia?}, hora,
  tipo:'claude'|'texto'|'lembrete', texto, contexto, modelos:[{ts, texto, arquivos}], arquivos, quais, pausada, vezes, vez,
  atrasada, proxima}}`. As datas são calculadas no Python: `vez` é a que está esperando (só a última, sem acumular as
  que passaram), `proxima` é a seguinte.
- `{action:'rotina_salvar'|'rotina_excluir'|'rotina_pausar'|'rotina_vez'}`; `{action:'rotina_antigas', destino, busca}` lê as
  mensagens antigas da pessoa naquele destino (só leitura); `{action:'rotina_escrever', id, notas, arquivos, instrucao}` pede o
  texto (modelo de escrita do agente escolhido, uma chamada).
- `fio/relatorio.py` reconhece a estrutura de título, link e listas do exemplo mais recente.
  O agente retorna texto e trecho de apoio para cada item. O Fio verifica os trechos
  contra as fontes do período e monta a mensagem. Os exemplos e envios passados
  ficam fora das provas. Seções vazias ficam de fora. Se todos os itens
  falharem na conferência ou as listas vierem vazias, `rotina:sem_fatos`
  preserva o rascunho e avisa a pessoa. Uma revisão explícita pode mudar o formato.
- Para esse formato sem exclusões, a geração inicial lê a página mais recente
  da busca no canal da rotina e compara o nome do projeto localmente, aceitando
  variações de espaços e hífens. Quando há mais páginas, uma segunda busca usa
  o início do nome ou o título. Entram até dez mensagens adicionais do período,
  com conferência de canal, data e duplicatas.
- O rascunho fica na chave `r:<id>`, separado do rascunho da conversa. `enviar_chat` e `agendar` levam `rotina` e `data`:
  é o que marca a vez como enviada ou agendada. Um `[[…]]` no texto segura o envio.

## 3e. Idiomas (22/12/2026)

`config.idioma` = `pt`, `en` ou `es`. A janela lê os textos ao carregar; quando `config.idioma` chega diferente do que está no
`localStorage` (`fio.idioma`), ela guarda e recarrega. O Python usa os mesmos dicionários (`fio/idioma.py`). Quem já usava o
Fio continua em português até escolher outro; um estado novo nasce no idioma do computador (`FIO_IDIOMA` força um, nos testes).
Os textos comparados no código (erros do `cdp.py`, `TEMPO_ESGOTADO`, `SEM_CLAUDE`) ficam em português e são traduzidos só ao mostrar.

## 3f. O placar na barra do Slack (22/12/2026)

- Quem conta é a janela (`montarPlacar`, com o mesmo `filaAgora()` da lateral) e manda `{action:'placar', dados}` só quando
  muda; `dados:null` = desligado em `config.mostrar_no_slack`. Na bandeja a janela não é redesenhada: o app manda o estado
  para `window.__contar`, que só refaz a conta.
- `dados = {partes:[{tipo, n, c, txt}], listas:[{tipo, titulo, n, itens:[{k, t, d, q, tarde, foto, channel, thread, msg, ok, pronto}],
  mais, ir}], titulo, vazio, nada, pronto, abrir, desfazer, dica}`, tudo já traduzido (`c` = a palavra do botão, `txt` = a frase inteira). `tipo` é `responder`,
  `atrasadas`, `hoje` (prazo de hoje e foco do dia) ou `rotinas`; cada item entra num só. Cada tipo tem uma cor, em `agent.js`.
- A ponte entrega a `window.__FIO.placar(dados)` numa thread própria (`_vigiar_placar`): na hora em que muda, a cada 30 s e
  quando o Slack recarrega. O agente apaga o placar se ficar 90 s sem notícia; ao fechar, o Fio tira na hora (`despedir`).
- O clique volta por `window.__fioPedido` (`Runtime.addBinding`): com `channel`, a conversa abre no Slack; sem, o Fio vem para
  a frente e a página abre o item (`window.__ir`). O agente põe texto só com `textContent`.
- Cada assunto abre a sua lista, embaixo do botão dele; quando ela esvazia, fecha depois do Desfazer. A letra vem do `body` do
  Slack (Lato, ou a que a pessoa escolher), com os tamanhos das mensagens: 15 px no texto, 13 px na conversa, 12 px na hora.
- O ✓ da linha manda `{acao:'feito', tipo, k}` (e `desfazer`) pelo mesmo caminho até `window.__feito`, com a janela onde
  estiver. Em `responder`, uma tarefa com pedido fecha só o pedido; o resto fecha como o ✓ de Meu dia. O agente tira a linha
  na hora e espera até 12 s pela conta nova (`FEITO_ESPERA`): se o Fio não salvou, ela volta. Rotina não tem ✓.
- O botão entra em `.p-ia4_top_nav__right_container`, antes dos controles da direita (Slack 4.53). A busca
  do Slack cede lugar ao que cresce à direita: se ela ficaria com menos de 200 px (`BUSCA_MIN`), somem as palavras e ficam o
  desenho e o número. O fundo de cada botão é sólido, para a leitura não depender do tema que a pessoa deu à barra.

## 3j. Setas, Ctrl+Z e avisos dentro do Slack (30/12/2026)

- **Setas.** O agente (`passoNoHistorico`) manda `fio-voltar` ou `fio-avancar` para o documento da tela; se `ui/js/dentro.js` tem um
  passo (`UI.hist`, `UI.frente`), ele anda e cancela o evento, e o Slack fica onde está. Sem passo, a seta sai da tela. Cada
  abertura é uma visita (`data-fio-visita`), e a marca em `telaMarcas` guarda qual foi, para a volta cair no mesmo lugar. Nada é
  gravado no histórico do Slack.
- **Ctrl+Z.** Todo aviso com *Desfazer* entra em `VOLTAS` (`guardarVolta`, em `base.js`); ação sem aviso chama a função direto. `vale`
  diz se ainda há o que desfazer. Num campo de texto, o Ctrl+Z é do campo. Com o foco fora da tela, o agente manda `fio-desfazer`;
  com a lista do topo aberta, vale o último ✓ dela.
- **Claude trabalhando.** `trabalhando(titulo, detalhe)` é o cartão para o que vai mudar a tela.

## 3k. O primeiro dia (30/12/2026)

- **Conferindo.** `D.slack_fase` diz por que o Slack não está pronto: `conferindo` (a ponte ainda não tentou nesta abertura), `login`
  (aberto, sem conta) ou vazio. `conferindo()`, em `telas.js`, devolve `'slack'`, `'busca'` (conectado, com `D.ultimo_ciclo` em 0: a
  primeira busca não terminou) ou vazio. Lista vazia, *Meu dia* e a barra do Slack perguntam a ela antes de dizer "Tudo em dia".
- **O que termina fora do Fio.** `aguardar(quem, minutos)` pede `checar` a cada 4 s até o Slack abrir, o Claude Code aparecer ou o
  login ser feito.
- **Login no outro Slack (Windows).** O login volta do navegador por `slack://`, que o Windows entrega ao Slack de perfil normal.
  `CHK.slack_login_fora` é `espera` (a conta apareceu lá há menos de 35 s: o Slack demora até 30 s para gravar a sessão) ou `pronto`.
  `{action:'trazer_login'}` fecha os dois, tira o perfil do Fio, que não tem conta, e abre de novo, copiando o normal. Um perfil do
  Fio com conta nunca é trocado.
- **Instalar o Claude Code.** `{action:'instalar_claude'}` → `sistema.instalar_claude()`: um terminal à vista com o instalador oficial
  e depois `claude auth login`. Sem terminal, `__resultado({acao, ok:false})` abre o passo a passo. No Windows, o comando não leva
  aspas duplas, que o PowerShell perde dentro do `-Command`.
- **Rotinas de exemplo.** `EXEMPLOS_ROTINA`, em `rotinas.js`. O contexto com um `[trecho]` do exemplo não é salvo; colchetes escritos
  pela pessoa não travam nada.

## 3g. Botão direito (22/12/2026)

`ui/js/direito.js` escuta `contextmenu` na página e usa o mesmo `#menu` dos outros menus, no lugar do mouse. Campos de texto,
diálogos e trechos selecionados ficam com o menu do sistema. "Parar de acompanhar" guarda a conversa em memória
(`Store._parada`, só a última) e `{action:'voltar_a_acompanhar', chave}` devolve com o caderno e o que já estava fechado.

## 3h. Relatório de um projeto e a thread do dia (22/12/2026)

Campos a mais na rotina: `projetos` (pastas), `fundo` (quanto ler), `titulo` (o que abre a thread, com `<@U…|nome>`) e, em
cada modelo, `th` (a thread em que foi escrito) e `mencoes` (`{nome: uid}`, para a mensagem nova marcar de verdade).
`resumo()` acrescenta `desde_trabalho` e `titulo_hoje`.

- `{action:'rotina_pastas'}` → `{pastas:[{pasta,t}]}` lista as pastas conhecidas dos assistentes locais.
- `{action:'rotina_procurar_pasta', pedido, inicial}` → `{pedido, pasta}`: a janela de pastas do sistema (GTK, Electron ou
  Windows). `pasta: null` = cancelou.
- Numa pasta que junta vários projetos, cada pedido e commit leva o nome do projeto (`_Nomes`: o repositório ou, sem git, a
  pasta do projeto). Quando não cabe tudo, o corte tira os mais antigos em rodízio, para nenhum projeto sumir.
- `{action:'rotina_modelo', destino, ts, th, pedido}` → `{texto, titulo}`: o modelo com o negrito (a busca do Slack perde) e a
  mensagem que abre a thread dele, se for uma linha com data.
- `{action:'rotina_conferir', id, data, desde, pedido}` → `{thread:{ts,de,eu,t}|null, desde, itens:[{id,t,tipo,titulo,onde,projeto,autor,agente,revisar}],
  projetos:[{nome,raiz,solto,novo,pedidos,commits,t,arquivos?,ultimo?}], cortados, faltam, fontes}`.
  A conferência lê os históricos ao abrir a rotina e ao mudar a data, sem chamar uma IA.
- `projetos`: os que têm trabalho no período e os que só tiveram arquivo mexido (`arquivos`, até "mais de 1000", e o `ultimo`).
  Uma pasta em que a maioria das filhas é ou tem um repositório só junta projetos; as outras são o projeto. `raiz` = a própria
  pasta escolhida; `solto` = ela só junta projetos e não deu para saber de qual é. `novo` = sem conversa (60 dias) nem commit da
  pessoa ali antes de `desde`; o histórico que vem com um clone não conta. O que só teve arquivo mexido não vai para o Claude.
- `rotina_escrever` leva `desde`, `fora` (itens ou projetos desmarcados) e `incluir` (menções selecionadas).

`fio/projetos.py` e `fio/historicos_ia.py` procuram os históricos locais em
`~/.claude/projects`, `~/.codex/{sessions,archived_sessions}` e `~/.gemini/tmp/*/chats`.
Na instalação nativa respeitam `CLAUDE_CONFIG_DIR`, `CODEX_HOME` e `GEMINI_CLI_HOME`. O Gemini precisa de um diretório
identificável no arquivo ou no registro de projetos. Não há sincronização com outros computadores.

No Windows, `fio/wsl.py` lista as distribuições locais e consulta o `HOME` da conta padrão de
cada uma. A descoberta pode iniciar uma distribuição parada e fica em memória por até dois minutos.
Para os históricos do WSL, o Fio busca as três pastas padrão dessa conta. Ele mantém a distribuição
de origem durante a leitura, resolve os caminhos relativos no Linux e considera a montagem de
unidades em `/etc/wsl.conf`. Os caminhos internos do Linux distinguem maiúsculas de minúsculas.
Os dois nomes de rede `\\wsl$` e `\\wsl.localhost` são equivalentes. `FIO_SEM_WSL=1` desativa a descoberta.

`fio/comandos_projeto.py` reconhece argumentos literais de comandos como `Set-Location`,
`Push-Location`, `cd` e `git -C`. A leitura dos históricos não executa o texto desses comandos
nem expande variáveis da sessão original.

Um pedido pode começar em qualquer pasta. A associação usa o diretório da sessão e caminhos de
ferramentas daquele turno. Uma menção no texto do usuário recebe `revisar` e só entra com seu ID em
`incluir`. Se o texto do pedido ou da resposta mudar, essa seleção perde a validade.
O material inclui pedidos e conclusões, sem resultados das ferramentas. Os commits vêm de
`git log` nos branches já baixados. `fundo` inclui respostas maiores, README, CLAUDE.md e
até dois resumos de conversas iniciadas na pasta. Senhas e chaves reconhecidas por
`fio/segredos.py` viram `[escondido]`.

O período começa no último envio (pela rotina, ou o modelo mais novo) ou, sem um dos últimos 31 dias, na vez anterior.

No envio com `titulo`, `abrir_thread_da_rotina` procura no canal a mensagem do dia com o mesmo título (sem contar pessoas
marcadas e negrito) e só publica o título se não achar. Se o texto falhar depois, a tentativa seguinte entra na mesma
thread. Agendar pede que a thread já exista.

## 3i. Listas no chat (22/12/2026)

Lista de verdade no Slack só existe em `blocks`. A caixa usa os mesmos marcadores do texto do Slack ("• ", "    ◦ ",
"        ▪︎ ", "1. ", quatro espaços por nível) e o `agent.js` (`comListas`) monta o `rich_text` ao enviar, agendar, editar ou mandar
com arquivo. Sem lista, a mensagem vai só com `text`, como antes; se o Slack recusar os blocos, ela vai só com o texto.

## 4. Extras (sem Claude)

- **Buscar no Slack**: `{action:'buscar', q, pagina}` → `window.__busca({q, pagina, ok,
  itens:[{ts,user,userName,avatar,text,channel,label,tipo,thread_ts,permalink}], total, paginas, error})`.
- **Enviar mais tarde** (o "Agendar mensagem" do Slack; só texto, sem anexos):
  `{action:'agendar', channel, thread_ts, texto, quando (epoch), pedido}` → `__resultado({acao:'agendar', pedido, ok, id, post_at, error})`.
  `{action:'agendadas'}` atualiza `D.agendadas = {itens:[{id, channel, post_at, text, thread_ts}], t}`;
  `{action:'desagendar', channel, id}` → `__resultado({acao:'desagendar', id, channel, ok, error})`.
- **Respostas prontas**: `D.prontas = [{id, titulo, texto}]`; `{action:'pronta_salvar', titulo, texto, id?}`,
  `{action:'pronta_apagar', id}`.
- **Lembrar se ninguém responder**: `{action:'cobrar', channel, ts, thread_ts, ate (epoch), texto, onde}`;
  `D.cobrar = {"<canal>:<ts>": {channel, ts, thread_ts, ate, texto, onde, criado, avisado?}}`;
  `{action:'descobrar', key}`. Na hora, se ninguém (além de você) respondeu na thread da mensagem
  (ou na DM/grupo), o Fio avisa (tipo `cobrar`, desligável em Ajustes: `avisar_cobrar`); se responderam, some.

## 5. Limite do plano

Se o Claude recusar por limite do plano, `D.claude_pausa = {ate, t}`: a leitura automática para
até `ate` (o ritmo das conversas fica `{motivo:'limite', ate}`); "Ler agora" ainda tenta. Volta sozinho.

Sem login no Claude (`/login`, chave inválida, token vencido) ou sem o Claude Code instalado:
`D.claude_pausa = {ate, t, conta:true, instalar}`, com `ate` 10 min à frente. A barra mostra "Entre na
sua conta do Claude" com "Entrar no Claude"; sem o Claude Code (`instalar:true`), "Instale o Claude Code"
com o link para Ajustes. O painel diz o mesmo. Nenhuma conversa soma falha nem marca `falhou_em`. Passados os
10 min, uma leitura tenta de novo; Conexões vendo o login (`claude auth status`) ou um "Ler agora"
que dá certo tira a pausa na hora.

## 6. Abrir a DM com alguém

`{action:'abrir_dm', id:uid}` → `__resultado({acao:'abrir_dm', uid, ok, channel, error})`
(conversations.open: pega o id da DM, não escreve nada). Com `ok`, a tela abre a conversa no Fio.
