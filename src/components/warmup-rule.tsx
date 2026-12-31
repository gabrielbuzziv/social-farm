import { SlidersHorizontalIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { updateWarmupRuleAction } from '@/lib/actions'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { TextField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { Button } from '@/components/ui/button'
import { FieldDescription } from '@/components/ui/field'
import type { WarmupRule } from '@/lib/types'
import { type WarmupRuleInput, warmupRuleSchema } from '@/schemas/warmup'

interface RuleFormProps {
  rule: WarmupRule
  onSaved: () => void
}

const RuleForm = ({ rule, onSaved }: RuleFormProps): ReactNode => {
  const form = useActionForm<WarmupRuleInput, null>({
    schema: warmupRuleSchema,
    defaultValues: rule,
    action: updateWarmupRuleAction,
    onSuccess: onSaved,
  })
  return (
    <DialogForm form={form} submitLabel="Salvar">
      <TextField control={form.control} name="days" label="Dias diferentes com aquecimento" type="number" min={1} max={60} />
      <TextField control={form.control} name="minutes" label="Minutos somados" type="number" min={1} max={6000} />
      <TextField control={form.control} name="pauseDays" label="Dias parada até esfriar" type="number" min={1} max={60} />
      <FieldDescription>A regra vale para as duas redes. No TikTok, as postagens sincronizadas também contam como atividade.</FieldDescription>
    </DialogForm>
  )
}

interface EditWarmupRuleProps {
  rule: WarmupRule
}

export const EditWarmupRule = ({ rule }: EditWarmupRuleProps): ReactNode => (
  <FormDialog title="Quando a conta está aquecida" trigger={<Button variant="outline"><SlidersHorizontalIcon data-icon="inline-start" />Regra de aquecimento</Button>}>
    {(close) => <RuleForm rule={rule} onSaved={close} />}
  </FormDialog>
)
