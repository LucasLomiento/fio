# Fio

Um assistente pessoal, só seu, que acompanha o **Slack** com o **Claude**: você
escolhe uma conversa, e o Claude te mostra num painel bonito e minimalista o que
é tarefa sua, o que está pendente de resposta, quem te marcou, os prazos e as
reuniões de hoje. E, sem gastar Claude nenhum, o Fio descobre sozinho quem está
esperando resposta sua, o que você prometeu e o que você está esperando dos outros.

Nada é instalado no Slack e nada é pedido ao admin do workspace. O Fio lê pela
**mesma sessão que você já usa** no app do Slack, na sua máquina.

![painel do Fio](teste/ultimo-print.png)

## A janela

Feita para quem abre pela primeira vez: tudo tem botão com nome, e passar o
mouse explica o que cada coisa faz. Não precisa decorar atalho.

- **Boas-vindas (primeira vez):** o que o Fio faz → **Conectar** (confere o
  Slack, o Claude e a agenda a cada 3 s, com botões *Abrir o Slack pelo Fio*,
  *Fechar e abrir pelo Fio* e *Entrar no Claude*) → aprender o seu jeito de
  escrever (opcional) → escolher as conversas que o Claude acompanha (opcional)
  → um mapa da tela. Dá para rever em *Ajustes*.
- **Lateral:** Início, *Precisa de você*, *Você prometeu*, *Esperando dos outros*,
  *Tarefas*, *Adiados*; depois **Favoritos**, **Claude acompanha** e **as mesmas
  seções do seu Slack, na mesma ordem** (com o emoji delas), *Canais* e
  *Mensagens diretas*. Não lidas em negrito, menções em vermelho, ✦ = o Claude
  acompanha, ● = alguém espera você ali. Seções recolhem; listas longas têm
  *Mostrar todas*.
- **Chat (qualquer conversa, ao vivo, sem gastar Claude):** mensagens com
  formatação, menções, emojis (inclusive os do seu espaço), imagens (clique
  amplia), arquivos com *Baixar* (vai para Downloads, com *Abrir* / *Mostrar na
  pasta*), reações (clique para reagir junto), apps, "(editada)", separador de
  *Novas mensagens*, rolar para cima carrega as anteriores e marca como lida.
  Passando o mouse numa mensagem: **reagir, responder na thread, copiar** e
  **⋯** (abrir no Slack, acompanhar a thread com o Claude, **editar** e
  **apagar** as suas).
- **Caixa de escrever:** **arraste arquivos** (ou cole uma imagem, ou 📎), até
  10 por mensagem e 50 MB cada; emojis; **@** sugere pessoas do espaço;
  negrito, itálico, riscado, código, lista e citação. Enter envia,
  Shift+Enter quebra a linha. **✦ Escrever pra mim** (o Claude escreve a
  resposta no seu jeito) e **✦ Ajustar** (outra versão, mais curta, mais
  formal, mais simpática, corrigir o português, em inglês). Texto escrito pelo
  Claude pede um segundo clique (**Revisei, enviar**). O rascunho fica guardado
  por conversa, com os anexos.
- **Aviso no topo do chat:** quando alguém espera você naquela conversa, com
  *Escrever pra mim*, *Já resolvi* e *Adiar*.
- **Painel da direita:** **Thread** (com a própria caixa de escrever e arrastar
  arquivos), **Claude** (resumo, o que esperam de você, suas tarefas, perguntar
  ao Claude; numa conversa não acompanhada: *Acompanhar* ou *Resumir agora*,
  uma vez só), **Detalhes** (tema, pessoas, arquivos recentes) e **Hoje**
  (reuniões e tarefas por prazo). Esconde pelo botão do canto.
- **Início:** a *linha do dia* (reuniões, prazos, agora e janelas livres no seu
  expediente), quatro cartões que abrem a lista inteira, *Primeiros passos*
  (some quando você termina) e as listas com botões sempre à vista:
  **Responder**, **Já resolvi** (com *Desfazer*) e **Adiar**.
  - **Precisa de você:** DMs, grupos e menções em que outra pessoa falou por
    último e você não respondeu nem reagiu (até 7 dias), com *há quanto tempo*
    e *cobrou 2×*. Um "valeu!" / "ok 👍" no fim não conta.
  - **Você prometeu:** frases suas com compromisso e prazo, com contagem; aviso
    30 min antes.
  - **Esperando dos outros:** perguntas suas sem resposta há mais de 1 h.
- **Fechar o dia:** o que você respondeu e resolveu, o que fica para amanhã
  (*Adiar tudo para amanhã às 9:00*) e o que ainda espera dos outros.
- **Avisos na área de trabalho:** só de **tarefas**, com o ícone do Fio: tarefa
  nova que alguém te passou numa conversa acompanhada, prazo chegando (30 min
  antes) e item adiado de volta. Mensagens e menções quem avisa é o Slack.
- **Ajustes:** conexões (com o que fazer quando algo falta), o Claude ler
  sozinho ou só quando você pede, cada tipo de aviso, texto maior, expediente.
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

Para quem lidera uma equipe (ligue em *Ajustes*). A lateral ganha **Minha
equipe**: arraste uma pessoa para lá (do nome numa mensagem ou da lista de
mensagens diretas) ou use o **+**. Para cada pessoa, sem gastar Claude:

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

- **Buscar em todas as mensagens** do Slack sem sair do Fio.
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
teste/rodar.sh --offscreen  # roda escondido e salva teste/ultimo-print.png
FOTOS=/tmp/f teste/fotos.sh preparar                  # para tirar prints de telas específicas
FOTOS=/tmp/f teste/fotos.sh foto chat "abrirChat('C0AURO1')"
FOTOS=/tmp/f teste/fotos.sh parar
```

No Windows (o mesmo Slack e Claude de mentira, com o Edge no lugar do Chromium; a janela WebView2 abre com a
porta do DevTools, por onde o teste confere a página). Com o Python do build, que tem o pywebview:

```powershell
build\windows\venv\Scripts\python.exe teste\rodar_windows.py            # abre o Fio contra o Slack de mentira
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print    # confere e salva teste\ultimo-print-windows.png
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print --exe build\windows\dist\Fio\Fio.exe  # o Fio.exe montado
```

Testes automáticos (sem a conta real, sem gastar o Claude):

```bash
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
| `fio/tema.py` | cores e fontes lidas do Zed (a cara do Crew) |
| `fio/chat.py` | o chat: ler ao vivo, imagens, enviar com arquivos, reagir, editar, apagar, baixar |
| `fio/app.py` | a janela (GTK4 + WebKit) e as ações da página |
| `ui/index.html`, `ui/fio.css` | a página e o visual |
| `ui/js/base.js` | estado, ícones, emojis, texto do Slack → HTML, pendências |
| `ui/js/lateral.js` | barra de cima, lateral (seções do Slack) e barra de baixo |
| `ui/js/chat.js` | mensagens, caixa de escrever, anexos, @menção, emojis, menus |
| `ui/js/telas.js` | início, listas, fechar o dia, seu jeito, ajustes, boas-vindas |
| `ui/js/painel.js` | painel da direita (thread, Claude, detalhes, hoje) e a paleta |
| `ui/js/equipe.js` | modo líder: "Minha equipe" na lateral, página da pessoa, arrastar pessoas |
| `ui/js/extras.js` | busca nas mensagens, enviar mais tarde, respostas prontas, "me lembre se ninguém responder" |
| `ui/js/eventos.js` | cliques, digitação, arrastar e soltar, respostas do app |
| `slack/manifest.json.ref` | o caminho "app no workspace" — **não usado** (pedia aprovação do admin) |
