# ![Social Farm por Gabriel Buzzi](docs/imagens/social-farm.webp)

<p align="center">
  Painel local de aquecimento para <strong>TikTok</strong> e <strong>Instagram</strong>.<br>
  Veja no Mac quais contas já usou hoje e por quanto tempo.
</p>

<p align="center">
  <strong><a href="#começar">Instalar</a></strong> ·
  <a href="#primeiro-aquecimento">Aquecer</a> ·
  <a href="#sessões-no-celular">iPhone e Android</a> ·
  <a href="#dúvidas-frequentes">Dúvidas</a>
</p>

## Como funciona

**Aquecer uma conta** é usar o perfil para explorar um tema, assistir a vídeos e ler comentários. A Lia, por exemplo, testa aplicativos de estudo. Quando vê várias pessoas perguntando se um aplicativo funciona sem internet, ela já tem uma ideia para o próximo vídeo.

Na Social Farm, uma **persona** reúne os perfis de um criador. A Lia tem um único cadastro, mesmo que publique nas duas redes.

- Em **Hoje**, você vê quais contas falta aquecer. Registre o tempo de uso ou inicie uma sessão com o GPT ou o Claude no iPhone ou no Android.
- Em **Contas**, você liga os perfis de cada persona e confere em que ponto do aquecimento cada um está.
- Em **Agenda**, você marca os dias e horários em que as sessões começam sozinhas e vê a semana de cada conta. Agendar postagens por ali chega em breve.
- Em **Desempenho**, você acompanha os seguidores e os vídeos de perfis públicos do TikTok.
- Em **Aparelhos**, você cadastra os celulares e escolhe quais contas rodam em cada um.

Por enquanto, você cria as contas e publica os vídeos nos próprios aplicativos. [Veja como criar seus perfis](https://gabrielbuzzi.com/farm/presente/).

> **Quer atrair clientes para o seu SaaS com vídeos?**
>
> Gabriel Buzzi ensina a combinar conteúdo orgânico, vídeos de criadores (UGC) e anúncios para divulgar seu produto.
>
> [Conheça o curso **SaaS do Zero à Escala**](https://gabrielbuzzi.com/aplicativos?utm_source=social_farm&utm_medium=referral&utm_campaign=saas_do_zero_a_escala&utm_content=readme) · 883 alunos · 44 aulas

## Começar

O painel roda no **Mac**, sem cadastro. O celular e a IA são opcionais.

### 1. Confira o que está instalado

Você precisa do **Git**, do **Node.js 24 ou mais recente** e do **pnpm**. Para conferir, pressione **⌘ + Espaço**, procure por **Terminal** e abra o aplicativo. Cole o bloco abaixo e pressione **Enter**.

```bash
git --version
node --version
pnpm --version
```

<details>
<summary><strong>Como instalo o que falta?</strong></summary>

1. **Git** — se o Mac oferecer as ferramentas de desenvolvimento, clique em **Instalar**. Se a janela não aparecer e o comando estiver faltando, rode `xcode-select --install`.
2. **Node.js** — [baixe a versão 24 ou mais recente](https://nodejs.org/pt-br/download) e siga as instruções do instalador para macOS.
3. **pnpm** — com o Node.js instalado, execute `npm install -g pnpm` no Terminal.

Abra o Terminal de novo e repita os três comandos para conferir as versões.

</details>

### 2. Baixe o projeto e instale as dependências

Execute este bloco só na primeira vez. Ele cria a pasta `~/social-farm` no seu Mac.

```bash
git clone https://github.com/gabrielbuzziv/social-farm.git ~/social-farm
cd ~/social-farm
pnpm install
```

### 3. Abra o painel

```bash
pnpm dev
```

Na primeira execução, aguarde o download do [yt-dlp](https://github.com/yt-dlp/yt-dlp), que lê os vídeos do TikTok. Quando o endereço aparecer no Terminal, abra **[http://127.0.0.1:4477](http://127.0.0.1:4477)** no navegador do Mac. Na tela **Hoje**, você verá **Nova persona**.

Deixe o Terminal aberto. Para encerrar o painel, pressione **Control + C**. Nas próximas vezes, basta rodar estes dois comandos.

```bash
cd ~/social-farm
pnpm dev
```

## Atualizar

Quando houver novidade, um número aparece em **Atualizações**, no fim da barra lateral. Clique ali, veja o que mudou e escolha **Atualizar agora**. O painel fecha, instala a versão nova e volta sozinho. Seus dados continuam em `data/`.

Se você instalou antes de esse botão existir, encerre o painel com **Control + C** e atualize uma vez pelo Terminal.

```bash
cd ~/social-farm
git pull
pnpm install
pnpm dev
```

## Primeiro aquecimento

1. Clique em **Nova persona**. Preencha **Nome** e informe o `@` ou o link de cada perfil que quiser acompanhar. Clique em **Criar persona**.
2. No celular, entre na conta e anote o horário de início. Procure um assunto do perfil e assista aos vídeos que interessam a você.
3. De volta ao painel, abra **Hoje** e clique em **Registrar** na linha da conta que usou.
4. Ajuste **Começou em**, preencha **Duração (min)** e anote qualquer aviso do aplicativo. Clique em **Registrar aquecimento**.

No exemplo, a Lia usou o Instagram hoje por **12 minutos**, e a conta foi para **Feito hoje**. A do TikTok, com **45 minutos** somados, continua em **Falta aquecer**, porque cada conta tem a própria contagem. Clique no nome dela para ver o histórico.

<picture>
  <source media="(max-width: 600px)" srcset="docs/imagens/hoje-compacto.png">
  <img src="docs/imagens/hoje.png" alt="Tela Hoje com dados fictícios. Em Falta aquecer estão a Lia no TikTok e a Nina no Instagram, cada uma com o botão Registrar. A Lia no Instagram está em Feito hoje e o Rafa no TikTok, em Prontas para postar.">
</picture>

## Sessões no celular

Para automatizar o aquecimento, você precisa de uma conta no GPT, usado pelo [Codex](https://github.com/openai/codex), ou no Claude, usado pelo [Claude Code](https://code.claude.com/docs), e de um celular em português: um iPhone com **iOS 27 ou mais recente** ou um Android. Deixe as contas conectadas nos aplicativos que vai usar.

A IA escolhida pode assistir a vídeos e curtir até cinco por conta. **Comentários exigem sua aprovação** em até 45 segundos. Sem resposta, a sugestão expira.

> TikTok e Instagram podem restringir contas que usam automação. Leia as regras de cada rede. Durante a sessão, a IA escolhida envia à OpenAI (GPT) ou à Anthropic (Claude) o perfil da persona, as instruções e as leituras e capturas de tela do aplicativo.

Conecte o celular por cabo, desbloqueie a tela e abra outra aba do Terminal. O assistente pergunta qual celular você vai usar.

```bash
cd ~/social-farm
pnpm configurar
```

1. Escolha **GPT** ou **Claude**. Confirme a instalação do que estiver faltando: a IA e, conforme o celular, o [iPhone CLI](https://github.com/HyunSeob/iphone-cli) ou o [adb](https://developer.android.com/tools/adb?hl=pt-br). Entre na sua conta da IA quando o navegador abrir. Para conectar a outra depois, rode `pnpm configurar gpt` ou `pnpm configurar claude`.
2. Libere o celular:
   - **iPhone**: toque em **Confiar**, digite o código e ative o **Modo de Desenvolvedor**.
   - **Android**: em **Configurações → Sobre o telefone**, toque 7 vezes em **Número da versão**. Depois ative a **Depuração USB** em **Opções do desenvolvedor** e toque em **Permitir**.
3. Se o assistente parar, siga a instrução na tela e repita `pnpm configurar` até aparecer **Tudo pronto**.
4. No painel, abra **Aparelhos**. Clique em **Adicionar** no celular conectado e marque as contas que rodam nele. O iPhone já vem cadastrado.
5. Abra **Hoje** e clique em **Aquecer contas**. O botão mostra quantas faltam, e elas já vêm marcadas. Para ficar só com as de um aparelho, clique em **Usar só este**.
6. Escolha **GPT** ou **Claude** em **Quem conduz a sessão** e ajuste **Minutos por conta**. Para mudar o tema, clique em **Editar**, ao lado de **Prompt de conteúdo**.
7. Clique em **Aquecer 1 conta**. Deixe o celular desbloqueado e acompanhe a sessão em **Hoje**.

<details>
<summary><strong>Ver exemplo de uma sessão de 10 minutos</strong></summary>

<p align="center">
  <img src="docs/imagens/sessao-celular.png" width="512" alt="Contas fictícias separadas por aparelho, iPhone e Galaxy. A conta da Nina no Instagram está selecionada no Galaxy, com o Claude na condução e Tempo fixo de 10 minutos.">
</p>

</details>

Se você selecionar várias contas, a Farm segue a ordem de seleção, uma por vez. A fila continua mesmo se você fechar a aba ou o Terminal. Para interromper, clique em **Parar fila**. Veja [como resolver falhas e retomar a sessão](docs/iphone.md) e [o que muda no Android](docs/android.md).

### Agendar as sessões

Em **Agenda → Novo agendamento**, escolha os dias da semana, os horários, os celulares e os perfis. Na hora marcada, a Farm abre a fila sozinha, com o mesmo roteiro de **Aquecer contas**. No campo de horário, basta digitar os números: `0930` vira `09:30`, e Enter adiciona. Na aba **Configurações** da janela ficam a IA que conduz, os minutos por conta e o que fazer quando o horário passa.

- O agendamento só roda com o **painel aberto** (`pnpm start`), o **Mac acordado** e o **celular no cabo e desbloqueado**. - Só uma fila roda por vez. Se o horário chegar com outra fila em andamento ou com o Mac dormindo, a execução espera até 30 minutos, espera o quanto for ou é pulada, conforme **Se o horário passar**. O que não rodou aparece como **Perdida**, com o botão **Rodar agora**.
- Conta pausada, com aviso recente, já aquecida ou que já fez 2 sessões no dia fica de fora daquela execução.
- Cada horário pode rodar só alguns perfis: o botão ao lado da hora abre a lista. Sem escolha, o horário roda todos os perfis do agendamento. **Rodar agora** chama todos.
- Com mais de um celular marcado, a fila é uma só e passa por um perfil de cada vez, na ordem em que foram marcados.
- **Pular esta** cancela só a próxima execução. O interruptor pausa o agendamento inteiro.
- Remover um celular em **Aparelhos** exclui os agendamentos que só tinham ele. Os que têm outros celulares continuam com eles.

## Dúvidas frequentes

<details>
<summary><strong>Como adiciono outra conta à mesma persona?</strong></summary>

Abra **Contas** e clique em **Ligar conta**, embaixo do nome da persona. Escolha a rede, informe o `@` ou o link do perfil e confirme em **Ligar conta**.

</details>

<details>
<summary><strong>Quando uma conta fica aquecida?</strong></summary>

Por padrão, a meta é **7 dias diferentes com aquecimento e 100 minutos no total**. Duas sessões de 10 minutos no mesmo dia contam como 1 dia e 20 minutos. Para mudar a meta, abra **Contas → Regra de aquecimento**. Se já aqueceu a conta antes de cadastrá-la, clique em **⋯** na linha dela, em **Contas**, e escolha **Marcar como aquecida**.

A marca **Aquecida** vale só no painel. Você pode publicar antes de atingir a meta. O aquecimento não garante alcance nem evita bloqueios.

</details>

<details>
<summary><strong>O que significam “Esfriou” e “Com aviso”?</strong></summary>

- **Esfriou** indica que a conta passou mais de 7 dias sem atividade, pela regra padrão. A contagem recomeça na próxima sessão. No TikTok, publicações sincronizadas também contam como atividade.
- **Com aviso** indica que houve um aviso registrado nos últimos 3 dias. Confira a mensagem no aplicativo antes de continuar.

</details>

<details>
<summary><strong>Por que só aparecem métricas do TikTok?</strong></summary>

As duas redes têm histórico de aquecimento. Para seguidores e desempenho dos vídeos, a Farm lê apenas **perfis públicos do TikTok**, sem pedir sua senha.

Ao abrir o painel, a Farm consulta as contas de personas ativas se já passaram mais de 6 horas desde a última tentativa. Você também pode clicar em **Atualizar**, em **Desempenho**. A primeira leitura traz até 150 vídeos. Depois, o painel normalmente atualiza os 60 mais recentes. Só há medições nos dias em que o painel lê a conta.

</details>

<details>
<summary><strong>Como interpretar os números dos vídeos?</strong></summary>

- **Período** filtra os vídeos pela data de publicação. Se você escolher **7 dias**, verá as visualizações acumuladas até a última leitura dos vídeos publicados nesses dias.
- **Mediana por vídeo** é o valor central das visualizações em ordem crescente. Um vídeo viral tem menos influência nesse número do que na média.
- **Engajamento** é a soma de curtidas, comentários, compartilhamentos e salvamentos dividida pelo total de visualizações.
- **Selo azul** compara o vídeo com a mediana da conta. Aparece a partir de 2× quando há pelo menos 5 vídeos para comparar.

</details>

<details>
<summary><strong>O painel não abriu. O que faço?</strong></summary>

- Se fechou o Terminal, abra-o e rode `cd ~/social-farm` e depois `pnpm dev`.
- Se o download do leitor do TikTok falhou, confira a conexão com o GitHub e rode `pnpm dev` de novo.
- Se a porta `4477` estiver em uso, veja se a [Social Farm já está aberta](http://127.0.0.1:4477).

</details>

<details>
<summary><strong>Como mudo uma conta de aparelho?</strong></summary>

Abra **Contas** e escolha o aparelho na linha da conta. Para mudar várias de uma vez, edite o celular em **Aparelhos**. Faça isso antes de iniciar a fila: uma fila já iniciada continua no aparelho em que começou.

</details>

## Privacidade

O painel só aceita conexões deste Mac. Ele não pede nem guarda senhas das redes ou credenciais do GPT e do Claude.

Fora das [sessões no celular](#sessões-no-celular), a Farm acessa o TikTok para ler perfis públicos e o GitHub para procurar atualizações do painel, baixar o leitor de vídeos e atualizá-lo a cada 14 dias.

**Para fazer uma cópia de segurança**, pare a fila de sessões, encerre o painel e copie a pasta `data/` inteira para um local seguro. Ela guarda as personas, fotos, métricas e o histórico. O Git ignora essa pasta.

## Desenvolvimento

Para usar a versão compilada, encerre `pnpm dev` e rode `pnpm start`. O endereço é o mesmo.

[Guia de desenvolvimento](docs/desenvolvimento.md) · [Instruções para o Codex](AGENTS.md) · [Licença MIT](LICENSE)
