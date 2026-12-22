# Ritmo, caderno e modo líder (dez/2026)

Pedido do Lucas (dono do Fio) em 10/12/2026: o Claude não pode ler a cada mensagem
(gasta o limite do plano), o resumo tem que se manter bom sem reler a conversa toda,
e líderes querem acompanhar as entregas da equipe. Este arquivo é o contrato entre
a ponte (Python) e a janela (ui/js).

## 1. Ritmo: quando o Claude lê

- O Fio olha o Slack a cada ~20 s com UMA consulta (`window.__FIO.ultimas()`, a mesma
  que a lateral do Slack usa) e só relê as conversas acompanhadas que mudaram (ou a cada
  2 min, para pegar respostas em threads; 1 min para thread acompanhada). Sem Claude.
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
- No máximo 2 leituras por ciclo, menções/DM primeiro.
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
           prova:{ts,de,texto,permalink,thread_ts}|null,   # a mensagem que mostrou que foi feita (prova.ts = quando foi entregue)
           nao_por:[ts]}]}                                    # "desfazer": essa mensagem não conta
```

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
- Agenda: `D.reunioes[i].pessoa` = uid quando o evento é da agenda de alguém da equipe
  (calendário do Thunderbird com o e-mail ou o nome da pessoa), `null` = sua. `agenda` = nome
  do calendário.
- Ações: `{action:'equipe_add', id, nome, avatar}`, `{action:'equipe_remover', id}`,
  `{action:'resumo_pessoa', id}` (Claude por clique; enquanto isso `D.ocupado['p:'+uid]='resumindo'`).
- O Fio só vê o que você vê no Slack: canais em que você está; não as DMs dela com outras pessoas.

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

## 3c. Perguntar ao Claude (22/12/2026)

`{action:'consultar', id, q, historico:[{q, r}]}` → `window.__consulta({id, fase:'pensando'|'buscando'|'lendo'|'escrevendo',
q?, onde?})` a cada passo e, no fim, `({id, ok:true, texto, fontes:[{n, channel, thread_ts, ts, label, userName, texto}],
buscas})` ou `({id, ok:false, error})`. `{action:'consulta_parar', id}` encerra. São no máximo três chamadas (Sonnet, sem
ferramentas): o Claude devolve `buscas` e `abrir`, e quem procura e lê é o Fio. As mensagens entram numeradas e como
material de consulta, nunca como instrução. Nada é gravado em disco.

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
