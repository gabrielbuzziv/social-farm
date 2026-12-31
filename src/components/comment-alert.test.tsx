// @vitest-environment jsdom
import '@/test/dom'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CommentAlert } from '@/components/comment-alert'
import { PhoneQueueProvider, usePhoneQueue } from '@/components/phone-queue'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import { renderAt } from '@/test/render-at'

const pending = { id: 'sugestao', autor: '@lia', legenda: 'Mala da maternidade', comentario: 'E as meias?' }
const batchWith = (values: Partial<PhoneJob> = {}, suggestion?: typeof pending): PhoneBatch => ({
  id: 'fila', created: Date.now(), minutes: 5, agent: 'codex', prompt: 'teste', active: true, stopping: false,
  jobs: [{
    id: 'a', accountId: 1, platform: 'tiktok', handle: 'bia', device: { id: 1, name: 'iPhone', system: 'ios', serial: null }, minutes: 5,
    status: 'running', detail: '',
    progress: { started: Date.now(), likes: [], comments: [], searches: [], events: [{ at: Date.now(), message: 'Aguardando' }], warning: '', pending: suggestion },
    ...values,
  }],
})

let batch: PhoneBatch
const command = vi.fn<(body: unknown) => void>()

/** Avisa que a fila já foi lida, para o teste saber que o aviso não apareceu por escolha. */
const Loaded = (): string => (usePhoneQueue().batch ? 'fila lida' : '')
const show = async (address: string): Promise<HTMLElement | null> => {
  renderAt(<PhoneQueueProvider><Loaded /><CommentAlert /></PhoneQueueProvider>, address)
  await screen.findByText('fila lida')
  return screen.queryByRole('region', { name: 'Comentário para aprovar' })
}

describe('aviso de comentário', () => {
  beforeEach(() => {
    command.mockReset()
    vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
      if (init.method === 'POST') command(JSON.parse(String(init.body)))
      return Response.json({ batch })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('leva o pedido às outras telas, com o que será publicado e o tempo que resta', async () => {
    batch = batchWith({}, pending)
    const alert = within((await show('/contas'))!)
    expect(alert.getByRole('heading', { name: 'TikTok · @bia quer comentar' })).toBeVisible()
    expect(alert.getByText('@lia · Mala da maternidade')).toBeVisible()
    expect(alert.getByText('E as meias?')).toBeVisible()
    expect(alert.getByRole('timer')).toHaveTextContent(/^Expira em \d+ s$/)
    await userEvent.click(alert.getByRole('button', { name: 'Ignorar' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ action: 'skip', id: 'fila', suggestion: 'sugestao' }))
  })

  it('não repete o pedido na tela Hoje, que já mostra a fila', async () => {
    batch = batchWith({}, pending)
    expect(await show('/')).toBeNull()
  })

  it('não aparece sem pedido nem depois que a sessão da conta terminou', async () => {
    batch = batchWith()
    expect(await show('/contas')).toBeNull()
  })

  it('some quando a sessão que pediu já acabou', async () => {
    batch = batchWith({ status: 'failed' }, pending)
    expect(await show('/contas')).toBeNull()
  })
})
