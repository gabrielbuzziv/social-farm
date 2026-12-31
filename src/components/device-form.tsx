import { type ReactElement, type ReactNode, useId } from 'react'
import { type Control, type FieldPath, type FieldValues, useController } from 'react-hook-form'
import { AccountName } from '@/components/account-name'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { TextField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { addDeviceAction, updateDeviceAction } from '@/lib/actions'
import type { ConnectedDevice, Device } from '@/lib/device'
import { type EditDeviceInput, type NewDeviceInput, editDeviceSchema, newDeviceSchema } from '@/schemas/device'
import type { DeviceAccount } from '@/server/screens'

interface AccountsFieldProps<Values extends FieldValues> {
  control: Control<Values>
  name: FieldPath<Values>
  accounts: DeviceAccount[]
  deviceId?: number
}

const AccountsField = <Values extends FieldValues>({ control, name, accounts, deviceId }: AccountsFieldProps<Values>): ReactNode => {
  const { field, fieldState } = useController({ control, name })
  const selected: number[] = field.value
  const titleId = useId()
  if (accounts.length === 0) return null
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <FieldTitle id={titleId}>Contas neste aparelho</FieldTitle>
      <div className="max-h-72 divide-y overflow-y-auto rounded-lg border">
        {accounts.map(({ id, persona, device, ...account }) => (
          <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-muted/50 has-data-checked:bg-muted">
            <Checkbox
              checked={selected.includes(id)}
              onCheckedChange={(checked) => field.onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
            />
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block truncate font-medium">{persona}</span>
              <AccountName account={account} className="text-[13px] text-muted-foreground" />
            </span>
            {/* Marcar aqui tira a conta do outro aparelho. */}
            {device && device.id !== deviceId && <span className="max-w-32 truncate text-xs text-muted-foreground">{device.name}</span>}
          </label>
        ))}
      </div>
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

interface FormProps {
  accounts: DeviceAccount[]
  onSaved: () => void
}

const NewDeviceForm = ({ device, accounts, onSaved }: FormProps & { device: ConnectedDevice }): ReactNode => {
  const form = useActionForm<NewDeviceInput, null>({
    schema: newDeviceSchema,
    defaultValues: {
      name: device.model, system: device.system, serial: device.serial,
      accountIds: accounts.filter((account) => !account.device).map(({ id }) => id),
    },
    action: addDeviceAction,
    onSuccess: onSaved,
  })
  return (
    <DialogForm form={form} submitLabel="Adicionar aparelho">
      <TextField control={form.control} name="name" label="Nome" autoComplete="off" />
      <AccountsField control={form.control} name="accountIds" accounts={accounts} />
    </DialogForm>
  )
}

const EditDeviceForm = ({ device, accounts, onSaved }: FormProps & { device: Device & { accountIds: number[] } }): ReactNode => {
  const form = useActionForm<EditDeviceInput, null>({
    schema: editDeviceSchema,
    defaultValues: { id: device.id, name: device.name, accountIds: device.accountIds },
    action: updateDeviceAction,
    onSuccess: onSaved,
  })
  return (
    <DialogForm form={form} submitLabel="Salvar">
      <TextField control={form.control} name="name" label="Nome" autoComplete="off" />
      <AccountsField control={form.control} name="accountIds" accounts={accounts} deviceId={device.id} />
    </DialogForm>
  )
}

interface NewDeviceProps {
  device: ConnectedDevice
  accounts: DeviceAccount[]
  trigger: ReactElement
}

export const NewDevice = ({ device, accounts, trigger }: NewDeviceProps): ReactNode => (
  <FormDialog title="Adicionar aparelho" trigger={trigger}>
    {(close) => <NewDeviceForm device={device} accounts={accounts} onSaved={close} />}
  </FormDialog>
)

interface EditDeviceProps {
  device: Device & { accountIds: number[] }
  accounts: DeviceAccount[]
  trigger: ReactElement
}

export const EditDevice = ({ device, accounts, trigger }: EditDeviceProps): ReactNode => (
  <FormDialog title={device.name} trigger={trigger}>
    {(close) => <EditDeviceForm device={device} accounts={accounts} onSaved={close} />}
  </FormDialog>
)
