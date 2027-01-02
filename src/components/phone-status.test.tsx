// @vitest-environment jsdom
import '@/test/dom'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { PhoneStatus } from '@/components/phone-status'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import { renderAt } from '@/test/render-at'

const job = (values: Partial<PhoneJob>): PhoneJob => ({ id: 'a', accountId: 1, platform: 'tiktok', handle: 'bia', device: { id: 1, name: 'iPhone', system: 'ios', serial: null }, minutes: 5, status: 'running', detail: '', ...values })
const batchOf = (...jobs: PhoneJob[]): PhoneBatch => ({
  id: 'fila', created: Date.now(), minutes: 5, agent: 'codex', prompt: 'teste', jobs, stopping: false,
  active: jobs.some(({ status }) => status === 'running' || status === 'retrying' || status === 'queued'),
})
const watching = (): PhoneJob => job({
  progress: {
    started: Date.now() - 65_000, likes: ['@nina'], comments: [], searches: [], warning: '',
    videos: [{ author: '@nina', seconds: 20 }, { author: '@lia', seconds: 20 }],
    events: [{ at: Date.now() - 65_000, message: 'Perfil confirmado. Sessão iniciada.' }, { at: Date.now(), message: 'Assistindo a @lia' }],
  },
})

let batch: PhoneBatch
let down = false
const picture = vi.fn<() => Response>()
const command = vi.fn<(body: unknown) => void>()
const show = (): void => { renderAt(<PhoneQueueProvider><PhoneStatus warmups={[]} /></PhoneQueueProvider>) }
const statValue = (label: string): string | null | undefined => screen.getByText(label).parentElement?.querySelector('dd')?.textContent

describe('andamento da fila', () => {
  beforeEach(() => {
    picture.mockReset().mockImplementation(() => new Response('imagem'))
    command.mockReset()
    down = false
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (down) throw new TypeError('Failed to fetch')
      if (path === '/api/iphone/tela') return picture()
      if (path.startsWith('/api/iphone/log/')) return Response.json({ entries: [{ at: Date.now(), kind: 'tool', text: 'ver() → imagem' }] })
      if (init.method === 'POST') command(JSON.parse(String(init.body)))
      return Response.json({ batch })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('mostra a tela, o que está acontecendo e quanto já foi visto', async () => {
    batch = batchOf(watching(), job({ id: 'b', accountId: 2, handle: 'duda', status: 'queued' }))
    show()
    expect(await screen.findByText('Ao vivo', {}, { timeout: 4000 })).toBeVisible()
    expect(screen.getByRole('img', { name: 'Tela de iPhone neste momento' })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Assistindo a @lia')
    expect(screen.getByText('Navegação').closest('li')).toHaveAttribute('aria-current', 'step')
    expect(statValue('Vídeos vistos')).toBe('2')
    expect(statValue('Curtida')).toBe('1')
    expect(screen.getByText(/^1:0\d$/)).toBeVisible()
    expect(within(screen.getByRole('list', { name: 'Atividade' })).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('Na fila · 5 min')).toBeVisible()
  })

  it('segue mostrando o andamento quando a imagem falha', async () => {
    picture.mockImplementation(() => new Response(null, { status: 503 }))
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    batch = batchOf(watching())
    show()
    expect(await screen.findByText('Conectando à tela…')).toBeVisible()
    expect(await screen.findByText('Sem imagem de iPhone', {}, { timeout: 6000 })).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Assistindo a @lia')
    expect(screen.queryByRole('img', { name: /Tela de iPhone/ })).toBeNull()
    log.mockRestore()
  }, 8000)

  it('pede aprovação do comentário e para a fila', async () => {
    const running = watching()
    batch = batchOf({ ...running, progress: { ...running.progress!, pending: { id: 'sugestao', autor: '@lia', legenda: 'Mala', comentario: 'E as meias?' } } })
    show()
    expect(await screen.findByRole('timer')).toHaveTextContent(/^Expira em 4[3-5] s$/)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Aprovar e publicar' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ action: 'approve', id: 'fila', suggestion: 'sugestao' }))
    await user.click(screen.getByRole('button', { name: 'Parar fila' }))
    await waitFor(() => expect(command).toHaveBeenLastCalledWith({ action: 'stop', id: 'fila' }))
  })

  it('avisa que o painel caiu e volta sozinho quando ele responde', async () => {
    batch = batchOf(watching())
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    show()
    await screen.findByText('Assistindo a @lia', { selector: '[role=status]' })
    down = true
    expect(await screen.findByText('O painel não responde. A fila continua rodando neste computador.', {}, { timeout: 4000 })).toBeVisible()
    down = false
    await waitFor(() => expect(screen.queryByText(/O painel não responde/)).toBeNull(), { timeout: 4000 })
    log.mockRestore()
  }, 12_000)

  it('abre o log do agente da conta em andamento', async () => {
    batch = batchOf(watching())
    show()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Log do agente' }))
    expect(within(await screen.findByRole('list', { name: 'Log do agente' })).getByText('ver() → imagem')).toBeVisible()
  })

  it('diz onde parou e retoma a fila', async () => {
    const running = watching()
    batch = { ...batchOf({ ...running, status: 'stopped', detail: 'A execução parou sem aviso.', progress: { ...running.progress!, elapsed: 65 } }), resumable: true }
    show()
    expect(await screen.findByText('Parou em 1:05 de 5:00')).toBeVisible()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retomar' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ action: 'resume', id: 'fila' }))
  })

  it('mostra o motivo e o horário da próxima tentativa, sem capturar a tela durante a espera', async () => {
    const retryAt = Date.now() + 8000
    const detail = 'A tela não respondeu.'
    batch = batchOf(job({ status: 'retrying', attempt: 2, retryAt, detail, failures: [{ at: Date.now(), message: detail }] }))
    show()
    expect(await screen.findByText(detail)).toBeVisible()
    expect(screen.getByRole('status')).toHaveTextContent('Tentativa 3 de 3 às ' + new Date(retryAt).toLocaleTimeString('pt-BR'))
    expect(screen.getByRole('button', { name: 'Parar fila' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Retomar' })).toBeNull()
    expect(picture).not.toHaveBeenCalled()
  })

  it('identifica a nova tentativa e mantém o motivo da falha junto da atividade', async () => {
    const message = 'Tentativa 1 falhou. A tela não respondeu.'
    batch = batchOf({ ...watching(), attempt: 2, failures: [{ at: Date.now() - 80_000, message }] })
    show()
    expect(await screen.findByRole('status')).toHaveTextContent('Tentativa 2 de 3')
    const activity = within(screen.getByRole('list', { name: 'Atividade' })).getAllByRole('listitem')
    expect(activity[0]).toHaveTextContent('Assistindo a @lia')
    expect(activity.at(-1)).toHaveTextContent(message)
  })

  it('mostra o histórico mesmo quando a falha veio antes do primeiro evento da ponte', async () => {
    const message = 'Tentativa 1 falhou. A conexão caiu.'
    batch = batchOf(job({ status: 'failed', detail: 'A conexão caiu.', attempt: 3, failures: [{ at: Date.now(), message }] }))
    show()
    await userEvent.setup().click(await screen.findByText('Ver histórico'))
    expect(await screen.findByText(message)).toBeVisible()
    expect(screen.getByText('Falhou · 3 tentativas')).toBeVisible()
  })

  it('ocupa uma linha quando deu tudo certo e mostra as contas a pedido', async () => {
    batch = batchOf(job({ status: 'done' }), job({ id: 'b', accountId: 2, handle: 'duda', status: 'done' }))
    show()
    const user = userEvent.setup()
    const toggle = await screen.findByRole('button', { name: 'Ver detalhes' })
    expect(screen.getByRole('heading', { name: /Última fila/ })).toHaveTextContent('2 de 2 concluídas')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Concluída')).toBeNull()
    await user.click(toggle)
    expect(screen.getAllByText('Concluída')).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByText('Concluída')).toBeNull()
  })

  it('recolhe a falha de outro dia, mas ainda deixa retomar', async () => {
    batch = { ...batchOf(job({ status: 'failed', detail: 'Perfil divergente.' })), created: Date.now() - 48 * 60 * 60_000, resumable: true }
    show()
    expect(await screen.findByRole('button', { name: 'Ver detalhes' })).toBeVisible()
    expect(screen.queryByText('Perfil divergente.')).toBeNull()
    expect(screen.getByRole('button', { name: 'Retomar' })).toBeEnabled()
  })

  it('não pede imagem do iPhone quando a fila terminou', async () => {
    batch = batchOf(job({ status: 'failed', detail: 'Perfil divergente.' }))
    show()
    expect(await screen.findByText('Perfil divergente.')).toBeVisible()
    expect(screen.getByText('Falhou')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Retomar' })).toBeNull()
    expect(picture).not.toHaveBeenCalled()
  })
})
