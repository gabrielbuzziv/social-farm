# Desenvolvimento

## Como o código está dividido

A tela é React com [Vite](https://vite.dev) e React Router. O servidor é Hono e roda dentro do próprio Vite, no mesmo processo e na mesma porta. Editar qualquer um dos dois lados atualiza o painel sem reiniciar.

| Pasta | O que tem |
| --- | --- |
| `src/pages/`, `src/components/` | Tela. Os endereços e o que cada um carrega ficam em `src/routes.tsx` |
| `src/server/` | Banco, TikTok, arquivos, aparelhos e fila de sessões. Só o Node abre estes arquivos |
| `src/lib/`, `src/schemas/` | Funções puras e regras que os dois lados usam |

- **Ler**: cada página busca os próprios dados em `/api/telas/…`, montados em `src/server/screens.ts`.
- **Gravar**: o componente chama a função de `src/lib/actions.ts`, que executa a de mesmo nome em `src/server/actions.ts`. Quando dá certo, a página busca os dados de novo.

## Interface e formulários

A interface usa [shadcn/ui](https://ui.shadcn.com). Os componentes ficam em `src/components/ui/` e as cores em `src/globals.css`. Para trazer outro componente ou um [bloco pronto](https://ui.shadcn.com/blocks):

```bash
pnpm shadcn add login-03
```

Responda `n` quando ele perguntar se deve substituir um arquivo, porque alguns componentes têm ajustes deste painel. Blocos com barra lateral, como o `dashboard-01`, são páginas inteiras: aproveite o conteúdo, já que a barra vem do `src/pages/layout.tsx`.

Os formulários usam React Hook Form e as regras são do Zod. Cada regra é escrita uma vez, em `src/schemas/`, com a mensagem que aparece embaixo do campo, e vale na tela e no servidor.

| Arquivo | O que valida |
| --- | --- |
| `persona.ts` | Persona nova, edição e fotos |
| `account.ts` | @ ou link do perfil |
| `warmup.ts` | Aquecimento registrado na tela ou pela API, e a regra de aquecimento |
| `iphone.ts` | Sessão no celular |
| `device.ts` | Aparelho e as contas dele |
| `schedule.ts` | Aquecimento agendado |

Para criar um formulário:

1. Escreva o esquema em `src/schemas/`.
2. Crie a ação em `src/server/actions.ts` e acrescente a linha dela em `src/lib/actions.ts`. Comece por `validate(esquema, dados)`. Se só o servidor puder achar o erro, devolva `failure('mensagem', 'campo')` e ele aparece no campo certo.
3. Monte a tela com `useActionForm`, `DialogForm` e os campos de `src/components/form/`. O exemplo mais curto está em `src/components/link-account.tsx`.

## O que está marcado como "Em breve"

O agendamento de postagens ainda não existe, mas já tem lugar na tela. O selo e o botão ficam em `src/components/soon.tsx`: procure por `SoonTag` e `SchedulePost` para achar cada ponto a ligar.

| Onde | O que entra |
| --- | --- |
| **Hoje**, em **Prontas para postar** | As postagens do dia |
| **Agenda** | A postagem no dia marcado. As vagas tracejadas são o `EmptySlot` de `src/components/agenda-grid.tsx` |
| Cartão da conta aquecida, na página da persona | O agendamento já com a conta escolhida |

## Aquecimento agendado

Não há processo à parte: `vite.config.ts` chama `runSchedules`, de `src/server/scheduler.ts`, quando o painel abre e a cada 30 segundos. Isso só acontece com `UGC_PAINEL`, que `scripts/painel.mjs` define em `pnpm dev` e `pnpm start`. Testes e um `vite` avulso não abrem sessões.

Cada horário que chega vira uma linha em `schedule_runs`:

| Situação | Quando |
| --- | --- |
| `waiting` | O celular não respondeu ou está ocupado. Tenta de novo a cada conferência |
| `running` | A fila abriu, pelo mesmo `startBatch` de **Aquecer contas** |
| `done`, `failed` | A fila terminou. Se a pessoa retomar a fila, volta para `running` |
| `missed` | Não começou em `LATE_LIMIT_MINUTES` |
| `skipped` | Ninguém podia aquecer ou a pessoa parou a fila |

As contas são escolhidas na hora, com a regra de `phoneAccount`, mais `scheduleReason`, que deixa de fora as já aquecidas. `phoneBusy`, em `src/server/iphone-runner.ts`, é o único lugar que diz se o celular está livre.

Para testar sem esperar o relógio nem tocar no celular, passe `now`, `start`, `checkDevice` e `notify` para `runSchedules`, como em `src/server/scheduler.test.ts`.

## iPhone e Android

A fila e a ponte (`scripts/iphone-session.mjs`) falam um só vocabulário, o do `iph`. `src/server/device-command.ts` escolhe quem responde: o próprio `iph` ou `scripts/android.mjs`, que devolve o mesmo JSON usando o [agent-device](https://github.com/callstack/agent-device) e o adb. As diferenças de nomes entre os apps do iPhone e do Android ficam em `scripts/android-tree.mjs`.

Para testar os comandos sem abrir uma sessão:

```bash
adb devices
node scripts/android.mjs --serial SERIAL read
```

## Atualização pela tela

O botão **Atualizações** compara a `main` deste Mac com a do GitHub. Cada PR aparece para todo mundo assim que entra na `main`, com o título dela sem o prefixo (`feat(ui): refina o visual` vira "Refina o visual"). Escreva o título pensando em quem usa o painel. PR aberta não aparece.

| Arquivo | O que faz |
| --- | --- |
| `src/server/update.ts` | Consulta o GitHub, lista as mudanças e diz o que impede a atualização |
| `scripts/painel.mjs` | Abre o Vite em `pnpm dev` e `pnpm start`; fecha e reabre quando a tela pede |
| `scripts/atualizar.mjs` | Com o painel fechado, traz os arquivos, instala as dependências e volta atrás se falhar |

O botão só atualiza na branch `main`, sem commits próprios e sem fila de sessões ativa. Se `src/server/db.ts` mudou, o banco é copiado antes para `data/ugc-antes-da-atualizacao.db`.

## Verificação

```bash
pnpm typecheck
pnpm test
pnpm build
```

Para testar sem mexer nos seus dados, use outra pasta: `UGC_DATA_DIR=/tmp/ugc-teste pnpm dev`.
