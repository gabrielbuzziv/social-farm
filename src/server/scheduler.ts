import { nowInSeconds } from '@/lib/dates'
import { formatTime } from '@/lib/format'
import { type PhoneBatch, defaultPrompt } from '@/lib/iphone'
import { type Result, failure, success } from '@/lib/result'
import { type Schedule, type ScheduleRun, LATE_WAIT_MINUTES, accountsAt, joinList, occurrencesBetween, timeOf } from '@/lib/schedule'
import { findBatch, latestBatch, phoneAccount, startBatch } from '@/server/iphone-runner'
import { notifyMac } from '@/server/notify'
import {
  type RunOutcome, deleteScheduleRun, dismissScheduleAlerts, getDevice, getSchedule, getScheduleRun, insertScheduleRun,
  listRunsOfBatches, listSchedules, listWaitingRuns, setScheduleChecked, setScheduleEnabled, setScheduleSkip, updateScheduleRun,
} from '@/server/store'
import { type WarmupOverview, listWarmups } from '@/server/warmup-overview'

/** Quem abre o painel depois de dias não recebe uma lista de execuções perdidas. */
const LOOKBACK_MS = 7 * 24 * 3600_000
/** Folga entre duas conferências. Acima disso, o Mac dormiu ou o horário passou. */
const ON_TIME_MS = 2 * 60_000

const QUEUE_BUSY = 'Outra fila estava rodando.'
const NOTHING_TO_RUN = 'Nenhum perfil podia rodar neste horário.'
export const ALL_WARM = 'Todos os perfis aqueceram. O agendamento foi encerrado.'

export interface SchedulerTools {
  now?: Date
  start?: typeof startBatch
  notify?: (text: string) => void
}

// Editar o servidor em desenvolvimento reavalia este módulo; o global guarda o que não pode recomeçar.
const globalState = globalThis as typeof globalThis & { ugcScheduler?: { busy: boolean; lastCheck: number | null } }
const state = (globalState.ugcScheduler ??= { busy: false, lastCheck: null })

const message = (error: unknown): string => (error instanceof Error ? error.message : 'A fila não começou.')

const outcomeOf = (batch: PhoneBatch): Required<RunOutcome> => {
  const jobs = batch.jobs.map(({ platform, handle, status, detail }) => ({ platform, handle, status, detail }))
  const done = jobs.filter(({ status }) => status === 'done').length
  const base = { batchId: batch.id, total: jobs.length, done, jobs }
  if (batch.active) return { ...base, status: 'running', detail: '' }
  if (done === jobs.length) return { ...base, status: 'done', detail: '' }
  const problem = jobs.find(({ status, detail }) => status !== 'done' && detail)
  return { ...base, status: done > 0 ? 'partial' : 'failed', detail: problem ? `@${problem.handle}: ${problem.detail}` : '' }
}

const describeRun = ({ dueAt }: ScheduleRun, { deviceIds }: Schedule): string =>
  `A execução das ${formatTime(dueAt)} no ${joinList(deviceIds.flatMap((id) => getDevice(id)?.name ?? [])) || 'celular'}`

/** Encerra o agendamento que pediu para parar quando não houvesse mais o que aquecer. */
const endIfWarm = (schedule: Schedule, own: WarmupOverview[]): boolean => {
  if (!schedule.stopWhenWarm || own.length === 0 || own.some(({ assessment }) => assessment.state !== 'warm')) return false
  setScheduleEnabled(schedule.id, false)
  return true
}

const accountsOf = (ids: number[]): WarmupOverview[] => {
  const { warmups } = listWarmups()
  return ids.flatMap((id) => warmups.find(({ account }) => account.id === id) ?? [])
}

/**
 * Abre a fila com os perfis que podem rodar agora. Os demais ficam de fora sem falhar a execução.
 * Sem `ids`, valem os perfis escolhidos para o horário da execução.
 */
const startRun = async (
  schedule: Schedule, run: ScheduleRun, start: typeof startBatch, ids = accountsAt(schedule, timeOf(new Date(run.dueAt * 1000))),
): Promise<RunOutcome> => {
  const ready = accountsOf(ids).filter((warmup) => warmup.device && schedule.deviceIds.includes(warmup.device.id) && !phoneAccount(warmup).reason)
  let outcome: RunOutcome
  // O agendamento só se encerra quando todos os perfis dele aqueceram, e não só os deste horário.
  if (ready.length === 0) outcome = { status: 'skipped', detail: endIfWarm(schedule, accountsOf(schedule.accountIds)) ? ALL_WARM : NOTHING_TO_RUN }
  else {
    try {
      const readyIds = ready.map(({ account }) => account.id)
      outcome = outcomeOf(await start(readyIds, schedule.minutes, defaultPrompt, schedule.maxMinutes ?? undefined, schedule.agent))
    } catch (error) {
      outcome = { status: 'failed', detail: message(error).slice(0, 500), total: ready.length }
    }
  }
  updateScheduleRun(run.id, outcome)
  return outcome
}

/** Atualiza as execuções cuja fila terminou, ou voltou a rodar depois de retomada. */
const followBatches = (latest: PhoneBatch | null, schedules: Map<number, Schedule>, notify: (text: string) => void): void => {
  for (const run of listRunsOfBatches(latest?.id ?? '')) {
    const batch = run.batchId === latest?.id ? latest : findBatch(run.batchId ?? '')
    const outcome: RunOutcome = batch
      // Só a fila mais recente pode estar ativa.
      ? outcomeOf(batch === latest ? batch : { ...batch, active: false })
      : { status: 'failed', detail: 'A fila desta execução não foi encontrada.' }
    if (outcome.status === run.status && outcome.done === run.done && outcome.detail === run.detail) continue
    updateScheduleRun(run.id, outcome)
    const schedule = schedules.get(run.scheduleId)
    if (!schedule || run.status !== 'running' || outcome.status === 'running') continue
    if (schedule.notify && outcome.status !== 'done') {
      const result = outcome.status === 'partial' ? `terminou com ${outcome.done} de ${outcome.total} perfis` : 'falhou'
      // Fila parada pela pessoa não deixa motivo.
      notify(`${describeRun(run, schedule)} ${result}. ${outcome.detail}`.trim())
    }
    endIfWarm(schedule, accountsOf(schedule.accountIds))
  }
}

const check = async ({ now = new Date(), start = startBatch, notify = notifyMac }: SchedulerTools): Promise<void> => {
  const gap = state.lastCheck === null
    ? 'O painel estava fechado.'
    : now.getTime() - state.lastCheck > ON_TIME_MS ? 'O Mac estava dormindo.' : ''
  state.lastCheck = now.getTime()

  const schedules = new Map(listSchedules().map((schedule) => [schedule.id, schedule]))
  for (const schedule of schedules.values()) {
    if (!schedule.enabled) continue
    const since = new Date(Math.max(schedule.checkedAt * 1000, now.getTime() - LOOKBACK_MS))
    for (const due of occurrencesBetween(schedule, since, now)) {
      const dueAt = due.getTime() / 1000
      if (dueAt !== schedule.skipAt) insertScheduleRun(schedule.id, dueAt)
      else {
        insertScheduleRun(schedule.id, dueAt, 'skipped', 'Você pulou esta execução.')
        setScheduleSkip(schedule.id, null)
      }
    }
    setScheduleChecked(schedule.id, Math.floor(now.getTime() / 1000))
  }

  const latest = latestBatch()
  followBatches(latest, schedules, notify)

  const waiting = listWaitingRuns()
  let busy = latest?.active ?? false
  for (const [index, listed] of waiting.entries()) {
    // Abrir uma fila leva segundos: nesse tempo a pessoa pode ter editado, pausado ou excluído o agendamento.
    const run = getScheduleRun(listed.id)
    const schedule = getSchedule(listed.scheduleId)
    if (!schedule || run?.status !== 'waiting') continue
    if (!schedule.enabled) {
      updateScheduleRun(run.id, { status: 'skipped', detail: 'O agendamento foi pausado.' })
      continue
    }
    const miss = (detail: string, warn: boolean): void => {
      updateScheduleRun(run.id, { status: 'missed', detail })
      if (warn && schedule.notify) notify(`${describeRun(run, schedule)} foi perdida. ${detail}`)
    }
    // Depois de horas parado, só o horário mais recente de cada agendamento ainda faz sentido.
    if (waiting.slice(index + 1).some(({ scheduleId }) => scheduleId === run.scheduleId)) {
      miss(gap || 'O horário seguinte chegou antes desta começar.', false)
      continue
    }
    const late = now.getTime() - run.dueAt * 1000
    const limit = { skip: ON_TIME_MS, wait: LATE_WAIT_MINUTES * 60_000, always: Infinity }[schedule.late]
    if (late > limit || (busy && schedule.late === 'skip')) miss(busy ? QUEUE_BUSY : gap || 'O horário passou.', true)
    else if (!busy) {
      const outcome = await startRun(schedule, run, start)
      busy = outcome.status === 'running'
      if (outcome.status === 'failed' && schedule.notify) notify(`${describeRun(run, schedule)} não começou. ${outcome.detail}`)
    }
  }
}

/** Confere a agenda: registra os horários que chegaram, acompanha as filas e abre a próxima. O painel chama a cada 30 s. */
export const runSchedules = async (tools: SchedulerTools = {}): Promise<void> => {
  // Abrir uma fila demora alguns segundos. Duas conferências juntas abririam a mesma execução duas vezes.
  if (state.busy) return
  state.busy = true
  try {
    await check(tools)
  } finally {
    state.busy = false
  }
}

/** Roda o agendamento agora, fora do horário, e tira da tela os avisos dele. */
export const runScheduleNow = async (id: number, start: typeof startBatch = startBatch): Promise<Result<null>> => {
  const schedule = getSchedule(id)
  if (!schedule) return failure('Esse agendamento não existe mais.')
  if (state.busy || latestBatch()?.active) return failure('Já existe uma fila em uso. Espere terminar ou pare a fila.')
  state.busy = true
  try {
    const runId = insertScheduleRun(id, nowInSeconds())
    const run = runId === null ? null : getScheduleRun(runId)
    if (!run) return failure('Esse agendamento acabou de rodar. Tente de novo em instantes.')
    // Fora do horário, rodam todos os perfis do agendamento.
    const outcome = await startRun(schedule, run, start, schedule.accountIds)
    if (outcome.status === 'running') {
      dismissScheduleAlerts(id)
      return success(null)
    }
    // Quem pediu está na tela e lê o motivo ali: a tentativa não precisa ficar na semana.
    deleteScheduleRun(run.id)
    return failure(outcome.detail)
  } finally {
    state.busy = false
  }
}

/** Para os testes começarem como um painel recém-aberto. */
export const resetScheduler = (): void => {
  state.busy = false
  state.lastCheck = null
}
