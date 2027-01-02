import { type ReactElement, type ReactNode, useState } from 'react'
import { type FieldValues, useFormState } from 'react-hook-form'
import type { ActionForm } from '@/components/form/use-action-form'
import { PendingButton } from '@/components/pending-button'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog'
import { FieldError, FieldGroup } from '@/components/ui/field'

interface FormDialogProps {
  title: string
  trigger: ReactElement
  /** Recebe a função que fecha a janela, para chamar depois de salvar. */
  children: (close: () => void) => ReactNode
}

/** Botão que abre um formulário numa janela. O formulário nasce de novo a cada abertura. */
export const FormDialog = ({ title, trigger, children }: FormDialogProps): ReactNode => {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {children(() => setOpen(false))}
      </DialogContent>
    </Dialog>
  )
}

interface DialogFormProps<Values extends FieldValues> {
  form: ActionForm<Values>
  submitLabel: string
  /** Para esperar algo além do preenchimento, como uma conexão. */
  disabled?: boolean
  /** Fica sempre à vista, acima dos botões, enquanto os campos rolam. */
  summary?: ReactNode
  children: ReactNode
}

/** Corpo que rola, erro geral e rodapé com os botões. */
export const DialogForm = <Values extends FieldValues>({ form, submitLabel, disabled = false, summary, children }: DialogFormProps<Values>): ReactNode => {
  const { errors } = useFormState({ control: form.control })
  return (
    <form onSubmit={form.onSubmit} noValidate className="grid min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] gap-5">
      {/* A folga em volta deixa caber o anel de foco e a área de toque dos campos sem criar barra de rolagem. */}
      <FieldGroup className="-mx-4 -my-2 w-auto overflow-y-auto px-4 py-2">
        {children}
        <FieldError errors={[errors.root]} />
      </FieldGroup>
      {summary}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancelar</DialogClose>
        <PendingButton type="submit" pending={form.pending} disabled={disabled}>{submitLabel}</PendingButton>
      </DialogFooter>
    </form>
  )
}
