# Social Farm

Painel local, sem deploy e sem login. Veja o README para o funcionamento.

## Configurar em um computador novo

1. Confira o Node 24 ou mais novo e rode `pnpm install`.
2. Rode `pnpm configurar`. Sem terminal interativo, ele só mostra o primeiro item que falta e o comando. Peça a confirmação do usuário antes de instalar algo, rode o comando e repita até aparecer "Tudo pronto".
3. As sessões usam o GPT (Codex) ou o Claude (Claude Code); um basta. Pergunte qual o usuário quer e rode `pnpm configurar gpt` ou `pnpm configurar claude`. `codex login` e `claude auth login` abrem o navegador e quem entra na conta é o usuário. Nunca peça senha, token ou chave no chat.
4. `pnpm configurar iphone` ou `pnpm configurar android` confere um celular específico. Dá para juntar os dois pedidos: `pnpm configurar claude android`. No iPhone, quem toca em Confiar, digita o código e liga o Modo de Desenvolvedor é o usuário. `iph doctor` devolve em `checks[].user_action` o que falta fazer. No Android, quem ativa a Depuração USB e toca em Permitir também é o usuário. No Windows só há sessões no Android.
5. Rode `pnpm dev` e abra http://127.0.0.1:4477. Os passos 2 a 4 só são necessários para as sessões no celular. Em **Aparelhos**, o usuário marca quais contas rodam em cada celular.

## Regras do código

- Vite 8, React Router 8 (modo data), Hono, Tailwind 4, shadcn/ui, React Hook Form, Zod, `node:sqlite`. Não migre para Next.js. A documentação do React Router está em `node_modules/react-router/docs/`.
- Só o Node abre `src/server/`. Na tela, importe de lá apenas com `import type`; valor importado de lá quebra o navegador.
- Página nova: dados em `src/server/screens.ts`, rota em `src/server/app.ts` e em `src/routes.tsx`. Use `Page` para o título da aba.
- Ação que não passa por `useActionForm` ou `useAction` precisa chamar `revalidate()` de `useRevalidator` para a tela se atualizar.
- `data/` guarda os dados reais do usuário e `outputs/`, as pesquisas dele. O repositório é público: nunca publique essas pastas nem use contas reais em testes e exemplos. Para testar, use outra pasta: `UGC_DATA_DIR=/tmp/ugc-teste`.
- shadcn/ui no estilo `base-nova`, sobre Base UI: use `render={<X />}` no lugar de `asChild`. Link com cara de botão é `LinkButton`: `Button` com `render={<Link />}` vira botão no leitor de tela. Para trazer um componente ou bloco: `yes n | pnpm shadcn add <nome>`. Nunca use `--overwrite`: arquivos de `src/components/ui/` têm ajustes locais, e blocos com barra lateral trazem outro `app-sidebar.tsx`.
- Formulários: esquema em `src/schemas/`, com as mensagens em português; tela com `useActionForm`, `DialogForm` e os campos de `src/components/form/`; ação em `src/server/actions.ts` com `validate(esquema, dados)`, repetida em `src/lib/actions.ts`. Erro que só o servidor acha: `failure('mensagem', 'campo')`. Não valide à mão no componente nem na ação.
- Teste com `iph`, `adb`, `codex` ou `claude`: grave um programa falso com esse nome (`#!/bin/sh` ou `#!/usr/bin/env node`) em uma pasta temporária e ponha a pasta no PATH com `path.delimiter`. `src/test/fake-programs.mjs` impede que o teste chegue ao programa de verdade e faz o falso abrir no Windows.
- Teste de tela: a primeira linha é `// @vitest-environment jsdom`, a segunda `import '@/test/dom'`. Desenhe com `renderAt`. Se usar o banco, defina `UGC_DATA_DIR` com uma pasta temporária antes de importar `@/server/store` e chame `connectPanelServer()` para as ações chegarem ao servidor.
- `src/server/store.ts` é o único arquivo com SQL. `src/lib/metrics.ts` tem só funções puras.
- O TikTok responde 429 com muitas leituras seguidas. Não aumente a concorrência nem os limites de `src/server/sync.ts` sem testar com uma conta de mais de 150 vídeos.
- Mudança de esquema: `CREATE TABLE IF NOT EXISTS` não altera tabelas existentes; acrescente no fim de `MIGRATIONS` em `src/server/db.ts`, copie `data/ugc.db` antes e reinicie o painel (a conexão fica aberta entre recarregamentos).
- Função que ainda não existe aparece com `SoonTag` ou `SchedulePost`, de `src/components/soon.tsx`. A lista está em `docs/desenvolvimento.md`; atualize-a quando ligar uma delas.
- Fila do iPhone: roda em `scripts/iphone-worker.mjs`, um processo solto que abre `src/server/` direto pelo Node, sem o Vite. Nesses módulos, não use `import.meta.env`, `enum` nem import de pasta. Editar a fila só vale para a próxima execução ou retomada. Já a ponte (`scripts/iphone-session.mjs` e o que ela importa) é recarregada a cada tentativa: com a fila ativa, teste numa cópia e troque os arquivos prontos. Não rode `iph doctor` nem `iph setup` com a fila ativa: eles enviam gestos ao iPhone.
- Windows: o que muda entre os sistemas para abrir e encerrar processos fica em `src/server/host.ts`, que a ponte também abre sem o Vite: não importe valores com `@/` nele. Atalho `.cmd` não abre sem um shell: use `agentCommand` para a IA e `scripts/pnpm.mjs` para o pnpm. Todo processo aberto pela fila leva `windowsHide: true`.
- Aparelhos: a fila e a ponte só conhecem os comandos do `iph`. No Android, quem responde é `scripts/android.mjs`, com o mesmo JSON. Trate diferenças de rótulo do app em `scripts/android-tree.mjs`, com um caso em `src/server/android-tree.test.ts`, e não na ponte. `src/server/device-command.ts` e `src/lib/device.ts` são abertos pela ponte sem o Vite: não importe valores com `@/` neles.
- `agent-device` tem versão fixa no `package.json`. Ao atualizar, repita `read`, `tap`, `type` com acentos e `close` em um emulador.
- Atualização pela tela: o que entra na `main` chega a quem usa o painel, com o título da PR como texto da novidade. Dependência nova precisa do `pnpm-lock.yaml` no mesmo commit, senão a instalação falha e o painel volta para a versão anterior. Detalhes em `docs/desenvolvimento.md`.
- IA das sessões: nomes em `src/lib/agent.ts`, comando e leitura da saída em `src/server/iphone-agents.ts`. Ela só pode receber a ponte como ferramenta, sem terminal, arquivos nem a configuração pessoal do usuário.
- Aquecimento: a regra está em `src/lib/warmup.ts`. Depois de aquecer uma conta, registre em `POST /api/aquecimentos` (exemplo em `docs/iphone.md`) só o que foi de fato feito, com avisos do TikTok.
