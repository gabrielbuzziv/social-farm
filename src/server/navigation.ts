import { listOverviews } from '@/server/overview'
import { type WarmupGlance, glanceAt, needsWarmupToday } from '@/lib/warmup'
import { listWarmups } from '@/server/warmup-overview'

export interface NavPersona {
  id: number
  name: string
  portrait: string | null
  paused: boolean
  /** Tem página de desempenho, que depende de uma conta do TikTok. */
  hasMetrics: boolean
  accountIds: number[]
  /** Aquecimento da conta que mais precisa de atenção. */
  warmup: WarmupGlance | null
}

export interface Navigation {
  personas: NavPersona[]
  /** Quantas contas ainda falta aquecer hoje. */
  pendingToday: number
}

export const getNavigation = (): Navigation => {
  const { rule, warmups } = listWarmups()
  const byPersona = Map.groupBy(warmups, ({ persona }) => persona.id)
  return {
    pendingToday: warmups.filter(needsWarmupToday).length,
    personas: listOverviews(null).map(({ persona, portrait }) => {
      const own = byPersona.get(persona.id) ?? []
      const [mostUrgent] = own
      return {
        id: persona.id,
        name: persona.name,
        portrait,
        paused: persona.status === 'paused',
        hasMetrics: own.some(({ account }) => account.platform === 'tiktok'),
        accountIds: own.map(({ account }) => account.id),
        warmup: mostUrgent ? glanceAt(mostUrgent.assessment, rule) : null,
      }
    }),
  }
}
