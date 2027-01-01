# Como reduzir esquecimentos no Fio

## Por onde eu começaria

**Mostrar o que mudou desde a última vez que a pessoa abriu uma tarefa.**
Depois de uma reunião, é comum precisar reler uma conversa inteira para descobrir
que o prazo mudou ou que alguém já respondeu. O Fio já conhece a tarefa, a
mensagem de origem, os itens novos e as evidências de conclusão.

Minha primeira proposta é uma linha no detalhe da tarefa, também na tela integrada.
Se alguém mudou o combinado de sexta para segunda, mostrar as duas datas, quem
pediu a mudança e o trecho que sustenta a nova data. Um clique abre a mensagem.
Se a pessoa definiu o prazo manualmente, oferecer **Usar nova data** e **Manter meu prazo**.
Uma leitura inconclusiva mantém o prazo existente.

Para validar, usar três conversas fictícias com a mesma mudança de prazo.
Na primeira, a mudança é explícita. Na segunda, a pessoa apenas pergunta se
pode entregar na segunda. Na terceira, alguém desmente a mudança em outra thread.
Só a primeira deve oferecer a troca sem ressalvas. Reabrir a tarefa depois da
decisão deve preservar a escolha e evitar repetir o aviso.

## Outras melhorias em ordem de prioridade

1. **Revisar compromissos sem prazo ao fechar o dia.** Mostrar até três itens
   sem data, começando pelos que já passaram por vários fechamentos. A pessoa
   pode marcar quando rever, manter sem prazo ou concluir. Uma data de revisão
   deixa a entrega original intacta. Evitar repetir itens já adiados ou em foco.
2. **Explicar quem pode destravar uma entrega.** Em Pessoas, ligar uma espera
   à tarefa correspondente quando houver uma fonte clara. Por exemplo, a revisão
   da página de preços depende do arquivo que outra pessoa prometeu. Oferecer
   um lembrete pessoal para conferir depois. Com duas entregas possíveis,
   mostrar a conversa e deixar a escolha com o usuário.
3. **Conferir a origem dos tópicos do relatório.** Ao lado do editor, permitir
   abrir o commit, o pedido local ou a mensagem que sustenta cada tópico.
   Tirar um fato da seleção deve removê-lo na próxima geração. Os caminhos
   locais e as notas de conferência ficam fora do texto para o cliente.

## O que manter sob controle da pessoa

- A IA pode procurar evidências, organizar pendências e preparar rascunhos.
  Publicar, reagir, editar, apagar ou agendar exige uma ação explícita da pessoa.
- A visão da equipe deve ajudar a decidir onde intervir. Contagens de mensagens
  e horas online dizem pouco sobre uma entrega. Evitaria pontuações individuais.
- Validar primeiro com dados fictícios e sem conta conectada. Conferir se a
  pessoa chega à fonte, entende a mudança e consegue desfazer uma decisão local.
  Essas verificações dispensam telemetria de conteúdo.
