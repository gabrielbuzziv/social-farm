import { ArrowUpRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccountMenu } from '@/components/account-menu'
import { AccountName } from '@/components/account-name'
import { AccountStatus } from '@/components/account-status'
import { DeviceSelect } from '@/components/device-select'
import { LinkButton } from '@/components/link-button'
import { LiveDot } from '@/components/live-dot'
import { usePhoneQueue } from '@/components/phone-queue'
import { StartPhoneSession } from '@/components/phone-session'
import { SchedulePost } from '@/components/soon'
import { Card } from '@/components/ui/card'
import { WarmupBadge } from '@/components/warmup-badge'
import { RegisterWarmup } from '@/components/warmup-dialogs'
import { WarmupProgress } from '@/components/warmup-progress'
import { WarmupStrip } from '@/components/warmup-strip'
import type { Device } from '@/lib/device'
import { accountLabel, profileUrl } from '@/lib/format'
import { openJob } from '@/lib/iphone'
import type { WarmupRule } from '@/lib/types'
import { describeDeadline, explainWarmup, warmupDays } from '@/lib/warmup'
import type { SessionAccount } from '@/server/screens'
import type { WarmupOverview } from '@/server/warmup-overview'

const STRIP_DAYS = 28

interface AccountCardProps {
  warmup: WarmupOverview
  rule: WarmupRule
  devices: Device[]
  /** Contas da persona, para a janela de aquecer. */
  sessionAccounts: SessionAccount[]
}

/** Uma conta inteira: em que pé está e o que dá para fazer com ela. As linhas acompanham as do cartão ao lado. */
export const AccountCard = ({ warmup, rule, devices, sessionAccounts }: AccountCardProps): ReactNode => {
  const { batch } = usePhoneQueue()
  const { account, assessment, sessions } = warmup
  const canWarm = sessionAccounts.some(({ id, reason }) => id === account.id && !reason)
  const deadline = describeDeadline(assessment)
  const job = openJob(batch, account.id)
  return (
    <Card className="row-span-4 grid grid-cols-1 grid-rows-subgrid *:mx-(--card-spacing)">
      <div className="@container/account">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 font-heading text-base font-bold tracking-[-0.025em]">
            <a href={profileUrl(account)} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 rounded-sm underline-offset-4 hover:underline">
              <AccountName account={account} /><ArrowUpRightIcon aria-hidden className="hidden size-4 shrink-0 text-muted-foreground @2xs/account:block" />
            </a>
          </h2>
          <div className="-my-2 -mr-2 flex shrink-0 items-center gap-1"><WarmupBadge state={assessment.state} /><AccountMenu warmup={warmup} /></div>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5">
          <AccountStatus account={account} />
          {devices.length === 0
            ? <Link to="/aparelhos" className="rounded-sm font-medium text-primary underline-offset-4 hover:underline">Conectar aparelho</Link>
            : <div className="-my-2 -ml-3 max-w-full empty:hidden"><DeviceSelect account={account} devices={devices} quiet /></div>}
        </div>
      </div>
      <p>{explainWarmup(assessment, rule, account.markedWarmAt !== null, account.platform)}{deadline && ` ${deadline}.`}</p>
      <div className="flex flex-col gap-5">
        <WarmupProgress assessment={assessment} rule={rule} />
        <WarmupStrip days={warmupDays(sessions, STRIP_DAYS)} dailyTarget={rule.minutes / rule.days} />
      </div>
      <div className="flex flex-wrap gap-2">
        {job ? (
          <LinkButton to="/" variant="outline">
            <LiveDot active={job.status !== 'queued'} />{job.status === 'queued' ? 'Na fila' : 'Aquecendo agora'}
          </LinkButton>
        ) : (
          <>
            {canWarm && (
              <StartPhoneSession
                accounts={sessionAccounts}
                selected={[account.id]}
                label="Aquecer"
                description={`Aquecer ${accountLabel(account)}`}
                variant={assessment.state === 'warm' ? 'outline' : 'default'}
              />
            )}
            <RegisterWarmup account={account} variant="outline" />
            {assessment.state === 'warm' && <SchedulePost />}
          </>
        )}
      </div>
    </Card>
  )
}
