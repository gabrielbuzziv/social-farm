# Sessões no celular

Este guia vale para iPhone e Android. As diferenças do Android estão em [Sessões no Android](android.md).

Prepare a IA e o iPhone com `pnpm configurar`. As sessões usam o GPT, pelo Codex CLI, ou o Claude, pelo Claude Code. Um dos dois basta. Para conectar o outro, rode `pnpm configurar gpt` ou `pnpm configurar claude`. Se o aparelho não responder, confira com `iph doctor`, sempre com a fila parada. Em **Aparelhos**, o iPhone que já vem cadastrado é o padrão do `iph`. Deixe-o desbloqueado, com as contas já conectadas nos respectivos apps e livre para uso exclusivo da fila.

Em **Hoje**, clique em **Aquecer contas**. As que faltam hoje já vêm marcadas. Para aquecer uma só, clique em **Aquecer** no cartão dela, na página da persona. Escolha **GPT** ou **Claude** em **Quem conduz a sessão** e, se precisar, edite o prompt. A escolha vale para a fila inteira, inclusive ao retomar, e aparece marcada na próxima vez. Em **Minutos por conta**, arraste os dois controles da barra ou digite os valores nas pontas. O intervalo precisa ter pelo menos 1 minuto de diferença. O painel sorteia uma duração por conta, incluindo os extremos. A escala aumenta ao chegar ao fim da barra. Para navegar por exatamente 3 minutos em cada conta, marque **Tempo fixo** e escolha `3`.

A fila aceita contas das duas redes e de vários aparelhos na ordem de seleção, uma por vez. O painel escolhe o app e o aparelho pelo cadastro. As contas aquecidas ficam na aba **Aquecidas** da janela e só entram na fila se você as marcar. Contas sem aparelho, pausadas, com aviso recente ou duas sessões no dia ficam indisponíveis. O painel confere as regras novamente a cada troca.

No TikTok, o relógio só começa quando a ponte encontra o @ da conta no cabeçalho do próprio perfil. Ela reconhece o botão **Mudar de conta** ou a combinação de **Editar**, **Menu** e **Privado**. O @ de um vídeo ou da biografia não vale como confirmação.

Com mais de uma conta no mesmo iPhone, a IA troca pelo botão **Mudar de conta**. A lista de contas não entra na leitura da tela, só na captura. Por isso a ponte avisa quando a lista está aberta, e a IA escolhe a conta pelo nome que vê na imagem. Depois de iniciar, a ponte não deixa trocar de conta. Quando o nome do perfil ocupa duas linhas, o TikTok tira o botão da leitura e a seta passa a fazer parte do texto do nome: a ponte toca nesse ponto quando a IA pede **Mudar de conta**.

No Instagram, o nome do perfil aparece no botão do topo e em uma aba abaixo da biografia. Quando a IA toca no nome, a ponte usa o botão do topo, que abre o seletor de contas.

No Instagram, o agente abre o perfil, confere o nome de usuário e só então inicia a contagem. Ele navega pelos Reels, pode buscar temas em Explorar e confere as curtidas no próprio vídeo. Ao fim do tempo, volta ao perfil. Sem a confirmação final da conta, a sessão fica fora do histórico.

Se aparecer **Apresentamos a Meta AI**, o painel tenta fechar a apresentação com um gesto para baixo, sem tocar em **Continuar** nem aceitar os termos. Se a apresentação continuar aberta, a sessão pode ser retomada depois de fechá-la. Um alerta de segurança do Instagram continua bloqueando a conta.

A execução usa a conta conectada no Codex CLI ou no Claude Code deste Mac e consome o limite de uso dela. A IA recebe o perfil, o prompt, as leituras e as capturas do app da sessão para analisar a tela. A ponte em `scripts/iphone-session.mjs` chama o `iph`. A ponte é a única ferramenta da IA, que não recebe terminal nem arquivos. A configuração pessoal do Codex ou do Claude Code não é carregada. O painel não solicita nem salva tokens. A fila roda em um processo separado (`scripts/iphone-worker.mjs`) e continua se você fechar a aba, o painel ou o terminal. Enquanto ela roda, o Mac não dorme sozinho.

O agente pode solicitar até cinco curtidas por conta, uma por autor. Para comentários, revise autor, legenda e texto no painel. O pedido aparece em qualquer tela dele. Sem aprovação em 45 segundos, a sugestão expira. Enquanto uma conta roda, a tela **Hoje** mostra o celular ao vivo, a etapa, o que o agente está fazendo e quantos vídeos já viu. A imagem vem de uma ou duas capturas por segundo do `iph`, só com a aba à vista, e não fica salva. **Parar fila** interrompe a execução e cancela novas tentativas sem desfazer ações já enviadas. O painel só soma sessões concluídas com perfil e tempo verificados. Os números de vídeos e curtidas vêm do relatório do agente. O histórico fica no SQLite e os arquivos de trabalho em `data/iphone/`.

## Quando uma conta falha

Quando aparece uma tela diferente, a IA compara a imagem com os controles disponíveis e escolhe outro caminho para chegar ao perfil, aos vídeos ou à conferência final. Em janelas opcionais, pode usar **Pular** ou **Agora não**. A ponte confere se a tela mudou e bloqueia a repetição do mesmo toque sem efeito. O agente deve deixar de lado uma ação opcional que falhou e seguir a sessão.

Se a IA não encontrar uma saída segura ou tentar três caminhos diferentes sem avançar, ela registra o obstáculo e o que tentou. A fila fornece esse histórico na próxima tentativa. Login, captcha, restrições e divergência de conta interrompem o fluxo.

Quando uma sessão termina incompleta por qualquer motivo que não seja uma restrição, a fila tenta de novo após 3 segundos e, se necessário, após mais 8 segundos. O painel mostra o motivo, o horário da próxima tentativa e as falhas anteriores em **Atividade**. A espera não conta como navegação. Se a sessão já começou, a fila só tenta de novo com a conversa salva e volta a conferir o perfil antes de religar o relógio. Se as três tentativas falharem, a conta fica pendente e a fila segue para a próxima.

Antes de cada tentativa, a fila confere se o aparelho responde. Se o iPhone demorar a ler a tela, a fila abre o app da sessão e lê de novo. Se a leitura continuar sem resposta, o motivo aparece como **não leu a tela**: reinicie o iPhone. Sem o aparelho ou sem conexão com a IA, ela espera 3 segundos, 30 segundos e 2 minutos. Se o aparelho não voltar, a fila deixa de lado as outras contas dele e segue para as dos demais aparelhos. Sem a IA, a fila para, porque todas falhariam.

Um perfil divergente, um aviso de segurança, o limite de uso da IA ou um erro desconhecido param a fila inteira. Comunicados do app que não impedem o uso, como o de que um Reel foi compartilhado no Facebook, não contam como aviso. A opção **Retomar** ignora as contas já concluídas.

**Log do agente** mostra o que o agente disse e cada ferramenta que chamou. Se a fila parar antes do fim, **Retomar** continua a mesma conversa com a IA, com o relógio de onde parou, e segue para as contas que faltam. Depois de 2 horas, a conta interrompida recomeça do zero. Contas com aviso do app não são retomadas. As conversas, com as capturas de tela, ficam no histórico do Codex ou do Claude Code deste Mac. Se a fila nem começar, veja `fila.log` na pasta da primeira conta, em `data/iphone/`.

## Registrar por um agente ou script

Use `"platform": "instagram"` para o Instagram. O valor `"tiktok"` é o padrão quando o campo é omitido. Execute o comando neste Mac com o painel aberto.

```bash
curl -X POST http://127.0.0.1:4477/api/aquecimentos -H 'content-type: application/json' -d '{
  "platform": "instagram",
  "handle": "@nomedaconta",
  "startedAt": "2026-12-28T13:00",
  "minutes": 15,
  "videosWatched": 20, "videosPartial": 6, "likes": 8, "comments": 1, "follows": 2, "saves": 4,
  "searches": "receitas rápidas, organização da casa",
  "notes": "O que foi feito, com os perfis",
  "warning": ""
}'
```

`handle`, `startedAt` e `minutes` são obrigatórios. Use `videosWatched` para vídeos vistos até o fim e `videosPartial` para os vistos em parte. Conte cada reprodução em apenas uma categoria e ignore itens pulados ou sem reprodução confirmada. Repetir a mesma conta e horário devolve 409 e não duplica. Um dado inválido devolve 400 e a mensagem começa pelo nome do campo, como `likes: Use zero ou mais.`
