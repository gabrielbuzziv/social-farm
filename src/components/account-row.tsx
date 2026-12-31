import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccountMenu } from '@/components/account-menu'
import { AccountName } from '@/components/account-name'
import { AccountStatus } from '@/components/account-status'
import { DeviceSelect } from '@/components/device-select'
import { WarmupBadge } from '@/components/warmup-badge'
import type { Device } from '@/lib/device'
import type { WarmupRule } from '@/lib/types'
import { describeStage } from '@/lib/warmup'
import type { WarmupOverview } from '@/server/warmup-overview'

interface AccountRowProps {
  warmup: WarmupOverview
  rule: WarmupRule
  devices: Device[]
}

/** Uma conta na lista de cadastro, com as mesmas colunas em toda persona. */
export const AccountRow = ({ warmup, rule, devices }: AccountRowProps): ReactNode => {
  const { persona, account, assessment } = warmup
  return (
    <li className="relative grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 px-4 py-2 text-sm transition-colors duration-150 hover:bg-muted/60 @xl/main:px-5 @2xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_11.5rem_auto] @5xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_11.5rem_auto]">
      <div className="min-w-0">
        <h3 className="font-medium">
          <Link
            to={`/personas/${persona.id}?conta=${account.id}`}
            className="block rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"
          >
            <AccountName account={account} />
          </Link>
        </h3>
        <AccountStatus account={account} className="pl-5 text-[13px]" />
      </div>
      <div className="col-span-full flex flex-wrap items-center gap-x-2.5 gap-y-1 @2xl/main:col-span-1">
        <WarmupBadge state={assessment.state} />
        <p className="text-muted-foreground tabular-nums">{describeStage(assessment, rule)}</p>
      </div>
      <div className="relative -ml-3 w-fit max-w-full empty:hidden max-@2xl/main:col-span-full"><DeviceSelect account={account} devices={devices} quiet /></div>
      <div className="relative col-start-2 row-start-1 flex items-center gap-2 @2xl/main:col-start-4"><AccountMenu warmup={warmup} /></div>
    </li>
  )
}
