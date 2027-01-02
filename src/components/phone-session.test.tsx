// @vitest-environment jsdom
import '@/test/dom'
import { screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PhoneQueueProvider } from '@/components/phone-queue'
import { StartPhoneSession } from '@/components/phone-session'
import type { Device } from '@/lib/device'
import { type PhoneBatch, defaultPrompt } from '@/lib/iphone'
import type { SessionAccount } from '@/server/screens'
import { renderAt } from '@/test/render-at'

const iphone: Device = { id: 1, name: 'iPhone', system: 'ios', serial: null }
const galaxy: Device = { id: 2, name: 'Galaxy', system: 'android', serial: 'R5CT' }
const accounts: SessionAccount[] = [
  { id: 1, persona: 'Ana', platform: 'tiktok', handle: 'ana', reason: '', today: 0, pending: true, warm: false, device: iphone },
  { id: 2, persona: 'Bia', platform: 'instagram', handle: 'bia', reason: 'Aviso recente', today: 0, pending: false, warm: false, device: iphone },
  { id: 3, persona: 'Duda', platform: 'instagram', handle: 'duda', reason: '', today: 1, pending: false, warm: false, device: iphone },
]
const refusal = (error: string): Response => Response.json({ error }, { status: 409 })

// Nada aqui chega ao celular: só importa o que a janela pede e como mostra a resposta.
let batch: PhoneBatch | null = null
const start = vi.fn<(command: unknown) => Response>()
const check = vi.fn<() => Response>()
const connections = (codex: string, claude: string): Response => Response.json({ batch: null, agents: { codex, claude, grok: '' } })

const open = async (list = accounts, selected: number[] = []): Promise<UserEvent> => {
  const user = userEvent.setup()
  renderAt(<PhoneQueueProvider><StartPhoneSession accounts={list} selected={selected} label="Abrir" /></PhoneQueueProvider>)
  await user.click(screen.getByRole('button', { name: 'Abrir' }))
  return user
}
const account = (name: string): HTMLElement => screen.getByRole('checkbox', { name: new RegExp(name) })
const accountOrder = (): (string | null)[] => screen.getAllByText(/^@/).map(({ textContent }) => textContent)
const minimum = (): HTMLElement => screen.getByRole('spinbutton', { name: /Mínimo/ })
const maximum = (): HTMLElement => screen.getByRole('spinbutton', { name: /Máximo/ })
const fixed = (): HTMLElement => screen.getByRole('checkbox', { name: 'Tempo fixo' })
const lowerThumb = (): HTMLElement => screen.getByRole('slider', { name: /Mínimo/ })
const upperThumb = (): HTMLElement => screen.getByRole('slider', { name: /Máximo/ })

describe('aquecer pelo celular', () => {
  beforeEach(() => {
    batch = null
    start.mockReset().mockImplementation(() => Response.json({ batch: null }))
    check.mockReset().mockImplementation(() => connections('', ''))
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      if (init.method === 'POST') return start(JSON.parse(String(init.body)))
      return path.includes('check') ? check() : Response.json({ batch })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('chega com as contas marcadas e pronta para começar, na ordem recebida', async () => {
    const user = await open(accounts, [3, 1])
    expect(screen.getByRole('group', { name: 'Contas (2)' })).toBeVisible()
    await screen.findByText('GPT conectado')
    await user.click(screen.getByRole('button', { name: 'Aquecer 2 contas' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [3, 1] })))
  })

  it('lista primeiro quem falta aquecer hoje e por último quem não pode entrar', async () => {
    await open([
      { ...accounts[1]!, id: 7, handle: 'gil' },
      ...accounts,
      { id: 8, persona: 'Lia', platform: 'tiktok', handle: 'lia', reason: '', today: 0, pending: true, warm: false, device: iphone },
    ])
    expect(accountOrder()).toEqual(['TikTok @ana', 'TikTok @lia', 'Instagram @duda', 'Instagram @gil', 'Instagram @bia'])
    expect(account('@bia')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByText('Aviso recente')).toHaveLength(2)
    expect(screen.getByText('Já aqueceu hoje')).toBeVisible()
  })

  it('marca todas as contas livres de uma vez', async () => {
    const user = await open()
    expect(await screen.findByText('GPT conectado')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Selecione as contas' })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    expect(screen.getByRole('group', { name: 'Contas (2)' })).toBeVisible()
    expect(account('bia')).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Aquecer 2 contas' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(screen.getByRole('button', { name: 'Selecione as contas' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('separa as aquecidas em outra aba e soma o que foi marcado nas duas', async () => {
    const user = await open([
      ...accounts,
      { id: 9, persona: 'Isa', platform: 'tiktok', handle: 'isa', reason: '', today: 0, pending: false, warm: true, device: iphone },
      { id: 10, persona: 'Rui', platform: 'tiktok', handle: 'rui', reason: 'Limite diário', today: 2, pending: false, warm: true, device: iphone },
    ], [1, 3])
    expect(screen.getByRole('tab', { name: 'Para aquecer (2)' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('checkbox', { name: /@isa/ })).toBeNull()
    await user.click(screen.getByRole('tab', { name: 'Aquecidas' }))
    expect(screen.queryByRole('checkbox', { name: /@ana/ })).toBeNull()
    expect(account('@isa')).not.toBeChecked()
    expect(account('@rui')).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    expect(screen.getByRole('group', { name: 'Contas (3)' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Limpar seleção' }))
    expect(screen.getByRole('group', { name: 'Contas (2)' })).toBeVisible()
    await user.click(account('@isa'))
    expect(screen.getByRole('tab', { name: 'Aquecidas (1)' })).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Aquecer 3 contas' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [1, 3, 9] })))
  })

  it('abre na aba das aquecidas quando a conta escolhida é uma delas', async () => {
    await open([...accounts, { ...accounts[0]!, id: 9, handle: 'isa', pending: false, warm: true }], [9])
    expect(screen.getByRole('tab', { name: 'Aquecidas (1)' })).toHaveAttribute('aria-selected', 'true')
    expect(account('@isa')).toBeChecked()
  })

  it('dispensa as abas quando não há conta aquecida', async () => {
    await open()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('separa as contas por aparelho e deixa rodar só no Android', async () => {
    const user = await open([
      ...accounts,
      { id: 4, persona: 'Lia', platform: 'tiktok', handle: 'lia', reason: '', today: 0, pending: true, warm: false, device: galaxy },
      { id: 5, persona: 'Eva', platform: 'tiktok', handle: 'eva', reason: 'Limite diário', today: 2, pending: false, warm: false, device: galaxy },
      { id: 6, persona: 'Gil', platform: 'tiktok', handle: 'gil', reason: 'Sem aparelho', today: 0, pending: true, warm: false, device: null },
    ])
    expect(screen.getAllByRole('heading', { level: 3 }).map((title) => title.textContent)).toEqual(['iPhone', 'Galaxy', 'Sem aparelho'])
    expect(screen.queryByRole('button', { name: 'Usar só Sem aparelho' })).toBeNull()
    await user.click(account('ana'))
    await user.click(screen.getByRole('button', { name: 'Usar só Galaxy' }))
    expect(account('ana')).not.toBeChecked()
    expect(account('eva')).not.toBeChecked()
    await user.click(await screen.findByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [4] })))
  })

  it('roda na ordem em que as contas foram marcadas e fecha ao começar', async () => {
    const user = await open()
    await user.click(account('Instagram @duda'))
    await user.click(account('TikTok @ana'))
    await user.click(await screen.findByRole('button', { name: 'Aquecer 2 contas' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(start.mock.calls).toEqual([[{ action: 'start', ids: [3, 1], minutes: 10, maxMinutes: 15, prompt: defaultPrompt, agent: 'codex' }]])
  })

  it('mostra o prompt da última fila resumido e só abre o campo quando a pessoa quer mudar', async () => {
    batch = { id: 'fila', created: 1, minutes: 5, prompt: 'Vídeos de leitura.', agent: 'codex', jobs: [], active: false, stopping: false }
    check.mockImplementation(() => Response.json({ batch, agents: { codex: '', claude: '', grok: '' } }))
    const user = await open(accounts, [1])
    expect(await screen.findByText('Vídeos de leitura.')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Prompt de conteúdo' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Editar prompt de conteúdo' }))
    const prompt = screen.getByRole('textbox', { name: 'Prompt de conteúdo' })
    expect(prompt).toHaveFocus()
    await user.clear(prompt)
    await user.type(prompt, 'Vídeos de receitas.')
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [1], prompt: 'Vídeos de receitas.' })))
  })

  it('permite testar exatamente 3 minutos com tempo fixo', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.click(fixed())
    expect(screen.getAllByRole('slider')).toHaveLength(1)
    const minutes = screen.getByRole('spinbutton', { name: 'Minutos por conta' })
    await user.clear(minutes)
    await user.type(minutes, '3')
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '3')
    expect(screen.getByText('3 min de navegação')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith({ action: 'start', ids: [1], minutes: 3, maxMinutes: '', prompt: defaultPrompt, agent: 'codex' }))
  })

  it('move cada controle de minuto em minuto e mantém pelo menos 1 minuto de diferença', async () => {
    const user = await open()
    await user.click(screen.getByRole('button', { name: 'Selecionar todas' }))
    await user.click(minimum())
    await user.tab()
    expect(lowerThumb()).toHaveFocus()
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}')
    expect(minimum()).toHaveValue(3)
    await user.tab()
    expect(upperThumb()).toHaveFocus()
    await user.keyboard('{Home}{ArrowLeft}')
    expect(maximum()).toHaveValue(4)
    await user.tab({ shift: true })
    await user.keyboard('{ArrowRight}')
    expect(minimum()).toHaveValue(3)
    expect(screen.getByText('6 a 8 min de navegação')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Aquecer 2 contas' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith({ action: 'start', ids: [1, 3], minutes: 3, maxMinutes: 4, prompt: defaultPrompt, agent: 'codex' }))
  })

  it('amplia a escala na ponta e permite digitar valores maiores', async () => {
    const user = await open()
    await user.click(minimum())
    await user.tab()
    await user.tab()
    const end = Number(upperThumb().getAttribute('max'))
    await user.keyboard('{End}{ArrowRight}')
    expect(maximum()).toHaveValue(end + 1)
    await user.clear(maximum())
    await user.type(maximum(), '601')
    expect(upperThumb()).toHaveAttribute('aria-valuenow', '601')
    await user.click(fixed())
    await user.click(fixed())
    expect(maximum()).toHaveValue(601)
  })

  it('recusa extremos iguais e permite corrigir pelo mínimo', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.clear(maximum())
    await user.type(maximum(), '10')
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    expect(await screen.findByText('O máximo deve ser pelo menos 1 minuto maior que o mínimo.')).toBeVisible()
    expect(screen.queryByText(/min de navegação/)).toBeNull()
    expect(start).not.toHaveBeenCalled()
    await user.clear(minimum())
    await user.type(minimum(), '3')
    await waitFor(() => expect(maximum()).toBeValid())
    expect(screen.getByText('3 a 10 min de navegação')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledOnce())
  })

  it('não transforma o máximo apagado em tempo fixo sem a escolha do usuário', async () => {
    const user = await open()
    await user.click(account('ana'))
    await user.clear(maximum())
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    expect(await screen.findByText('Informe a duração em minutos.')).toBeVisible()
    expect(fixed()).not.toBeChecked()
    expect(start).not.toHaveBeenCalled()
  })

  it('mostra a recusa do painel e mantém a seleção', async () => {
    start.mockImplementation(() => refusal('Já existe uma fila em uso.'))
    const user = await open()
    await user.click(account('ana'))
    await user.click(await screen.findByRole('button', { name: 'Aquecer 1 conta' }))
    expect(await screen.findByText('Já existe uma fila em uso.')).toBeVisible()
    expect(account('ana')).toBeChecked()
  })

  it('envia a IA escolhida e avisa quem recebe as capturas', async () => {
    const user = await open()
    expect(await screen.findByText('GPT conectado')).toBeVisible()
    expect(screen.getByText(/^O GPT recebe/)).toBeVisible()
    await user.click(screen.getByRole('radio', { name: 'Claude' }))
    expect(screen.getByText('Claude conectado')).toBeVisible()
    expect(screen.getByText(/^O Claude recebe/)).toBeVisible()
    await user.click(account('ana'))
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [1], agent: 'claude' })))
  })

  it('envia o Grok quando ele é o escolhido', async () => {
    const user = await open()
    await user.click(screen.getByRole('radio', { name: 'Grok' }))
    expect(await screen.findByText('Grok conectado')).toBeVisible()
    await user.click(account('ana'))
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ ids: [1], agent: 'grok' })))
  })

  it('já marca o Claude na primeira sessão de quem só conectou o Claude, sem impedir a troca', async () => {
    check.mockImplementation(() => connections('O GPT não está pronto.', ''))
    const user = await open()
    expect(await screen.findByText('Claude conectado')).toBeVisible()
    expect(screen.getByRole('radio', { name: 'Claude' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'GPT' }))
    expect(screen.getByRole('radio', { name: 'GPT' })).toBeChecked()
    expect(screen.getByText('O GPT não está pronto.')).toBeVisible()
    await user.click(account('ana'))
    expect(screen.getByRole('button', { name: 'Aquecer 1 conta' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('repete a IA da última fila, mesmo desconectada', async () => {
    batch = { id: 'fila', created: 1, minutes: 5, prompt: 'livros', agent: 'claude', jobs: [], active: false, stopping: false }
    check.mockImplementation(() => Response.json({ batch, agents: { codex: '', claude: 'O Claude não está pronto.', grok: '' } }))
    await open()
    expect(await screen.findByText('O Claude não está pronto.')).toBeVisible()
    expect(screen.getByRole('radio', { name: 'Claude' })).toBeChecked()
  })

  it('fica travada quando nada está conectado, inclusive para a tecla Enter', async () => {
    check.mockImplementation(() => refusal('Acesso local necessário.'))
    const user = await open()
    expect(await screen.findByText('Acesso local necessário.')).toBeVisible()
    expect(screen.getByText('Conexão indisponível')).toBeVisible()
    await user.click(account('ana'))
    expect(screen.getByRole('button', { name: 'Aquecer 1 conta' })).toHaveAttribute('aria-disabled', 'true')
    await user.type(minimum(), '{Enter}')
    expect(start).not.toHaveBeenCalled()
  })
})
