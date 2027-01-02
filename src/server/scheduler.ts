import { addDays } from '@/lib/dates'
import { formatTime } from '@/lib/format'
import { type PhoneBatch, scheduleReason } from '@/lib/iphone'
import { type Result, failure, success } from '@/lib/result'
import { LATE_LIMIT_MINUTES, type Schedule, type ScheduleRun, occurrencesBetween } from '@/lib/schedule'
import { checkPhone, findBatch, latestBatch, phoneAccount, phoneBusy, startBatch, stopped } from '@/server/iphone-runner'
import { notifyMac } from '@/server/notify'
import {
  type RunUpdate, getSchedule, getScheduleRun, listRunsOfBatches, listSchedules, listWaitingRuns, reachSchedule, updateScheduleRun,
} from '@/server/store'
import { type WarmupOverview, byDeadline, listWarmups } from '@/server/warmup-overview'

/** Quem abre o painel depois de dias só fica sabendo do que perdeu desde ontem. */
const LOOKBACK_DAYS = 2
/** Folga entre duas conferências. Acima disso, o Mac dormiu. */
const AWAKE_GAP_MS = 2 * 60_000

const NOTHING_TO_RUN = 'Nenhuma conta podia aquecer neste horário.'

export interface SchedulerTools {
  now?: Date
  start?: typeof startBatch
  checkDevice?: typeof checkPhone
  notify?: (text: string) => void
}

interface SchedulerState {
  busy: boolean
  lastCheck: number | null
  /** Horários cujo celular não respondeu e a pessoa já foi avisada. */
  warned: Set<number>
}

// Editar o servidor em desenvolvimento reavalia este módulo; o global guarda o que não pode recomeçar.
const globalState = globalThis as typeof globalThis & { ugcScheduler?: SchedulerState }
const state = (globalState.ugcScheduler ??= { busy: false, lastCheck: null, warned: new Set() })

const message = (error: unknown): string => (error instanceof Error ? error.message : 'A fila não começou.').slice(0, 500)

const nameOf = ({ dueAt }: ScheduleRun): string => `O aquecimento das ${formatTime(dueAt)}`

/** Quem pode aquecer agora. Quem perde o progresso antes vai na frente, como em Hoje. */
const eligible = ({ ids }: Schedule): WarmupOverview[] =>
  listWarmups().warmups
    .filter((warmup) => ids.includes(warmup.account.id) && !scheduleReason(phoneAccount(warmup).reason, warmup.assessment.state === 'warm'))
    .toSorted(byDeadline)

const outcomeOf = (batch: PhoneBatch): RunUpdate => {
  const { jobs } = batch
  const done = jobs.filter(({ status }) => status === 'done').length
  const counts = { batchId: batch.id, done, total: jobs.length, detail: '' }
  if (batch.active) return { ...counts, status: 'running' }
  if (done === jobs.length) return { ...counts, status: 'done' }
  if (stopped(batch)) return { ...counts, status: 'skipped', detail: 'Você parou a fila.' }
  const problem = jobs.find(({ status, detail }) => status !== 'done' && detail)
  return { ...counts, status: 'failed', detail: problem ? `@${problem.handle}: ${problem.detail}` : 'A fila parou antes do fim.' }
}

const launch = async ({ minutes, maxMinutes, prompt, agent }: Schedule, accounts: WarmupOverview[], start: typeof startBatch): Promise<RunUpdate> =>
  outcomeOf(await start(accounts.map(({ account }) => account.id), minutes, prompt, maxMinutes ?? undefined, agent))

/** Basta um aparelho responder: a fila deixa de lado as contas dos que não respondem. Devolve o problema, ou vazio. */
const deviceProblem = async (accounts: WarmupOverview[], checkDevice: typeof checkPhone): Promise<string> => {
  const devices = new Map(accounts.flatMap(({ device }) => (device ? [[device.id, device]] : [])))
  let problem = ''
  for (const device of devices.values()) {
    try {
      await checkDevice({ device })
      return ''
    } catch (error) {
      problem ||= message(error)
    }
  }
  return problem
}

/** Atualiza o que estava rodando quando a fila termina, ou volta a rodar depois de retomada. */
const followBatches = (latest: PhoneBatch | null, notify: (text: string) => void): void => {
  for (const run of listRunsOfBatches(latest?.id ?? '')) {
    const batch = run.batchId === latest?.id ? latest : findBatch(run.batchId ?? '')
    const outcome: RunUpdate = batch
      ? outcomeOf(batch === latest ? batch : { ...batch, active: false })
      : { status: 'failed', detail: 'A fila não foi encontrada.' }
    if (outcome.status === run.status && outcome.done === run.done && outcome.detail === run.detail) continue
    updateScheduleRun(run.id, outcome)
    if (run.status !== 'running' || outcome.status !== 'failed') continue
    notify(`${nameOf(run)} ${outcome.done ? `terminou com ${outcome.done} de ${outcome.total} contas` : 'falhou'}. ${outcome.detail}`)
  }
}

/** Começa um horário que esperava, ou explica por que ele continua esperando. */
const tryRun = async (
  id: number, gap: string, { now, start, checkDevice, notify }: Required<SchedulerTools>,
): Promise<void> => {
  // Conferir o celular e abrir uma fila levam segundos: nesse tempo a pessoa pode ter editado, pausado ou excluído o agendamento.
  const read = (): { run: ScheduleRun; schedule: Schedule } | null => {
    const run = getScheduleRun(id)
    const schedule = run?.status === 'waiting' ? getSchedule(run.scheduleId) : null
    return run && schedule && { run, schedule }
  }
  const waiting = read()
  if (!waiting) return
  const { run, schedule } = waiting
  const keepWaiting = (detail: string): void => {
    if (read()) updateScheduleRun(id, { status: 'waiting', detail })
  }

  const busy = phoneBusy()
  if (now.getTime() - run.dueAt * 1000 > LATE_LIMIT_MINUTES * 60_000) {
    const detail = busy || run.detail || gap || 'O horário passou.'
    updateScheduleRun(id, { status: 'missed', detail })
    return notify(`${nameOf(run)} não rodou. ${detail}`)
  }
  if (busy) return keepWaiting(busy)

  const accounts = eligible(schedule)
  if (accounts.length === 0) return updateScheduleRun(id, { status: 'skipped', detail: NOTHING_TO_RUN })

  const problem = await deviceProblem(accounts, checkDevice)
  if (problem) {
    // Um aviso só: a conferência se repete a cada 30 segundos.
    if (read() && !state.warned.has(id)) notify(`${nameOf(run)} está esperando. ${problem}`)
    state.warned.add(id)
    return keepWaiting(problem)
  }
  if (!read()) return
  try {
    updateScheduleRun(id, await launch(schedule, accounts, start))
  } catch (error) {
    // A pessoa começou outra coisa no celular nesse meio-tempo.
    const taken = phoneBusy()
    if (taken) return keepWaiting(taken)
    updateScheduleRun(id, { status: 'failed', detail: message(error), total: accounts.length })
    notify(`${nameOf(run)} não começou. ${message(error)}`)
  }
}

const check = async (tools: Required<SchedulerTools>): Promise<void> => {
  const { now, notify } = tools
  const gap = state.lastCheck === null
    ? 'O painel estava fechado.'
    : now.getTime() - state.lastCheck > AWAKE_GAP_MS ? 'O Mac estava dormindo.' : ''
  state.lastCheck = now.getTime()

  const nowSeconds = Math.floor(now.getTime() / 1000)
  for (const schedule of listSchedules()) {
    if (!schedule.enabled) continue
    const since = new Date(Math.max(schedule.checkedAt * 1000, addDays(now, -LOOKBACK_DAYS).getTime()))
    // Depois de horas parado, só o horário mais recente ainda faz sentido.
    const due = occurrencesBetween(schedule, since, now).at(-1)
    reachSchedule(schedule.id, due ? due.getTime() / 1000 : null, nowSeconds)
  }

  followBatches(latestBatch(), notify)
  for (const { id } of listWaitingRuns()) await tryRun(id, gap, tools)
}

/** Registra os horários que chegaram, acompanha as filas e abre a próxima. O painel chama a cada 30 segundos. */
export const runSchedules = async (
  { now = new Date(), start = startBatch, checkDevice = checkPhone, notify = notifyMac }: SchedulerTools = {},
): Promise<void> => {
  // Abrir uma fila demora alguns segundos. Duas conferências juntas abririam o mesmo horário duas vezes.
  if (state.busy) return
  state.busy = true
  try {
    await check({ now, start, checkDevice, notify })
  } finally {
    state.busy = false
  }
}

/** Roda agora um horário perdido ou que falhou. */
export const retryRun = async (id: number, start: typeof startBatch = startBatch): Promise<Result<null>> => {
  const run = getScheduleRun(id)
  const schedule = run && getSchedule(run.scheduleId)
  if (!schedule) return failure('Esse agendamento não existe mais.')
  const busy = phoneBusy()
  if (busy) return failure(`${busy} Espere terminar ou pare a fila.`)
  if (state.busy) return failure('O painel está conferindo o celular. Tente de novo em instantes.')
  state.busy = true
  try {
    const accounts = eligible(schedule)
    if (accounts.length === 0) return failure('Nenhuma conta deste agendamento pode aquecer agora.')
    updateScheduleRun(id, await launch(schedule, accounts, start))
    return success(null)
  } catch (error) {
    return failure(message(error))
  } finally {
    state.busy = false
  }
}

/** Para os testes começarem como um painel recém-aberto. */
export const resetScheduler = (): void => {
  state.busy = false
  state.lastCheck = null
  state.warned.clear()
}
