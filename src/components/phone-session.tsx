import { SmartphoneIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { DialogForm } from '@/components/form/form-dialog'
import { useActionForm } from '@/components/form/use-action-form'
import { usePhoneQueue } from '@/components/phone-queue'
import { SessionFields, sessionDefaults, useAgentProblems } from '@/components/session-fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { pluralize } from '@/lib/format'
import { phoneSessionSchema } from '@/schemas/iphone'
import type { SessionAccount } from '@/server/screens'

const submitLabel = (count: number): string => (count === 0 ? 'Selecione as contas' : `Aquecer ${pluralize(count, 'conta', 'contas')}`)

const note = (agent: string): string =>
  `O ${agent} recebe leituras e capturas dos apps selecionados. Comentários exigem sua aprovação em até 45 segundos.`

interface PhoneSessionFormProps {
  accounts: SessionAccount[]
  selected: number[]
  onStarted: () => void
}

const PhoneSessionForm = ({ accounts, selected, onStarted }: PhoneSessionFormProps): ReactNode => {
  const { batch, busy, send } = usePhoneQueue()
  const problems = useAgentProblems()
  const form = useActionForm({
    schema: phoneSessionSchema,
    defaultValues: { ids: selected, ...sessionDefaults(batch) },
    action: (values) => send({ action: 'start', ...values }),
    onSuccess: onStarted,
  })
  const [ids, agent = 'codex'] = useWatch({ control: form.control, name: ['ids', 'agent'] })
  return (
    <DialogForm form={form} disabled={problems?.[agent] !== '' || ids.length === 0 || busy} submitLabel={submitLabel(ids.length)}>
      <SessionFields control={form.control} accounts={accounts} problems={problems} suggestAgent={!batch} note={note} />
    </DialogForm>
  )
}

interface StartPhoneSessionProps {
  accounts: SessionAccount[]
  /** Contas que já chegam marcadas, na ordem em que a fila vai rodar. */
  selected: number[]
  label: string
  /** Nome completo do botão, quando há outros iguais na tela. */
  description?: string
  variant?: 'default' | 'outline'
}

/** Aquece pelo celular. Com as contas já marcadas, a janela serve só para conferir e começar. */
export const StartPhoneSession = ({ accounts, selected, label, description, variant = 'default' }: StartPhoneSessionProps): ReactNode => {
  const { active, busy } = usePhoneQueue()
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open && !active} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={variant} disabled={busy || active} aria-label={description} />}>
        <SmartphoneIcon data-icon="inline-start" />{label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Aquecer contas</DialogTitle></DialogHeader>
        <PhoneSessionForm accounts={accounts} selected={selected} onStarted={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
