import { PlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ChoiceField } from '@/components/form/choice-field'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { SelectField } from '@/components/form/select-field'
import { TextField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { Button } from '@/components/ui/button'
import { addAccountAction } from '@/lib/actions'
import type { Device } from '@/lib/device'
import { platforms } from '@/lib/platform'
import type { Persona } from '@/lib/types'
import { type NewAccountInput, newAccountSchema } from '@/schemas/account'

const networks = Object.entries(platforms).map(([value, { name }]) => ({ value, label: name }))

interface LinkAccountFormProps {
  personaId: number
  devices: Device[]
  onLinked: () => void
}

const LinkAccountForm = ({ personaId, devices, onLinked }: LinkAccountFormProps): ReactNode => {
  const form = useActionForm<NewAccountInput, null>({
    schema: newAccountSchema,
    defaultValues: { personaId, platform: 'tiktok', handle: '' },
    action: addAccountAction,
    onSuccess: onLinked,
  })
  return (
    <DialogForm form={form} submitLabel="Ligar conta">
      <ChoiceField control={form.control} name="platform" label="Rede social" options={networks} />
      <TextField control={form.control} name="handle" label="@ ou link do perfil" placeholder="@nomedaconta" autoComplete="off" autoCapitalize="none" spellCheck={false} />
      {devices.length > 1 && <SelectField control={form.control} name="deviceId" label="Aparelho" options={devices.map(({ id, name }) => ({ value: id, label: name }))} />}
    </DialogForm>
  )
}

interface LinkAccountProps {
  persona: Persona
  devices: Device[]
  variant?: 'default' | 'outline' | 'link'
  className?: string
}

export const LinkAccount = ({ persona, devices, variant = 'outline', className }: LinkAccountProps): ReactNode => (
  <FormDialog
    title={`Ligar conta a ${persona.name}`}
    trigger={<Button variant={variant} aria-label={`Ligar conta a ${persona.name}`} className={className}><PlusIcon data-icon="inline-start" />Ligar conta</Button>}
  >
    {(close) => <LinkAccountForm personaId={persona.id} devices={devices} onLinked={close} />}
  </FormDialog>
)
