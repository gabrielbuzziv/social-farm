import { addDays, daysBetween, fromDay } from '@/lib/dates'
import type { Account, Video } from '@/lib/types'
import { platforms } from '@/lib/platform'

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const integer = new Intl.NumberFormat('pt-BR')
const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
const multiplier = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })
const shortDate = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' })
const weekdayDate = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })
const shortWeekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' })
const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
const longDate = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })

export const EMPTY = '–'

export const formatCount = (value: number | null): string => {
  if (value === null) return EMPTY
  return Math.abs(value) < 10_000 ? integer.format(value) : compact.format(value)
}

/** Forma curta para espaços estreitos, como as reações de um vídeo. */
export const formatShortCount = (value: number): string => {
  if (value < 1000) return integer.format(value)
  return value < 999_950 ? `${multiplier.format(value / 1000)}k` : `${multiplier.format(value / 1_000_000)}M`
}

export const formatSigned = (value: number): string => `${value > 0 ? '+' : ''}${formatCount(value)}`

export const formatPercent = (value: number | null): string => (value === null ? EMPTY : percent.format(value))

export const formatMultiplier = (value: number): string => `${multiplier.format(value)}×`

export const formatPostDate = (seconds: number, now = new Date()): string => {
  const date = new Date(seconds * 1000)
  const formatter = date.getFullYear() === now.getFullYear() ? shortDate : longDate
  return formatter.format(date).replaceAll('.', '')
}

export const formatDay = (date: Date): string => shortDate.format(date).replaceAll('.', '')

/** Prazo a partir de hoje: "amanhã" ou a data. */
export const formatDeadline = (day: string, now = new Date()): string => {
  const date = fromDay(day)
  const left = daysBetween(now, date)
  return left <= 0 ? 'hoje' : left === 1 ? 'amanhã' : `em ${formatDay(date)}`
}

/** Semana que começa em `start`: "27 de dez a 2 de jan". */
export const formatWeek = (start: Date): string => `${formatDay(start)} a ${formatDay(addDays(start, 6))}`

export const formatWeekday = (date: Date): string => {
  const label = weekdayDate.format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export const formatShortWeekday = (date: Date): string => shortWeekday.format(date).replaceAll('.', '')

export const formatTime = (seconds: number): string => time.format(new Date(seconds * 1000))

export const formatMinutes = (minutes: number): string => {
  if (minutes < 60) return `${minutes} min`
  const rest = minutes % 60
  return `${integer.format(Math.floor(minutes / 60))} h${rest === 0 ? '' : ` ${rest} min`}`
}

export const pluralize = (count: number, singular: string, plural: string): string =>
  `${formatCount(count)} ${count === 1 ? singular : plural}`

export const formatDuration = (seconds: number | null): string => {
  if (seconds === null) return 'Fotos'
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export const formatElapsed = (seconds: number, now = new Date()): string => {
  const minutes = Math.floor((now.getTime() / 1000 - seconds) / 60)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `há ${minutes} min`
  if (minutes < 24 * 60) return `há ${Math.floor(minutes / 60)} h`
  const days = Math.floor(minutes / (24 * 60))
  return days === 1 ? 'há 1 dia' : `há ${days} dias`
}

export const formatLastPost = (seconds: number | null, now = new Date()): string => {
  if (seconds === null) return 'Nenhum vídeo ainda'
  const days = daysBetween(new Date(seconds * 1000), now)
  if (days <= 0) return 'Postou hoje'
  if (days === 1) return 'Postou ontem'
  return `Sem postar há ${days} dias`
}

export const videoUrl = ({ handle, id }: Pick<Video, 'handle' | 'id'>): string => `https://www.tiktok.com/@${handle}/video/${id}`

export const profileUrl = ({ handle, platform }: Pick<Account, 'handle' | 'platform'>): string =>
  platform === 'instagram' ? `https://www.instagram.com/${handle}/` : `https://www.tiktok.com/@${handle}`

export const accountLabel = ({ handle, platform }: Pick<Account, 'handle' | 'platform'>): string =>
  `${platforms[platform].name} · @${handle}`
