import type { AgentId } from '@/lib/agent'
import { addDays, daysBetween, startOfDay, toDay } from '@/lib/dates'
import type { PhoneJob } from '@/lib/iphone'

/** O que fazer quando o horário passa com outra fila rodando ou com o Mac dormindo. */
export const latePolicies = {
  wait: 'Esperar até 30 min',
  always: 'Esperar o quanto for',
  skip: 'Pular a execução',
} as const

export type LatePolicy = keyof typeof latePolicies

export const latePolicyIds = Object.keys(latePolicies) as LatePolicy[]

export const LATE_WAIT_MINUTES = 30

export interface ScheduleTiming {
  /** Dias da semana como em `Date.getDay`: 0 é domingo. */
  days: number[]
  /** Horários deste Mac, como `09:00`. */
  times: string[]
}

export interface Schedule extends ScheduleTiming {
  id: number
  /** Os celulares do agendamento. A fila passa por um de cada vez. */
  deviceIds: number[]
  /** Na ordem em que rodam. */
  accountIds: number[]
  /** Perfis escolhidos para um horário. O horário que não está aqui roda todos os perfis do agendamento. */
  timeAccounts: Record<string, number[]>
  agent: AgentId
  minutes: number
  maxMinutes: number | null
  late: LatePolicy
  notify: boolean
  stopWhenWarm: boolean
  enabled: boolean
  /** Horário, em segundos, da execução que a pessoa pediu para pular. */
  skipAt: number | null
  /** Até que instante, em segundos, o agendador já conferiu. */
  checkedAt: number
}

/** `skipped` não rodou de propósito; `missed` não conseguiu rodar no horário. */
export type RunStatus = 'waiting' | 'running' | 'done' | 'partial' | 'failed' | 'missed' | 'skipped'

export type RunJob = Pick<PhoneJob, 'platform' | 'handle' | 'status' | 'detail'>

export interface ScheduleRun {
  id: number
  scheduleId: number
  /** Horário marcado, em segundos. */
  dueAt: number
  status: RunStatus
  batchId: string | null
  total: number
  done: number
  detail: string
  jobs: RunJob[]
  dismissed: boolean
}

/** Semana começando na segunda. */
export const weekOrder = [1, 2, 3, 4, 5, 6, 0] as const

export const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const

const longDayNames = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const

export const dayPresets = {
  weekdays: [1, 2, 3, 4, 5],
  weekend: [6, 0],
  all: [...weekOrder],
}

const sameDays = (a: number[], b: number[]): boolean => a.length === b.length && a.every((day) => b.includes(day))

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export const joinList = (items: string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** Formata o horário enquanto a pessoa digita. Só os números bastam: 0930 vira 09:30 e 930 vira 9:30. */
export const maskTime = (text: string): string => {
  const clean = text.replace(/[^\d:h.]/gi, '')
  const at = clean.search(/[:h.]/i)
  if (at >= 0) {
    const hour = clean.slice(0, at).replace(/\D/g, '').slice(0, 2)
    const minutes = clean.slice(at + 1).replace(/\D/g, '').slice(0, 2)
    return hour ? `${hour}:${minutes}` : minutes
  }
  const digits = clean.slice(0, 4)
  if (digits.length < 2) return digits
  // Só de 00 a 23 a hora ocupa dois números. Em 930, a hora é 9.
  if (Number(digits.slice(0, 2)) > 23) return `${digits[0]}:${digits.slice(1, 3)}`
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits
}

/** Lê o horário digitado. Valem 9, 9h, 930 e 09:30; minutos pela metade, não. Devolve nulo se não for um horário. */
export const parseTime = (text: string): string | null => {
  const match = /^(\d{1,2})(?::(\d{2})?)?$/.exec(maskTime(text))
  if (!match) return null
  const hour = Number(match[1])
  const minutes = Number(match[2] ?? 0)
  return hour > 23 || minutes > 59 ? null : `${String(hour).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

export const sortDays = (days: number[]): number[] => weekOrder.filter((day) => days.includes(day))

export const describeDays = (days: number[]): string => {
  if (sameDays(days, dayPresets.all)) return 'Todos os dias'
  if (sameDays(days, dayPresets.weekdays)) return 'De segunda a sexta'
  if (sameDays(days, dayPresets.weekend)) return 'Sábado e domingo'
  return capitalize(joinList(sortDays(days).map((day) => longDayNames[day]!)))
}

const atTime = (day: Date, time: string): Date => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes)
}

/** Horários marcados depois de `after` e até `until`, do mais antigo para o mais novo. */
export const occurrencesBetween = ({ days, times }: ScheduleTiming, after: Date, until: Date): Date[] => {
  const found: Date[] = []
  for (let day = startOfDay(after); day <= until; day = addDays(day, 1)) {
    if (!days.includes(day.getDay())) continue
    for (const time of times.toSorted()) {
      const at = atTime(day, time)
      if (at > after && at <= until) found.push(at)
    }
  }
  return found
}

const SEARCH_DAYS = 14

export const nextOccurrences = (timing: ScheduleTiming, after: Date, count: number): Date[] =>
  occurrencesBetween(timing, after, addDays(after, SEARCH_DAYS)).slice(0, count)

/** O horário de um instante, como é marcado no agendamento: 09:00. */
export const timeOf = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

type TimeAccounts = Pick<Schedule, 'accountIds' | 'timeAccounts'>

/**
 * Tira das escolhas os horários e os perfis que saíram do agendamento.
 * Escolher todos é o mesmo que não escolher, e o horário que ficou sem nenhum volta a rodar todos.
 */
export const pruneTimeAccounts = ({ accountIds, timeAccounts }: TimeAccounts, times: string[]): Record<string, number[]> =>
  Object.fromEntries(times.flatMap((time) => {
    const chosen = accountIds.filter((id) => timeAccounts[time]?.includes(id))
    return chosen.length > 0 && chosen.length < accountIds.length ? [[time, chosen]] : []
  }))

/** Perfis que rodam em um horário, na ordem do agendamento. */
export const accountsAt = (schedule: TimeAccounts, time: string): number[] =>
  pruneTimeAccounts(schedule, [time])[time] ?? schedule.accountIds

/** "Hoje, 15:00", "Amanhã, 09:00" ou "Sex, 09:00". */
export const describeWhen = (date: Date, now = new Date()): string => {
  const distance = daysBetween(now, date)
  const day = distance === 0 ? 'Hoje' : distance === 1 ? 'Amanhã' : distance === -1 ? 'Ontem' : dayNames[date.getDay()]
  return `${day}, ${timeOf(date)}`
}

/** Quanto tempo de navegação a execução leva, no pior caso. */
export const longestRun = (accounts: number, minutes: number, maxMinutes: number | null): number =>
  accounts * (maxMinutes ?? minutes)

const toMinutes = (time: string): number => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export interface TimedSchedule extends ScheduleTiming {
  /** Minutos que cada execução ocupa. */
  span: number
}

/** Horários do agendamento que encostam em outro. Só uma fila roda por vez, seja qual for o celular. */
export const clashingTimes = (own: TimedSchedule, others: TimedSchedule[]): string[] =>
  own.times.toSorted().filter((time) => others.some((other) =>
    other.days.some((day) => own.days.includes(day)) && other.times.some((taken) =>
      toMinutes(time) < toMinutes(taken) + Math.max(other.span, 1) && toMinutes(taken) < toMinutes(time) + Math.max(own.span, 1))))

/** A segunda-feira da semana de `now`, à meia-noite. */
export const startOfWeek = (now: Date): Date => addDays(startOfDay(now), -((now.getDay() + 6) % 7))

/** O limite de sessões por dia só vale para hoje. Os outros motivos tiram a conta das próximas execuções. */
export const staysOut = (reason: string): boolean => reason !== '' && reason !== 'Limite diário'

/** Se a conta entra na execução marcada para `at`: quem bateu o limite de hoje só volta amanhã. */
export const runsAt = (reason: string, at: Date, now: Date): boolean =>
  reason === '' || (!staysOut(reason) && toDay(at) !== toDay(now))

/** Como o motivo aparece ao lado de um perfil do agendamento. */
export const describeReason = (reason: string): string =>
  !reason ? '' : staysOut(reason) ? `${reason} · fica de fora` : 'Já fez 2 sessões hoje'
