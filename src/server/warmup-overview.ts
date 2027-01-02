import { listOverviews } from '@/server/overview'
import { getWarmupRule, listDevices, listWarmupSessions } from '@/server/store'
import type { Device } from '@/lib/device'
import type { Account, Persona, WarmupRule, WarmupSession } from '@/lib/types'
import { type WarmupAssessment, type WarmupState, assessWarmup } from '@/lib/warmup'

export interface WarmupOverview {
  persona: Persona
  account: Account
  device: Device | null
  portrait: string | null
  sessions: WarmupSession[]
  assessment: WarmupAssessment
  /** Postagens lidas no TikTok, da mais recente à mais antiga. O painel não lê as do Instagram. */
  postedAt: number[]
}

export interface WarmupBoard {
  rule: WarmupRule
  warmups: WarmupOverview[]
}

// Quem precisa de atenção aparece primeiro.
const urgency: Record<WarmupState, number> = { warning: 0, cooled: 1, not_started: 2, warming: 3, warm: 4 }

const NO_DEADLINE = '9999-12-31'

/** Quem esfria antes vem primeiro. */
export const byDeadline = (a: WarmupOverview, b: WarmupOverview): number =>
  (a.assessment.coolDay ?? NO_DEADLINE).localeCompare(b.assessment.coolDay ?? NO_DEADLINE)

export const listWarmups = (): WarmupBoard => {
  const rule = getWarmupRule()
  const sessions = Map.groupBy(listWarmupSessions(), ({ accountId }) => accountId)
  const devices = new Map(listDevices().map((device) => [device.id, device]))
  const warmups = listOverviews(null).flatMap(({ persona, accounts, videos, portrait }) =>
    accounts.map((account): WarmupOverview => {
      const ownSessions = sessions.get(account.id) ?? []
      const postedAt = videos.filter(({ accountId }) => accountId === account.id).map((video) => video.postedAt)
      return {
        persona,
        account,
        device: account.deviceId === null ? null : devices.get(account.deviceId) ?? null,
        portrait,
        sessions: ownSessions,
        assessment: assessWarmup({ sessions: ownSessions, postedAt, markedWarmAt: account.markedWarmAt, rule }),
        postedAt,
      }
    }),
  )
  return {
    rule,
    warmups: warmups.toSorted(
      (a, b) =>
        a.persona.status.localeCompare(b.persona.status)
        || urgency[a.assessment.state] - urgency[b.assessment.state]
        || a.persona.name.localeCompare(b.persona.name, 'pt-BR'),
    ),
  }
}
