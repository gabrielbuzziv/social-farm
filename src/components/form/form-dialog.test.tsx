// @vitest-environment jsdom
import '@/test/dom'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { useWatch } from 'react-hook-form'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { TextField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { type Result, failure, success } from '@/lib/result'
import { renderAt } from '@/test/render-at'

const schema = z.object({ title: z.string().trim().min(1, 'Escreva o título.') })
type Values = z.input<typeof schema>

const action = vi.fn<(values: Values) => Promise<Result<null>>>()

interface TitleFormProps {
  onSaved: () => void
}

const TitleForm = ({ onSaved }: TitleFormProps): ReactNode => {
  const form = useActionForm({ schema, defaultValues: { title: '' }, action, onSuccess: onSaved })
  return <DialogForm form={form} submitLabel="Salvar"><TextField control={form.control} name="title" label="Título" /></DialogForm>
}

const open = async (): Promise<UserEvent> => {
  const user = userEvent.setup()
  renderAt(<FormDialog title="Nova nota" trigger={<button type="button">Anotar</button>}>{(close) => <TitleForm onSaved={close} />}</FormDialog>)
  await user.click(screen.getByRole('button', { name: 'Anotar' }))
  return user
}
const title = (): HTMLElement => screen.getByLabelText('Título')

describe('formulário em janela', () => {
  beforeEach(() => action.mockReset())

  it('envia uma vez só enquanto a ação não responde e fecha quando dá certo', async () => {
    const reply = Promise.withResolvers<Result<null>>()
    action.mockReturnValue(reply.promise)
    const user = await open()
    await user.type(title(), ' Fralda {Enter}{Enter}')
    const save = screen.getByRole('button', { name: /Salvar/ })
    expect(save).toHaveAttribute('aria-disabled', 'true')
    await user.click(save)
    expect(action.mock.calls).toEqual([[{ title: ' Fralda ' }]])

    await act(async () => reply.resolve(success(null)))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('mostra a falha geral sem apagar o que foi digitado e deixa tentar de novo', async () => {
    action.mockResolvedValue(failure('O disco está cheio.'))
    const user = await open()
    await user.type(title(), 'Fralda{Enter}')
    expect(await screen.findByText('O disco está cheio.')).toBeVisible()
    expect(title()).toHaveValue('Fralda')
    expect(title()).toBeValid()
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2))
  })

  it('abre em branco depois de cancelar', async () => {
    const user = await open()
    await user.type(title(), 'Fralda')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await user.click(screen.getByRole('button', { name: 'Anotar' }))
    expect(title()).toHaveValue('')
    expect(action).not.toHaveBeenCalled()
  })

  it('mostra o resumo entre os campos e os botões, fora da área que rola', async () => {
    const Summarized = (): ReactNode => {
      const form = useActionForm({ schema, defaultValues: { title: '' }, action, onSuccess: () => undefined })
      const summary = <p role="status">Resumo: {useWatch({ control: form.control, name: 'title' }) || 'sem título'}</p>
      return <DialogForm form={form} submitLabel="Salvar" summary={summary}><TextField control={form.control} name="title" label="Título" /></DialogForm>
    }
    const user = userEvent.setup()
    renderAt(<FormDialog title="Nova nota" trigger={<button type="button">Anotar</button>}>{() => <Summarized />}</FormDialog>)
    await user.click(screen.getByRole('button', { name: 'Anotar' }))
    const summary = screen.getByRole('status')
    expect(summary).toHaveTextContent('Resumo: sem título')
    await user.type(title(), 'Fralda')
    expect(summary).toHaveTextContent('Resumo: Fralda')
    const after = (node: HTMLElement): boolean => !!(summary.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(after(title())).toBe(false)
    expect(after(screen.getByRole('button', { name: 'Salvar' }))).toBe(true)
    expect(title().closest('.overflow-y-auto')).not.toContainElement(summary)
  })
})
