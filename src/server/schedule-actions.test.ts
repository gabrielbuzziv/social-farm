import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeArguments } from '@/lib/action-body'
import type { ConnectedDevice } from '@/lib/device'
import type { Result } from '@/lib/result'
import type { RunJob } from '@/lib/schedule'
import type { ScheduleInput } from '@/schemas/schedule'
import type { AgendaScreen } from '@/server/screens'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-acoes-'))
vi.stubEnv('UGC_DATA_DIR', dir)
// Sem isto, a tela perguntaria ao `iph` e ao `adb` deste Mac quais aparelhos estão no cabo.
const connected: ConnectedDevice[] = []
vi.mock('@/server/devices', async (original) => ({
  ...await original<typeof import('@/server/devices')>(), connectedDevices: async () => connected,
}))
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { latestBatch } = await import('@/server/iphone-runner')
const { app } = await import('@/server/app')

const [first] = store.listDevices()
const phone = first!.id
const other = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-FICTICIA' })
const account = (handle: string, device = phone): number => store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', device)
const clara = account('clara.dicas')
const bia = account('bia.viaja')
const ana = account('ana.fit', other)

const act = async <Value = null>(name: string, args: unknown[], site = 'same-origin'): Promise<Result<Value>> => {
  const response = await app.request(`http://127.0.0.1:4477/api/acoes/${name}`, {
    method: 'POST', headers: { 'sec-fetch-site': site }, body: encodeArguments(args),
  })
  return response.ok ? response.json() : { ok: false, error: String(response.status) }
}
const agenda = async (): Promise<AgendaScreen> => (await app.request('http://127.0.0.1:4477/api/telas/agenda')).json()

const input: ScheduleInput = {
  id: null, days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], deviceIds: [phone], accountIds: [clara, bia], agent: 'codex',
  minutes: 10, maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: true,
}
const save = (change: Partial<ScheduleInput> = {}): Promise<Result<null>> => act('saveScheduleAction', [{ ...input, ...change }])
/** Uma fila em andamento, gravada como o painel gravaria. */
const openQueue = (): void => {
  const batch = { id: 'fila', jobs: [{ id: 'conta', accountId: ana, status: 'running' }], active: true, pid: process.pid }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run(batch.id, Date.now(), JSON.stringify(batch))
}
// Quarta, 30 de dezembro de 2026.
const at = (hour: number, day = 30): number => new Date(2026, 11, day, hour).getTime() / 1000

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 13))
  latestBatch()
  getDb().exec('DELETE FROM schedules; DELETE FROM phone_batches; UPDATE accounts SET marked_warm_at = NULL')
  connected.length = 0
})

afterAll(() => {
  vi.useRealTimers()
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('ações da agenda', () => {
  it('cria o agendamento com o que veio do formulário', async () => {
    expect(await save({ minutes: '12', maxMinutes: '' })).toEqual({ ok: true, value: null })
    expect(store.listSchedules()).toMatchObject([{
      deviceIds: [phone], days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], accountIds: [clara, bia], agent: 'codex',
      minutes: 12, maxMinutes: null, late: 'wait', notify: true, stopWhenWarm: true, enabled: true, checkedAt: at(13),
    }])
  })

  it('edita o agendamento existente sem criar outro', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    expect(await save({ id, times: ['20:00'], accountIds: [bia], late: 'skip', notify: false })).toEqual({ ok: true, value: null })
    expect(store.listSchedules()).toMatchObject([{ id, times: ['20:00'], accountIds: [bia], late: 'skip', notify: false, maxMinutes: 15 }])
  })

  it('aponta o campo com problema e não salva', async () => {
    expect(await save({ days: [] })).toEqual({ ok: false, error: 'Escolha pelo menos um dia.', field: 'days' })
    expect(await save({ times: [] })).toEqual({ ok: false, error: 'Adicione pelo menos um horário.', field: 'times' })
    expect(await save({ accountIds: [] })).toEqual({ ok: false, error: 'Selecione pelo menos um perfil.', field: 'accountIds' })
    expect(await save({ maxMinutes: 5 })).toMatchObject({ ok: false, field: 'maxMinutes' })
    expect(store.listSchedules()).toEqual([])
  })

  it('recusa aparelho removido, perfil de outro celular, perfil apagado e agendamento que sumiu', async () => {
    expect(await save({ deviceIds: [999] })).toEqual({ ok: false, error: 'Esse aparelho não existe mais.', field: 'deviceIds' })
    const moved = { ok: false, error: 'Um dos perfis não está mais neste celular. Abra o agendamento de novo.', field: 'accountIds' }
    expect(await save({ accountIds: [clara, ana] })).toEqual(moved)
    expect(await save({ accountIds: [999] })).toEqual(moved)
    expect(await save({ id: 999 })).toEqual({ ok: false, error: 'Esse agendamento não existe mais.' })
    expect(store.listSchedules()).toEqual([])
  })

  it('guarda os perfis de cada horário e tira as escolhas que não mudam nada', async () => {
    expect(await save({ timeAccounts: { '09:00': [bia], '15:00': [bia, clara] } })).toEqual({ ok: true, value: null })
    // Escolher todos é o mesmo que não escolher.
    expect(store.listSchedules()).toMatchObject([{ timeAccounts: { '09:00': [bia] } }])
    const id = store.listSchedules()[0]!.id
    expect(await save({ id, timeAccounts: {} })).toEqual({ ok: true, value: null })
    expect(store.getSchedule(id)?.timeAccounts).toEqual({})
  })

  it('recusa perfis de um horário que saiu do agendamento ou de um perfil que não está nele', async () => {
    const gone = { ok: false, error: 'Os perfis de um horário não estão mais no agendamento. Confira os horários.', field: 'timeAccounts' }
    expect(await save({ timeAccounts: { '20:00': [clara] } })).toEqual(gone)
    expect(await save({ timeAccounts: { '09:00': [ana] } })).toEqual(gone)
    expect(await save({ timeAccounts: { '09:00': [] } })).toMatchObject({ ok: false, error: 'Escolha pelo menos um perfil para cada horário.' })
    expect(store.listSchedules()).toEqual([])
  })

  it('agenda mais de um celular e não guarda o celular que ficou sem perfil', async () => {
    expect(await save({ deviceIds: [phone, other], accountIds: [clara, ana] })).toEqual({ ok: true, value: null })
    expect(await save({ deviceIds: [phone, other], accountIds: [clara] })).toEqual({ ok: true, value: null })
    expect(store.listSchedules().map(({ deviceIds, accountIds }) => [deviceIds, accountIds])).toEqual([
      [[phone, other], [clara, ana]], [[phone], [clara]],
    ])
  })

  it('recusa sem celular, com celular repetido e com perfil fora dos celulares marcados', async () => {
    expect(await save({ deviceIds: [] })).toEqual({ ok: false, error: 'Escolha pelo menos um celular.', field: 'deviceIds' })
    expect(await save({ deviceIds: [phone, phone] })).toEqual({ ok: false, error: 'Escolha cada celular uma vez só.', field: 'deviceIds' })
    expect(await save({ deviceIds: [phone, 999] })).toEqual({ ok: false, error: 'Esse aparelho não existe mais.', field: 'deviceIds' })
    store.setAccountDevice(bia, null)
    expect(await save({ deviceIds: [phone, other], accountIds: [clara, bia] }))
      .toEqual({ ok: false, error: 'Um dos perfis não está mais nesses celulares. Abra o agendamento de novo.', field: 'accountIds' })
    store.setAccountDevice(bia, phone)
    expect(store.listSchedules()).toEqual([])
  })

  it('só aceita pedidos do próprio painel', async () => {
    expect(await save({}).then(() => act('deleteScheduleAction', [store.listSchedules()[0]!.id], 'cross-site'))).toEqual({ ok: false, error: '403' })
    expect(await act('saveScheduleAction', [input], 'cross-site')).toEqual({ ok: false, error: '403' })
    expect(store.listSchedules()).toHaveLength(1)
  })

  it('pausa e religa', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    expect(await act('setScheduleEnabledAction', [id, false])).toEqual({ ok: true, value: null })
    expect(store.getSchedule(id)?.enabled).toBe(false)
    expect(await act('setScheduleEnabledAction', [id, true])).toEqual({ ok: true, value: null })
    expect(store.getSchedule(id)?.enabled).toBe(true)
    expect(await act('setScheduleEnabledAction', [999, true])).toEqual({ ok: false, error: 'Esse agendamento não existe mais.' })
  })

  it('pula a próxima execução e desfaz', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    expect(await act('skipNextRunAction', [id, true])).toEqual({ ok: true, value: null })
    expect(store.getSchedule(id)?.skipAt).toBe(at(15))
    expect(await act('skipNextRunAction', [id, false])).toEqual({ ok: true, value: null })
    expect(store.getSchedule(id)?.skipAt).toBeNull()
    expect(await act('skipNextRunAction', [999, true])).toEqual({ ok: false, error: 'Esse agendamento não existe mais.' })
  })

  it('exclui o agendamento e dispensa os avisos', async () => {
    await save()
    await save({ times: ['20:00'] })
    const [one, two] = store.listSchedules().map(({ id }) => id) as [number, number]
    store.insertScheduleRun(two, at(9), 'missed', 'O Mac estava dormindo.')
    expect(await act('deleteScheduleAction', [one])).toEqual({ ok: true, value: null })
    expect(store.listSchedules().map(({ id }) => id)).toEqual([two])
    expect(await act('dismissScheduleAlertsAction', [])).toEqual({ ok: true, value: null })
    expect(store.latestScheduleAlert(0)).toBeNull()
  })

  it('não roda agora com outra fila em uso nem um agendamento que sumiu', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    openQueue()
    expect(await act('runScheduleNowAction', [id])).toEqual({ ok: false, error: 'Já existe uma fila em uso. Espere terminar ou pare a fila.' })
    expect(await act('runScheduleNowAction', [999])).toEqual({ ok: false, error: 'Esse agendamento não existe mais.' })
    expect(store.listScheduleRuns(0)).toEqual([])
  })
})

describe('tela da agenda', () => {
  it('começa vazia, com os aparelhos e as contas de cada um na ordem da tela de aquecimento', async () => {
    connected.push({ system: 'ios', serial: 'SERIE-FICTICIA', model: 'iPhone', problem: 'Desbloqueie, toque em Confiar e rode pnpm configurar.' })
    expect(await agenda()).toMatchObject({
      schedules: [], runs: [], alert: null, latestBatchId: null, queueActive: false,
      devices: [
        { id: phone, connected: false, problem: null, accounts: [{ id: bia, handle: 'bia.viaja', reason: '' }, { id: clara, reason: '' }] },
        { id: other, name: 'iPhone 11', connected: true, problem: 'Desbloqueie, toque em Confiar e rode pnpm configurar.', accounts: [{ id: ana }] },
      ],
    })
  })

  it('mostra os agendamentos, as execuções desta semana, o aviso e a fila', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    store.insertScheduleRun(id, at(9, 27), 'done')
    store.insertScheduleRun(id, at(9, 28), 'failed', 'iPhone 16 não respondeu.')
    store.insertScheduleRun(id, at(9, 29), 'missed', 'O Mac estava dormindo.')
    store.insertScheduleRun(id, at(9, 20), 'missed', 'Antiga demais.')
    store.setMarkedWarm(bia, at(8))
    openQueue()
    const screen = await agenda()
    expect(screen).toMatchObject({
      schedules: [{ id, ended: false, enabled: true }],
      runs: [{ dueAt: at(9, 28), status: 'failed' }, { dueAt: at(9, 29), status: 'missed' }],
      alert: { dueAt: at(9, 29), status: 'missed', detail: 'O Mac estava dormindo.' },
      latestBatchId: 'fila', queueActive: true,
    })
    expect(screen.devices[0]?.accounts).toMatchObject([{ id: clara, reason: '' }, { id: bia, reason: 'Já aquecida' }])
  })

  it('mostra a execução em andamento como a fila está agora, sem esperar o agendador', async () => {
    await save()
    const id = store.listSchedules()[0]!.id
    const jobs = [
      { id: 'a', accountId: clara, platform: 'tiktok', handle: 'clara.dicas', status: 'done', detail: '12 min' },
      { id: 'b', accountId: bia, platform: 'tiktok', handle: 'bia.viaja', status: 'running', detail: '' },
    ]
    getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run('fila', Date.now(), JSON.stringify({ id: 'fila', jobs, active: true, pid: process.pid }))
    // O agendador gravou a execução quando a fila abriu, com as duas contas ainda na fila.
    const queued = jobs.map(({ handle }): RunJob => ({ platform: 'tiktok', handle, status: 'queued', detail: '' }))
    store.updateScheduleRun(store.insertScheduleRun(id, at(12))!, { status: 'running', detail: '', batchId: 'fila', total: 2, done: 0, jobs: queued })
    // A execução de outra fila, já encerrada, fica como foi gravada.
    store.updateScheduleRun(store.insertScheduleRun(id, at(9))!, { status: 'done', detail: '', batchId: 'antiga', total: 2, done: 2, jobs: queued })
    // E a que o agendador ainda acha que roda em uma fila que não é a mais recente também.
    store.updateScheduleRun(store.insertScheduleRun(id, at(10))!, { status: 'running', detail: '', batchId: 'antiga', total: 2, done: 0, jobs: queued })
    expect((await agenda()).runs).toMatchObject([
      { dueAt: at(9), status: 'done', done: 2, jobs: [{ status: 'queued' }, { status: 'queued' }] },
      { dueAt: at(10), status: 'running', done: 0, jobs: [{ status: 'queued' }, { status: 'queued' }] },
      { dueAt: at(12), status: 'running', total: 2, done: 1, jobs: [{ handle: 'clara.dicas', status: 'done', detail: '12 min' }, { handle: 'bia.viaja', status: 'running' }] },
    ])
    expect(store.listScheduleRuns(0).find(({ dueAt }) => dueAt === at(12))).toMatchObject({ done: 0, jobs: [{ status: 'queued' }, { status: 'queued' }] })
  })

  it('diz quando o agendamento se encerrou porque todos aqueceram', async () => {
    await save()
    await save({ stopWhenWarm: false })
    await save()
    const [ended, manual, active] = store.listSchedules().map(({ id }) => id) as [number, number, number]
    for (const id of [clara, bia]) store.setMarkedWarm(id, at(8))
    store.setScheduleEnabled(ended, false)
    store.setScheduleEnabled(manual, false)
    expect((await agenda()).schedules.map(({ id, ended: over }) => [id, over])).toEqual([[ended, true], [manual, false], [active, false]])
  })
})
