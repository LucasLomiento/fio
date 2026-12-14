# Fio

O Fio reúne suas tarefas, mensagens do **Slack**, compromissos e prazos.
Dá para organizar o dia mesmo sem conexão. Com o Slack aberto, o Fio identifica
pedidos de resposta, promessas e o que você espera dos outros. Você escolhe
quais conversas o **Claude** pode acompanhar para resumir e identificar tarefas.

Nada é instalado no Slack e nada é pedido ao admin do workspace. O Fio lê pela
**mesma sessão que você já usa** no app do Slack, na sua máquina.

![painel do Fio](teste/ultimo-print.png)

## A janela

Use os botões da janela. Passe o mouse sobre os ícones para ver o que fazem.

- **Boas-vindas (primeira vez):** o que o Fio faz → **Conectar** (confere o
  Slack, o Claude e a agenda a cada 3 s, com botões *Abrir o Slack pelo Fio*,
  *Fechar e abrir pelo Fio* e *Entrar no Claude*) → aprender o seu jeito de
  escrever (opcional) → escolher as conversas que o Claude acompanha (opcional)
  → um mapa da tela. Dá para rever em *Ajustes*.
- **Início** mostra os compromissos, prazos e intervalos livres na linha do dia.
  Durante uma reunião, você vê quando ela termina. Nos intervalos, o Fio sugere
  uma pendência e um tempo para começar, usando a agenda e os prazos já salvos.
  A sugestão reserva até 5 minutos para responder ou até 25 para começar uma
  tarefa. O Fio não cria eventos nem chama o Claude para fazer essa conta.
  O botão *Lista* coloca reuniões e prazos em ordem de horário e sinaliza
  reuniões simultâneas e prazos que vencem durante um compromisso. Uma falha
  de leitura mantém a última agenda disponível com um aviso. O Fio só indica
  tempo livre com uma leitura recente do calendário.
- **Meu dia** vai da meia-noite local até a próxima meia-noite, inclusive nos
  dias de mudança de horário de verão. Em *Ajustes → Horários*, você pode
  escolher um intervalo para sugestões, inclusive um turno que atravesse a
  meia-noite. A linha do dia recolhe apenas as primeiras horas vazias que já
  passaram. Use *Mostrar desde 00:00* para ver o dia inteiro. Em *Segundo fuso*, escolha
  outra cidade para comparar horários na agenda, nos prazos pessoais e ao agendar
  uma mensagem. Na régua, +1 significa amanhã e −1 significa ontem na outra cidade.
  Os prazos pessoais seguem o relógio do computador.
- **Nova tarefa** fica no Início e em Agora. Você também pode usar *Criar tarefa*
  na mensagem ou em *Responder*. O Fio guarda o trecho de origem para voltar
  à mensagem exata. Repetir o clique abre a tarefa existente. O próximo passo,
  a data e a hora são opcionais. Sem hora, o prazo vale até o fim do dia.
  As anotações ficam neste computador. Criar a tarefa não envia a resposta,
  não marca o pedido como resolvido e não aciona o Claude.
- **Foco de hoje** destaca tarefas, promessas e pedidos no topo da fila e no
  Início. À meia-noite o destaque sai. A pendência continua com o prazo original.
- **Agora** reúne pedidos de resposta, tarefas, promessas e o que você espera
  dos outros. O número na lateral conta só o que depende de você. Filtre pelo
  tipo ou busque palavras da mensagem, da pessoa e da conversa, mesmo sem acentos.
  Selecione uma linha para ver a origem, o resumo disponível e as próximas ações.
  Em *Responder*, uma mensagem encontrada no grupo e na busca de menções aparece
  uma vez. Marcações na mesma thread ficam juntas, com a mais recente primeiro.
  A fila separa as respostas que já estavam pendentes ontem das pedidas hoje.
  Clique em uma delas para ir até a mensagem ou em *Responder na thread* para
  abrir a conversa. Perguntas de outras threads continuam separadas.
  Em *Tarefas*, clique no título para abrir os detalhes ali mesmo ou no círculo
  para concluir. Use *Concluídas* para buscar e reabrir uma tarefa ou *Adiados*
  para mudar o horário de retorno ou trazer uma pendência de volta antes da hora.
- **Adiar** permite escolher uma data e uma hora, conferir o segundo fuso e
  ver um aviso se o retorno for depois do prazo. Uma nova cobrança na mesma
  conversa antecipa a volta do pedido. Em *Fechar o dia*, dá para desfazer
  em um só clique o adiamento em lote.
- **Esperando** permite criar, mudar ou cancelar o lembrete de uma pergunta.
  O Fio reúne a pergunta e o lembrete da mesma mensagem em uma linha.
  *Hora de conferir* mostra os retornos no Início. Se o Fio não conseguir
  verificar as respostas, pede que você confira a conversa.
- **Pessoas** mostra os contatos e o que está pendente de cada lado. Clique num
  nome para ver as entregas, ir à conversa ou abrir uma mensagem direta.
- **Conversas que o Claude lê** mostra o estado de cada conversa acompanhada.
  Abaixo, abra *Favoritas*, *Diretas* ou *Canais e projetos* para ver o Slack.
  Uma mensagem nova destaca a conversa uma vez.
- **Chat (qualquer conversa, ao vivo, sem gastar Claude):** mensagens com
  formatação, menções, emojis (inclusive os do seu espaço), imagens (clique
  amplia), arquivos com *Baixar* (vai para Downloads, com *Abrir* / *Mostrar na
  pasta*), reações (clique para reagir junto), apps, "(editada)", separador de
  *Novas mensagens*. Ao abrir, você vai para a primeira não lida carregada
  e pode clicar em *Ir ao fim*. Role para cima para carregar o histórico sem perder
  a posição. Quando chegam mensagens abaixo da leitura, clique no aviso
  para ir até a primeira nova. O Fio só marca a conversa como lida após
  1,5 segundo no fim da conversa com a janela em primeiro plano.
  Passando o mouse numa mensagem: **reagir, responder na thread, copiar** e
  **⋯** (abrir no Slack, acompanhar a thread com o Claude, **editar** e
  **apagar** as suas). Quando a mensagem deu origem a uma tarefa, promessa ou
  pedido seu, um link abaixo dela abre o item em *Agora*.
- **Caixa de escrever:** **arraste arquivos** (ou cole uma imagem, ou 📎), até
  10 por mensagem e 50 MB cada; emojis; **@** sugere pessoas do espaço;
  negrito, itálico, riscado, código, lista e citação. Enter quebra a linha.
  Clique em **Enviar** para mandar a mensagem. **✦ Escrever pra mim** (o Claude escreve a
  resposta no seu jeito) e **✦ Ajustar** (outra versão, mais curta, mais
  formal, mais simpática, corrigir o português, em inglês). Texto escrito pelo
  Claude pede um segundo clique (**Revisei, enviar**).
- **Rascunhos e agendadas** aparece na lateral quando há textos por enviar.
  Cada conversa e cada thread guarda o próprio rascunho neste computador.
  Os anexos ficam disponíveis só enquanto a janela estiver aberta. Clique
  no texto para continuar ou descarte com confirmação. Ao cancelar um envio
  agendado, você pode recuperar o texto na conversa de origem.
- **Aviso no topo do chat:** quando alguém espera você naquela conversa, com
  *Escrever pra mim*, *Já resolvi* e *Adiar*.
- **Painel da direita** acompanha o que você abriu. No Início, alterne entre
  a sugestão e a agenda. Em Agora, veja o item selecionado. Em Pessoas, veja o
  que cada um espera do outro. No chat, veja o resumo, tarefas e detalhes da
  conversa. As pendências locais que vieram dela ficam no painel mesmo sem
  acompanhamento. Uma thread aberta tem sua própria caixa de resposta. Use o botão
  do canto para mostrar ou esconder o painel. Em janelas estreitas, os detalhes
  da fila aparecem no próprio item e a thread ocupa o espaço da conversa.
- **Fechar o dia** reúne o que você respondeu, resolveu, deixou pendente e ainda
  espera dos outros. Para retomar amanhã, o Fio sugere 9h locais ou o início do
  intervalo escolhido. Adiar mantém o vencimento original.
- **Avisos na área de trabalho** incluem tarefas novas em conversas acompanhadas,
  prazos com hora marcada nos próximos 30 minutos e itens adiados de volta.
  Com o Fio aberto, as tarefas pessoais também geram avisos sem o Slack conectado.
- **Ajustes → Aparência** permite trocar o tema *Claro*, que vem por padrão,
  por *Grafite* ou pelas cores do *Zed*, e aumentar o texto. Nos demais ajustes
  você controla as conexões, a leitura das conversas e os avisos.
- **Sem o Slack conectado:** um aviso com *Abrir o Slack pelo Fio* aparece no
  início e no chat; nada se perde, o envio só volta quando reconectar.

## Quando o Claude lê (e quanto gasta)

O Claude Haiku (o modelo mais leve) lê as conversas **acompanhadas**; perguntas,
respostas, reescritas e resumos de pessoa usam o Sonnet, e só quando você clica
(`FIO_MODELO`, `FIO_MODELO_CHAT`).

- **Ritmo:** o Fio olha o Slack a cada ~20 s com uma consulta só e traz as
  mensagens novas sem gastar Claude. O Claude só lê uma conversa quando ela
  **acalma** (3 min sem mensagem e já passaram 10 min desde a última leitura);
  numa DM ou quando te marcam, basta 1 min de calma; se a conversa não acalma,
  ele lê assim mesmo depois de 20 min. Só mensagens suas não disparam leitura.
  O painel do Claude mostra quantas mensagens estão esperando e até quando.
- **Caderno da conversa:** em vez de reler tudo, o Claude recebe o caderno (do
  que se trata, decisões e tarefas numeradas, com quem faz, prazo e a mensagem
  de onde saiu), umas 8 mensagens já lidas e as novas, e devolve só o que
  mudou. O tamanho de cada leitura não cresce com a idade da conversa. Uma
  tarefa só sai da lista quando você marca ou quando o Claude aponta a
  mensagem que mostra que foi feita (*Concluídas pelo Claude*, com *Desfazer*).
  *Reler do zero* refaz o resumo e as decisões quando algo parecer errado.
- *Precisa de você*, *Você prometeu*, *Esperando dos outros* e o modo líder não
  usam o Claude: saem da busca do Slack e de leituras curtas das conversas.
- Em *Ajustes* dá para o Claude só ler quando você clicar em *Ler agora*.

## Modo líder

Ative o modo líder em *Ajustes*. Arraste um nome de uma mensagem ou da lista
de conversas diretas até **Pessoas** na lateral, ou clique em **Minha equipe**
na página Pessoas. O Fio mostra as seguintes informações de cada integrante.

- o status do Slack agora (em reunião, almoço) e se está online;
- as **entregas** dela: tarefas que o Claude registrou nas conversas
  acompanhadas, por prazo (atrasadas, hoje, amanhã, semana);
- o que ela **prometeu** com prazo, o que **pedem a ela** sem resposta e o que
  **ela espera** de alguém (onde está travada);
- a agenda de hoje, se a agenda dela estiver no seu Thunderbird (o Fio liga o
  calendário à pessoa pelo e-mail ou pelo nome); no painel *Hoje*, filtros
  *Eu · Equipe · pessoa*;
- **Resumo da semana** (Claude, só por clique).

O Fio só vê o que você vê no Slack: os canais em que você está, nunca as
mensagens diretas dela com outras pessoas.

## Extras

- **Buscar no Fio e no Slack** filtra as conversas e, a partir de duas letras,
  mostra também pendências, tarefas concluídas, adiados, rascunhos e envios
  agendados. A busca local funciona sem conexão e aceita palavras sem acento.
  Só o clique em *Buscar no Slack* consulta o histórico de mensagens.
- **Agendar envio** (o mesmo "agendar mensagem" do Slack; só texto).
- **Respostas prontas**: guarde um texto e use com um clique.
- **Me lembre se ninguém responder**: numa mensagem sua, escolha quando; se
  ninguém tiver respondido até lá, o Fio avisa.

## Como funciona

O Slack é um app Electron. O lançador do Fio o abre com a porta de depuração
local do Chromium (`--remote-debugging-port`, só em `127.0.0.1`) — uma opção do
próprio Slack, **sem tocar em nenhum arquivo dele** (diferente de um patch no
`app.asar`, que quebra a cada atualização).

Desde o Slack 4.53 o Chromium só aceita essa porta **fora do perfil padrão**
(sem isso o Slack nem abre: *"Refusing to launch: --remote-debugging-port
requires --user-data-dir pointing outside the default profile"*). Por isso o
Slack aberto pelo atalho usa um perfil próprio, `~/.config/Slack-fio`, copiado
uma vez do seu (sem caches, ~20 MB) para você continuar logado. O perfil
original `~/.config/Slack` fica intacto. Se o Slack recusar a porta por qualquer
outro motivo, o lançador abre o Slack normal — você nunca fica sem Slack.

Por essa porta o Fio:

1. põe um **✦** ao passar o mouse numa mensagem — clicou, o Claude passa a
   acompanhar aquela conversa (e tenta entrar também no menu de botão direito).
   Se a mensagem é de uma **thread** (ou tem respostas), acompanha a thread; se
   é solta, o canal ou a DM inteira — e aí também as respostas novas nas
   threads dele, porque no Slack quase tudo acontece em thread;
2. aceita o **link** de uma mensagem (⋯ → Copiar link) colado na busca de
   *Acompanhar*;
3. a cada ~20 s, olha as novidades das conversas acompanhadas **pela sua própria
   sessão autenticada** e, no ritmo descrito acima, manda o texto para o Claude.

O **token do Slack nunca sai da página** — o Fio recebe só o texto das
mensagens, que é o que o Claude precisa ler. As reuniões vêm do mesmo lugar que
a barra do Omarchy já usa (cache do Thunderbird, com o Google Calendar do
trabalho). Tudo roda na sua máquina; o único serviço externo é o Claude da sua
conta Empresa, como quando você cola uma conversa no chat.

## Instalar

**Windows** (10 ou 11): baixe o `Fio-<versão>-setup.exe` na página de versões do GitHub e abra. Instala só
para o seu usuário, sem pedir administrador, e põe o Fio no menu Iniciar. Serve o Slack do site e o da
Microsoft Store (o da Store 4.53 aceita a porta e o perfil próprio, conferido num Windows 11). Os dados ficam
em `%LOCALAPPDATA%\Fio`; o Slack aberto pelo Fio usa o perfil `%APPDATA%\Slack-fio`.

**Linux**: do pacote (`fio-<versão>-linux.tar.gz`, na página de versões do GitHub):

```bash
tar -xzf fio-0.2.0-linux.tar.gz
cd fio-0.2.0-linux
./instalar.sh
```

Sem sudo: copia o Fio para `~/.local/lib/fio`, põe o **Fio** no menu, faz o atalho
do **Slack** abrir com a porta do Fio e cria os comandos `fio` e `fio-slack`. De um
clone do git, o mesmo `./instalar.sh` usa a própria pasta (mudou o código, é só
reabrir o Fio). Depois, uma vez:

1. feche o Slack **por completo** (bandeja → Sair; fechar a janela não basta);
2. abra o **Fio**: ele confere o Slack e o Claude e tem o botão *Abrir o Slack pelo Fio*.

Em monitores acima de 60 Hz, o Fio tenta usar o Electron do sistema se ele estiver
instalado em `/usr/bin`. Nos demais casos ou se a janela falhar, usa o WebKit.
Para escolher o motor ao abrir, feche a janela e use `FIO_JANELA=webkit fio` ou
`FIO_JANELA=electron fio`. Os dois usam os mesmos dados do Fio. Cada motor lembra
separadamente a tela inicial, a visibilidade do painel e as seções recolhidas.

Para desfazer: `~/.local/lib/fio/instalar.sh --remover` (os dados em `~/.local/share/fio` ficam).

Para montar o pacote: `pacote/montar.sh` (sai em `dist/`, só com o que está salvo no git). O instalador do
Windows se monta no Windows, com o Python 3.12 (o `py` do python.org, o do `uv`, ou outro em
`$env:FIO_PYTHON`) e o Inno Setup 6:

```powershell
powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1                     # sai em dist\
powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1 -SubirVersao patch  # sobe a versão antes (ou minor, major)
```

Fica só o instalador mais novo em `dist\` (com o `.sha256`).

**Atualizar a partir de uma pasta (Windows).** O Fio instalado não procura versões na internet: ele olha uma
pasta, ao abrir e a cada 30 minutos (ou em *Procurar agora*, em Ajustes > Atualizações), e oferece o
`Fio-<versão>-setup.exe` mais novo que a versão dele, só se ele conferir com o `.sha256` ao lado. A pasta,
de saída, é o `dist\` do clone que montou o instalador (o `montar.ps1` grava o caminho no `atualizacoes.txt`,
ao lado do `Fio.exe`); em Ajustes dá para escolher outra. O ciclo:

1. mude o código e rode `montar.ps1 -SubirVersao patch` (sem subir a versão, o Fio instalado não vê o
   instalador novo como atualização);
2. o Fio avisa na barra de baixo: "Versão X disponível", com **Instalar** e **Depois** (Depois: não avisa de
   novo dessa versão até o Fio fechar);
3. Instalar: o Fio fecha e, assim que ele fecha, o instalador roda calado (`/VERYSILENT /SUPPRESSMSGBOXES
   /CURRENTUSER /NORESTART /REABRIR=1`; ele desiste se o Fio estiver aberto, pelo `AppMutex`); no fim abre o
   Fio de novo, já na versão nova (uns 5 segundos).

## Experimentar sem a conta real

```bash
teste/rodar.sh              # abre o Fio contra um "Slack de mentira"
teste/rodar.sh --previa     # janela Linux com recarga automática do HTML, CSS e JavaScript
teste/rodar.sh --offscreen  # roda escondido e salva teste/ultimo-print.png
FOTOS=/tmp/f teste/fotos.sh preparar                  # para tirar prints de telas específicas
FOTOS=/tmp/f teste/fotos.sh foto chat "abrirChat('C0AURO1')"
FOTOS=/tmp/f teste/fotos.sh parar
```

A prévia usa dados temporários e versões simuladas do Slack, da agenda e do
Claude. Ao mudar o CSS, a janela troca os estilos no lugar. Alterações no HTML
e no JavaScript recarregam a página. Mudanças no Python exigem reabrir a prévia.
Em *Agora → Responder*, abra *Integração do portal* para testar duas marcações
na mesma thread e a rolagem de uma conversa longa.
Feche a janela para encerrar o ambiente de teste.

No Windows (o mesmo Slack e Claude de mentira, com o Edge no lugar do Chromium; a janela WebView2 abre com a
porta do DevTools, por onde o teste confere a página). Com o Python do build, que tem o pywebview:

```powershell
build\windows\venv\Scripts\python.exe teste\rodar_windows.py            # abre o Fio contra o Slack de mentira
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print    # confere e salva teste\ultimo-print-windows.png
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print --exe build\windows\dist\Fio\Fio.exe  # o Fio.exe montado
```

Testes automáticos (sem a conta real, sem gastar o Claude):

```bash
GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=webkit xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=electron xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
TZ=America/New_York GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=electron xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
TZ=Europe/Lisbon GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=webkit xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
python3 teste/interface.py --fluidez  # rolagem simulada no monitor com 50 e 200 mensagens
python3 teste/unidade.py   # o caderno: numerar, aplicar o que o Claude devolve, migrar o estado antigo
python3 teste/ponta.py     # ponta a ponta (~4 min): ritmo, caderno, limite do plano, modo líder, busca, agendar, lembrete
```

O `ponta.py` roda a ponte de verdade com os tempos do ritmo encurtados
(`FIO_RITMO_ESCALA`) e conta as chamadas ao Claude falso (`FAKE_CLAUDE_LOG`): por
exemplo, uma rajada de 8 mensagens tem que dar **uma** leitura só.
`/_injetar` no Slack falso põe uma mensagem de outra pessoa "agora".

O Slack de mentira tem seções, arquivos (imagem, PDF, planilha), reações, app,
mensagem editada e aceita enviar arquivos, reagir, editar, apagar e marcar como
lida (`/_enviadas` mostra o que o Fio mandou). Os testes usam um **Claude de
mentira** (`teste/claude-falso/claude`, respostas de roteiro) para não gastar o
limite do plano; `CLAUDE_REAL=1 teste/rodar.sh` usa o de verdade.

## Precisa de

- **Linux** com o GTK 4 e o WebKitGTK 6.0 para o Python (o instalador mostra o
  comando da sua distro): Arch, Fedora 39+, Ubuntu 24.04+, Debian 13+. Wayland
  ou X11.
- **O app do Slack**: pacote da distro (deb, rpm, AUR), snap ou flatpak.
- **O Claude Code** (`claude`), com a sua conta.
- Opcional: `notify-send` (avisos de tarefas); para as reuniões, o Thunderbird
  com a agenda em modo offline e `python-dateutil` (o Fio lê o cache do
  Thunderbird com a cópia que vem nele, `fio/agenda_thunderbird.py`, ou com o
  plugin do relógio do Omarchy, se existir).

No **Windows** a janela é o WebView2 (o motor do Edge, que já vem no Windows 10 e 11) e o resto do Fio é o
mesmo; o `claude` vem do instalador oficial (`irm https://claude.ai/install.ps1 | iex` no PowerShell) ou do
npm. O do npm é um `claude.cmd`, que passaria o texto das conversas pelo `cmd.exe`: o Fio roda direto o
programa que ele chama (o `claude.exe` do pacote, ou o `cli.js` com o node nos pacotes antigos).
Ainda não roda no **macOS**.

## Conferido no Slack de verdade (09/12/2026, Slack 4.53)

- cada mensagem é um `[data-qa=message_container]` com `data-msg-ts` e
  `data-msg-channel-id`; nas listas (DMs, atividade) o item tem `data-item-key`
  com o id da conversa — todos os pontos com ✦ identificam a conversa;
- a API responde em `app.slack.com/api/…` (o domínio do time recusa por CORS);
- menções (`search.messages`), threads (`conversations.replies`), histórico e
  nomes de DM/grupo funcionando; links montados no domínio do time;
- `conversations.history` com `oldest` de **mais de 6 casas decimais** devolve
  vazio, sem erro (o agente normaliza; o Slack falso imita).

O teste de ponta a ponta (`teste/rodar.sh`) usa um Slack de mentira que imita
essa estrutura. Se o Slack mudar o DOM, `fio/pagejs/agent.js` é onde ficam os
seletores (`window.__FIO._alvo(el)` mostra o que ele entende de um elemento).

## Mapa

| arquivo | o que é |
|---|---|
| `fio/cdp.py` | cliente do DevTools (websocket), só biblioteca padrão |
| `fio/pagejs/agent.js` | roda dentro do Slack: botão, menu, leitura pela sessão |
| `fio/bridge.py` | a ponte: lê o Slack, chama o Claude, guarda e avisa |
| `fio/pendencias.py` | quem espera você, promessas e prazos no texto, esperando dos outros (sem Claude) |
| `fio/claude.py` | `claude -p` com JSON Schema (caderno, resposta, resumos) |
| `fio/caderno.py` | o caderno de cada conversa: aplica o que o Claude devolve, tarefas com número |
| `fio/extras.py` | busca, agendar envio, respostas prontas, "me lembre se ninguém responder" |
| `docs/caderno-ritmo-lider.md` | o contrato entre a ponte e a janela (ritmo, caderno, modo líder, extras) |
| `fio/calendario.py` | reuniões de hoje (cache do Thunderbird; marca as da equipe no modo líder) |
| `fio/agenda_thunderbird.py` | leitor do cache de agenda do Thunderbird (cópia do plugin do relógio) |
| `fio/store.py` | estado em `~/.local/share/fio/state.json` |
| `fio/tema.py` | temas Claro e Grafite e integração com o Zed |
| `fio/pessoais.py` | validação de tarefas locais e da mensagem de origem |
| `fio/chat.py` | o chat: ler ao vivo, imagens, enviar com arquivos, reagir, editar, apagar, baixar |
| `fio/app.py` | instância única no Linux, seleção da janela e WebKit |
| `fio/janela_electron.py`, `fio/janela.cjs`, `fio/preload.cjs` | janela opcional para monitores de alta frequência, ligada ao Python por pipes |
| `ui/index.html`, `ui/fio.css` | a página e o visual |
| `ui/js/base.js` | estado, ícones, emojis, texto do Slack → HTML, pendências |
| `ui/js/lateral.js` | barra de cima, lateral (seções do Slack) e barra de baixo |
| `ui/js/chat.js` | mensagens, caixa de escrever, anexos, @menção, emojis, menus |
| `ui/js/rascunhos.js` | gravação por conversa e por thread, revisão de rascunhos e agendadas |
| `ui/js/inicio.js` | linha do dia, lista, conflitos de horário, tempo livre e sugestão local |
| `ui/js/horarios.js` | limites do dia, segundo fuso e preferências de exibição |
| `ui/js/pessoais.js` | editor, foco diário e vínculo com a mensagem |
| `ui/js/agora.js` | fila unificada, filtros, detalhes, conclusão e histórico |
| `ui/js/adiados.js` | escolha de data, retorno, avisos de prazo e adiamento em lote |
| `ui/js/telas.js` | navegação, fechar o dia, seu jeito, ajustes, boas-vindas |
| `ui/js/painel.js` | painel da direita (thread, Claude, detalhes, hoje) e a paleta |
| `ui/js/equipe.js` | Pessoas, pendências por contato e modo líder |
| `ui/js/extras.js` | busca nas mensagens, enviar mais tarde, respostas prontas, "me lembre se ninguém responder" |
| `ui/js/eventos.js` | cliques, digitação, arrastar e soltar, respostas do app |
| `slack/manifest.json.ref` | o caminho "app no workspace" — **não usado** (pedia aprovação do admin) |
