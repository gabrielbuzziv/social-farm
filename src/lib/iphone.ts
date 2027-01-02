import type { AgentId } from '@/lib/agent'
import { toDay } from '@/lib/dates'
import type { Device } from '@/lib/device'
import type { Platform } from '@/lib/platform'

export interface PhoneAccount {
  id: number
  platform: Platform
  handle: string
  reason: string
  today: number
  device: Device | null
}

export interface Suggestion {
  id: string
  autor: string
  legenda: string
  comentario: string
}

export interface PhoneProgress {
  platform?: Platform
  handle?: string
  verifiedAt?: number
  /** Zero até o perfil ser confirmado. */
  started: number
  /** Segundos de navegação já feitos quando a sessão parou. */
  elapsed?: number
  likes: string[]
  comments: (Suggestion & { posted: boolean })[]
  searches: string[]
  /** Vídeos que o agente parou para ver, na ordem. Execuções antigas não guardavam. */
  videos?: { author: string; seconds: number }[]
  events: { at: number; message: string }[]
  pending?: Suggestion
  warning: string
  issue?: { kind: 'profile_unconfirmed' | 'profile_mismatch' | 'read_failed'; message: string; at: number }
}

/** Sessões que uma conta pode fazer no mesmo dia. */
export const DAILY_SESSIONS = 2
/** O único motivo para ficar de fora que passa sozinho, à meia-noite. */
export const DAILY_LIMIT = 'Limite diário'

/** Uma conta aquecida só roda de novo quando a pessoa escolhe na hora. O agendamento volta a incluí-la se ela esfriar. */
export const scheduleReason = (reason: string, warm: boolean): string => (warm && (!reason || reason === DAILY_LIMIT) ? 'Já aquecida' : reason)

export const phoneRetryDelays = [3000, 8000] as const
/** Queda de internet ou do cabo costuma levar mais tempo para voltar. */
export const phoneOfflineDelays = [3000, 30_000, 120_000] as const

export interface PhoneJob {
  id: string
  accountId: number
  platform: Platform
  handle: string
  /** Aparelho no momento em que a fila começou. Sem `id`, é uma fila anterior ao cadastro de aparelhos. */
  device: Omit<Device, 'id'> & { id: number | null }
  minutes: number
  status: 'queued' | 'running' | 'retrying' | 'done' | 'failed' | 'stopped'
  detail: string
  attempt?: number
  /** Depende do motivo da última falha. */
  maxAttempts?: number
  retryAt?: number
  /** O relatório da ponte é substituído ao retomar. As falhas ficam na própria fila. */
  failures?: PhoneProgress['events']
  progress?: PhoneProgress
}

export interface PhoneBatch {
  id: string
  created: number
  /** Duração fixa ou início do intervalo escolhido. */
  minutes: number
  maxMinutes?: number
  prompt: string
  /** A IA que conduz a fila inteira, inclusive ao retomar. */
  agent: AgentId
  jobs: PhoneJob[]
  active: boolean
  /** Processo que roda a fila, separado do painel. */
  pid?: number
  /** A fila parou antes do fim e pode continuar. */
  resumable?: boolean
  stopping: boolean
}

/** A fila está rodando ou parou hoje antes do fim. */
export const needsAttention = ({ active, created, jobs }: PhoneBatch, now = new Date()): boolean =>
  active || (toDay(new Date(created)) === toDay(now) && jobs.some(({ status }) => status !== 'done'))

const finishedStatuses = new Set<PhoneJob['status']>(['done', 'failed', 'stopped'])

/** A vez da conta na fila que está rodando, até a sessão dela terminar. */
export const openJob = (batch: PhoneBatch | null, accountId: number): PhoneJob | undefined =>
  batch?.active ? batch.jobs.find((job) => job.accountId === accountId && !finishedStatuses.has(job.status)) : undefined

export const defaultPrompt =
  'Priorize vídeos do tema da persona. Se o feed fugir do tema, busque assuntos ligados a ele. Sugira até dois comentários específicos e naturais por conta.'
