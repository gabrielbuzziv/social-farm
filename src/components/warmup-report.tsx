import { SearchIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { AccountName } from '@/components/account-name'
import { Card } from '@/components/ui/card'
import { DeleteWarmup, EditWarmup } from '@/components/warmup-dialogs'
import { WarmupVideos } from '@/components/warmup-videos'
import { fromDay } from '@/lib/dates'
import { formatMinutes, formatTime, formatWeekday } from '@/lib/format'
import type { Account, WarmupSession } from '@/lib/types'
import { describeActions } from '@/lib/warmup'

interface SessionActionsProps {
  session: WarmupSession
}

const SessionActions = ({ session }: SessionActionsProps): ReactNode => {
  const actions = describeActions(session).join(' · ')
  const hasVideos = session.videosWatched + session.videosPartial > 0
  return (
    <p className="font-medium tabular-nums">
      {hasVideos && <WarmupVideos complete={session.videosWatched} partial={session.videosPartial} />}
      {hasVideos && actions && ' · '}
      {actions || (!hasVideos && 'Nenhuma interação anotada')}
    </p>
  )
}

interface SessionProps extends SessionActionsProps {
  account: Account
  showAccount: boolean
}

const Session = ({ session, account, showAccount }: SessionProps): ReactNode => (
  <li className="flex gap-4 px-4 py-3">
    <div className="w-14 shrink-0 pt-1.5 tabular-nums">
      <p className="font-medium">{formatTime(session.startedAt)}</p>
      <p className="text-muted-foreground">{formatMinutes(session.minutes)}</p>
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1.5">
      {showAccount && <p className="-mb-1 text-[13px] text-muted-foreground"><AccountName account={account} /></p>}
      <SessionActions session={session} />
      {session.warning && (
        <p className="flex gap-2 font-medium text-destructive"><TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" /><span>{session.warning}</span></p>
      )}
      {session.searches && (
        <p className="flex gap-2"><SearchIcon aria-hidden strokeWidth={1.75} className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><span><span className="sr-only">Buscas: </span>{session.searches}</span></p>
      )}
      {session.notes && <p className="max-w-[70ch] wrap-break-word whitespace-pre-line text-muted-foreground">{session.notes}</p>}
    </div>
    <div className="flex shrink-0 gap-2 max-sm:flex-col">
      <EditWarmup session={session} platform={account.platform} />
      <DeleteWarmup sessionId={session.id} />
    </div>
  </li>
)

interface WarmupReportProps {
  /** Aquecimentos de cada dia, do mais recente ao mais antigo. */
  days: [day: string, sessions: WarmupSession[]][]
  accounts: Account[]
}

export const WarmupReport = ({ days, accounts }: WarmupReportProps): ReactNode => (
  <div className="flex flex-col gap-5">
    {days.map(([day, sessions]) => (
      <section key={day}>
        <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
          <h3 className="font-heading text-base font-bold tracking-tight">{formatWeekday(fromDay(day))}</h3>
          <p className="shrink-0 font-semibold tabular-nums">{formatMinutes(sessions.reduce((total, { minutes }) => total + minutes, 0))}</p>
        </div>
        <Card className="py-0">
          <ul className="divide-y">
            {sessions.map((session) => {
              const account = accounts.find(({ id }) => id === session.accountId)
              return account && <Session key={session.id} session={session} account={account} showAccount={accounts.length > 1} />
            })}
          </ul>
        </Card>
      </section>
    ))}
  </div>
)
