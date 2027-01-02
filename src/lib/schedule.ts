import type { AgentId } from '@/lib/agent'
import { addDays, daysBetween, startOfDay } from '@/lib/dates'
import { formatShortWeekday, formatTime } from '@/lib/format'

/** Depois disto, o aquecimento marcado não começa mais sozinho. Cobre uma fila longa, o Mac dormindo e o celular bloqueado. */
export const LATE_LIMIT_MINUTES = 120

export interface ScheduleTiming {
  /** Dias da semana como em `Date.getDay`: 0 é domingo. */
  days: number[]
  /** Horários deste Mac, como `09:00`. */
  times: string[]
}

export interface ScheduleSettings extends ScheduleTiming {
  ids: number[]
  agent: AgentId
  minutes: number
  maxMinutes: number | null
  prompt: string
}

export interface Schedule extends ScheduleSettings {
  id: number
  enabled: boolean
  /** Até que instante, em segundos, o agendador já conferiu. */
  checkedAt: number
}

/** `skipped` não rodou de propósito ou por não haver quem aquecer; `missed` não conseguiu começar a tempo. */
export type RunStatus = 'waiting' | 'running' | 'done' | 'failed' | 'missed' | 'skipped'

export interface ScheduleRun {
  id: number
  scheduleId: number
  /** Horário marcado, em segundos. */
  dueAt: number
  status: RunStatus
  batchId: string | null
  done: number
  total: number
  /** Por que espera, falhou ou não começou. */
  detail: string
}

export const weekDays = [0, 1, 2, 3, 4, 5, 6] as const

const dayNames = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'] as const

export const weekDayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const

const list = new Intl.ListFormat('pt-BR')

export const joinList = (items: string[]): string => list.format(items)

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export const describeDays = (days: number[]): string => {
  const sorted = days.toSorted()
  const common: Record<string, string> = { '0,1,2,3,4,5,6': 'Todos os dias', '1,2,3,4,5': 'De segunda a sexta', '0,6': 'Sábado e domingo' }
  return common[sorted.join()] ?? capitalize(joinList(sorted.flatMap((day) => dayNames[day] ?? [])))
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

/** Sete dias à frente bastam: todo agendamento se repete a cada semana. */
export const nextOccurrence = (timing: ScheduleTiming, after: Date): Date | null =>
  occurrencesBetween(timing, after, addDays(after, 8))[0] ?? null

/** Um horário, em segundos, pela distância de hoje: "hoje às 15:00", "amanhã às 09:00" ou "sex às 09:00". */
export const describeWhen = (seconds: number, now = new Date()): string => {
  const date = new Date(seconds * 1000)
  const near: Record<number, string> = { [-1]: 'ontem', 0: 'hoje', 1: 'amanhã' }
  return `${near[daysBetween(now, date)] ?? formatShortWeekday(date)} às ${formatTime(seconds)}`
}
