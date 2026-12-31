import { type ReactNode, useState } from 'react'
import { useSearchParams } from 'react-router'
import { SegmentedFilter } from '@/components/filters'
import { Section } from '@/components/section'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { WarmupReport } from '@/components/warmup-report'
import { toDay } from '@/lib/dates'
import { type Option, pickOption } from '@/lib/filters'
import { accountLabel, formatMinutes, pluralize } from '@/lib/format'
import { platforms } from '@/lib/platform'
import type { WarmupSession } from '@/lib/types'
import { describeActions, totalWarmup } from '@/lib/warmup'
import type { WarmupOverview } from '@/server/warmup-overview'

const ALL_ACCOUNTS = 'todas'
const RECENT_DAYS = 7

/** O nome da rede basta quando a persona só tem uma conta nela. */
const accountOptions = (warmups: WarmupOverview[]): Option[] => {
  const byPlatform = Map.groupBy(warmups, ({ account }) => account.platform)
  return [
    { value: ALL_ACCOUNTS, label: 'Todas' },
    ...warmups.map(({ account }) => ({
      value: String(account.id),
      label: byPlatform.get(account.platform)?.length === 1 ? platforms[account.platform].name : accountLabel(account),
    })),
  ]
}

const describeTotals = (sessions: WarmupSession[]): string => {
  const total = totalWarmup(sessions)
  const videos = total.videosWatched + total.videosPartial
  return [
    pluralize(sessions.length, 'aquecimento', 'aquecimentos'),
    formatMinutes(total.minutes),
    ...(videos > 0 ? [pluralize(videos, 'vídeo assistido', 'vídeos assistidos')] : []),
    ...describeActions(total),
  ].join(' · ')
}

interface WarmupHistoryProps {
  warmups: WarmupOverview[]
}

/** O que já foi feito em todas as contas da persona, do mais recente ao mais antigo. */
export const WarmupHistory = ({ warmups }: WarmupHistoryProps): ReactNode => {
  const [params] = useSearchParams()
  const [showAll, setShowAll] = useState(false)
  const options = accountOptions(warmups)
  const selected = pickOption(params, 'conta', options, ALL_ACCOUNTS)
  const shown = warmups.filter(({ account }) => selected === ALL_ACCOUNTS || String(account.id) === selected)
  const sessions = shown.flatMap((warmup) => warmup.sessions).toSorted((a, b) => b.startedAt - a.startedAt)
  const days = [...Map.groupBy(sessions, ({ startedAt }) => toDay(new Date(startedAt * 1000)))]
  const hidden = showAll ? 0 : Math.max(0, days.length - RECENT_DAYS)
  // Quem nunca aqueceu já lê isso no cartão da conta.
  if (warmups.every((warmup) => warmup.sessions.length === 0)) return null
  return (
    <Section
      title="Histórico"
      action={warmups.length > 1 && <SegmentedFilter name="conta" label="Conta" value={selected} options={options} />}
    >
      {sessions.length === 0 ? (
        <Card className="px-5 text-muted-foreground">Nenhum aquecimento registrado.</Card>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted-foreground tabular-nums">{describeTotals(sessions)}</p>
          <WarmupReport days={hidden > 0 ? days.slice(0, RECENT_DAYS) : days} accounts={shown.map(({ account }) => account)} />
          {hidden > 0 && <Button variant="outline" className="self-center" onClick={() => setShowAll(true)}>Mostrar mais {pluralize(hidden, 'dia', 'dias')}</Button>}
        </div>
      )}
    </Section>
  )
}
