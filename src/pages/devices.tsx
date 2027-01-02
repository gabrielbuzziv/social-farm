import { PencilIcon, RefreshCwIcon, SmartphoneIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLoaderData, useRevalidator } from 'react-router'
import { AccountName } from '@/components/account-name'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { EditDevice, NewDevice } from '@/components/device-form'
import { IconButton } from '@/components/icon-button'
import { Page } from '@/components/page'
import { PendingButton } from '@/components/pending-button'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { deleteDeviceAction } from '@/lib/actions'
import { systems } from '@/lib/device'
import { cn } from '@/lib/utils'
import type { DevicesScreen } from '@/server/screens'

interface DeviceIconProps {
  className?: string
}

const DeviceIcon = ({ className }: DeviceIconProps): ReactNode => (
  <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground', className)}>
    <SmartphoneIcon aria-hidden className="size-5" />
  </span>
)

type SavedDevice = DevicesScreen['devices'][number]

interface DeviceRowProps {
  device: SavedDevice
  accounts: DevicesScreen['accounts']
}

const DeviceRow = ({ device, accounts }: DeviceRowProps): ReactNode => {
  const { id, name, system, connected, problem, accountIds } = device
  const own = accounts.filter((account) => accountIds.includes(account.id))
  const ready = connected && !problem
  return (
    <li className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
      <DeviceIcon />
      <div className="min-w-0 flex-1">
        <h3 className="truncate font-medium">{name}</h3>
        <p className="flex items-center gap-2 text-muted-foreground">
          {name !== systems[system].name && <span>{systems[system].name}</span>}
          <span className="flex items-center gap-1.5"><span aria-hidden className={cn('size-2 rounded-full', ready ? 'bg-success' : 'bg-foreground/25')} />{ready ? 'Conectado' : connected ? 'Precisa de atenção' : 'Desconectado'}</span>
        </p>
        {problem && <p className="mt-1 text-pretty text-destructive">{problem}</p>}
        {own.length === 0 ? (
          <p className="mt-1.5 text-muted-foreground">Nenhuma conta</p>
        ) : (
          <ul className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-x-4 gap-y-1.5">
            {own.map((account) => <li key={account.id}><AccountName account={account} /></li>)}
          </ul>
        )}
      </div>
      <div className="flex shrink-0 gap-1">
        <EditDevice device={device} accounts={accounts} trigger={<IconButton label={`Editar ${name}`}><PencilIcon /></IconButton>} />
        <ConfirmDialog
          trigger={<IconButton label={`Remover ${name}`}><Trash2Icon /></IconButton>}
          title={`Remover ${name}?`}
          message="As contas dele ficam sem aparelho até você escolher outro, e os agendamentos que só usam ele são excluídos. O histórico de aquecimento não muda."
          confirmLabel="Remover aparelho"
          action={() => deleteDeviceAction(id)}
        />
      </div>
    </li>
  )
}

export const DevicesPage = (): ReactNode => {
  const { devices, available, accounts } = useLoaderData<DevicesScreen>()
  const { revalidate, state } = useRevalidator()
  const search = (
    <PendingButton variant="outline" pending={state === 'loading'} onClick={() => void revalidate()}>
      <RefreshCwIcon data-icon="inline-start" />Procurar aparelhos
    </PendingButton>
  )
  return (
    <Page title="Aparelhos" actions={search}>
      {devices.length > 0 && (
        <Card>
          <CardHeader><CardTitle><h2>Cadastrados</h2></CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y">{devices.map((device) => <DeviceRow key={device.id} device={device} accounts={accounts} />)}</ul>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle><h2>Conectados por cabo</h2></CardTitle></CardHeader>
        <CardContent>
          {available.length === 0 ? (
            <p className="text-pretty text-muted-foreground">
              Nenhum aparelho novo. No iPhone, toque em Confiar. No Android, ative a Depuração USB nas Opções do desenvolvedor.
            </p>
          ) : (
            <ul className="divide-y">
              {available.map((device) => (
                <li key={device.serial} className="flex items-center gap-3 py-4 first:pt-0 last:pb-0">
                  <DeviceIcon />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-medium">{device.model}</h3>
                    {device.problem
                      ? <p className="text-pretty text-destructive">{device.problem}</p>
                      : <p className="truncate text-muted-foreground tabular-nums">{device.serial}</p>}
                  </div>
                  {!device.problem && <NewDevice device={device} accounts={accounts} trigger={<Button aria-label={`Adicionar ${device.model}`}>Adicionar</Button>} />}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </Page>
  )
}
