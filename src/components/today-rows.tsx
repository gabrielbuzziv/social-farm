import { CheckIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccountName } from '@/components/account-name'
import { Portrait } from '@/components/portrait'
import { RegisterWarmup } from '@/components/warmup-dialogs'
import { WarmupProgress } from '@/components/warmup-progress'
import { WarmupRing } from '@/components/warmup-ring'
import { toDay } from '@/lib/dates'
import { accountLabel, formatMinutes, formatTime } from '@/lib/format'
import type { WarmupRule } from '@/lib/types'
import { cn } from '@/lib/utils'
import { describeDeadline, describeStage, explainWarmup, glanceAt, isCoolingSoon } from '@/lib/warmup'
import type { WarmupOverview } from '@/server/warmup-overview'

const rowClass = 'relative px-4 py-3.5 text-sm transition-colors duration-150 hover:bg-muted/60 @xl/list:px-5'

interface RowProps {
  warmup: WarmupOverview
  rule: WarmupRule
}

/** De quem é a conta. O nome leva à página dela e a linha inteira serve de área de clique. */
const Identity = ({ warmup, rule, children }: RowProps & { children?: ReactNode }): ReactNode => {
  const { persona, account, portrait, assessment } = warmup
  return (
    <div className="flex min-w-0 items-center gap-3">
      <WarmupRing warmup={glanceAt(assessment, rule)} className="size-11">
        <Portrait personaId={persona.id} name={persona.name} file={portrait} />
      </WarmupRing>
      <div className="min-w-0">
        <h3 className="truncate text-[15px] font-semibold tracking-[-0.015em]">
          <Link
            to={`/personas/${persona.id}?conta=${account.id}`}
            aria-label={`${persona.name} · ${accountLabel(account)}`}
            className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            {persona.name}
          </Link>
        </h3>
        <p className="text-[13px] text-muted-foreground"><AccountName account={account} /></p>
        {children}
      </div>
    </div>
  )
}

interface PendingRowProps extends RowProps {
  /** Por que o celular não pode aquecer esta conta agora. Vazio quando pode. */
  obstacle: string
}

export const PendingRow = ({ warmup, rule, obstacle }: PendingRowProps): ReactNode => (
  <li className={cn(rowClass, 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 @2xl/list:grid-cols-[minmax(12rem,1fr)_minmax(14rem,1.1fr)_auto]')}>
    <Identity warmup={warmup} rule={rule}>
      {obstacle && <p className="text-[13px] font-medium text-attention">{obstacle}</p>}
    </Identity>
    <div className="col-span-full row-start-2 @2xl/list:col-span-1 @2xl/list:row-start-auto">
      {warmup.assessment.state === 'warming'
        ? <WarmupProgress assessment={warmup.assessment} rule={rule} />
        : <p className="text-muted-foreground">{explainWarmup(warmup.assessment, rule, false)}</p>}
      {isCoolingSoon(warmup.assessment) && <p className="mt-1.5 text-[13px] font-medium text-attention">{describeDeadline(warmup.assessment)}</p>}
    </div>
    <div className="relative"><RegisterWarmup account={warmup.account} variant="outline" /></div>
  </li>
)

export const WarningRow = ({ warmup, rule }: RowProps): ReactNode => (
  <li className={cn(rowClass, 'grid items-center gap-x-6 gap-y-2 @2xl/list:grid-cols-[minmax(12rem,1fr)_minmax(14rem,1.6fr)]')}>
    <Identity warmup={warmup} rule={rule} />
    <div>
      <p className="font-medium wrap-anywhere text-destructive">{warmup.assessment.warning}</p>
      <p className="text-muted-foreground">{describeStage(warmup.assessment, rule)}</p>
    </div>
  </li>
)

export const DoneRow = ({ warmup, rule }: RowProps): ReactNode => {
  const today = toDay(new Date())
  const sessions = warmup.sessions.filter(({ startedAt }) => toDay(new Date(startedAt * 1000)) === today)
  const last = sessions[0]
  return (
    <li className={cn(rowClass, 'flex items-center justify-between gap-4')}>
      <Identity warmup={warmup} rule={rule} />
      <p className="flex shrink-0 items-center gap-2 text-muted-foreground tabular-nums">
        <CheckIcon aria-hidden className="size-4 text-success" />
        {formatMinutes(sessions.reduce((total, { minutes }) => total + minutes, 0))}{last && ` às ${formatTime(last.startedAt)}`}
      </p>
    </li>
  )
}

export const ReadyRow = ({ warmup, rule }: RowProps): ReactNode => (
  <li className={rowClass}>
    <Identity warmup={warmup} rule={rule}>
      <p className={cn('text-[13px] text-muted-foreground', isCoolingSoon(warmup.assessment) && 'font-medium text-attention')}>
        {describeDeadline(warmup.assessment)}
      </p>
    </Identity>
  </li>
)
