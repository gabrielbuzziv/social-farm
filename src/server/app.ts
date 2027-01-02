import { type Context, Hono } from 'hono'
import { decodeArguments } from '@/lib/action-body'
import { readPeriod, readWeek, toDays } from '@/lib/filters'
import type { Result } from '@/lib/result'
import * as actions from '@/server/actions'
import { postWarmup } from '@/server/routes/aquecimentos'
import { getPhone, getPhoneLog, getPhoneScreen, postPhone } from '@/server/routes/iphone'
import { getMedia } from '@/server/routes/media'
import { postSync } from '@/server/routes/sync'
import {
  accountsScreen, agendaScreen, devicesScreen, panelScreen, performanceScreen, personaPerformanceScreen, personaScreen, todayScreen,
} from '@/server/screens'

/** O painel chama de tempos em tempos enquanto está aberto. Veja `vite.config.ts`. */
export { runSchedules } from '@/server/scheduler'

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])

const reject = (status: number, error: string): Response => Response.json({ error }, { status })

const screen = (data: object | null): Response => (data ? Response.json(data) : reject(404, 'Não encontrado.'))

const paramsOf = ({ req }: Context): URLSearchParams => new URL(req.url).searchParams

const daysOf = (context: Context): number | null => toDays(readPeriod(paramsOf(context)))

export const app = new Hono()

// Um site malicioso pode apontar o próprio domínio para 127.0.0.1; o endereço pedido denuncia a troca.
app.use(async ({ req }, next) => {
  if (!LOCAL_HOSTS.has(new URL(req.url).hostname)) return reject(403, 'Acesso local necessário.')
  await next()
})

app.get('/api/telas/painel', () => screen(panelScreen()))
app.get('/api/telas/hoje', () => screen(todayScreen()))
app.get('/api/telas/contas', () => screen(accountsScreen()))
app.get('/api/telas/agenda', async (context) => screen(await agendaScreen(readWeek(paramsOf(context)))))
app.get('/api/telas/desempenho', (context) => screen(performanceScreen(daysOf(context))))
app.get('/api/telas/personas/:id', ({ req }) => screen(personaScreen(req.param('id'))))
app.get('/api/telas/personas/:id/desempenho', (context) => screen(personaPerformanceScreen(context.req.param('id'), daysOf(context))))
app.get('/api/telas/aparelhos', async () => screen(await devicesScreen()))

/** Muda quando o painel fecha e abre de novo; a tela usa para saber que a atualização terminou. */
app.get('/api/processo', () => Response.json({ pid: process.pid }))

/** Toda função exportada por `actions.ts` fica disponível aqui, só para as páginas do próprio painel. */
app.post('/api/acoes/:name', async ({ req }) => {
  if (req.header('sec-fetch-site') !== 'same-origin') return reject(403, 'Origem não permitida.')
  const name = req.param('name')
  if (!Object.hasOwn(actions, name)) return reject(404, 'Essa ação não existe.')
  const action = actions[name as keyof typeof actions] as (...args: unknown[]) => Promise<Result<unknown>>
  return Response.json(await action(...decodeArguments(await req.raw.formData())))
})

app.post('/api/aquecimentos', ({ req }) => postWarmup(req.raw))
app.get('/api/iphone', ({ req }) => getPhone(req.raw))
app.get('/api/iphone/tela', ({ req }) => getPhoneScreen(req.raw))
app.get('/api/iphone/log/:id', ({ req }) => getPhoneLog(req.raw, req.param('id')))
app.post('/api/iphone', ({ req }) => postPhone(req.raw))
app.post('/api/sync', ({ req }) => postSync(req.raw))
app.get('/media/:name', ({ req }) => getMedia(req.param('name')))
