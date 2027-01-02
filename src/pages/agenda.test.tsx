// @vitest-environment jsdom
import '@/test/dom'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ConnectedDevice } from '@/lib/device'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import type { AgendaScreen } from '@/server/screens'
import type { ScheduleSettings } from '@/server/store'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-tela-'))
process.env.UGC_DATA_DIR = dir

// Nada aqui chega a um celular: a lista de aparelhos no cabo e a abertura da fila são simuladas.
const connected: ConnectedDevice[] = []
vi.mock('@/server/devices', async (original) => ({
  ...await original<typeof import('@/server/devices')>(), connectedDevices: async () => connected,
}))
const startFailure = { message: '' }
vi.mock('@/server/iphone-runner', async (original) => {
  const runner = await original<typeof import('@/server/iphone-runner')>()
  const { getDb: db } = await import('@/server/db')
  const { getAccount } = await import('@/server/store')
  const startBatch = async (ids: number[], minutes: number, prompt: string): Promise<PhoneBatch> => {
    if (startFailure.message) throw Error(startFailure.message)
    const device = { id: 1, name: 'iPhone 16', system: 'ios', serial: null } as const
    const jobs = ids.map((accountId): PhoneJob => (
      { id: randomUUID(), accountId, platform: 'tiktok', handle: getAccount(accountId)!.handle, device, minutes, status: 'queued', detail: '' }
    ))
    const batch: PhoneBatch = { id: randomUUID(), created: Date.now(), minutes, prompt, agent: 'codex', jobs, active: true, stopping: false, pid: process.pid }
    db().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run(batch.id, Date.now(), JSON.stringify(batch))
    return batch
  }
  return { ...runner, startBatch, checkAgents: async () => ({ codex: '', claude: '' }) }
})

const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { latestBatch } = await import('@/server/iphone-runner')
const { resetScheduler } = await import('@/server/scheduler')
const { connectPanelServer } = await import('@/test/panel-server')
const { loadScreen } = await import('@/lib/load-screen')
const { TooltipProvider } = await import('@/components/ui/tooltip')
const { AgendaPage } = await import('@/pages/agenda')
const { DevicesPage } = await import('@/pages/devices')

const [first] = store.listDevices()
const phone = first!.id
store.renameDevice(phone, 'iPhone 16')
const otherPhone = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-FICTICIA' })
const account = (handle: string, device: number | null = phone): number => store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', device)
const clara = account('clara.dicas')
const nina = account('nina.organiza')
const bia = account('bia.viaja')
const ana = account('ana.fit', otherPhone)

// Quarta, 30 de dezembro de 2026, 13:00. A semana vai de segunda 28 a domingo 3.
const at = (day: number, hour: number, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime() / 1000
const base: ScheduleSettings = {
  deviceIds: [phone], days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], accountIds: [clara, nina, bia], agent: 'codex',
  minutes: 10, maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: true, timeAccounts: {},
}
const create = (change: Partial<ScheduleSettings> = {}): number => {
  vi.setSystemTime(new Date(2026, 11, 27, 8))
  const id = store.insertSchedule({ ...base, ...change })
  vi.setSystemTime(new Date(2026, 11, 30, 13))
  return id
}
const ran = (schedule: number, dueAt: number, outcome: Partial<Parameters<typeof store.updateScheduleRun>[1]>): void => {
  store.updateScheduleRun(store.insertScheduleRun(schedule, dueAt)!, { status: 'done', detail: '', ...outcome })
}

const show = async (): Promise<UserEvent> => {
  const router = createMemoryRouter([
    { path: '/agenda', loader: ({ request }) => loadScreen('/agenda', request.signal), Component: AgendaPage, HydrateFallback: () => null },
    { path: '*', element: <p>Outra página</p> },
  ], { initialEntries: ['/agenda'] })
  render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>)
  await screen.findByRole('heading', { name: 'Agenda', level: 1 })
  return userEvent.setup()
}
const stat = (label: string): HTMLElement => screen.getByText(label).closest('div')!
const row = (name: RegExp): HTMLElement => screen.getByRole('switch', { name }).closest('li')!
const weekdaysRow = (): HTMLElement => row(/de segunda a sexta/)
const week = (): HTMLElement => screen.getByRole('region', { name: 'Esta semana' })
const dayOf = (name: string): HTMLElement => within(week()).getByRole('heading', { name: new RegExp(`^${name}`) }).closest('li')!

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 13))
  latestBatch()
  getDb().exec('DELETE FROM schedules; DELETE FROM phone_batches; DELETE FROM warmup_sessions; UPDATE accounts SET marked_warm_at = NULL')
  for (const id of [clara, nina, bia]) store.setAccountDevice(id, phone)
  store.setAccountDevice(ana, otherPhone)
  connected.length = 0
  connected.push({ system: 'ios', serial: 'OUTRA-SERIE', model: 'iPhone', problem: null })
  startFailure.message = ''
  resetScheduler()
})

afterAll(() => {
  vi.useRealTimers()
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('página da agenda', () => {
  connectPanelServer()

  it('sem contas em nenhum celular, leva para Aparelhos', async () => {
    for (const id of [clara, nina, bia, ana]) store.setAccountDevice(id, null)
    await show()
    expect(screen.getByText('Marque as contas de um celular para agendar as sessões dele.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Ver aparelhos' })).toHaveAttribute('href', '/aparelhos')
    expect(screen.queryByRole('button', { name: 'Novo agendamento' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Contas na semana' })).toBeVisible()
  })

  it('mostra os agendamentos e, abaixo, a semana de cada conta', async () => {
    create()
    await show()
    expect(weekdaysRow()).toBeVisible()
    const accounts = within(screen.getByRole('region', { name: 'Contas na semana' }))
    expect(accounts.getAllByText(/^@/).map((handle) => handle.textContent)).toEqual(['TikTok @ana.fit', 'TikTok @bia.viaja', 'TikTok @clara.dicas', 'TikTok @nina.organiza'])
    expect(accounts.getByRole('button', { name: /^Agendar postagem/ })).toHaveAttribute('aria-disabled', 'true')
  })

  it('sem agendamentos, convida a criar o primeiro e mostra ele depois de salvo', async () => {
    const user = await show()
    expect(screen.getByText('Nenhum agendamento ainda')).toBeVisible()
    expect(document.title).toBe('Agenda · Social Farm')
    await user.click(screen.getByRole('button', { name: 'Novo agendamento' }))
    await user.click(await screen.findByRole('button', { name: 'Salvar agendamento' }))
    expect(await screen.findByRole('switch', { name: 'Agendamento de segunda a sexta, às 09:00' })).toBeChecked()
    expect(store.listSchedules()).toMatchObject([{ times: ['09:00'], accountIds: [bia, clara, nina] }])
    expect(stat('Próxima execução')).toHaveTextContent('Amanhã, 09:00 iPhone 16 · 3 perfis')
  })

  it('resume a agenda: próxima execução, ativos, hoje e a semana', async () => {
    const weekdays = create()
    const daily = create({ deviceIds: [otherPhone], days: [0, 1, 2, 3, 4, 5, 6], times: ['12:30', '20:00'], accountIds: [ana] })
    store.setScheduleEnabled(create({ days: [6, 0], times: ['11:00'], accountIds: [clara] }), false)
    store.setMarkedWarm(bia, at(29, 8))
    ran(weekdays, at(28, 9), { total: 3, done: 3 })
    ran(daily, at(28, 12, 30), { status: 'failed', total: 1, detail: '@ana.fit: iPhone 11 não respondeu.' })
    ran(weekdays, at(29, 9), { status: 'partial', total: 3, done: 2 })
    ran(daily, at(29, 20), { status: 'missed', detail: 'O Mac estava dormindo.' })
    ran(weekdays, at(30, 9), { total: 2, done: 2 })
    ran(daily, at(30, 12, 30), { status: 'skipped', detail: 'Você pulou esta execução.' })
    await show()
    expect(stat('Próxima execução')).toHaveTextContent('Hoje, 15:00 iPhone 16 · 2 perfis')
    expect(stat('Agendamentos ativos')).toHaveTextContent('2 de 3')
    expect(stat('Execuções hoje')).toHaveTextContent('1 de 3')
    expect(stat('Nesta semana')).toHaveTextContent('3 de 5 1 falhou · 1 perdida')
    expect(screen.getByText('iPhone 16 conectado')).toBeVisible()
    expect(screen.getByText('iPhone 11 desconectado')).toBeVisible()
  })

  it('mostra na semana o que rodou, com o resultado, e o que ainda vai rodar', async () => {
    const weekdays = create()
    const daily = create({ deviceIds: [otherPhone], days: [0, 1, 2, 3, 4, 5, 6], times: ['20:00'], accountIds: [ana] })
    store.setScheduleEnabled(create({ days: [6], times: ['11:00'], accountIds: [clara] }), false)
    store.setMarkedWarm(bia, at(29, 8))
    ran(weekdays, at(28, 9), { total: 3, done: 3 })
    ran(daily, at(28, 20), { status: 'failed', total: 1 })
    ran(weekdays, at(29, 9), { status: 'partial', total: 3, done: 2 })
    ran(daily, at(29, 20), { status: 'missed', detail: 'O Mac estava dormindo.' })
    ran(weekdays, at(30, 9), { status: 'running', total: 2, done: 1 })
    store.insertScheduleRun(weekdays, at(30, 12))
    await show()
    expect(dayOf('Seg')).toHaveTextContent('09:00iPhone 16Feita · 3 de 3' + '20:00iPhone 11Falhou')
    expect(dayOf('Ter')).toHaveTextContent('09:00iPhone 16Parcial · 2 de 3' + '20:00iPhone 11Perdida')
    expect(dayOf('Qua')).toHaveAttribute('aria-current', 'date')
    expect(dayOf('Qua')).toHaveTextContent('09:00iPhone 16Rodando · 1 de 2' + '12:00iPhone 16Aguardando a fila' + '15:00iPhone 162 perfis' + '20:00iPhone 111 perfil')
    expect(dayOf('Qui')).not.toHaveAttribute('aria-current')
    expect(dayOf('Sáb')).toHaveTextContent('11:00iPhone 16Pausado' + '20:00iPhone 111 perfil')
    expect(dayOf('Dom')).toHaveTextContent('20:00iPhone 111 perfil')
    // Só o que já rodou abre os detalhes.
    expect(within(dayOf('Seg')).getAllByRole('button')).toHaveLength(2)
    expect(within(dayOf('Dom')).queryByRole('button')).toBeNull()
    expect(within(week()).getAllByRole('listitem').slice(0, 2).map((item) => item.textContent)).toEqual(['iPhone 16', 'iPhone 11'])
  })

  it('abre os detalhes da execução, com cada conta, e liga ao log só a da fila mais recente', async () => {
    const weekdays = create({ accountIds: [clara, nina] })
    const jobs = [
      { platform: 'tiktok', handle: 'clara.dicas', status: 'done', detail: '12 min · 9 até o fim' },
      { platform: 'tiktok', handle: 'nina.organiza', status: 'failed', detail: 'A conta não trocou de perfil.' },
    ] as const
    getDb().prepare('INSERT INTO phone_batches VALUES (?,0,?,?)').run('fila-nova', Date.now(), JSON.stringify({ id: 'fila-nova', jobs: [{ id: 'conta', status: 'done' }], active: false }))
    ran(weekdays, at(29, 9), { status: 'partial', total: 2, done: 1, batchId: 'fila-antiga', jobs: [...jobs] })
    ran(weekdays, at(30, 9), { status: 'done', total: 2, done: 2, batchId: 'fila-nova', jobs: [jobs[0], { ...jobs[1], status: 'done', detail: '' }] })
    ran(weekdays, at(29, 15), { status: 'missed', detail: 'O Mac estava dormindo.' })
    const user = await show()
    await user.click(screen.getByRole('button', { name: 'Ontem, 09:00 · iPhone 16: Parcial · 1 de 2' }))
    const details = await screen.findByRole('dialog')
    expect(details).toHaveTextContent('Ontem, 09:00 · iPhone 16')
    expect(within(details).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'TikTok · @clara.dicasFeita12 min · 9 até o fim', 'TikTok · @nina.organizaFalhouA conta não trocou de perfil.',
    ])
    expect(within(details).queryByRole('link')).toBeNull()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Ontem, 15:00 · iPhone 16: Perdida' }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Perdida. O Mac estava dormindo.')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Hoje, 09:00 · iPhone 16: Feita · 2 de 2' }))
    expect(within(await screen.findByRole('dialog')).getByRole('link', { name: 'Ver o log em Hoje' })).toHaveAttribute('href', '/')
  })

  it('avisa da execução perdida e dispensa o aviso', async () => {
    const weekdays = create()
    ran(weekdays, at(28, 15), { status: 'failed', detail: '@clara.dicas: iPhone 16 não respondeu.' })
    ran(weekdays, at(29, 15), { status: 'missed', detail: 'O Mac estava dormindo.' })
    const user = await show()
    const alert = screen.getByText(/A execução de ontem às 15:00 foi perdida\./).closest('div[role=status]') as HTMLElement
    expect(alert).toHaveTextContent('O Mac estava dormindo.')
    await user.click(within(alert).getByRole('button', { name: 'Dispensar' }))
    await waitFor(() => expect(screen.queryByText(/foi perdida/)).toBeNull())
    expect(screen.queryByText(/falhou\./)).toBeNull()
    expect(store.latestScheduleAlert(0)).toBeNull()
  })

  it('roda de novo a execução que falhou, direto do aviso', async () => {
    const weekdays = create({ accountIds: [clara, nina] })
    ran(weekdays, at(30, 9), { status: 'failed', detail: '@clara.dicas: iPhone 16 não respondeu.' })
    const user = await show()
    const alert = screen.getByText(/A execução de hoje às 09:00 falhou\./).closest('div[role=status]') as HTMLElement
    expect(alert).toHaveTextContent('@clara.dicas: iPhone 16 não respondeu.')
    await user.click(within(alert).getByRole('button', { name: 'Rodar agora' }))
    await waitFor(() => expect(screen.queryByText(/falhou\./)).toBeNull())
    expect(dayOf('Qua')).toHaveTextContent('13:00iPhone 16Rodando · 0 de 2')
    expect(latestBatch()).toMatchObject({ active: true, jobs: [{ handle: 'clara.dicas' }, { handle: 'nina.organiza' }] })
    // Com a fila em uso, não dá para abrir outra.
    for (const button of screen.getAllByRole('button', { name: 'Rodar agora' })) expect(button).toHaveAttribute('aria-disabled', 'true')
  })

  it('mostra no aviso por que a execução não rodou de novo', async () => {
    const weekdays = create()
    ran(weekdays, at(30, 9), { status: 'failed', detail: '@clara.dicas: iPhone 16 não respondeu.' })
    startFailure.message = 'iPhone 16 não está conectado.'
    const user = await show()
    const alert = screen.getByText(/A execução de hoje às 09:00 falhou\./).closest('div[role=status]') as HTMLElement
    await user.click(within(alert).getByRole('button', { name: 'Rodar agora' }))
    expect(await within(alert).findByText('iPhone 16 não está conectado.')).toBeVisible()
    expect(alert).toHaveTextContent('A execução de hoje às 09:00 falhou.')
    expect(store.latestScheduleAlert(0)).toMatchObject({ dueAt: at(30, 9), dismissed: false })
    expect(latestBatch()).toBeNull()
  })

  it('o aviso de um agendamento excluído só pode ser dispensado', async () => {
    const weekdays = create()
    const kept = create({ days: [6], times: ['11:00'], accountIds: [clara] })
    ran(weekdays, at(30, 9), { status: 'missed', detail: 'O painel estava fechado.' })
    const user = await show()
    expect(within(screen.getByText(/foi perdida/).closest('div[role=status]') as HTMLElement).getByRole('button', { name: 'Rodar agora' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Excluir o agendamento de segunda a sexta' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Excluir agendamento' }))
    await waitFor(() => expect(screen.queryByText(/foi perdida/)).toBeNull())
    expect(store.listSchedules().map(({ id }) => id)).toEqual([kept])
  })

  it('diz quando o celular está no cabo mas ainda pede alguma coisa', async () => {
    create()
    create({ deviceIds: [otherPhone], accountIds: [ana] })
    connected[0]!.problem = 'Desbloqueie o iPhone.'
    await show()
    expect(screen.getByText('iPhone 16 precisa de atenção')).toBeVisible()
    expect(screen.getByText('iPhone 11 desconectado')).toBeVisible()
  })

  it('mostra só os celulares que têm agendamento', async () => {
    create()
    await show()
    expect(screen.getByText('iPhone 16 conectado')).toBeVisible()
    expect(screen.queryByText(/iPhone 11 (des)?conectado/)).toBeNull()
  })

  it('aponta a próxima execução na semana que vem quando esta já acabou', async () => {
    create({ days: [1], times: ['09:00'] })
    await show()
    expect(stat('Próxima execução')).toHaveTextContent('Seg, 09:00 iPhone 16 · 3 perfis')
    expect(stat('Execuções hoje')).toHaveTextContent('0 de 0')
    expect(week()).not.toHaveTextContent('09:00')
  })

  it('descreve cada agendamento e quem fica de fora', async () => {
    create()
    create({ deviceIds: [otherPhone], days: [6, 0], times: ['11:00'], accountIds: [ana], agent: 'claude', maxMinutes: null })
    store.setMarkedWarm(bia, at(29, 8))
    await show()
    expect(weekdaysRow()).toHaveTextContent('De segunda a sexta09:0015:00')
    expect(weekdaysRow()).toHaveTextContent('iPhone 16 · GPT · 10 a 15 min por conta')
    expect(weekdaysRow()).toHaveTextContent('@clara.dicas, @nina.organiza, @bia.viaja')
    expect(weekdaysRow()).toHaveTextContent('@bia.viaja (já aquecida) fica de fora')
    expect(weekdaysRow()).toHaveTextContent('PróximaHoje, 15:00')
    const weekend = row(/sábado e domingo/)
    expect(weekend).toHaveTextContent('iPhone 11 · Claude · 10 min por conta')
    expect(weekend).toHaveTextContent('PróximaSáb, 11:00')
    expect(weekend).not.toHaveTextContent('de fora')
  })

  it('conta fora das execuções de hoje a conta que bateu o limite diário, e de volta amanhã', async () => {
    create()
    for (const hour of [7, 8]) {
      store.insertWarmup(clara, { startedAt: at(30, hour), minutes: 10, videosWatched: 1, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' })
    }
    const user = await show()
    expect(stat('Próxima execução')).toHaveTextContent('Hoje, 15:00 iPhone 16 · 2 perfis')
    expect(dayOf('Qua')).toHaveTextContent('15:00iPhone 162 perfis')
    expect(dayOf('Qui')).toHaveTextContent('09:00iPhone 163 perfis' + '15:00iPhone 163 perfis')
    expect(weekdaysRow()).toHaveTextContent('@clara.dicas já fez 2 sessões hoje e volta amanhã')
    expect(weekdaysRow()).not.toHaveTextContent('de fora')
    // Na janela, a conta continua marcada: o bloqueio é só de hoje.
    await user.click(screen.getByRole('button', { name: 'Editar o agendamento de segunda a sexta' }))
    const profile = await screen.findByRole('checkbox', { name: /clara.dicas/ })
    expect(profile).toBeChecked()
    expect(profile.closest('label')).toHaveTextContent('Já fez 2 sessões hoje')
  })

  it('pausa e religa pelo interruptor', async () => {
    const id = create()
    const user = await show()
    await user.click(screen.getByRole('switch', { name: /de segunda a sexta/ }))
    await waitFor(() => expect(screen.getByRole('switch', { name: /de segunda a sexta/ })).not.toBeChecked())
    expect(store.getSchedule(id)?.enabled).toBe(false)
    expect(weekdaysRow()).toHaveTextContent('Pausado')
    expect(weekdaysRow()).not.toHaveTextContent('Próxima')
    expect(dayOf('Qua')).toHaveTextContent('15:00iPhone 16Pausado')
    expect(stat('Próxima execução')).toHaveTextContent('Nenhuma')
    await user.click(screen.getByRole('switch', { name: /de segunda a sexta/ }))
    await waitFor(() => expect(weekdaysRow()).toHaveTextContent('PróximaHoje, 15:00'))
    expect(store.getSchedule(id)?.enabled).toBe(true)
  })

  it('pula só a próxima execução e desfaz', async () => {
    const id = create()
    const user = await show()
    await user.click(within(weekdaysRow()).getByRole('button', { name: 'Pular esta' }))
    await waitFor(() => expect(weekdaysRow()).toHaveTextContent('PróximaAmanhã, 09:00Pulando hoje, 15:00Desfazer'))
    expect(store.getSchedule(id)?.skipAt).toBe(at(30, 15))
    expect(dayOf('Qua')).toHaveTextContent('15:00iPhone 16Vai pular')
    expect(stat('Próxima execução')).toHaveTextContent('Amanhã, 09:00')
    expect(stat('Execuções hoje')).toHaveTextContent('0 de 0')
    await user.click(within(weekdaysRow()).getByRole('button', { name: 'Desfazer' }))
    await waitFor(() => expect(weekdaysRow()).toHaveTextContent('PróximaHoje, 15:00'))
    expect(store.getSchedule(id)?.skipAt).toBeNull()
  })

  it('roda agora pelo botão da linha', async () => {
    const id = create({ accountIds: [nina, clara] })
    const user = await show()
    await user.click(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' }))
    await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('13:00iPhone 16Rodando · 0 de 2'))
    expect(store.listScheduleRuns(0)).toMatchObject([{ scheduleId: id, dueAt: at(30, 13), status: 'running', total: 2 }])
    expect(latestBatch()?.jobs.map(({ handle }) => handle)).toEqual(['nina.organiza', 'clara.dicas'])
  })

  it('explica na linha por que não rodou', async () => {
    create({ accountIds: [bia] })
    store.setMarkedWarm(bia, at(29, 8))
    const user = await show()
    await user.click(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' }))
    expect(await within(weekdaysRow()).findByText('Todos os perfis aqueceram. O agendamento foi encerrado.')).toBeVisible()
    expect(store.listScheduleRuns(0)).toEqual([])
    expect(latestBatch()).toBeNull()
  })

  it('mostra o motivo quando a fila não abre', async () => {
    create()
    startFailure.message = 'O GPT não está pronto neste Mac. Rode pnpm configurar gpt na pasta do projeto.'
    const user = await show()
    await user.click(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' }))
    expect(await within(weekdaysRow()).findByText(startFailure.message)).toBeVisible()
    expect(store.listScheduleRuns(0)).toEqual([])
  })

  it('diz quando o agendamento se encerrou porque todos aqueceram', async () => {
    const id = create({ accountIds: [clara] })
    store.setMarkedWarm(clara, at(29, 8))
    store.setScheduleEnabled(id, false)
    await show()
    expect(weekdaysRow()).toHaveTextContent('Encerrado: todos os perfis aqueceram')
    expect(week()).not.toHaveTextContent('15:00')
  })

  it('edita pela linha, com os dados do agendamento', async () => {
    const id = create()
    const user = await show()
    await user.click(screen.getByRole('button', { name: 'Editar o agendamento de segunda a sexta' }))
    expect(await screen.findByRole('dialog', { name: 'Editar agendamento' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Remover 09:00' }))
    await user.click(screen.getByRole('button', { name: 'Salvar agendamento' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(weekdaysRow()).toHaveTextContent('De segunda a sexta15:00'))
    expect(store.getSchedule(id)).toMatchObject({ times: ['15:00'], accountIds: [clara, nina, bia] })
  })

  it('exclui depois de confirmar', async () => {
    create()
    const keep = create({ deviceIds: [otherPhone], days: [6, 0], times: ['11:00'], accountIds: [ana] })
    const user = await show()
    await user.click(screen.getByRole('button', { name: 'Excluir o agendamento de segunda a sexta' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent('Excluir este agendamento?')
    await user.click(within(confirm).getByRole('button', { name: 'Cancelar' }))
    expect(store.listSchedules()).toHaveLength(2)
    await user.click(screen.getByRole('button', { name: 'Excluir o agendamento de segunda a sexta' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Excluir agendamento' }))
    await waitFor(() => expect(screen.queryByRole('switch', { name: /de segunda a sexta/ })).toBeNull())
    expect(store.listSchedules().map(({ id }) => id)).toEqual([keep])
  })

  it('atualiza sozinha quando a pessoa volta para a aba, e não enquanto ela está escondida', async () => {
    const id = create()
    await show()
    expect(dayOf('Qua')).toHaveTextContent('15:00iPhone 163 perfis')
    ran(id, at(30, 9), { total: 3, done: 3 })
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(dayOf('Qua')).not.toHaveTextContent('Feita')
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('09:00iPhone 16Feita · 3 de 3'))
    visibility.mockRestore()
  })

  describe('o que roda agora', () => {
    const live = (): HTMLElement | null => screen.queryByText(/^(Rodando agora|Aguardando a fila\.|Outra fila está rodando\.)$/)?.closest('div[role=status]') ?? null
    const setJobs = (...statuses: PhoneJob['status'][]): void => {
      const batch = latestBatch()!
      for (const [index, job] of batch.jobs.entries()) job.status = statuses[index] ?? 'queued'
      getDb().prepare('UPDATE phone_batches SET payload=? WHERE id=?').run(JSON.stringify(batch), batch.id)
    }
    const refresh = (): boolean => document.dispatchEvent(new Event('visibilitychange'))

    it('não mostra nada com a agenda parada', async () => {
      create()
      await show()
      expect(live()).toBeNull()
      expect(screen.queryByRole('progressbar')).toBeNull()
    })

    it('destaca no topo a execução em andamento, com a conta atual, o progresso e o atalho', async () => {
      create({ accountIds: [clara, nina] })
      const user = await show()
      await user.click(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' }))
      await waitFor(() => expect(live()).toHaveTextContent('Rodando agora · execução das 13:00 no iPhone 16'))
      expect(live()).toHaveTextContent('Preparando a próxima conta · 0 feitas')
      expect(within(live()!).getByRole('button', { name: 'Acompanhar em Hoje' })).toHaveAttribute('href', '/')
      expect(screen.getByRole('progressbar', { name: 'Contas feitas' })).toHaveAttribute('aria-valuenow', '0')
      expect(weekdaysRow()).toHaveTextContent('Rodando agora · 0 de 2')

      setJobs('running')
      refresh()
      await waitFor(() => expect(live()).toHaveTextContent('Conta 1 de 2: TikTok · @clara.dicas · 0 feitas'))

      setJobs('done', 'retrying')
      refresh()
      await waitFor(() => expect(live()).toHaveTextContent('Conta 2 de 2: TikTok · @nina.organiza · 1 feita'))
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1')
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '2')
      expect(dayOf('Qua')).toHaveTextContent('Rodando · 1 de 2')
      expect(weekdaysRow()).toHaveTextContent('Rodando agora · 1 de 2')
      // O detalhe da execução também acompanha a fila.
      await user.click(screen.getByRole('button', { name: /Hoje, 13:00 · iPhone 16: Rodando/ }))
      expect(within(await screen.findByRole('dialog')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
        'TikTok · @clara.dicasFeita', 'TikTok · @nina.organizaTentando de novo',
      ])
    })

    it('diz que a execução espera quando outra fila está em uso', async () => {
      const id = create()
      store.insertScheduleRun(id, at(30, 12, 59))
      getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run('manual', Date.now(), JSON.stringify({ id: 'manual', jobs: [{ id: 'conta', status: 'running' }], active: true, pid: process.pid }))
      await show()
      expect(live()).toHaveTextContent('Aguardando a fila. A execução das 12:59 no iPhone 16 começa quando a fila em uso terminar.')
      expect(screen.queryByRole('progressbar')).toBeNull()
    })

    it('explica por que nada roda quando a fila foi aberta em Hoje', async () => {
      create()
      getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run('manual', Date.now(), JSON.stringify({ id: 'manual', jobs: [{ id: 'conta', status: 'running' }], active: true, pid: process.pid }))
      await show()
      expect(live()).toHaveTextContent('Outra fila está rodando. As execuções agendadas esperam ela terminar.')
      expect(within(live()!).getByRole('button', { name: 'Acompanhar em Hoje' })).toHaveAttribute('href', '/')
      expect(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' })).toHaveAttribute('aria-disabled', 'true')
    })
  })

  describe('atualização sozinha', () => {
    // Com o setInterval simulado, o waitFor só reconfere quando a tela muda: a folga cobre a máquina ocupada.
    const SLOW = { timeout: 5000 }
    const tick = (ms: number): void => {
      vi.advanceTimersByTime(ms)
    }

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
      vi.setSystemTime(new Date(2026, 11, 30, 13))
    })

    it('com a agenda parada, busca os dados de novo a cada minuto', async () => {
      const id = create()
      await show()
      ran(id, at(30, 9), { total: 3, done: 3 })
      tick(59_000)
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(dayOf('Qua')).not.toHaveTextContent('Feita')
      tick(1_000)
      await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('09:00iPhone 16Feita · 3 de 3'), SLOW)
    })

    it('com a fila rodando, acompanha de 15 em 15 segundos até o resultado aparecer', async () => {
      const id = create({ accountIds: [clara] })
      const user = await show()
      await user.click(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' }))
      await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('Rodando · 0 de 1'), SLOW)
      expect(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' })).toHaveAttribute('aria-disabled', 'true')
      // A fila terminou e o agendador registrou o resultado, sem ninguém mexer na tela.
      const batch = latestBatch()!
      getDb().prepare('UPDATE phone_batches SET active=0, payload=? WHERE id=?').run(JSON.stringify({ ...batch, active: false }), batch.id)
      store.updateScheduleRun(store.listScheduleRuns(0)[0]!.id, { status: 'done', detail: '', batchId: batch.id, total: 1, done: 1 })
      tick(15_000)
      await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('Feita · 1 de 1'), SLOW)
      expect(within(weekdaysRow()).getByRole('button', { name: 'Rodar agora' })).not.toHaveAttribute('aria-disabled', 'true')
      expect(store.getSchedule(id)?.enabled).toBe(true)
    })

    it('acompanha de perto também a execução que espera outra fila', async () => {
      const id = create()
      store.insertScheduleRun(id, at(30, 12, 59))
      await show()
      expect(dayOf('Qua')).toHaveTextContent('Aguardando a fila')
      store.updateScheduleRun(store.listScheduleRuns(0)[0]!.id, { status: 'missed', detail: 'Outra fila estava rodando.' })
      tick(15_000)
      await waitFor(() => expect(dayOf('Qua')).toHaveTextContent('12:59iPhone 16Perdida'), SLOW)
      expect(screen.getByText(/foi perdida/)).toBeVisible()
    })

    it('não busca nada com a aba escondida e para ao sair da página', async () => {
      const id = create()
      await show()
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      ran(id, at(30, 9), { total: 3, done: 3 })
      tick(180_000)
      await new Promise((resolve) => setTimeout(resolve, 30))
      expect(dayOf('Qua')).not.toHaveTextContent('Feita')
      visibility.mockRestore()
      cleanup()
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('em Aparelhos, remover o celular avisa que os agendamentos que só usam ele são excluídos', async () => {
    const spare = store.insertDevice({ name: 'Reserva', system: 'android', serial: 'SERIE-RESERVA' })
    const eva = account('eva.treina', spare)
    const kept = create()
    create({ deviceIds: [spare], accountIds: [eva] })
    const router = createMemoryRouter(
      [{ path: '/aparelhos', loader: ({ request }) => loadScreen('/aparelhos', request.signal), Component: DevicesPage, HydrateFallback: () => null }],
      { initialEntries: ['/aparelhos'] },
    )
    render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Remover Reserva' }))
    const confirm = await screen.findByRole('alertdialog')
    expect(confirm).toHaveTextContent('As contas dele ficam sem aparelho até você escolher outro, e os agendamentos que só usam ele são excluídos. O histórico de aquecimento não muda.')
    await user.click(within(confirm).getByRole('button', { name: 'Remover aparelho' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remover Reserva' })).toBeNull())
    expect(store.listSchedules().map(({ id }) => id)).toEqual([kept])
    expect(store.getAccount(eva)?.deviceId).toBeNull()
  })

  it('aguenta dados incompletos: agendamento sem celular na tela e sem data', async () => {
    const lost = { ...store.getSchedule(create())!, deviceIds: [999], ended: false }
    const noDate = { ...store.getSchedule(create({ times: ['11:00'] }))!, days: [], ended: false }
    const [first] = (await loadScreen<AgendaScreen>('/agenda', new AbortController().signal)).devices
    const page: AgendaScreen = { schedules: [lost, noDate], devices: [first!], runs: [], alert: null, latestBatchId: null, queueActive: false, rows: [] }
    const router = createMemoryRouter([{ path: '/agenda', loader: () => page, Component: AgendaPage, HydrateFallback: () => null }], { initialEntries: ['/agenda'] })
    render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>)
    await screen.findByRole('heading', { name: 'Agenda', level: 1 })
    expect(stat('Próxima execução')).toHaveTextContent('Hoje, 15:00 Celular · 0 perfis')
    expect(stat('Agendamentos ativos')).toHaveTextContent('2 de 2')
    expect(weekdaysRow()).toHaveTextContent('Celular removido')
    // A execução em andamento de um agendamento sem celular na tela ainda aparece no topo.
    cleanup()
    const running = { id: 1, scheduleId: lost.id, dueAt: at(30, 12), status: 'running', batchId: 'fila', total: 0, done: 0, detail: '', jobs: [], dismissed: false } as const
    const busy = createMemoryRouter([{ path: '/agenda', loader: () => ({ ...page, runs: [running], queueActive: true }), Component: AgendaPage, HydrateFallback: () => null }], { initialEntries: ['/agenda'] })
    render(<TooltipProvider><RouterProvider router={busy} /></TooltipProvider>)
    expect(await screen.findByText(/execução das 12:00 no celular/)).toBeVisible()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '0')
    expect(row(/às 11:00/)).toHaveTextContent('PróximaSem data')
  })
})
