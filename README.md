# Fio

O Fio reúne suas tarefas, mensagens do **Slack**, compromissos e prazos.
Dá para organizar o dia mesmo sem conexão. Com o Slack aberto, o Fio identifica
pedidos de resposta, promessas e o que você espera dos outros. Você escolhe
quais conversas acompanhar e qual agente vai resumir as mensagens e identificar
tarefas. Os exemplos usam **Claude**, a opção inicial. Você também pode usar
**Codex**, **Gemini** ou uma **API** compatível.

Nada é instalado no Slack e nada é pedido ao admin do workspace. O Fio lê pela
**mesma sessão que você já usa** no app do Slack, na sua máquina.

![Pendências no tema Grafite. A linha selecionada mostra o pedido, a origem e o prazo.](teste/ultimo-print.png)

[Meu dia no tema Claro](teste/meu-dia.png) · [Pessoas](teste/pessoas.png) · [Conversa](teste/conversa.png)

[Agenda de 7 dias](teste/agenda-semana.png) · [Entregas da equipe](teste/entregas-equipe.png)

As imagens usam dados fictícios.

## Como organizar o trabalho

### Começar o dia

**Meu dia** mostra o próximo passo e a agenda em ordem de horário. Durante uma
reunião, você vê quando ela termina. Nos intervalos, o Fio sugere até 5 minutos
para responder ou até 25 para começar uma tarefa. A sugestão usa os prazos,
o foco que você marcou e a agenda já disponível. O cálculo é local e não cria
eventos nem chama o Claude.

Em **Agenda → 7 dias** você vê os prazos, os itens que voltam depois de um
adiamento, os lembretes de resposta e as rotinas de amanhã até o mesmo dia da
próxima semana. O Fio usa os dados locais e mostra só os dias com itens.
Clique na linha para abrir a tarefa, a rotina ou o item adiado. Um aviso
indica quando o retorno ficou para depois do prazo. A semana não consulta
o calendário de reuniões nem pede sugestões à IA.

As reuniões vêm do app **Google Calendar** do Slack, com a sua conta do Google
conectada a ele. Hoje se atualiza sozinho, a cada 10 minutos. Para ver outro dia,
clique em **Amanhã** ou em **Outro dia**. O Fio escolhe a data na tela inicial do
app, como você faria, e depois a deixa em hoje. Ele não manda mensagem nem mexe nos
eventos, e não troca o dia sozinho se essa tela estiver aberta no Slack.
Os prazos e retornos salvos no Fio continuam visíveis mesmo se o calendário falhar.

Use **Lista** para conferir reuniões simultâneas e prazos que caem durante
um compromisso. Em **Linha do dia** você vê os intervalos livres. As primeiras
horas vazias já passadas ficam recolhidas até clicar em *Mostrar desde 00:00*.
Se a leitura da agenda falhar, o Fio mantém a última cópia com um aviso.
Ele só indica tempo livre quando a leitura é recente.

O dia acompanha a meia-noite local, inclusive nas mudanças de horário de verão.
Em **Ajustes → Geral → Horários**, você pode definir o intervalo de trabalho,
inclusive um turno que atravesse a meia-noite. Em *Segundo fuso*, escolha outra
cidade para comparar horários na agenda, nas tarefas pessoais e ao agendar
uma mensagem. Na régua, +1 significa amanhã e −1 significa ontem na outra cidade.

### Ver o que depende de você

O número ao lado de **Pendências** conta o que está com você. O filtro **Tudo**
inclui também o que você aguarda de outras pessoas. A tela começa com um quadro por
projeto: as suas tarefas dele ficam juntas, cada uma com as etapas (quem
pediu, falta responder, fazendo, feito). Clique em *Fazendo* para marcar que
começou e na bolinha ao lado do título para concluir. O que está com outras pessoas aparece apagado,
sem contar para você. O botão no alto troca o jeito de organizar: *Por projeto*, *Por urgência* ou *Por conversa*. As concluídas
seguem o mesmo jeito. Por urgência, dentro do Slack, as tarefas do mesmo pedido (ou da mesma thread) ficam num cartão só, onde está a mais urgente.
O Fio lembra como você deixou: a organização, a aba (*Tudo*, *Responder*, *Tarefas*…) e os filtros de **Pessoas** voltam iguais
depois de fechar o Fio ou o Slack, na janela e dentro do Slack. O que você digita em *Filtrar lista* não fica guardado.
Filtre por palavras do
pedido, da pessoa ou da conversa, com ou sem acentos. Clique no título para ver a origem, o histórico e as ações disponíveis.
Em janelas estreitas ou com o painel fechado, os detalhes aparecem na própria lista.

- **Por projeto** junta num quadro o que é do mesmo cliente ou produto, mesmo em threads, canais e conversas diretas
  diferentes. O Claude diz de que projeto é cada pendência a partir do nome da conversa, do assunto e de uma linha do
  texto; cada uma é perguntada uma vez, só com essa tela aberta e a leitura automática ligada. Sem ele, vale o nome do
  canal. O que não é de projeto nenhum fica em *Sem projeto*. Se ele errar, abra o cartão e clique no nome do projeto
  (ou use o botão direito) para mudar: a sua escolha fica. No pé do quadro, *2 concluídas* mostra ali mesmo o que já foi
  feito naquele projeto.
- **Responder** distingue os pedidos de hoje dos anteriores. Menções na mesma
  thread aparecem juntas, a mais recente primeiro. Uma mensagem encontrada
  pelo grupo e pela busca aparece uma vez. Clique na mensagem para ir até ela
  ou em *Responder na thread* para abrir a conversa. Mensagem direta aparece aqui
  em uns 30 segundos e marcação em até um minuto, também nas conversas
  acompanhadas: o Claude lê depois e completa com o resumo e as tarefas.
  Agradecimento não conta. Em grupo, a pergunta feita a outra pessoa também não.
  O que você dispensou só volta com um pedido novo.
- **Tarefas** reúne as anotações pessoais e os pedidos das conversas acompanhadas.
  Clique no círculo para concluir. Errou? *Ctrl+Z* desfaz a última ação do Fio, e
  *Concluídas*, no fim da lista, guarda o que você fechou, com *Reabrir*.
- **Prometi** reúne os compromissos que você assumiu. Confira para quem é a
  entrega, volte à mensagem original ou marque o compromisso como entregue.
- **Aguardando** mostra seus pedidos a outras pessoas. Uma pergunta sua entra aqui
  depois de meia hora sem resposta. Use *Lembrar se ninguém
  responder* para escolher quando conferir. A pergunta e o lembrete ocupam
  uma linha. Você pode mudar ou cancelar o lembrete. Se o Fio não conseguir
  verificar a resposta, ele pede que você confira a conversa.

O que você escreve **para você mesmo no Slack** também vira tarefa, sem precisar
de verbo, de prazo nem de marcar nada: um minuto depois que você para de escrever,
o Claude lê a nota, separa as tarefas e diz de que projeto são. Se servir para
mais de um, o Fio pergunta qual. Escrever que fez conclui a tarefa. Para
desligar: *Ajustes → Conexões → Suas notas viram tarefas*.

Use **Nova tarefa** na lateral para anotar algo, mesmo sem Slack. O próximo
passo, a data, a hora e o projeto são opcionais. Sem hora, o prazo vale até o fim do dia
no relógio do computador. Use **Criar tarefa** em uma mensagem ou pedido para
guardar o trecho de origem. Repetir o clique abre a tarefa existente. As notas
ficam neste computador. Criar ou concluir a tarefa não envia mensagens nem chama
o Claude.

Para corrigir uma tarefa, sua ou anotada pelo Claude, clique nos **três pontinhos** da
linha (ou nela com o botão direito) e escolha **Editar**: dá para trocar o título, o
próximo passo, o prazo e o projeto. O que você escreveu fica: numa leitura seguinte, o
Claude não troca o título de volta, e o prazo só muda se alguém combinar outro na conversa.
**Mudar de projeto** leva a tarefa para outro projeto da lista ou para um novo.

Um pedido e a tarefa que saiu dele são uma pendência só, com a etapa *Falta
responder*. Concluir encerra os dois. *Já respondi* tira só o aviso de resposta e
mantém a tarefa.

### O que parece ter ficado com você

Às vezes o trabalho chega sem ninguém marcar você: um colega encaminha uma conversa em
que foi marcado, fala depois de outra mensagem de lá ("viu o último ali?"), ou você
responde "deixa comigo" numa thread que o Fio não acompanha. Também conta o pedido novo que
chega numa thread em que você já tinha avisado que terminou, e o pedido que você leva a um
colega ("isso vai ficar pra quinta"). Se o colega já respondeu por vocês ("a gente
entrega na segunda"), a resposta e o prazo aparecem junto.
Nesses casos aparece **Parece que você assumiu**, no alto de Pendências e em Meu dia.
Clique no cartão para saber do que se trata sem sair dali: um resumo do Claude e as
mensagens que levaram a isso, na ordem; clicar numa delas abre aquela mensagem no Slack.
**Acompanhar** pede ao Claude para anotar as suas tarefas e continuar lendo o que chegar
naquela conversa. **Criar tarefa** faz só a tarefa, com o título, os itens e o prazo que o
Claude tira de uma única leitura, sem acompanhar nada. **Não** tira da lista. Se você já
acompanha a conversa e quer só a tarefa, clique nela com o botão direito e escolha
**Parar de acompanhar e manter a tarefa**. É só uma oferta: não conta como pendência, e sem o seu clique o Claude não
lê nada. Se você já avisou na conversa que terminou, ela vai direto para as concluídas.

### Incerto

O Fio não ouve áudio nem vê imagem. Quando o pedido veio assim, ou podia ser de mais de um
assunto, o Claude não adivinha: a tarefa ganha **Incerto** ao lado do título, e o cartão
aberto diz o que falta saber. **Está certo** tira o aviso; **Corrigir** abre o editor, e
mudar o título também tira. Se uma mensagem nova da conversa acompanhada esclarecer, o
Claude corrige sozinho. O áudio que o próprio Slack transcreveu é lido como texto.

### Saber se a lista está em dia

Ao abrir o Fio, ou quando o computador volta de um descanso, a faixa **Lendo o que chegou
no Slack** mostra o que está sendo lido e de que horas é o que você ainda vê. Ela some
quando tudo foi lido. Depois, ao lado das abas, fica há quanto tempo o Slack foi lido, ou
qual conversa o Claude está lendo naquele momento.

### Rever o que já foi feito

No pé de Pendências, **Concluídas** mostra o que você fez com os mesmos cartões do que
está em aberto. Clique em um para ver o pedido, os itens, o resumo da conversa e como
terminou, sem reabrir nada; **Reabrir** traz a tarefa de volta. Entram as tarefas que você
ou o Claude concluiu, as promessas entregues, os pedidos que você respondeu e o que te
passaram e você avisou que terminou. O que não é de uma conversa acompanhada fica por 60
dias.

### Marcar as partes de um trabalho

Quando alguém pede um trabalho com várias partes, o Claude anota uma tarefa só, com
um item para cada parte. No cartão aberto, marque cada item como *Fazendo* ou como
feito, arraste pelos pontinhos para mudar a ordem e use **Adicionar item** para pôr
o que faltou. Item feito fica riscado, no lugar. Se a conversa mostra que uma parte
foi entregue, o Claude marca o item, e você pode desmarcar.

Marcar tudo não conclui a tarefa: a bolinha ao lado do título fica verde e espera
você. Se pedirem mais alguma coisa no mesmo trabalho, entra um item *novo* e o cartão
vai para o alto da lista, mesmo que já estivesse nas concluídas. Assunto diferente
vira outra tarefa. As tarefas que você cria também aceitam itens.

### Escolher quando retomar

- **Foco de hoje** põe o item no início da fila por urgência e dá prioridade a ele
  em *Meu dia*. Clique em *Em foco* para retirar a marca. À meia-noite ela sai
  sozinha e o prazo continua o mesmo.
- **Adiar** tira a pendência da fila até a hora escolhida. O Fio avisa se o
  retorno passar do vencimento. Em *Adiados*, você pode mudar o horário ou
  trazer o item de volta. Uma nova cobrança pode antecipar o retorno do pedido.
  Se uma promessa vencer enquanto estiver adiada, o Fio mantém a promessa
  para revisão por 48 horas a partir da volta, mesmo se o computador ficou
  desligado. Se ela virar tarefa no caderno, a data de retorno vai junto.
- **Lembrar** aparece nas tarefas com prazo quando o comando `lembrete` existe neste computador.
  Escolha uma hora futura e confirme a criação do lembrete.
- **Fechar o dia** mostra o que você resolveu, o que ficou pendente e os
  retornos que aguarda. Clique em *Escolher itens* para adiar só uma parte ou
  adie todas as pendências de hoje de uma vez. O Fio sugere 9h locais ou o
  início do intervalo escolhido. Dá para desfazer o adiamento em lote. Os
  prazos originais continuam valendo. As rotinas em aberto aparecem em uma
  seção própria e ficam fora do adiamento em lote.

### Rotinas

Em **Rotinas** ficam as mensagens que você manda de tempos em tempos: o resumo da semana para o cliente, a cobrança
das horas do time, o relatório do mês. Cada rotina tem um destino (uma pessoa, um canal ou um grupo), os dias, a hora
do lembrete e um de três jeitos:

- **O Claude escreve quando eu pedir**: conte o contexto e, se quiser, marque mensagens antigas suas naquela conversa
  para servirem de modelo.
- **Texto pronto**: a mensagem é sempre a mesma.
- **Só me lembre**: o Fio avisa e você escreve.

No dia, a rotina aparece em *Meu dia* e na lateral, e o Fio avisa na hora marcada. **Ele não escreve nem envia nada
sozinho.** Abra a rotina, diga o que entra desta vez, clique em *Escrever com o Claude*, revise e envie com o segundo
clique. Em mensagens livres, o que faltar pode aparecer entre `[[` e `]]`, e o envio espera você preencher. Se a
rotina leva arquivos, o Fio lembra de anexar antes de enviar. *Já mandei* e *Pular desta vez* tiram a rotina do dia.

O Fio pode sugerir uma rotina como próximo passo quando chega a hora dela.
**Abrir rotina** leva à tela de revisão. Uma mensagem que você agendou para
mais tarde só entra no histórico usado nos próximos relatórios a partir do
horário previsto. Confira ou cancele o agendamento em **Rascunhos e agendadas**.
Cancelar pelo Fio libera a rotina da vez. **Reabrir** uma rotina enviada permite
trabalhar nela novamente e mantém a mensagem já publicada.

Sem nenhuma rotina, a lista mostra três exemplos prontos: o status do projeto para o cliente, o resumo da semana e o
aviso da reunião. *Usar* abre o exemplo no editor; troque o que está entre `[` e `]` pelos nomes certos antes de salvar.

Para criar a partir de uma mensagem que você já mandou, use **Criar rotina com esta mensagem** no menu dela.

**Relatório de um projeto.** Em *Projetos neste computador*, escolha as pastas pelo nome, cole o caminho ou
use *Procurar no computador*. Se uma pasta reúne vários projetos, o Fio separa o trabalho de cada um.
Ao abrir a rotina, *Fontes locais* mostra quais históricos o Fio encontrou neste computador.
Ele consulta os commits do Git e as conversas locais do Claude Code, Codex CLI e Gemini CLI,
independentemente da IA escolhida para escrever. O Fio não sincroniza conversas entre computadores.

**Windows e WSL.** O Fio procura os históricos na pasta pessoal do usuário padrão
de cada distribuição e identifica a origem em *Fontes locais*. A consulta pode iniciar
uma distribuição que estava parada. Para desativar a consulta, inicie o Fio com `FIO_SEM_WSL=1`.
O Fio reconhece `/mnt/d/Work` e `D:\Work` como a mesma pasta na montagem padrão.
Se o projeto fica no Linux, você pode colar `/home/ana/Work/site`. Se a pasta existir em
mais de uma distribuição, escolha a entrada correta na lista ou cole o caminho completo
do Explorador, como `\\wsl.localhost\Ubuntu\home\ana\Work\site`.

A rotina procura os pedidos desde o último envio. Uma conversa pode começar em outra pasta.
Se uma ferramenta usou um caminho do projeto, o pedido correspondente aparece marcado.
Se o pedido só menciona o projeto pelo nome, ele aparece desmarcado com o aviso *Menção em outra pasta*.
Confira a origem e marque as menções que quiser aproveitar. Você pode mudar a data, desmarcar
um item ou um projeto inteiro e pedir o rascunho. Se só houver arquivos modificados, use
*Contar o que foi feito* para acrescentar uma linha. *A fundo* inclui contexto adicional do projeto.

O modelo escolhido mais recente orienta a forma do relatório. Se ele tem um
título em negrito, um link fixo e listas separadas por rótulos, o Fio monta essas
partes na mesma ordem. Para preencher cada item, o agente indica um trecho das
notas atuais, do trabalho selecionado ou das mensagens do período. O Fio confere
se o trecho existe e inclui só as seções com itens confirmados. Se só houver
pendências, o relatório traz apenas essa lista. Sem nenhum item confirmado,
o Fio avisa e mantém o rascunho como está.

Ao pedir o texto inicial desses relatórios sem desmarcar itens, o Fio procura
o projeto no canal de destino da rotina, mesmo sem uma pasta vinculada.
Ele reconhece o nome escrito junto, separado ou com hífens. Entram até dez
mensagens adicionais do período, inclusive respostas em threads.

**Relatório na thread de um título.** Se o seu time abre "[Relatório - data] @pessoa" e responde na thread, marque *Vai na
thread de um título*. A data acompanha o dia. Antes de enviar, veja se o Fio encontrou
a thread ou se vai abrir uma com o título exibido. Se o destino mudar entre a revisão
e o clique, o Fio mantém o rascunho e pede uma nova conferência. Para agendar nessa
thread, ela já precisa existir.

### Botão direito

Clique com o botão direito em qualquer conversa da lateral para acompanhar ou parar de acompanhar, criar uma rotina,
marcar como lida, fixar nos favoritos ou abrir no Slack, sem abrir a conversa antes. Parar de acompanhar tem
*Desfazer*, que devolve a conversa com as tarefas. Em **Rascunhos**, o menu leva a cada rascunho e descarta. As
pendências, as rotinas, as pessoas e as mensagens também têm o menu delas.

### Dentro do Slack

Na barra do topo do Slack, o Fio mostra o que espera você, um botão por assunto: para responder (laranja), atrasadas
(vermelho), hoje (amarelo) e rotinas (roxo). Clique em um deles para abrir a lista dele. Numa janela estreita
ficam só o desenho e o número. Um item abre a conversa ali mesmo; tarefas pessoais e rotinas abrem na tela do Fio, logo abaixo.
O desenho do Fio, ao lado deles, abre sempre a tela do Fio, também numa janela baixa, em que o botão da esquerda não cabe.

O ✓ de cada linha resolve o item sem abrir o Fio. Numa mensagem, quer dizer "não preciso responder": ela sai da lista e,
se também for uma tarefa, a tarefa continua. Numa tarefa, marca como feita. **Desfazer** aparece embaixo por alguns
segundos. Nada é enviado no Slack.

O botão **Fio**, na barra da esquerda do Slack, abre o Fio no lugar das conversas, com as cores e a letra do Slack:
**Meu dia**, **Pendências**, **Rotinas** e **Pessoas**, mais *Nova tarefa*, *Pedir ao Claude* e os Ajustes. As listas vêm em
cartões, com uma cor para cada tipo e a foto de quem pediu. Uma conversa
abre no próprio Slack, e a tela sai da frente. Para voltar, clique em qualquer outro ícone da barra. As setas
de voltar e avançar do Slack passam por cada aba, rotina e pessoa que você abriu no Fio e, quando elas acabam, pela
conversa de antes. Para o Slack, o Fio é um lugar como os outros: o botão entra numa aba dele que não aparece na barra (a do
Agentforce), e a tela cobre essa aba. Por isso o histórico, os atalhos e o ícone aceso são os do próprio Slack. Se uma
versão nova do Slack não tiver mais essa aba, o Fio abre por cima das conversas, sem entrar no histórico dele. Se você sair
enquanto o Claude trabalha num pedido, um ponto no botão Fio (e no desenho dele, no topo) avisa que a resposta chegou.

A caixa de mensagem das conversas é a do Slack: um rascunho vai copiado, e é só colar. As conversas que o Claude
acompanha, com o resumo de cada uma, ficam na janela do Fio (**Ajustes → Geral → Abrir a janela**).

No Linux, com o Fio na bandeja e o Slack conectado, a janela não abre mais sozinha: o Fio começa só dentro do Slack. Ela
abre pelo ícone da bandeja, pelo menu de aplicativos com o Fio já rodando ou por **Abrir a janela**. Para ela voltar a
abrir junto, ligue **Ajustes → Geral → Abrir a janela ao iniciar**. Sem a bandeja ou sem o Slack, a janela abre como antes.

Nada disso muda os arquivos do Slack: o botão e a tela somem quando o Fio fecha, e a conta é a mesma da janela, também com
ela na bandeja. Para tirar, use **Ajustes → Avisos → Fio dentro do Slack**.

### Conversas e pessoas

Em **Pessoas**, *Com você* mostra o que cada pessoa espera de você e *Você aguarda*
mostra o que ela ainda precisa devolver. Selecione um nome para conferir os
pedidos, abrir a conversa de origem ou mandar uma mensagem direta.

Com o **modo líder** ligado, **Entregas da equipe** reúne atrasos, prazos de
hoje e bloqueios das pessoas que você acompanha. A busca por nome e os filtros
também valem para esse quadro. Uma entrega aparece uma vez na lista, mesmo
que esteja atrasada e bloqueie outra. Clique para conferir a conversa de origem.
O quadro usa as informações disponíveis nas fichas da equipe.

Use o **+** de **Acompanhadas** para escolher as conversas que o Claude pode
ler. Abaixo, em **Slack**, estão as mesmas seções da sua barra lateral de lá.
Você pode conversar pelo Fio sem acompanhar o canal. Tarefas pessoais vinculadas
a mensagens continuam acessíveis no painel da conversa. Clique em **Acompanhadas**
para recolher a lista. Com mais de cinco conversas ela rola no próprio espaço, e as
que pedem algo de você ficam em cima.

A parte **Slack** da lateral copia a sua barra de lá: as seções na mesma ordem, com o emoji,
as conversas com estrela, a ordem das conversas e o que cada seção mostra (tudo, só as não lidas,
só as menções ou só as ativas). Mudou no Slack, o Fio acompanha em até uns 7 minutos. Aplicativos e
Salesforce ficam de fora, mas a conversa com um aplicativo ainda aparece na busca. Recolher uma seção no Fio não muda nada no
Slack, e a seção recolhida continua mostrando o que tem novidade. A estrela do Fio é separada: as
conversas marcadas nela aparecem em *Favoritas do Fio*.

- Ao abrir uma conversa, você chega à primeira mensagem não lida carregada.
  Role para cima para buscar o histórico sem perder a posição. O aviso de novas
  mensagens leva à primeira delas. *Ir ao fim* leva à última. A conversa só é
  marcada como lida após 1,5 segundo no fim, com a janela em primeiro plano.
- Passe o mouse sobre a mensagem para reagir, responder na thread ou copiar.
  No menu **⋯**, abra no Slack, acompanhe a thread com o Claude ou edite e
  apague suas próprias mensagens. O link abaixo de uma mensagem com pendência
  leva ao item correspondente. O aviso no topo permite rascunhar ou adiar uma resposta.
- Clique numa imagem para ampliar ou em *Baixar* para guardar um arquivo em
  Downloads. Para anexar, arraste arquivos, cole uma imagem ou use o clipe.
  O limite é de 10 arquivos por mensagem e 50 MB por arquivo.
- A caixa de mensagem permite formatar o texto, mencionar pessoas com **@**,
  usar emojis do workspace, respostas prontas e agendar mensagens de texto.
  Enter quebra a linha. Clique em **Enviar** para mandar a mensagem.
  **Rascunhar** pede uma sugestão à IA. **Ajustar** permite rever o tom,
  corrigir ou traduzir o texto. Para enviar uma sugestão, confirme em *Revisei, enviar*.
  O Fio não dá à IA ferramentas para publicar no Slack. Enviar, anexar ao envio,
  agendar, cancelar um agendamento, editar, apagar e reagir dependem de você ativar
  o botão correspondente. Com o foco no botão, Enter e Espaço também funcionam.
  Se o Slack recusar a formatação ou pedir uma pausa, o Fio aguarda outro clique
  para tentar publicar de novo. Se houver dúvida sobre o envio, confira a conversa
  antes de repetir.
- **Rascunhos** guarda um texto por conversa e por thread neste computador.
  Clique para retomar ou descarte com confirmação. Os anexos só ficam disponíveis
  enquanto a janela estiver aberta. Envios agendados aparecem em uma seção
  própria. Quando só há agendamentos, a lateral mostra *Agendadas*. Ao cancelar
  um envio, você pode recuperar o texto na conversa de origem.
- O painel da direita mostra o contexto da seleção. Em *Meu dia*, alterne entre
  as pendências e o resumo do dia. Na conversa, veja tarefas, resumo, detalhes
  e respostas na thread. Em janelas estreitas, a thread ocupa o lugar da conversa.
  Use o botão no topo da lateral para mostrar ou esconder o painel.
- **Para ajustar as larguras**, arraste a divisória da navegação à esquerda ou
  a dos detalhes à direita. O Fio lembra cada largura separadamente. Um clique
  duplo na divisória restaura o tamanho automático daquele lado. Durante o
  arraste, pressione **Esc** para cancelar. Com o teclado, use **Tab** para
  chegar à divisória, as setas para movê-la e **Enter** para restaurar.

### Configurar o Fio

Na primeira abertura, o Fio apresenta as conexões e oferece configurar a
escrita e escolher conversas. Para rever, use **Ajustes → Geral → Rever introdução**.

- **Geral** permite escolher o idioma (português, inglês ou espanhol), o tema *Claro* (padrão), *Grafite* ou as cores
  do *Zed*, aumentar o texto, mudar os horários e ativar o modo líder.
- **Avisos** controla as notificações de tarefas novas, prazos nos próximos
  30 minutos, mensagens sem resposta, itens adiados de volta e rotinas do dia. Com o Fio
  aberto, tarefas pessoais geram avisos mesmo sem conexão com o Slack. Ali também se liga ou desliga
  o que aparece na barra do Slack.
- **Escrita** reúne as respostas prontas e o acesso ao guia **Seu jeito**.
- **Conexões** confere Slack, agente de IA e agenda e permite escolher se a leitura
  das conversas acompanhadas é automática. Sem conexão com o Slack, use
  *Abrir o Slack pelo Fio* para voltar a conversar.

O idioma vale para a janela, os avisos, a bandeja, o que o Fio põe dentro do Slack e o que o Claude escreve para você ler
(resumos, tarefas, respostas às suas perguntas). As mensagens para mandar seguem o idioma da conversa. O que já estava
guardado continua no idioma em que foi escrito. Na primeira vez, o Fio usa o idioma do computador.

### Fechar a janela no Linux

Com o ícone do Fio na bandeja do sistema, fechar a janela mantém o
acompanhamento e os avisos ativos. Passe o mouse sobre o ícone para ver
**Fio em segundo plano**. Clique nele ou abra o Fio pelo menu de aplicativos
para voltar à mesma tela. Para encerrar, clique com o botão direito no ícone
e escolha **Sair do Fio**.

Para encerrar sempre que fechar a janela, desative **Continuar em segundo
plano ao fechar** em **Ajustes → Geral → Janela**. Sem uma bandeja compatível,
fechar a janela encerra o Fio. Se a bandeja desaparecer enquanto o Fio está
oculto, a janela volta após uma breve espera.

## Escolher o agente

Na aba **Fio** do Slack, abra **Pedir ao Claude** e clique no nome do agente
e do modelo acima do campo da pergunta. O botão acompanha o agente escolhido.
Também dá para abrir **Ajustes → Conexões → Configurar agente** no Slack ou
na janela do Fio. A escolha vale para as duas telas. A troca preserva a aba,
o rascunho e os cadernos. Se uma chamada falhar, o Fio mantém o agente escolhido.

- **Claude** usa a sua conta do Claude Code. Conexões ajuda a instalar e entrar.
- **Codex** e **Gemini** usam o [Codex CLI](https://developers.openai.com/codex/noninteractive/)
  e o [Gemini CLI](https://geminicli.com/docs/cli/headless/). Instale o escolhido
  e rode `codex` ou `gemini` no terminal para entrar na conta. O Fio exige
  que o [app-server](https://developers.openai.com/codex/app-server/) do Codex
  confirme o isolamento de ferramentas (`isolatedDynamicTools`) antes de receber o pedido.
  Se a versão instalada não oferecer esse recurso, atualize o Codex CLI. O Gemini CLI
  pode guardar um [histórico local](https://geminicli.com/docs/cli/session-management/).
  Se o Fio não encontrar o programa,
  indique o caminho do executável em `FIO_CLAUDE`, `FIO_CODEX` ou `FIO_GEMINI`.
- **API** requer um modelo com [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/)
  e respostas estruturadas em JSON Schema. Informe o nome do modelo e o endereço
  base, por exemplo `https://api.openai.com/v1` ou `http://localhost:8000/v1`.
  O Fio acrescenta `/chat/completions` se necessário. HTTP só funciona localmente.
  Cadastre ou altere o endereço na janela do Fio. Depois você pode selecionar
  a API e trocar seus modelos dentro do Slack.

Para usar a API, defina `FIO_API_KEY` no ambiente em que o Fio é aberto e
reinicie o aplicativo. O Fio envia essa chave ao endereço escolhido, inclusive
se você mudar de provedor. Confira o destino antes de salvar. Só o endereço
padrão da OpenAI aceita também `OPENAI_API_KEY`. Um servidor local pode funcionar
sem chave. O Fio guarda a escolha, os modelos e o endereço em `state.json`.

### Modelos por função

Em **Configurar agente**, escolha ou digite o **Modelo geral**. Abra **Modelos por
função** para mudar só algumas atividades. Por exemplo, se quiser o Claude Opus
apenas para preparar respostas, deixe o modelo geral vazio e escolha `opus` em
**Escrita**. As sugestões são exemplos. A disponibilidade depende da sua conta.

| Função | Claude | Codex | Gemini |
| --- | --- | --- | --- |
| Conversas e tarefas | Haiku | `gpt-6-luna` | Flash |
| Notas pessoais | Sonnet | `gpt-6.2-sol` | Pro |
| Escrita | Sonnet | `gpt-6.2-sol` | Pro |
| Aprender seu jeito | Sonnet | `gpt-6.2-sol` | Pro |
| Perguntas e pedidos | Sonnet | `gpt-6.3-astra` | Pro |
| Resumos | Sonnet | `gpt-6.2-sol` | Pro |

O campo de cada função tem prioridade. Se estiver vazio, vale o modelo geral.
Se os dois estiverem vazios, o Fio usa a tabela acima. Para a API, o modelo
geral é obrigatório. Ao voltar a um agente, você recupera os modelos que salvou.

Em **Ajustes → Conexões**, a última chamada da sessão mostra agente, função,
modelo, resultado e se o Fio incluiu o guia. Quando o provedor não identifica
o modelo usado, aparece o nome solicitado ou *Padrão do agente*. O indicador
confirma quais instruções acompanharam o pedido. Ainda vale revisar o texto.

Em **Ajustes → Escrita → Seu jeito**, edite as orientações e peça um novo
rascunho. O pedido atual tem prioridade. Em rotinas, o modelo selecionado define
a estrutura e o guia ajusta o tom. Nas demais mensagens, o guia tem prioridade
sobre os exemplos. Os rascunhos e as reescritas recebem exemplos reais. A consulta geral
recebe o guia sem os exemplos porque pode propor uma mensagem. Ler tarefas
e resumir o chat dispensam esse material.

## O que o agente lembra

Cada conversa acompanhada tem um **caderno** em `state.json`. A cada leitura,
o agente propõe mudanças no assunto, nas decisões e nas tarefas numeradas.
O Fio aplica as mudanças e guarda o resultado localmente. Essa memória funciona
sem depender de um arquivo `CLAUDE.md` ou de uma sessão de chat do provedor.

Na leitura das novidades, o agente recebe o caderno (até 40 tarefas abertas
e 10 concluídas), um resumo da leitura anterior de até 1.000 caracteres,
até 8 mensagens já lidas e as novas. O estado atual das tarefas prevalece
sobre o resumo.

Nas perguntas sobre a conversa, o agente recebe o caderno atual, o resumo e
até 80 mensagens do Slack. A partir de três pares de perguntas e respostas,
ele também atualiza uma memória curta do chat na mesma chamada. Na primeira
compactação entram as trocas já guardadas pelo Fio. Depois, vão a memória de
até 1.000 caracteres e as últimas 6 mensagens do chat. Essa memória só entra
nas perguntas sobre aquela conversa. O Fio exige uma mensagem do Slack como
prova para concluir uma tarefa automaticamente.

## Quando a entrega vem em outra conversa

Uma resposta na própria thread pode concluir a tarefa mesmo semanas depois.
Se você acompanha o canal e o pedido saiu da página de mensagens recentes, o
Fio confere as threads com tarefas abertas em rodízio, uma por canal a cada
verificação periódica (em geral, a cada 2 minutos). Com muitos pedidos, a
confirmação pode demorar alguns ciclos.

Com **Ajustes → Conexões → Concluir tarefas entre conversas** ativado (padrão),
o Fio pode ligar uma confirmação nova a um pedido antigo ainda aberto. O pedido
e a confirmação precisam estar em conversas acompanhadas. As notas pessoais
ficam de fora.

- Se alguém encaminhar o pedido ou colar o link da thread e escrever “feito”,
  o agente pode concluir a tarefa quando estiver claro qual pedido foi atendido.
- Sem link, o autor precisa ser o responsável identificado no Slack e dizer o
  que entregou, por exemplo “terminei a documentação da Aurora”. Um “feito”
  solto, sem identificar o trabalho, deixa a tarefa aberta.

Na mesma leitura, o agente recebe os dados das tarefas candidatas, incluindo
conversa, título, responsável, data e itens em aberto. O Fio guarda a confirmação
como prova na tarefa original. Confira em **Concluídas automaticamente** e use
**Desfazer** se a associação estiver errada. Para conferir uma confirmação já
lida, use **Reler do zero** na conversa que recebeu a resposta. A releitura
considera até as últimas 150 mensagens e refaz o resumo e as decisões.

## Quando o agente lê (e quanto gasta)

Na configuração inicial, o Claude Haiku lê as conversas **acompanhadas**. O Sonnet
faz o que pede mais entendimento: lê sozinho as suas notas e, no modo líder, a
página de alguém quando você a abre com algo novo; perguntas, respostas,
reescritas e resumos de pessoa, só quando você clica
(`FIO_MODELO`, `FIO_MODELO_CHAT`).

- **Ritmo:** o Fio olha o Slack a cada ~20 s com uma consulta só e traz as
  mensagens novas sem gastar Claude. O Claude só lê uma conversa quando ela
  **acalma** (3 min sem mensagem e já passaram 10 min desde a última leitura);
  numa DM ou quando te marcam, basta 1 min de calma; se a conversa não acalma,
  ele lê assim mesmo depois de 20 min. Só mensagens suas não disparam leitura
  (menos nas notas para você mesmo).
  O painel do Claude mostra quantas mensagens estão esperando e até quando.
- O Fio registra a conclusão quando você marca ou quando o agente aponta a
  mensagem que mostra que a tarefa foi feita.
- A busca e as leituras curtas do Slack identificam pedidos de resposta,
  promessas e retornos sem chamar o Claude. O modo líder também usa esses dados.
- Em *Ajustes → Conexões*, desative *Leitura automática* para o Claude ler as
  conversas acompanhadas só quando você clicar em *Ler agora*.

## Modo líder

Ative o modo líder em *Ajustes → Geral*. Arraste um nome de uma mensagem ou da
lista de conversas diretas até **Pessoas** na lateral ou clique em **Adicionar
à equipe** na página Pessoas.

Em **Pessoas → Todas**, clique no nome de alguém em **Minha equipe**. Na ficha,
**Entregas e pedidos nos canais** reúne os compromissos em aberto e as respostas
que a pessoa deve ou aguarda, num quadro por projeto, com um resumo de cada assunto.
Os filtros mostram só o que ela precisa responder, as tarefas, o que prometeu, o que
aguarda ou o que já entregou, e **Todos os projetos** deixa um projeto só na tela. O
botão ao lado troca para *Por urgência*, e o ícone de pasta corrige o projeto.
Abrir a ficha busca na hora o que a pessoa acabou de escrever.
Quando algo foi resolvido fora do Slack, marque você: **Marcar como entregue**,
**Já respondeu** ou **Já recebeu**. Nada é enviado no Slack, e *Desfazer* volta
atrás.
As pendências entre vocês ficam em **Com você** e **Você aguarda**, no painel
direito ou na própria ficha quando o painel está fechado.

A ficha mostra também o status no Slack, prazos, bloqueios, entregas dos
últimos sete dias.
Para pedir ao Claude uma síntese dos últimos dias, clique em **Resumo da semana**.
O texto fica guardado com a data em que foi escrito, separado das entregas.

O Fio usa apenas conversas do Slack que você pode acessar. Mensagens diretas
entre outras pessoas e as tarefas pessoais que elas criaram no Fio ficam de fora.

## Extras

- **Buscar no Fio e no Slack** filtra as conversas e, a partir de duas letras,
  mostra também pendências, tarefas concluídas, adiados, rascunhos e envios
  agendados. A busca local funciona sem conexão e aceita palavras sem acento.
  Só o clique em *Buscar no Slack* consulta o histórico de mensagens.
- **Pedir ao Claude** fica na barra superior da aba Fio no Slack e na barra
  inferior da janela do Fio. O nome acompanha o agente escolhido. Ali você pode
  [pesquisar no Slack](#como-pesquisar-no-slack) ou preparar uma rotina, uma
  tarefa, um lembrete ou um rascunho, mudar prazos, adiar ou concluir várias
  pendências e acompanhar uma conversa. Você confere a proposta antes de
  aprovar e pode desfazer. Essa tela não envia mensagens ao Slack.
- **Listas**: escreva "- " no começo da linha e o Fio põe o marcador, como no Slack.
  Enter continua a lista, Enter num item vazio sai dela, Tab e Shift+Tab mudam o
  nível. A mensagem sai como lista do Slack, também quando é o Claude que escreve.
- **Enviar mais tarde** (o mesmo "agendar mensagem" do Slack; só texto).
- **Respostas prontas**: guarde um texto e use com um clique.
- **Lembrar se ninguém responder**: numa mensagem sua, escolha quando; se
  ninguém tiver respondido até lá, o Fio avisa.

### Como pesquisar no Slack

Abra **Pedir ao Claude** ou o botão do agente escolhido e faça a pergunta.
O Fio procura canais pelo nome, pelo assunto e pelo projeto. Ao encontrar uma
thread, pode ler as respostas na mesma etapa para conferir mudanças de prazo
e correções. Clique nos números da resposta para abrir as fontes no Slack.

O **Esforço** controla quanto o Claude ou o Codex raciocina a cada pergunta.
A escolha inicial é **Médio**. Você pode usar **Baixo** ou **Alto**. O modelo de
**Perguntas e pedidos**, o histórico e o limite de três chamadas continuam iguais.
O Fio salva o esforço para as duas telas. O Gemini e a API usam o raciocínio
padrão do provedor.

Para conferir uma soma, pergunte “Quantas páginas foram de fato migradas?
Separe por projeto e mostre as fontes”. Para pedidos explícitos de totais como
esse, o Fio consulta as páginas de resultados e o agente extrai trechos
das mensagens. O Fio confere se cada trecho contém a quantidade e a unidade,
calcula as somas e mostra os links. Um total já informado prevalece sobre as
partes que inclui. Parciais, estimativas e previsões ficam em seções separadas.
Valores conflitantes para o mesmo projeto e escopo aparecem fora da soma.

Confira quantos projetos identificados têm total confirmado. A busca por
termos pode deixar projetos de fora, mesmo sem atingir limites. Ela alcança
os canais e conversas que sua conta pode consultar. O agente ainda interpreta
o contexto de cada entrega. Clique nas fontes para conferir.

**Parar** interrompe a pergunta. Fechar o diálogo deixa a pesquisa em andamento.
Nas contagens, você pode acompanhar páginas, mensagens e threads consultadas.
**Cobertura parcial** avisa quando há falhas, cortes ou limites de leitura.

Cada tela tem sua conversa em memória. **Nova conversa** interrompe a pesquisa
e limpa o histórico e o rascunho dessa tela. Recarregar a tela ou sair do Fio
também limpa a conversa. Ao trocar de agente, modelo de perguntas, conta do Slack
ou endereço da API, o Fio mantém o texto visível e separa o contexto enviado ao
novo destino. Alterar apenas o modelo de escrita mantém a consulta em andamento.

Com o Codex e o Claude, o Fio mantém um processo por conversa. O Claude Code
usa o [modo de entrada contínua](https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode).
Se o processo terminar antes da hora, o Fio pode recuperar até quatro pares
recentes de perguntas e respostas. Com o Gemini CLI e a API, o Fio mantém
um histórico limitado em memória e o envia a cada rodada. Limpar a conversa
no Fio não apaga registros que o provedor ou o CLI mantenham por conta própria.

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
No flatpak e no snap o perfil fica dentro da pasta do app
(`~/.var/app/com.slack.Slack/config/Slack-fio` e `~/snap/slack/common/Slack-fio`).
O Slack do snap ainda não foi conferido com o Fio.

**Cuidado com a porta.** Ela escuta só em `127.0.0.1`: nenhum outro computador
chega nela. Mas, enquanto o Slack aberto pelo Fio estiver aberto, qualquer
programa deste computador consegue usá-la, sem senha, para ler as conversas e
mandar mensagens como você. Não use o Fio num computador que outras pessoas
também usam.

Por essa porta o Fio:

1. põe um **✦** ao passar o mouse numa mensagem — clicou, o Claude passa a
   acompanhar aquela conversa (e tenta entrar também no menu de botão direito).
   Se a mensagem é de uma **thread** (ou tem respostas), acompanha a thread; se
   é solta, o canal ou a DM inteira — e aí também as respostas novas nas
   threads dele, porque no Slack quase tudo acontece em thread;
2. aceita o **link** de uma mensagem (⋯ → Copiar link) colado na busca de
   *Acompanhar*;
3. sem o Slack aberto, olha a cada 2 s se ele abriu; com ele, a cada ~20 s, olha as novidades das conversas acompanhadas **pela sua própria
   sessão autenticada** e, no ritmo descrito acima, manda o texto para o agente escolhido;
4. mostra na barra do topo do Slack o que espera você, separado por assunto.

Nada disso altera os arquivos do Slack: feche o Fio e recarregue o Slack, e ele
volta a ser o de sempre.

O **token do Slack nunca sai da página**. As reuniões vêm do app Google
Calendar do Slack, pela mesma sessão. O Fio guarda seus dados na máquina.
O texto enviado ao agente segue as condições de uso e retenção do provedor
escolhido. Use um provedor autorizado a receber essas conversas.

**O Fio esconde as senhas e chaves que identifica.** Antes de enviar o texto ao agente, o
Fio troca o valor por `[escondido]` e deixa só o nome: `DATABASE_URL=[escondido]`,
"a senha é [escondido]" (em português, inglês e espanhol), chaves de formato
conhecido (Stripe, GitHub, AWS, Slack…), endereços com senha e chaves privadas.
Isso vale para tudo e não tem como desligar. Nenhum filtro pega tudo: uma senha
solta no meio de uma frase, sem nada que a anuncie, passa. Dos arquivos mandados
na conversa, o agente recebe só o nome, nunca o conteúdo.

## Instalar

**Windows** (10 ou 11): baixe o `Fio-<versão>-setup.exe` na página de versões do GitHub e abra. Instala só
para o seu usuário, sem pedir administrador, e põe o Fio no menu Iniciar. Serve o Slack do site e o da
Microsoft Store (o da Store 4.53 aceita a porta e o perfil próprio, conferido num Windows 11). Os dados ficam
em `%LOCALAPPDATA%\Fio`; o Slack aberto pelo Fio usa o perfil `%APPDATA%\Slack-fio`.

No Windows, o Fio não fica na bandeja: a janela abre junto com ele, e fechar a janela encerra o Fio e os avisos de tarefas.

O Slack aberto pelo menu Iniciar, pela barra de tarefas ou sozinho ao entrar no Windows (uma opção do próprio
Slack) vem sem a porta. Ao abrir, o Fio resolve sozinho: abre o Slack ou, se ele já estiver aberto sem a porta, fecha e
abre de novo. Não faz isso durante uma chamada; aí, clique em *Fechar e reabrir o Slack* quando ela terminar. Para o
Fio não mexer no Slack, desligue *Abrir o Slack já conectado* em *Ajustes → Conexões*. Um link `slack://` aberto no navegador abre outro Slack, com o perfil
normal, ao lado do Slack do Fio.

Para desinstalar, use **Configurações → Aplicativos** do Windows. Ficam `%LOCALAPPDATA%\Fio` (os seus dados) e
`%APPDATA%\Slack-fio` (uma cópia do Slack com o seu login): apague as duas pastas se não for mais usar o Fio.

**No primeiro dia**, a introdução confere o Slack e permite [escolher o agente](#escolher-o-agente).

- **Slack**: *Baixar o Slack* ou *Abrir pelo Fio*. O Slack do Fio usa um perfil separado; se ele abrir sem a sua conta,
  entre nela uma vez só. No Windows, o login feito pelo navegador pode cair no outro Slack, o de perfil normal; o Fio
  percebe e mostra *Usar essa conta*, que fecha e abre o Slack já com ela.
- Se escolher **Claude**, *Instalar o Claude Code* abre um terminal com o instalador oficial e, no fim, o login no navegador. Quem
  prefere fazer à mão encontra o comando em *Instalar por conta própria*. É preciso ter uma assinatura do Claude (Pro,
  Max ou da empresa). O resto do Fio funciona sem ele.

Até terminar a primeira busca, as listas mostram *Procurando suas pendências no Slack…* no lugar de *Tudo em dia*. Para
rever a introdução, abra os Ajustes na janela do Fio.

**Linux**: do pacote (`fio-<versão>-linux.tar.gz`, na página de versões do GitHub):

```bash
tar -xzf fio-0.7.2-linux.tar.gz
cd fio-0.7.2-linux
./instalar.sh
```

O instalador copia o Fio para `~/.local/lib/fio` sem precisar de sudo. Ele adiciona
o **Fio** ao menu, configura o atalho do **Slack** para abrir com a porta do Fio
e cria os comandos `fio` e `fio-slack`. Se você executar `./instalar.sh` em um
clone do Git, o Fio usa a própria pasta do projeto. Para carregar mudanças no
código, use **Sair do Fio** na bandeja e abra o aplicativo de novo.

Se o Slack estiver configurado para abrir ao entrar no computador, ele também
passa a abrir pelo Fio (o `--remover` devolve o atalho original). Se você ligar
essa opção do Slack depois, rode `./instalar.sh` de novo. O Fio usa o
Python que tem o GTK 4 e o WebKit 6, mesmo com o conda, o pyenv ou um venv na
frente do PATH. Sem o Slack instalado, o atalho dele não é criado: instale o
Slack e rode `./instalar.sh` de novo.

Na primeira utilização, abra o **Fio** para conferir o Slack e o agente. Se o
Slack já estiver aberto, clique em *Fechar e reabrir o Slack* (ou feche o Slack
com Ctrl+Q e clique em *Abrir o Slack pelo Fio*).

Em monitores acima de 60 Hz, o Fio tenta usar o Electron do sistema se ele estiver
instalado em `/usr/bin`. Nos demais casos ou se a janela falhar, usa o WebKit.
Para escolher o motor ao abrir, encerre o Fio e use `FIO_JANELA=webkit fio` ou
`FIO_JANELA=electron fio`. Os dois usam os mesmos dados do Fio. Cada motor lembra
separadamente a tela inicial, a visibilidade do painel e as seções recolhidas.

A janela fica sem moldura nos compositores que arrumam as janelas sozinhos
(Hyprland, sway, niri, i3 e parecidos). Nos outros, como GNOME e KDE, ela tem a
moldura do sistema, para mover, mudar o tamanho e fechar com o mouse. Para
escolher, use `FIO_MOLDURA=0 fio` (sem) ou `FIO_MOLDURA=1 fio` (com). O botão
direito só tem copiar, recortar, colar e selecionar; com `FIO_DEBUG=1`, o WebKit
mostra o menu inteiro, com *Inspecionar elemento*.

Para desfazer: `~/.local/lib/fio/instalar.sh --remover` (os dados em `~/.local/share/fio` ficam).

Os dados ficam em `~/.local/share/fio` (no Windows, `%LOCALAPPDATA%\Fio`):

- `state.json`: tarefas, conversas acompanhadas, cadernos e ajustes;
- `state.json.bak`: cópia de segurança, refeita a cada início e uma vez por dia. Se o `state.json`
  estiver danificado, bloqueado por outro programa ou sumir, o Fio volta essa cópia e avisa na barra de baixo;
- `state.json.corrompido-<data>`: o arquivo danificado, guardado para conferir depois;
- `fio.log`: os erros que o Fio contornou sozinho, no Linux e no Windows. Passou de 1 MB, o antigo vira
  `fio.log.1`. No Windows, o `slack.log` conta como o Fio abriu o Slack.

Para montar o pacote: `pacote/montar.sh` (sai em `dist/`, só com o que está salvo no git; com mudanças não
salvas em `bin`, `fio`, `ui` ou `instalar.sh`, ele para e pede o commit). O instalador do
Windows se monta no Windows, com o git, o Python 3.12 (o `py` do python.org, o do `uv`, ou outro em
`$env:FIO_PYTHON`) e o Inno Setup 6. Ele também para com mudanças não salvas em `fio`, `ui` ou
`pacote\windows`:

```powershell
powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1                     # sai em dist\
powershell -ExecutionPolicy Bypass -File pacote\windows\montar.ps1 -SubirVersao patch  # só sobe a versão (ou minor, major); depois, commit e montar
```

Fica só o instalador mais novo em `dist\` (com o `.sha256`).

## Atualizações no Linux e no Windows

O Fio consulta a [última versão estável no GitHub](https://github.com/LucasLomiento/fio/releases/latest)
ao abrir e a cada 30 minutos. Para consultar na hora, vá a **Ajustes → Geral → Atualizações → Verificar agora**.
A consulta usa a API pública do GitHub. Ela não envia mensagens, tarefas nem dados de login. A API aceita 60
consultas por hora de cada rede, somando os outros programas dela. Se ela recusar, o Fio olha a página de versões,
que não tem essa cota.

Quando houver uma versão mais nova para o seu sistema, clique em **Ver atualização** na barra inferior.
Confira a versão, o tamanho do pacote e as novidades. **Depois** esconde o aviso dessa versão até você
reabrir o Fio. A atualização continua disponível nos Ajustes.

O download só começa ao clicar em **Baixar e instalar**. Antes de confirmar, envie os anexos pendentes,
porque eles ficam só na janela. O Fio verifica o tamanho e o SHA-256 publicados no GitHub e reinicia
automaticamente. Se o download ou a verificação falhar, a versão atual continua aberta.

- **Linux** instala em `~/.local/lib/fio`. Se você usa um clone do Git, os atalhos do Fio passam a abrir
  a cópia instalada. O clone fica intacto. Rode `./instalar.sh` no clone para voltar a usá-lo.
- **Windows** usa o instalador da sua conta de usuário. Se preferir usar um instalador local, clique em
  **Escolher pasta** nos Ajustes e coloque o `Fio-<versão>-setup.exe` e seu `.sha256` juntos. Uma pasta
  escolhida substitui a consulta ao GitHub até você clicar em **Usar GitHub**.

Para desativar o atualizador ao desenvolver, abra o aplicativo com `FIO_ATUALIZACAO=0`.

### Publicar uma versão compatível

Defina `__version__` em `fio/__init__.py`, salve a alteração no Git e monte os dois pacotes a partir do
mesmo commit. Crie uma release estável com a tag `vX.Y.Z`. Anexe `fio-X.Y.Z-linux.tar.gz`,
`Fio-X.Y.Z-setup.exe` e os arquivos `.sha256` correspondentes antes de publicar. O Fio só oferece uma versão
maior que a atual e exige o SHA-256 do pacote, informado pela API ou no arquivo `.sha256`. Versões anteriores à inclusão do
atualizador precisam de uma primeira instalação manual para receber esse recurso.

## Testar a versão do projeto no Linux com seu Slack

Feche a versão instalada do Fio e execute `./teste/previa-local.sh` na pasta
do projeto. A prévia usa **o Slack real**. As mensagens enviadas e demais ações
no Slack valem na sua conta. O agente escolhido também é real.

Cada execução cria uma pasta privada temporária. A prévia importa do perfil
instalado as preferências, o guia de escrita, as rotinas e seus modelos, as
conversas acompanhadas, a equipe, os favoritos e as respostas prontas. Começa sem
rascunhos, mensagens em cache ou análises. Com a leitura automática ativa, o agente
lê de novo as conversas acompanhadas dentro do período que o Fio normalmente consulta.
Essas leituras usam a conta do agente. Para testar os modelos padrão do Codex, rode
`./teste/previa-local.sh --agente codex`.

Em **Ajustes → Geral → Reiniciar teste**, tanto no Slack como na janela, confirme
para descartar a prévia e abrir outra com a IA escolhida, o esforço e a preferência
de leitura automática. Fechar a janela encerra o teste e apaga a pasta temporária.
As ações feitas no Slack continuam valendo. O perfil instalado e a pasta de prévias
antigas em `~/.local/share/fio-previa` ficam intactos.

## Experimentar sem a conta real

```bash
teste/rodar.sh              # abre o Fio contra um "Slack de mentira"
teste/rodar.sh --previa     # janela Linux com recarga automática do HTML, CSS e JavaScript
teste/rodar.sh --offscreen  # roda escondido e salva um print em /tmp/fio-ultimo-print.png
PRINT=teste/ultimo-print.png teste/rodar.sh --offscreen  # troca a imagem do início deste README
FOTOS=/tmp/f teste/fotos.sh preparar                  # para tirar prints de telas específicas
FOTOS=/tmp/f teste/fotos.sh foto chat "abrirChat('C0AURO1')"
FOTOS=/tmp/f teste/fotos.sh parar
```

A prévia usa dados temporários e versões simuladas do Slack, da agenda e do
Claude. Ao mudar o CSS, a janela troca os estilos no lugar. Alterações no HTML
e no JavaScript recarregam a página. Mudanças no Python exigem reabrir a prévia.
Em *Pendências → Responder*, abra *Integração do portal* para testar duas marcações
na mesma thread e a rolagem de uma conversa longa.
Feche a janela para encerrar o ambiente de teste.

No Windows (o mesmo Slack e Claude de mentira, com o Edge no lugar do Chromium; a janela WebView2 abre com a
porta do DevTools, por onde o teste confere a página). Com o Python do build, que tem o pywebview:

```powershell
build\windows\venv\Scripts\python.exe teste\rodar_windows.py            # abre o Fio contra o Slack de mentira
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print    # confere e salva teste\ultimo-print-windows.png
build\windows\venv\Scripts\python.exe teste\rodar_windows.py --print --exe build\windows\dist\Fio\Fio.exe  # o Fio.exe montado
```

Lá, o Slack que o Fio abriria é um `.cmd` de mentira (`FIO_SLACK_BIN`), e *Fechar e reabrir o Slack* só fecha o
que ele abriu: o seu Slack de verdade continua aberto.

Testes automáticos (sem a conta real, sem gastar o Claude):

```bash
GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=webkit xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=electron xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
TZ=America/New_York GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=electron xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
TZ=Europe/Lisbon GDK_BACKEND=x11 GDK_SCALE=1 FIO_JANELA=webkit xvfb-run -a -s '-screen 0 1920x1080x24' python3 teste/interface.py
python3 teste/interface.py --fluidez  # rolagem simulada no monitor com 50 e 200 mensagens
python3 teste/interface.py --idiomas  # as telas em inglês e espanhol: nada em português, nada cortado
python3 teste/atualizacao.py  # GitHub simulado, aceite, integridade dos pacotes e recuperação da instalação
python3 teste/bandeja.py   # fechar, reabrir, começar sem a janela e sair, nos dois motores, com Xvfb, python-xlib e dbus-run-session
python3 teste/unidade.py   # o caderno: numerar, aplicar o que o Claude devolve, migrar o estado antigo
python3 teste/perfil_temporario.py  # isolamento e limpeza da prévia ao fechar e reiniciar
python3 teste/relatorio.py # modelos de rotinas, itens com fonte e links
python3 teste/historicos_ia.py # leitura local dos históricos do Codex e do Gemini
python3 teste/projetos_ia.py # associação por pasta, caminhos usados e menções a revisar
python3 teste/wsl.py       # históricos fictícios de várias distribuições e caminhos do Windows
python3 teste/comandos_projeto.py  # caminhos em comandos PowerShell, CMD e shell do Linux
python3 teste/agentes.py   # escolha de agente, programas simulados, API e validação de respostas
python3 teste/pesquisa.py  # buscas paginadas, lotes de mensagens, fontes, limites e troca de agente
python3 teste/pesquisa_agente.py  # instruções, formato, cancelamento de processos e conexões
python3 teste/sessoes.py   # continuidade entre perguntas, esforço, Parar e Nova conversa
python3 teste/sessao_claude.py  # troca de mensagens com um CLI simulado em modo contínuo
python3 teste/contagens.py # trechos, unidades, totais, duplicatas, parciais e conflitos
python3 teste/tela.py      # a tela dentro do Slack: abrir, sair da frente, o que se faz nela, recarregar e fechar
python3 teste/tela.py --abas  # a tela como uma aba do Slack: voltar, avançar, o ícone aceso e a reserva sem ela
python3 teste/ponta.py     # ponta a ponta (~4 min): ritmo, caderno, limite do plano, modo líder, busca, agendar, lembrete, chat
```

O `ponta.py` roda a ponte de verdade com os tempos do ritmo encurtados
(`FIO_RITMO_ESCALA`) e conta as chamadas ao Claude falso (`FAKE_CLAUDE_LOG`): por
exemplo, uma rajada de 8 mensagens tem que dar **uma** leitura só.
`/_injetar` no Slack falso põe uma mensagem de outra pessoa "agora".

O Slack de mentira tem seções, arquivos (imagem, PDF, planilha), reações, app,
mensagem editada e aceita enviar arquivos, reagir, editar, apagar e marcar como
lida (`/_enviadas` mostra o que o Fio mandou). Os testes usam um **Claude de
mentira** (`teste/claude-falso/claude`, respostas de roteiro) para não gastar o
limite do plano; `CLAUDE_REAL=1 teste/rodar.sh` usa o de verdade. O `lembrete` e o
app do Slack também são de mentira (`teste/bin-falso`): *Lembrar* e *Abrir no Slack*
não saem do teste. O `pgrep` de lá nunca acha o Slack, para *Fechar e reabrir o Slack*
não fechar o Slack de verdade. Os prints e o `teste/interface.py` abrem a janela sem
moldura (`FIO_MOLDURA=0`), igual em qualquer desktop.

## Precisa de

- **Linux** com o GTK 4 e o WebKitGTK 6.0 para o Python (o instalador mostra o
  comando da sua distro): Arch, Fedora 39+, Ubuntu 24.04+, Debian 13+. Wayland
  ou X11.
- **O app do Slack**: pacote da distro (deb, rpm, AUR), snap ou flatpak.
- Para usar IA, [configure um agente](#escolher-o-agente).
- Opcional: `notify-send` (avisos de tarefas); para as reuniões, o app **Google
  Calendar** do Slack com a sua conta do Google conectada.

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
A versão do agente é o hash do próprio `agent.js`: não há número para subir à mão.
Mudou o arquivo, reabra o Fio e o Slack aberto recebe o agente novo.

### Texto novo na tela

Escreva em português dentro de ``T`…` `` no JavaScript (``T`Olá, ${nome}` ``) ou de `T("…")` no Python
(`T("Olá, {nome}", nome=nome)`) e ponha a tradução em `ui/idiomas/en.js` e `ui/idiomas/es.js`, com a mesma chave
(no JavaScript os valores viram `{0}`, `{1}`…). O `teste/unidade.py` acusa frase sem tradução, valor trocado e
tradução que ninguém usa. Mensagens do `fio.log` e pedidos ao Claude ficam em português.

## Mapa

| arquivo | o que é |
|---|---|
| `fio/cdp.py` | cliente do DevTools (websocket), só biblioteca padrão |
| `fio/pagejs/agent.js` | roda dentro do Slack: botões, menu, lista do topo, leitura pela sessão |
| `fio/tela.py`, `ui/js/dentro.js`, `ui/dentro.css` | a tela do Fio dentro do Slack: a mesma página da janela, e o que muda nela lá |
| `fio/bridge.py` | a ponte: lê o Slack, chama o Claude, guarda e avisa |
| `fio/pendencias.py` | quem espera você, promessas e prazos no texto, esperando dos outros (sem Claude) |
| `fio/claude.py` | instruções, formatos de resposta, filtro de segredos e chamada ao Claude Code |
| `fio/agentes.py` | escolha do agente, Codex CLI, Gemini CLI e API compatível com Chat Completions |
| `fio/sessoes.py` | sessões por tela, esforço por pergunta e histórico em memória |
| `fio/sessao_codex.py`, `fio/sessao_claude.py` | processos locais que recebem várias rodadas por conversa |
| `fio/entregas.py` | seleção de tarefas de outras conversas e conferência das provas de entrega |
| `fio/caderno.py` | o caderno de cada conversa: aplica o que o Claude devolve, tarefas com número |
| `fio/consulta.py` | perguntas, propostas, busca no Slack e numeração das fontes |
| `fio/pesquisa.py` | pesquisas por etapas, paginação, limites, memória e cobertura por projeto |
| `fio/contagens.py` | validação dos trechos e soma das quantidades por projeto e escopo |
| `fio/acoes.py` | "Pedir ao Claude": o que ele pode propor, com cada proposta conferida antes do cartão |
| `fio/extras.py` | busca, enviar mais tarde, respostas prontas, "lembrar se ninguém responder" |
| `docs/caderno-ritmo-lider.md` | o contrato entre a ponte e a janela (ritmo, caderno, modo líder, extras) |
| `docs/produtividade.md` | propostas para reduzir esquecimentos e facilitar a revisão de tarefas e relatórios |
| `fio/calendario.py` | suas reuniões, a partir do que o app Google Calendar do Slack mostra |
| `fio/store.py` | estado em `~/.local/share/fio/state.json` |
| `fio/tema.py` | temas Claro e Grafite e integração com o Zed |
| `fio/historico.py` | o que já foi feito e não está no caderno de uma conversa acompanhada |
| `fio/assumidas.py` | o trabalho que te passaram sem marcar, ou que você disse que ia fazer: só oferece acompanhar |
| `fio/itens.py` | os itens de uma tarefa: marcar, ordenar, reescrever e tirar |
| `fio/pessoais.py` | validação de tarefas locais e da mensagem de origem |
| `fio/rotinas.py` | rotinas: que dia cai cada uma, o aviso na hora, a thread do dia e a mensagem escrita a pedido |
| `fio/projetos.py` | associação de pedidos e commits a cada projeto e leitura dos históricos do Claude Code |
| `fio/historicos_ia.py` | leitura dos históricos locais do Codex CLI e Gemini CLI |
| `fio/wsl.py` | localização das distribuições e conversão de caminhos entre Linux e Windows |
| `fio/comandos_projeto.py` | leitura dos caminhos em comandos registrados nas conversas |
| `fio/idioma.py` | idioma dos avisos, erros e bandeja; lê os mesmos dicionários da janela |
| `fio/chat.py` | o chat: ler ao vivo, imagens, enviar com arquivos, reagir, editar, apagar, baixar |
| `fio/app.py` | instância única no Linux, seleção da janela e WebKit |
| `fio/bandeja.py` | ícone da bandeja e menu do Linux via StatusNotifierItem e D-Bus |
| `fio/janela_electron.py`, `fio/janela.cjs`, `fio/preload.cjs` | janela opcional para monitores de alta frequência, ligada ao Python por pipes |
| `ui/index.html`, `ui/fio.css` | estrutura da janela, navegação e estilos comuns |
| `ui/pendencias.css`, `ui/conversa.css`, `ui/pessoas.css`, `ui/preferencias.css` | estilos das áreas de trabalho |
| `ui/js/idioma.js`, `ui/idiomas/` | idioma da janela: a chave de cada texto é a frase em português; um dicionário por idioma |
| `ui/js/base.js` | estado, ícones, emojis, texto do Slack → HTML, pendências |
| `ui/js/emojis.js` | nomes de emoji que o seletor não mostra (seções e mensagens do Slack usam) |
| `ui/js/lateral.js` | barra de cima, lateral (seções do Slack) e barra de baixo |
| `ui/js/chat.js` | mensagens, caixa de escrever, anexos, @menção, emojis, menus |
| `ui/js/rascunhos.js` | gravação por conversa e por thread, revisão de rascunhos e agendadas |
| `ui/js/inicio.js` | linha do dia, lista, conflitos de horário, tempo livre e sugestão local |
| `ui/js/horarios.js` | limites do dia, segundo fuso e preferências de exibição |
| `ui/js/pessoais.js` | editor, foco diário e vínculo com a mensagem |
| `ui/js/agora.js` | fila unificada, quadros por conversa com as etapas, filtros, detalhes, conclusão e histórico |
| `ui/js/concluidas.js` | as concluídas, com o mesmo cartão das abertas |
| `ui/js/porprojeto.js` | os quadros por projeto e a mudança de projeto na mão |
| `ui/js/pessoafiltros.js` | a ficha de alguém: filtros, projeto e resumo |
| `ui/js/itens.js` | o cartão aberto de um trabalho e os itens dele: marcar, arrastar, adicionar |
| `ui/js/adiados.js` | escolha de data, retorno, avisos de prazo e adiamento em lote |
| `ui/js/telas.js` | navegação, fechar o dia, seu jeito, ajustes, boas-vindas |
| `ui/js/painel.js` | painel da direita (thread, Claude, detalhes, hoje) e a paleta |
| `ui/js/agentes.js` | escolha do agente, modelo e endereço da API |
| `ui/js/equipe.js` | Pessoas, pendências por contato e modo líder |
| `ui/js/rotinas.js`, `ui/rotinas.css` | rotinas: lista, a de hoje com a caixa de escrever e o editor |
| `ui/js/direito.js` | botão direito: as ações de conversas, rascunhos, rotinas, pessoas, pendências e mensagens |
| `ui/js/placar.js` | o que aparece na barra do Slack: a conta e a lista, prontas para o `agent.js` desenhar |
| `ui/js/consulta.js` | "Pedir ao Claude": o botão da barra, o diálogo e a resposta com as fontes |
| `ui/js/acoes.js` | "Pedir ao Claude": os cartões do que ele propõe, o clique que grava e o desfazer |
| `ui/js/extras.js` | busca nas mensagens, enviar mais tarde, respostas prontas, "lembrar se ninguém responder" |
| `ui/js/eventos.js` | cliques, digitação, arrastar e soltar, respostas do app |
| `slack/manifest.json.ref` | o caminho "app no workspace" — **não usado** (pedia aprovação do admin) |
