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

Para criar um formulário:

1. Escreva o esquema em `src/schemas/`.
2. Crie a ação em `src/server/actions.ts` e acrescente a linha dela em `src/lib/actions.ts`. Comece por `validate(esquema, dados)`. Se só o servidor puder achar o erro, devolva `failure('mensagem', 'campo')` e ele aparece no campo certo.
3. Monte a tela com `useActionForm`, `DialogForm` e os campos de `src/components/form/`. O exemplo mais curto está em `src/components/link-account.tsx`.

## O que está marcado como "Em breve"

O agendamento de postagens ainda não existe, mas já tem lugar na tela. O selo e o botão ficam em `src/components/soon.tsx`: procure por `SoonTag` e `SchedulePost` para achar cada ponto a ligar.

| Onde | O que entra |
| --- | --- |
| **Hoje**, em **Prontas para postar** | As postagens do dia |
| **Agenda**, em **Contas na semana** | A postagem no dia marcado. As vagas tracejadas são o `EmptySlot` de `src/components/agenda-grid.tsx` |
| Cartão da conta aquecida, na página da persona | O agendamento já com a conta escolhida |

## iPhone e Android

A fila e a ponte (`scripts/iphone-session.mjs`) falam um só vocabulário, o do `iph`. `src/server/device-command.ts` escolhe quem responde: o próprio `iph` ou `scripts/android.mjs`, que devolve o mesmo JSON usando o [agent-device](https://github.com/callstack/agent-device) e o adb. As diferenças de nomes entre os apps do iPhone e do Android ficam em `scripts/android-tree.mjs`.

Para testar os comandos sem abrir uma sessão:

```bash
adb devices
node scripts/android.mjs --serial SERIAL read
```

## Agenda

Os agendamentos ficam em `schedules`, e cada horário vencido vira uma linha em `schedule_runs`, com o resultado. Não há processo à parte: `vite.config.ts` chama `runSchedules` (`src/server/scheduler.ts`) quando o servidor sobe e a cada 30 segundos, e ela abre a fila com o mesmo `startBatch` do botão **Aquecer contas**.

- O temporizador só liga com `UGC_PAINEL`, que `scripts/painel.mjs` define em `pnpm dev` e `pnpm start`. Testes e um `vite` solto não abrem sessão.
- A tolerância de atraso vem de **Se o horário passar**: 2 minutos em **Pular a execução**, 30 em **Esperar até 30 min** e sem limite em **Esperar o quanto for**. Passou disso, a execução fica como **Perdida**. De vários horários atrasados do mesmo agendamento, só o mais recente ainda pode rodar.
- O motivo da perda vem do intervalo entre duas conferências: na primeira do processo, o painel estava fechado; com mais de 2 minutos sem conferir, o Mac estava dormindo; com a fila em uso, outra fila estava rodando.
- As contas de cada execução são escolhidas na hora, com a mesma regra de `phoneAccount`. Sem nenhuma conta apta, a execução fica como **Não rodou**.
- Os celulares do agendamento ficam em `schedule_devices`, e a conta que foi para um celular fora dessa lista fica de fora. Os perfis escolhidos para um horário ficam em `schedules.time_accounts`, em JSON (`{ "15:00": [3, 4] }`); o horário ausente roda todos. Quem decide é `accountsAt`, em `src/lib/schedule.ts`.
- Para testar a regra sem esperar o relógio, chame `runSchedules({ now, start, notify })`, como em `src/server/scheduler.test.ts`.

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
