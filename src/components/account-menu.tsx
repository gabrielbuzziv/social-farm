import { ArrowUpRightIcon, EllipsisIcon, FlameIcon, UnlinkIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { useAction } from '@/hooks/use-action'
import { deleteAccountAction, markWarmAction } from '@/lib/actions'
import { accountLabel, profileUrl } from '@/lib/format'
import { platforms } from '@/lib/platform'
import type { WarmupOverview } from '@/server/warmup-overview'

interface AccountMenuProps {
  warmup: WarmupOverview
}

/** O que se faz poucas vezes com uma conta. */
export const AccountMenu = ({ warmup: { account, assessment } }: AccountMenuProps): ReactNode => {
  const [disconnecting, setDisconnecting] = useState(false)
  const marked = account.markedWarmAt !== null
  const mark = useAction(() => markWarmAction(account.id, !marked))
  const network = platforms[account.platform].name
  return (
    <>
      {mark.error && <FieldError>{mark.error}</FieldError>}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Opções de ${accountLabel(account)}`} />}>
          <EllipsisIcon aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          <DropdownMenuItem render={<a href={profileUrl(account)} target="_blank" rel="noreferrer" />}><ArrowUpRightIcon />Abrir no {network}</DropdownMenuItem>
          {(marked || assessment.state !== 'warm') && (
            <DropdownMenuItem disabled={mark.pending} onClick={mark.run}><FlameIcon />{marked ? 'Desfazer marcação manual' : 'Marcar como aquecida'}</DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setDisconnecting(true)}><UnlinkIcon />Desligar conta</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={disconnecting}
        onOpenChange={setDisconnecting}
        title={`Desligar @${account.handle} do ${network}?`}
        message="Os aquecimentos e o histórico desta conta saem do painel. Nada muda na rede social."
        confirmLabel="Desligar conta"
        action={() => deleteAccountAction(account.id)}
      />
    </>
  )
}
