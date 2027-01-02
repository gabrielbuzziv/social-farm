// @vitest-environment jsdom
import '@/test/dom'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type BoundFunctions, cleanup, type queries, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, nowInSeconds, startOfDay, startOfWeek, toDay } from '@/lib/dates'
import { formatWeek } from '@/lib/format'
import type { Platform } from '@/lib/platform'
import { success } from '@/lib/result'
import { routes } from '@/routes'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-painel-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { connectPanelServer } = await import('@/test/panel-server')

connectPanelServer()
const panelServer = fetch
const phoneCommands = vi.fn<(command: unknown) => void>()
/** Fica de fora só o que sairia deste Mac ou mexeria no celular: GitHub, TikTok e a fila. */
const withoutOutsideWorld = async (address: string, init: RequestInit = {}): Promise<Response> => {
  if (address === '/api/acoes/checkUpdateAction') return Response.json(success({ changes: [], blocked: null, error: null }))
  if (address === '/api/sync') return Response.json({ results: [] })
  if (!address.startsWith('/api/iphone')) return panelServer(address, init)
  if (init.method === 'POST') phoneCommands(JSON.parse(String(init.body)))
  return Response.json({ batch: null, agents: { codex: '', claude: '', grok: '' } })
}

const entry = { minutes: 15, videosWatched: 0, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' }
/** Meio-dia, para o teste não depender da hora em que roda. */
const daysAgo = (days: number): number => addDays(startOfDay(new Date()), -days).getTime() / 1000 + 12 * 60 * 60

const personas = new Map<string, number>()
/** Liga uma conta com o @ igual ao nome, criando a persona se ela ainda não existe. */
const link = (name: string, platform: Platform = 'tiktok'): number => {
  const personaId = personas.get(name) ?? store.insertPersona(name, '')
  personas.set(name, personaId)
  const accountId = store.insertAccount(personaId, name.toLowerCase(), platform)
  getDb().prepare('UPDATE accounts SET last_attempt_at = ? WHERE id = ?').run(nowInSeconds(), accountId)
  return accountId
}

const open = async (address: string): Promise<{ address: () => string }> => {
  const router = createMemoryRouter(routes, { initialEntries: [address] })
  render(<RouterProvider router={router} />)
  await screen.findByRole('main')
  return { address: () => router.state.location.pathname + router.state.location.search }
}
const section = (title: string): BoundFunctions<typeof queries> => within(screen.getByRole('region', { name: new RegExp(`^${title}`) }))
const linksIn = (title: string): (string | null)[] => section(title).getAllByRole('link').map((item) => item.getAttribute('aria-label'))

beforeEach(() => {
  phoneCommands.mockReset()
  vi.stubGlobal('fetch', withoutOutsideWorld)
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  vi.stubGlobal('scrollTo', vi.fn())
  personas.clear()
  getDb().exec("DELETE FROM personas; DELETE FROM schedules; DELETE FROM devices; INSERT INTO devices (id, name, system) VALUES (1, 'iPhone', 'ios')")
})
afterAll(() => {
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('painel vazio', () => {
  it.each([
    ['/', 'Hoje', 'Crie sua primeira persona'],
    ['/contas', 'Contas', 'Crie uma persona para reunir as contas dela.'],
    ['/agenda', 'Agenda', 'A agenda mostra a semana das contas ativas. Ainda não há nenhuma.'],
    ['/desempenho', 'Desempenho', 'Ligue uma conta do TikTok para acompanhar seguidores, views e engajamento.'],
  ])('mostra o primeiro passo em %s', async (address, title, message) => {
    await open(address)
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible()
    expect(screen.getByText(message)).toBeVisible()
  })
})

describe('Hoje', () => {
  beforeEach(() => {
    store.insertWarmup(link('Ana'), { ...entry, startedAt: daysAgo(3) })
    link('Ana', 'instagram')
    store.setMarkedWarm(link('Bia'), daysAgo(1))
    store.insertWarmup(link('Clara'), { ...entry, startedAt: daysAgo(1), warning: 'Muitas ações em pouco tempo' })
    store.insertWarmup(link('Duda', 'instagram'), { ...entry, startedAt: daysAgo(0) })
    store.insertWarmup(link('Zoe'), { ...entry, startedAt: daysAgo(6) })
    link('Eva')
    store.updatePersona(personas.get('Eva') ?? 0, 'Eva', '', 'paused')
  })

  it('separa quem tem aviso, quem falta, quem já aqueceu e quem pode postar', async () => {
    await open('/')
    expect(linksIn('Com aviso')).toEqual(['Clara · TikTok · @clara'])
    expect(section('Com aviso').getByText('Muitas ações em pouco tempo')).toBeVisible()
    // A Zoe perde o progresso antes, e só ela recebe o alerta de prazo.
    expect(linksIn('Falta aquecer')).toEqual(['Zoe · TikTok · @zoe', 'Ana · TikTok · @ana', 'Ana · Instagram · @ana'])
    expect(section('Falta aquecer').getAllByText(/^Perde o progresso/)).toHaveLength(1)
    expect(linksIn('Feito hoje')).toEqual(['Duda · Instagram · @duda'])
    expect(section('Feito hoje').getByText('15 min às 12:00')).toBeVisible()
    expect(linksIn('Prontas para postar')).toEqual(['Bia · TikTok · @bia'])
    expect(screen.queryByText(/@eva/)).toBeNull()
  })

  it('já tem o lugar do agendamento, sem deixar clicar', async () => {
    await open('/')
    const schedule = section('Prontas para postar').getByRole('button', { name: /^Agendar postagem/ })
    expect(schedule).toHaveTextContent('Em breve')
    expect(schedule).toHaveAttribute('aria-disabled', 'true')
  })

  it('começa a aquecer as contas que faltam em dois cliques', async () => {
    const user = userEvent.setup()
    await open('/')
    await user.click(screen.getByRole('button', { name: 'Aquecer 3 contas' }))
    await screen.findByText('GPT conectado')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aquecer 3 contas' }))
    const ids = ['zoe', 'ana'].map((handle) => store.findAccountByHandle(handle)?.id)
    await waitFor(() => expect(phoneCommands).toHaveBeenCalledWith(expect.objectContaining({
      action: 'start', ids: [...ids, store.findAccountByHandle('ana', 'instagram')?.id],
    })))
  })

  it('passa a conta para Feito hoje depois do registro e comemora quando não falta nenhuma', async () => {
    const user = userEvent.setup()
    for (const handle of ['zoe', 'ana']) store.insertWarmup(store.findAccountByHandle(handle)?.id ?? 0, { ...entry, startedAt: daysAgo(0) })
    await open('/')
    expect(screen.queryByText('Tudo aquecido por hoje')).toBeNull()
    await user.click(section('Falta aquecer').getByRole('button', { name: 'Registrar aquecimento de @ana no Instagram' }))
    await user.type(screen.getByLabelText('Duração (min)'), '20')
    await user.click(screen.getByRole('button', { name: 'Registrar aquecimento' }))
    expect(await screen.findByText('Tudo aquecido por hoje')).toBeVisible()
    expect(screen.queryByRole('region', { name: /^Falta aquecer/ })).toBeNull()
    expect(linksIn('Feito hoje')).toContain('Ana · Instagram · @ana')
    // Nada falta, mas dá para aquecer de novo quem quiser.
    expect(screen.getByRole('button', { name: 'Aquecer contas' })).toBeEnabled()
  })

  it('leva ao cadastro quando não há aparelho e explica por que a conta não entra na fila', async () => {
    getDb().exec('DELETE FROM devices')
    await open('/')
    expect(screen.getByRole('link', { name: 'Conectar aparelho' })).toHaveAttribute('href', '/aparelhos')
    expect(section('Falta aquecer').getAllByText('Sem aparelho')).toHaveLength(3)
  })

  it('manda para Contas quando só há persona pausada', async () => {
    getDb().exec("UPDATE personas SET status = 'paused'")
    await open('/')
    expect(screen.getByText('Todas as personas com conta estão pausadas.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Ver contas' })).toHaveAttribute('href', '/contas')
  })
})

describe('Contas', () => {
  beforeEach(() => {
    link('Ana')
    link('Ana', 'instagram')
    store.setMarkedWarm(link('Bia'), daysAgo(1))
    store.insertPersona('Lia', '')
  })
  const accounts = (): (string | null)[] => screen.getAllByRole('heading', { level: 3 }).map(({ textContent }) => textContent)
  const menu = async (label: string, item: string): Promise<UserEvent> => {
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: `Opções de ${label}` }))
    await user.click(await screen.findByRole('menuitem', { name: item }))
    return user
  }

  it('junta as contas por persona e filtra pela situação', async () => {
    const user = userEvent.setup()
    const { address } = await open('/contas')
    expect(screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent)).toEqual(['Ana', 'Bia', 'Lia'])
    expect(accounts()).toEqual(['TikTok @ana', 'Instagram @ana', 'TikTok @bia'])
    await user.click(screen.getByRole('button', { name: /^Aquecidas/ }))
    await waitFor(() => expect(accounts()).toEqual(['TikTok @bia']))
    expect(address()).toBe('/contas?situacao=warm')
    expect(screen.queryByRole('heading', { name: 'Lia' })).toBeNull()
  })

  it('marca como aquecida pelo menu e desfaz', async () => {
    await open('/contas')
    const row = (): BoundFunctions<typeof queries> => within(screen.getByRole('heading', { name: 'TikTok @ana' }).closest('li')!)
    expect(row().getByText('Não começou')).toBeVisible()
    await menu('TikTok · @ana', 'Marcar como aquecida')
    expect(await row().findByText('Aquecida')).toBeVisible()
    await menu('TikTok · @ana', 'Desfazer marcação manual')
    expect(await row().findByText('Não começou')).toBeVisible()
  })

  it('só desliga a conta depois da confirmação, e só a escolhida', async () => {
    await open('/contas')
    const user = await menu('Instagram · @ana', 'Desligar conta')
    const confirm = within(await screen.findByRole('alertdialog', { name: 'Desligar @ana do Instagram?' }))
    expect(store.listAccounts()).toHaveLength(3)
    await user.click(confirm.getByRole('button', { name: 'Desligar conta' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(accounts()).toEqual(['TikTok @ana', 'TikTok @bia']))
    expect(store.findAccountByHandle('ana', 'instagram')).toBeNull()
  })
})

describe('persona', () => {
  it('mostra cada conta em um cartão e aquece só a escolhida', async () => {
    const user = userEvent.setup()
    link('Ana')
    const instagram = link('Ana', 'instagram')
    await open(`/personas/${personas.get('Ana')}`)
    expect(screen.getByRole('heading', { level: 1, name: 'Ana' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Aquecer Instagram · @ana' }))
    await screen.findByText('GPT conectado')
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(phoneCommands).toHaveBeenCalledWith(expect.objectContaining({ ids: [instagram] })))
  })

  it('aquece de novo uma conta já aquecida', async () => {
    const user = userEvent.setup()
    const tiktok = link('Ana')
    store.setMarkedWarm(tiktok, daysAgo(0))
    link('Ana', 'instagram')
    await open(`/personas/${personas.get('Ana')}`)
    await user.click(screen.getByRole('button', { name: 'Aquecer TikTok · @ana' }))
    await screen.findByText('GPT conectado')
    await user.click(screen.getByRole('button', { name: 'Aquecer 1 conta' }))
    await waitFor(() => expect(phoneCommands).toHaveBeenCalledWith(expect.objectContaining({ ids: [tiktok] })))
  })

  it('só oferece agendar na conta aquecida', async () => {
    store.setMarkedWarm(link('Ana'), daysAgo(0))
    link('Ana', 'instagram')
    await open(`/personas/${personas.get('Ana')}`)
    expect(screen.getAllByRole('button', { name: /^Agendar postagem/ })).toHaveLength(1)
    expect(screen.getByText(/^Marcada por você como aquecida\. Esfria/)).toBeVisible()
  })

  it('junta o histórico das contas e abre no filtro do endereço', async () => {
    const user = userEvent.setup()
    store.insertWarmup(link('Ana'), { ...entry, startedAt: daysAgo(1), notes: 'Feed de receitas', likes: 3 })
    const instagram = link('Ana', 'instagram')
    store.insertWarmup(instagram, { ...entry, startedAt: daysAgo(2), notes: 'Reels de decoração' })
    const { address } = await open(`/personas/${personas.get('Ana')}?conta=${instagram}`)
    const history = section('Histórico')
    expect(history.getByText('Reels de decoração')).toBeVisible()
    expect(history.queryByText('Feed de receitas')).toBeNull()
    await user.click(history.getByRole('button', { name: 'Todas' }))
    expect(await history.findByText('Feed de receitas')).toBeVisible()
    expect(history.getByText('2 aquecimentos · 30 min · 3 curtidas')).toBeVisible()
    expect(address()).toContain('conta=todas')
  })

  it('pede a primeira conta de quem ainda não tem', async () => {
    const id = store.insertPersona('Lia', '')
    await open(`/personas/${id}`)
    expect(screen.getByText('Ligue a conta do TikTok ou do Instagram de Lia.')).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Páginas de Lia' })).toBeNull()
  })

  it('sem conta do TikTok, o desempenho volta para as contas', async () => {
    link('Ana', 'instagram')
    const { address } = await open(`/personas/${personas.get('Ana')}/desempenho`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Ana' })).toBeVisible()
    expect(address()).toBe(`/personas/${personas.get('Ana')}`)
    expect(screen.queryByRole('navigation', { name: 'Páginas de Ana' })).toBeNull()
  })

  it('avisa quando a persona não existe, sem perder a barra lateral', async () => {
    await open('/personas/99')
    expect(screen.getByText('Essa página não existe ou foi excluída.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Voltar para Hoje' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: /^Contas/ })).toBeVisible()
  })
})

describe('Agenda', () => {
  it('mostra o que foi feito em cada conta e anda de semana em semana', async () => {
    const user = userEvent.setup()
    const thisWeek = startOfWeek(new Date())
    store.insertWarmup(link('Ana'), { ...entry, startedAt: daysAgo(0) })
    link('Bia', 'instagram')
    const { address } = await open('/agenda')
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getByText(/^@/).textContent)).toEqual(['TikTok @ana', 'Instagram @bia'])
    expect(within(rows[0]!).getAllByRole('cell')[new Date().getDay()]).toHaveTextContent('Aquecimento: 15 min')
    expect(screen.getByText(formatWeek(thisWeek))).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Esta semana' })).toBeNull()

    await user.click(screen.getByRole('link', { name: 'Próxima semana' }))
    const nextWeek = addDays(thisWeek, 7)
    expect(await screen.findByText(formatWeek(nextWeek))).toBeVisible()
    expect(address()).toBe(`/agenda?semana=${toDay(nextWeek)}`)
    expect(screen.queryByText(/^15 min$/)).toBeNull()
    await user.click(screen.getByRole('link', { name: 'Esta semana' }))
    expect(await screen.findByText(formatWeek(thisWeek))).toBeVisible()
  })
})

describe('agendar aquecimento', () => {
  const schedules = () => store.listSchedules()

  it('agenda com as contas que faltam já marcadas e mostra o próximo horário', async () => {
    const user = userEvent.setup()
    const ana = link('Ana')
    store.setMarkedWarm(link('Bia'), daysAgo(1))
    await open('/agenda')
    await user.click(screen.getByRole('button', { name: 'Agendar aquecimento' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByRole('checkbox', { name: /Ana/ })).toBeChecked()
    expect(dialog.getByRole('checkbox', { name: /Bia/ })).not.toBeChecked()
    await user.click(dialog.getByRole('button', { name: 'Dom' }))
    await user.click(dialog.getByRole('button', { name: 'Sáb' }))
    await user.click(dialog.getByRole('button', { name: 'Outro horário' }))
    expect(dialog.queryByRole('button', { name: 'Outro horário' })).toBeNull()
    await user.click(dialog.getByRole('button', { name: 'Agendar' }))
    const list = within(await screen.findByRole('region', { name: 'Aquecimento automático' }))
    expect(list.getByRole('heading', { name: 'De segunda a sexta, às 09:00 e 15:00' })).toBeVisible()
    expect(list.getByText('1 conta · 10 a 15 min cada · GPT')).toBeVisible()
    expect(list.getByText(/^Próximo/)).toBeVisible()
    expect(schedules()).toMatchObject([{ days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], ids: [ana], maxMinutes: 15, enabled: true }])
  })

  it('aponta o que falta e não salva', async () => {
    const user = userEvent.setup()
    link('Ana')
    await open('/agenda')
    await user.click(screen.getByRole('button', { name: 'Agendar aquecimento' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.clear(dialog.getByLabelText('1º horário'))
    await user.click(dialog.getByRole('checkbox', { name: /Ana/ }))
    await user.click(dialog.getByRole('button', { name: 'Agendar' }))
    expect(await dialog.findByText('Preencha o horário.')).toBeVisible()
    expect(dialog.getByText('Selecione pelo menos uma conta.')).toBeVisible()
    expect(schedules()).toEqual([])
  })

  it('pausa, edita e exclui', async () => {
    const user = userEvent.setup()
    const settings = { days: [1], times: ['09:00'], ids: [link('Ana')], agent: 'claude' as const, minutes: 12, maxMinutes: null, prompt: 'Receitas' }
    store.saveSchedule(null, settings)
    await open('/agenda')
    await user.click(screen.getByRole('switch', { name: 'Segunda, às 09:00' }))
    expect(await screen.findByText('Pausado')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Editar: Segunda, às 09:00' }))
    await user.click(screen.getByRole('button', { name: 'Qua' }))
    await user.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('heading', { name: 'Segunda e quarta, às 09:00' })).toBeVisible()
    expect(schedules()).toMatchObject([{ ...settings, days: [1, 3], enabled: false }])
    await user.click(screen.getByRole('button', { name: /^Excluir: / }))
    await user.click(await screen.findByRole('button', { name: 'Excluir agendamento' }))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Aquecimento automático' })).toBeNull())
    expect(schedules()).toEqual([])
  })

  it('avisa em Hoje e na Agenda o horário que não rodou, até dispensar', async () => {
    const user = userEvent.setup()
    const id = store.saveSchedule(null, { days: [1], times: ['09:00'], ids: [link('Ana')], agent: 'codex', minutes: 10, maxMinutes: null, prompt: 'Receitas' })
    store.reachSchedule(id, daysAgo(0), nowInSeconds())
    store.updateScheduleRun(store.listWaitingRuns()[0]!.id, { status: 'missed', detail: 'O Mac estava dormindo.' })
    await open('/agenda')
    expect(screen.getByText('O aquecimento de hoje às 12:00 não rodou')).toBeVisible()
    cleanup()
    await open('/')
    expect(screen.getByText('O Mac estava dormindo.')).toBeVisible()
    expect(screen.getByRole('link', { name: /^Automático/ })).toHaveAttribute('href', '/agenda')
    await user.click(screen.getByRole('button', { name: 'Dispensar' }))
    await waitFor(() => expect(screen.queryByText('O Mac estava dormindo.')).toBeNull())
  })

  it('sem aparelho, leva ao cadastro', async () => {
    link('Ana')
    getDb().exec('DELETE FROM devices')
    await open('/agenda')
    expect(screen.getByRole('link', { name: 'Conectar aparelho' })).toHaveAttribute('href', '/aparelhos')
    expect(screen.queryByRole('button', { name: 'Agendar aquecimento' })).toBeNull()
  })
})

describe('endereços antigos', () => {
  it('o aquecimento leva para Hoje', async () => {
    expect((await open('/aquecimento')).address()).toBe('/')
  })

  it('o aquecimento de uma conta leva até ela, na página da persona', async () => {
    link('Ana')
    const bia = link('Bia')
    expect((await open(`/aquecimento/${bia}`)).address()).toBe(`/personas/${personas.get('Bia')}?conta=${bia}`)
  })

  it('o de uma conta que já saiu leva para Contas', async () => {
    link('Ana')
    expect((await open('/aquecimento/999')).address()).toBe('/contas')
  })
})
