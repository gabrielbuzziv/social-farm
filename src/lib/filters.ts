import { startOfWeek } from '@/lib/dates'
import type { WarmupState } from '@/lib/warmup'
import type { PersonaOverview } from '@/server/overview'
import type { WarmupOverview } from '@/server/warmup-overview'

export interface Option<Value extends string = string> {
  value: Value
  label: string
}

/** Situação de uma conta nas listas. "Pausada" vem da persona e vale mais que o aquecimento. */
type Stage = WarmupState | 'paused'

const ALL_STAGES = 'todas'

const stageLabels: Record<Stage, string> = {
  warning: 'Com aviso',
  cooled: 'Esfriaram',
  not_started: 'Não começaram',
  warming: 'Aquecendo',
  warm: 'Aquecidas',
  paused: 'Pausadas',
}

const stageOf = ({ persona, assessment }: WarmupOverview): Stage => (persona.status === 'paused' ? 'paused' : assessment.state)

export interface CountedOption extends Option {
  count: number
}

/** Só as situações que existem agora, com quantas contas estão em cada uma. */
export const stageOptions = (warmups: WarmupOverview[]): CountedOption[] => {
  const counts = Map.groupBy(warmups, stageOf)
  return [
    { value: ALL_STAGES, label: 'Todas', count: warmups.length },
    ...(Object.keys(stageLabels) as Stage[]).flatMap((stage) => {
      const count = counts.get(stage)?.length ?? 0
      return count === 0 ? [] : [{ value: stage, label: stageLabels[stage], count }]
    }),
  ]
}

export const readStage = (params: URLSearchParams, options: Option[]): string => pickOption(params, 'situacao', options, ALL_STAGES)

export const inStage = (warmup: WarmupOverview, stage: string): boolean => stage === ALL_STAGES || stageOf(warmup) === stage

export const periodOptions: Option[] = [
  { value: '7', label: '7 dias' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: 'tudo', label: 'Tudo' },
]

export const personaSortOptions: Option[] = [
  { value: 'nome', label: 'Nome' },
  { value: 'views', label: 'Mais views' },
  { value: 'mediana', label: 'Mais views por vídeo' },
  { value: 'seguidores', label: 'Mais seguidores' },
  { value: 'parada', label: 'Há mais tempo sem postar' },
]

export const videoSortOptions: Option[] = [
  { value: 'recentes', label: 'Mais recentes' },
  { value: 'views', label: 'Mais views' },
  { value: 'engajamento', label: 'Maior engajamento' },
]

export const pickOption = (params: URLSearchParams, key: string, options: Option[], fallback: string): string => {
  const value = params.get(key)
  return options.find((option) => option.value === value)?.value ?? fallback
}

/** O período escolhido no endereço. A tela e o servidor precisam ler o mesmo. */
export const readPeriod = (params: URLSearchParams): string => pickOption(params, 'dias', periodOptions, '30')

export const toDays = (period: string): number | null => (period === 'tudo' ? null : Number(period))

/** O primeiro dia da semana escolhida no endereço. Data inválida ou ausente abre a semana atual. */
export const readWeek = (params: URLSearchParams, now = new Date()): Date => {
  const date = new Date(`${params.get('semana')}T12:00`)
  return startOfWeek(Number.isNaN(date.getTime()) ? now : date)
}

const personaRank: Record<string, (overview: PersonaOverview) => number> = {
  views: ({ summary }) => summary.views,
  mediana: ({ summary }) => summary.medianViews ?? -1,
  seguidores: ({ followers }) => followers ?? -1,
  parada: ({ lastPostedAt }) => -(lastPostedAt ?? 0),
}

export const sortOverviews = (overviews: PersonaOverview[], sort: string): PersonaOverview[] => {
  const rank = personaRank[sort]
  if (!rank) return overviews
  return overviews.toSorted(
    (a, b) => a.persona.status.localeCompare(b.persona.status) || rank(b) - rank(a),
  )
}
