import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccountName } from '@/components/account-name'
import { Portrait } from '@/components/portrait'
import { PostingStrip } from '@/components/posting-strip'
import { Stat } from '@/components/stat'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { daysBetween } from '@/lib/dates'
import { formatCount, formatLastPost, formatPercent } from '@/lib/format'
import { postingDays } from '@/lib/metrics'
import { cn } from '@/lib/utils'
import type { PersonaOverview } from '@/server/overview'

const STRIP_DAYS = 28
const SILENT_AFTER_DAYS = 3

interface PersonaCardProps {
  overview: PersonaOverview
  period: string
}

/** Números de uma persona com conta no TikTok. */
export const PersonaCard = ({ overview, period }: PersonaCardProps): ReactNode => {
  const { persona, accounts, videos, summary, followers, growth, lastPostedAt, portrait } = overview
  const paused = persona.status === 'paused'
  const error = paused ? null : accounts.find(({ lastError }) => lastError)?.lastError
  const silent = lastPostedAt !== null && daysBetween(new Date(lastPostedAt * 1000), new Date()) >= SILENT_AFTER_DAYS
  const status = error ?? formatLastPost(lastPostedAt)

  return (
    <Card className="group/persona @container/persona relative gap-3.5 p-4 transition-shadow duration-150 focus-within:ring-2 focus-within:ring-ring hover:shadow-card-hover">
      <div className="flex min-h-16 items-center gap-3">
        <div className={cn('size-14 shrink-0 overflow-hidden rounded-xl', paused && 'opacity-60 grayscale dark:opacity-90')}>
          <Portrait personaId={persona.id} name={persona.name} file={portrait} className="rounded-xl" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-start justify-between gap-2 @max-[16rem]/persona:flex-col @max-[16rem]/persona:gap-1">
            <h3 className="line-clamp-2 text-base leading-[22px] font-semibold tracking-[-0.015em] wrap-anywhere">
              <Link to={`/personas/${persona.id}/desempenho?dias=${period}`} title={persona.name} className="transition-colors outline-none after:absolute after:inset-0 after:rounded-2xl group-hover/persona:text-primary">{persona.name}</Link>
            </h3>
            {paused && <Badge variant="secondary" className="shrink-0">Pausada</Badge>}
          </div>
          {accounts.map((account) => (
            <p key={account.id} className="text-[13px] leading-4 font-medium text-muted-foreground"><AccountName account={account} /></p>
          ))}
        </div>
      </div>
      {/* A primeira coluna é mais larga para caber o crescimento ao lado dos seguidores. */}
      <dl className="grid grid-cols-[1.4fr_1fr_1fr] gap-1 border-t pt-3">
        <Stat label="Seguidores" value={formatCount(followers)} change={growth} />
        <Stat label="Views/vídeo" value={formatCount(summary.medianViews)} />
        <Stat label="Engajamento" value={formatPercent(summary.engagement)} />
      </dl>
      <div className="mt-auto flex flex-col gap-1.5">
        <PostingStrip days={postingDays(videos, STRIP_DAYS)} className="h-5" />
        <p className={cn('line-clamp-2 text-xs text-muted-foreground', !paused && silent && 'text-attention', error && 'text-destructive')}>{status}</p>
      </div>
    </Card>
  )
}
