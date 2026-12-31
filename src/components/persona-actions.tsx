import { PencilIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { deletePersonaAction, updatePersonaAction } from '@/lib/actions'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { ChoiceField } from '@/components/form/choice-field'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { TextField, TextareaField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { IconButton } from '@/components/icon-button'
import type { Persona } from '@/lib/types'
import { editPersonaSchema } from '@/schemas/persona'

const statusOptions = [{ value: 'active', label: 'Ativa' }, { value: 'paused', label: 'Pausada' }]

interface EditPersonaFormProps {
  persona: Persona
  onSaved: () => void
}

const EditPersonaForm = ({ persona, onSaved }: EditPersonaFormProps): ReactNode => {
  const form = useActionForm({
    schema: editPersonaSchema,
    defaultValues: persona,
    action: updatePersonaAction,
    onSuccess: onSaved,
  })
  return (
    <DialogForm form={form} submitLabel="Salvar">
      <TextField control={form.control} name="name" label="Nome" autoComplete="off" />
      <TextareaField control={form.control} name="about" label="Quem é" className="min-h-40" />
      <ChoiceField control={form.control} name="status" label="Situação" options={statusOptions} />
    </DialogForm>
  )
}

interface PersonaActionsProps {
  persona: Persona
}

export const PersonaActions = ({ persona }: PersonaActionsProps): ReactNode => {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 @xl/main:gap-2">
      <FormDialog title="Editar persona" trigger={<IconButton label="Editar persona"><PencilIcon /></IconButton>}>
        {(close) => <EditPersonaForm persona={persona} onSaved={close} />}
      </FormDialog>
      <ConfirmDialog
        trigger={<IconButton label="Excluir persona"><Trash2Icon /></IconButton>}
        title={`Excluir ${persona.name}?`}
        message="As fotos, as contas ligadas, os aquecimentos e todo o histórico de números saem do painel. Nada muda nas redes sociais."
        confirmLabel="Excluir persona"
        action={() => deletePersonaAction(persona.id)}
        onDone={() => void navigate('/contas')}
      />
    </div>
  )
}
