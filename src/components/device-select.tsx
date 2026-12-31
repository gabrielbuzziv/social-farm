import { SmartphoneIcon } from 'lucide-react'
import { type ReactNode, useState, useTransition } from 'react'
import { useRevalidator } from 'react-router'
import { FieldError } from '@/components/ui/field'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { settle } from '@/hooks/use-action'
import { setAccountDeviceAction } from '@/lib/actions'
import type { Device } from '@/lib/device'
import { accountLabel } from '@/lib/format'
import type { Account } from '@/lib/types'
import { cn } from '@/lib/utils'

interface DeviceSelectProps {
  account: Account
  devices: Device[]
  /** Sem borda, para listas em que o campo se repete em toda linha. */
  quiet?: boolean
}

/** Troca o aparelho de uma conta na hora. Some quando só há um aparelho e a conta já está nele. */
export const DeviceSelect = ({ account, devices, quiet = false }: DeviceSelectProps): ReactNode => {
  const { revalidate } = useRevalidator()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  if (devices.length === 0 || (devices.length === 1 && account.deviceId !== null)) return null
  const change = (deviceId: number | null): void => {
    if (deviceId === null || deviceId === account.deviceId) return
    setError(null)
    startTransition(async () => {
      const result = await settle(() => setAccountDeviceAction(account.id, deviceId))
      if (!result.ok) return setError(result.error)
      await revalidate()
    })
  }
  const items = devices.map(({ id, name }) => ({ value: id, label: name }))
  return (
    <div>
      <Select items={items} value={account.deviceId} onValueChange={change} disabled={pending}>
        <SelectTrigger
          size="sm"
          aria-label={`Aparelho de ${accountLabel(account)}`}
          className={cn('max-w-full', quiet && 'border-transparent bg-transparent shadow-none data-placeholder:text-attention')}
        >
          <SmartphoneIcon className="text-muted-foreground" /><SelectValue placeholder="Escolher aparelho" />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className="w-auto">
          <SelectGroup>{items.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>
      {error && <FieldError className="mt-1">{error}</FieldError>}
    </div>
  )
}
