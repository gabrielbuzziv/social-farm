import type { ReactNode } from 'react'
import { useSync } from '@/components/sync-provider'
import { formatCount } from '@/lib/format'
import type { Account } from '@/lib/types'
import { cn } from '@/lib/utils'

interface AccountStatusProps {
  account: Account
  className?: string
}

/** O que o painel leu do perfil. Só existe no TikTok. */
export const AccountStatus = ({ account, className }: AccountStatusProps): ReactNode => {
  const { syncing } = useSync()
  if (account.platform !== 'tiktok') return null
  if (syncing.has(account.id)) return <p className={cn('text-muted-foreground', className)}>Lendo o TikTok…</p>
  if (account.lastError) return <p className={cn('text-destructive', className)}>{account.lastError}</p>
  return (
    <p className={cn('text-muted-foreground tabular-nums', className)}>
      {account.followers === null ? 'Ainda sem dados' : `${formatCount(account.followers)} seguidores`}
    </p>
  )
}
