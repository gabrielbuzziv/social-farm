import { addDays, toDay } from '@/lib/dates'
import type { ConnectedDevice, Device } from '@/lib/device'
import type { PhoneAccount } from '@/lib/iphone'
import { postingDays } from '@/lib/metrics'
import type { Platform } from '@/lib/platform'
import { type Schedule, type ScheduleRun, startOfWeek } from '@/lib/schedule'
import type { Persona, Photo, WarmupRule } from '@/lib/types'
import { needsWarmupToday, warmupDays } from '@/lib/warmup'
import { connectedDevices, matchDevices } from '@/server/devices'
import { latestBatch, phoneAccount } from '@/server/iphone-runner'
import { type Navigation, getNavigation } from '@/server/navigation'
import { type PersonaOverview, listOverviews, listStaleAccountIds } from '@/server/overview'
import { latestScheduleAlert, listDevices, listPersonas, listScheduleRuns, listSchedules } from '@/server/store'
import { type WarmupOverview, listWarmups } from '@/server/warmup-overview'

// O que cada tela recebe. Tudo aqui vira JSON, então nada de Date ou Map.

export interface PanelScreen {
  navigation: Navigation
  staleAccountIds: number[]
}

export const panelScreen = (): PanelScreen => ({ navigation: getNavigation(), staleAccountIds: listStaleAccountIds() })

/** Conta na janela de aquecer: o que a fila precisa, de quem ela é e se falta aquecer hoje. */
export interface SessionAccount extends PhoneAccount {
  persona: string
  pending: boolean
  /** Já cumpriu a regra. Pode rodar de novo, mas só quando a pessoa escolhe. */
  warm: boolean
}

const toSessionAccount = (warmup: WarmupOverview): SessionAccount => ({
  ...phoneAccount(warmup), persona: warmup.persona.name, pending: needsWarmupToday(warmup),
  warm: warmup.assessment.state === 'warm',
})

export interface TodayScreen {
  rule: WarmupRule
  /** Quem esfria antes vem primeiro, aqui e na fila do celular. */
  warmups: WarmupOverview[]
  sessionAccounts: SessionAccount[]
  devices: Device[]
  hasPersonas: boolean
}

const NO_DEADLINE = '9999-12-31'

const byDeadline = (a: WarmupOverview, b: WarmupOverview): number =>
  (a.assessment.coolDay ?? NO_DEADLINE).localeCompare(b.assessment.coolDay ?? NO_DEADLINE)

export const todayScreen = (): TodayScreen => {
  const { rule, warmups: unsorted } = listWarmups()
  const warmups = unsorted.toSorted(byDeadline)
  return {
    rule, warmups, sessionAccounts: warmups.map(toSessionAccount), devices: listDevices(), hasPersonas: listPersonas().length > 0,
  }
}

/** Nas telas de cadastro as contas ficam sempre no mesmo lugar: por persona e na ordem em que foram ligadas. */
const inFixedOrder = (warmups: WarmupOverview[]): WarmupOverview[] =>
  warmups.toSorted((a, b) => a.persona.name.localeCompare(b.persona.name, 'pt-BR') || a.account.id - b.account.id)

export interface PersonaAccounts {
  persona: Persona
  portrait: string | null
  warmups: WarmupOverview[]
}

export interface AccountsScreen {
  rule: WarmupRule
  /** Toda persona aparece, mesmo sem conta. */
  personas: PersonaAccounts[]
  devices: Device[]
}

export const accountsScreen = (): AccountsScreen => {
  const { rule, warmups } = listWarmups()
  const byPersona = Map.groupBy(inFixedOrder(warmups), ({ persona }) => persona.id)
  return {
    rule,
    personas: listOverviews(null).map(({ persona, portrait }) => ({ persona, portrait, warmups: byPersona.get(persona.id) ?? [] })),
    devices: listDevices(),
  }
}

export interface AgendaDay {
  day: string
  minutes: number
  hasWarning: boolean
  posts: number
}

export interface AgendaRow extends Pick<WarmupOverview, 'persona' | 'account' | 'portrait'> {
  /** Os sete dias da semana, de domingo a sábado. */
  days: AgendaDay[]
}

/** O que cada conta ativa fez na semana. */
const agendaRows = (warmups: WarmupOverview[], weekStart: Date): AgendaRow[] => {
  const lastDay = addDays(weekStart, 6)
  return inFixedOrder(warmups)
    .filter(({ persona }) => persona.status === 'active')
    .map(({ persona, account, portrait, sessions, postedAt }) => {
      const posts = postingDays(postedAt.map((at) => ({ postedAt: at })), 7, lastDay)
      return {
        persona, account, portrait,
        days: warmupDays(sessions, 7, lastDay).map(({ date, minutes, hasWarning }, index) => (
          { day: toDay(date), minutes, hasWarning, posts: posts[index]?.posts ?? 0 }
        )),
      }
    })
}

export interface PerformanceScreen {
  /** Só quem tem conta do TikTok, a única rede em que o painel lê números. */
  overviews: PersonaOverview[]
}

export const performanceScreen = (days: number | null): PerformanceScreen => ({
  overviews: listOverviews(days).filter(({ accounts }) => accounts.some(({ platform }) => platform === 'tiktok')),
})

export interface PersonaScreen extends PersonaAccounts {
  photos: Photo[]
  rule: WarmupRule
  sessionAccounts: SessionAccount[]
  devices: Device[]
}

export const personaScreen = (id: string): PersonaScreen | null => {
  const overview = listOverviews(null).find(({ persona }) => String(persona.id) === id)
  if (!overview) return null
  const { rule, warmups } = listWarmups()
  const own = inFixedOrder(warmups.filter(({ persona }) => persona.id === overview.persona.id))
  return {
    persona: overview.persona, portrait: overview.portrait, photos: overview.photos,
    rule, warmups: own, sessionAccounts: own.map(toSessionAccount), devices: listDevices(),
  }
}

export interface PersonaPerformanceScreen {
  overview: PersonaOverview
}

export const personaPerformanceScreen = (id: string, days: number | null): PersonaPerformanceScreen | null => {
  const overview = listOverviews(days).find(({ persona }) => String(persona.id) === id)
  return overview ? { overview } : null
}

export interface DeviceAccount {
  id: number
  platform: Platform
  handle: string
  persona: string
  device: Device | null
}

export interface DevicesScreen {
  devices: (Device & { accountIds: number[]; connected: boolean; problem: string | null })[]
  /** Ligados ao Mac e ainda sem cadastro. */
  available: ConnectedDevice[]
  accounts: DeviceAccount[]
}

export const devicesScreen = async (): Promise<DevicesScreen> => {
  const connected = await connectedDevices()
  const devices = listDevices()
  const { saved, available } = matchDevices(devices, connected)
  const accounts = inFixedOrder(listWarmups().warmups).map(({ account, persona, device }): DeviceAccount => (
    { id: account.id, platform: account.platform, handle: account.handle, persona: persona.name, device }
  ))
  return {
    available, accounts,
    devices: devices.map((device) => ({
      ...device,
      accountIds: accounts.filter((account) => account.device?.id === device.id).map(({ id }) => id),
      connected: saved.has(device.id),
      problem: saved.get(device.id)?.problem ?? null,
    })),
  }
}

export interface AgendaDevice extends Device {
  connected: boolean
  /** O que falta fazer no aparelho para usar. */
  problem: string | null
  /** Contas ligadas a este aparelho, com o motivo de cada uma que hoje ficaria de fora. */
  accounts: PhoneAccount[]
}

export interface AgendaScreen {
  /** `ended`: o agendamento se desligou sozinho porque todos os perfis aqueceram. */
  schedules: (Schedule & { ended: boolean })[]
  devices: AgendaDevice[]
  /** Execuções desta semana, a partir de segunda. */
  runs: ScheduleRun[]
  /** A execução perdida ou com falha que ainda pede atenção. */
  alert: ScheduleRun | null
  /** A fila que a tela Hoje mostra, para ligar a execução ao log. */
  latestBatchId: string | null
  queueActive: boolean
  /** O que cada conta fez na semana escolhida no endereço, que pode ser outra. */
  rows: AgendaRow[]
}

const ALERT_DAYS = 7

export const agendaScreen = async (weekStart: Date, now = new Date()): Promise<AgendaScreen> => {
  const devices = listDevices()
  const { saved } = matchDevices(devices, await connectedDevices())
  const { warmups } = listWarmups()
  const accounts = warmups.map(phoneAccount)
  const warm = new Set(warmups.filter(({ assessment }) => assessment.state === 'warm').map(({ account }) => account.id))
  const batch = latestBatch()
  // O agendador só grava o resultado ao conferir a agenda. A execução em andamento mostra a fila como está agora.
  const live = (run: ScheduleRun): ScheduleRun => {
    if (run.status !== 'running' || run.batchId !== batch?.id) return run
    const jobs = batch.jobs.map(({ platform, handle, status, detail }) => ({ platform, handle, status, detail }))
    return { ...run, jobs, total: jobs.length, done: jobs.filter(({ status }) => status === 'done').length }
  }
  return {
    schedules: listSchedules().map((schedule) => ({
      ...schedule,
      ended: !schedule.enabled && schedule.stopWhenWarm && schedule.accountIds.every((id) => warm.has(id)),
    })),
    devices: devices.map((device) => ({
      ...device,
      connected: saved.has(device.id),
      problem: saved.get(device.id)?.problem ?? null,
      accounts: accounts.filter((account) => account.device?.id === device.id),
    })),
    runs: listScheduleRuns(startOfWeek(now).getTime() / 1000).map(live),
    alert: latestScheduleAlert(Math.floor(now.getTime() / 1000) - ALERT_DAYS * 24 * 3600),
    latestBatchId: batch?.id ?? null,
    queueActive: batch?.active ?? false,
    rows: agendaRows(warmups, weekStart),
  }
}
