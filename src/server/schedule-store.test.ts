import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScheduleSettings } from '@/server/store'

// O banco começa como o de quem já usava o painel antes da agenda.
const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-banco-'))
vi.stubEnv('UGC_DATA_DIR', dir)
const old = new DatabaseSync(path.join(dir, 'ugc.db'))
old.exec(`
  PRAGMA user_version = 4;
  CREATE TABLE personas (id INTEGER PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at INTEGER NOT NULL);
  CREATE TABLE devices (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, system TEXT NOT NULL, serial TEXT UNIQUE);
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'tiktok', handle TEXT NOT NULL, nickname TEXT, bio TEXT, avatar_file TEXT, followers INTEGER,
    likes INTEGER, video_count INTEGER, last_attempt_at INTEGER, last_synced_at INTEGER, last_error TEXT, marked_warm_at INTEGER,
    device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL, UNIQUE (platform, handle)
  );
  INSERT INTO personas VALUES (1, 'Clara', '', 'active', 1);
  INSERT INTO devices VALUES (1, 'iPhone 16', 'ios', NULL);
  INSERT INTO accounts (id, persona_id, handle, device_id) VALUES (1, 1, 'clara.dicas', 1);
`)
old.close()
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')

const nina = store.insertAccount(1, 'nina.organiza', 'instagram')
const settings: ScheduleSettings = {
  deviceIds: [1], days: [1, 3, 5], times: ['09:00', '15:00'], accountIds: [nina, 1], agent: 'claude',
  minutes: 10, maxMinutes: null, late: 'skip', notify: false, stopWhenWarm: true, timeAccounts: {},
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 30, 8))
  getDb().exec('DELETE FROM schedules')
})

afterAll(() => {
  vi.useRealTimers()
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('agendamentos no banco', () => {
  it('cria as tabelas em um banco que já existia, sem mexer nos dados', () => {
    expect(getDb().prepare('PRAGMA user_version').get()).toEqual({ user_version: 7 })
    expect(store.getAccount(1)).toMatchObject({ handle: 'clara.dicas', deviceId: 1 })
    expect(store.listSchedules()).toEqual([])
    expect(store.listScheduleRuns(0)).toEqual([])
    expect(getDb().prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('guarda o agendamento como foi salvo, com os perfis na ordem escolhida', () => {
    const id = store.insertSchedule(settings)
    const saved = { ...settings, id, enabled: true, skipAt: null, checkedAt: new Date(2026, 11, 30, 8).getTime() / 1000 }
    expect(store.getSchedule(id)).toEqual(saved)
    // Os perfis de cada horário e os celulares, na ordem, também voltam como foram salvos.
    const other = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-DE-TESTE' })
    const chosen = { ...settings, deviceIds: [other, 1], timeAccounts: { '15:00': [nina] } }
    const second = store.insertSchedule(chosen)
    expect(store.getSchedule(second)).toMatchObject(chosen)
    store.updateSchedule(second, { ...chosen, deviceIds: [1], timeAccounts: { '09:00': [1] } })
    expect(store.getSchedule(second)).toMatchObject({ deviceIds: [1], timeAccounts: { '09:00': [1] } })
    store.deleteSchedule(second)
    store.deleteDevice(other)
    expect(store.listSchedules()).toEqual([saved])
    expect(store.getSchedule(id + 1)).toBeNull()
  })

  it('lista na ordem de criação e separa os perfis de cada agendamento', () => {
    const one = store.insertSchedule({ ...settings, accountIds: [1] })
    const two = store.insertSchedule({ ...settings, accountIds: [1, nina], maxMinutes: 20, notify: true })
    expect(store.listSchedules().map(({ id, accountIds, maxMinutes, notify }) => ({ id, accountIds, maxMinutes, notify }))).toEqual([
      { id: one, accountIds: [1], maxMinutes: null, notify: false }, { id: two, accountIds: [1, nina], maxMinutes: 20, notify: true },
    ])
  })

  it('ao editar só as opções, mantém o pedido de pular e a execução que esperava a fila', () => {
    const id = store.insertSchedule(settings)
    store.setScheduleSkip(id, 123)
    const waiting = store.insertScheduleRun(id, 100, 'waiting')
    vi.setSystemTime(new Date(2026, 11, 30, 10))
    store.updateSchedule(id, { ...settings, days: [5, 3, 1], accountIds: [1], agent: 'codex', minutes: 12, maxMinutes: 20, late: 'always', notify: true, stopWhenWarm: false })
    expect(store.getSchedule(id)).toMatchObject({
      accountIds: [1], agent: 'codex', minutes: 12, maxMinutes: 20, late: 'always', notify: true, stopWhenWarm: false,
      skipAt: 123, checkedAt: new Date(2026, 11, 30, 8).getTime() / 1000,
    })
    expect(store.listWaitingRuns().map(({ id: runId }) => runId)).toEqual([waiting])
  })

  it('esquece o pulo e a espera também quando só o celular ou só os dias mudam', () => {
    const other = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-FICTICIA' })
    for (const change of [{ deviceIds: [other] }, { days: [1, 3] }, { times: ['09:00'] }]) {
      const id = store.insertSchedule(settings)
      store.setScheduleSkip(id, 123)
      store.insertScheduleRun(id, 100, 'waiting')
      store.updateSchedule(id, { ...settings, ...change })
      expect(store.getSchedule(id)).toMatchObject({ ...change, skipAt: null })
      expect(store.listWaitingRuns()).toEqual([])
    }
    store.deleteDevice(other)
  })

  it('ao editar, troca os perfis, esquece o pulo e a espera e recomeça a contar de agora', () => {
    const id = store.insertSchedule(settings)
    store.setScheduleSkip(id, 123)
    store.insertScheduleRun(id, 100, 'waiting')
    const done = store.insertScheduleRun(id, 200, 'done')
    vi.setSystemTime(new Date(2026, 11, 30, 10))
    store.updateSchedule(id, { ...settings, days: [0], times: ['20:00'], accountIds: [1], late: 'always', maxMinutes: 25 })
    expect(store.getSchedule(id)).toMatchObject({
      days: [0], times: ['20:00'], accountIds: [1], late: 'always', maxMinutes: 25, skipAt: null, enabled: true,
      checkedAt: new Date(2026, 11, 30, 10).getTime() / 1000,
    })
    expect(store.listScheduleRuns(0).map(({ id: runId }) => runId)).toEqual([done])
  })

  it('pausa, religa contando de agora e marca a execução a pular', () => {
    const id = store.insertSchedule(settings)
    store.setScheduleSkip(id, 555)
    expect(store.getSchedule(id)?.skipAt).toBe(555)
    store.setScheduleEnabled(id, false)
    expect(store.getSchedule(id)).toMatchObject({ enabled: false, skipAt: null })
    vi.setSystemTime(new Date(2026, 11, 30, 12))
    store.setScheduleEnabled(id, true)
    expect(store.getSchedule(id)).toMatchObject({ enabled: true, checkedAt: new Date(2026, 11, 30, 12).getTime() / 1000 })
    store.setScheduleChecked(id, 42)
    expect(store.getSchedule(id)?.checkedAt).toBe(42)
  })

  it('apaga o agendamento com os perfis e as execuções dele', () => {
    const id = store.insertSchedule(settings)
    const keep = store.insertSchedule(settings)
    store.insertScheduleRun(id, 100)
    store.insertScheduleRun(keep, 100)
    store.deleteSchedule(id)
    expect(store.listSchedules().map((schedule) => schedule.id)).toEqual([keep])
    expect(store.listScheduleRuns(0).map(({ scheduleId }) => scheduleId)).toEqual([keep])
    expect(getDb().prepare('SELECT COUNT(*) AS total FROM schedule_accounts WHERE schedule_id = ?').get(id)).toEqual({ total: 0 })
  })

  it('tira do agendamento a conta apagada e apaga o agendamento do aparelho removido', () => {
    const extra = store.insertAccount(1, 'conta.de.teste')
    const device = store.insertDevice({ name: 'Android', system: 'android', serial: 'SERIE-FICTICIA' })
    const onPhone = store.insertSchedule({ ...settings, accountIds: [extra, 1] })
    const onAndroid = store.insertSchedule({ ...settings, deviceIds: [device] })
    store.deleteAccount(extra)
    expect(store.getSchedule(onPhone)?.accountIds).toEqual([1])
    const onBoth = store.insertSchedule({ ...settings, deviceIds: [1, device] })
    store.insertScheduleRun(onAndroid, 100, 'waiting')
    store.deleteDevice(device)
    expect(store.getSchedule(onAndroid)).toBeNull()
    expect(store.listWaitingRuns()).toEqual([])
    expect(store.getSchedule(onPhone)).not.toBeNull()
    // Quem tinha outro celular continua com ele.
    expect(store.getSchedule(onBoth)?.deviceIds).toEqual([1])
  })
})

describe('execuções no banco', () => {
  it('registra uma execução por horário e recusa a repetida', () => {
    const id = store.insertSchedule(settings)
    const run = store.insertScheduleRun(id, 1000)
    expect(run).not.toBeNull()
    expect(store.insertScheduleRun(id, 1000, 'missed', 'outra')).toBeNull()
    expect(store.getScheduleRun(run!)).toEqual({
      id: run, scheduleId: id, dueAt: 1000, status: 'waiting', batchId: null, total: 0, done: 0, detail: '', jobs: [], dismissed: false,
    })
    expect(store.insertScheduleRun(store.insertSchedule(settings), 1000)).not.toBeNull()
    expect(store.getScheduleRun(99_999)).toBeNull()
  })

  it('atualiza o resultado sem perder a fila já ligada à execução', () => {
    const id = store.insertSchedule(settings)
    const run = store.insertScheduleRun(id, 1000)!
    const jobs = [{ platform: 'tiktok', handle: 'clara.dicas', status: 'done', detail: '10 min' }] as const
    store.updateScheduleRun(run, { status: 'running', detail: '', batchId: 'fila-1', total: 1, done: 0, jobs: [...jobs] })
    store.updateScheduleRun(run, { status: 'done', detail: '', total: 1, done: 1, jobs: [...jobs] })
    expect(store.getScheduleRun(run)).toMatchObject({ status: 'done', batchId: 'fila-1', total: 1, done: 1, jobs })
    store.deleteScheduleRun(run)
    expect(store.getScheduleRun(run)).toBeNull()
  })

  it('lista por período e separa as que esperam das que têm fila', () => {
    const id = store.insertSchedule(settings)
    const early = store.insertScheduleRun(id, 100, 'done')!
    const waiting = store.insertScheduleRun(id, 300)!
    const running = store.insertScheduleRun(id, 200)!
    const resumed = store.insertScheduleRun(id, 250)!
    store.updateScheduleRun(running, { status: 'running', detail: '', batchId: 'fila-antiga' })
    store.updateScheduleRun(resumed, { status: 'partial', detail: '', batchId: 'fila-nova' })
    store.updateScheduleRun(early, { status: 'done', detail: '', batchId: 'fila-velha' })
    expect(store.listScheduleRuns(200).map((run) => run.id)).toEqual([running, resumed, waiting])
    expect(store.listWaitingRuns().map((run) => run.id)).toEqual([waiting])
    expect(store.listRunsOfBatches('fila-nova').map((run) => run.id)).toEqual([running, resumed])
    expect(store.listRunsOfBatches('').map((run) => run.id)).toEqual([running])
  })

  it('aponta o aviso mais recente e dispensa por agendamento ou todos', () => {
    const one = store.insertSchedule(settings)
    const two = store.insertSchedule(settings)
    store.insertScheduleRun(one, 100, 'missed', 'antiga')
    store.insertScheduleRun(one, 300, 'failed', 'falhou')
    store.insertScheduleRun(two, 200, 'missed', 'perdida')
    store.insertScheduleRun(two, 400, 'done')
    store.insertScheduleRun(two, 500, 'skipped')
    expect(store.latestScheduleAlert(0)).toMatchObject({ scheduleId: one, dueAt: 300, detail: 'falhou' })
    expect(store.latestScheduleAlert(301)).toBeNull()
    store.dismissScheduleAlerts(one)
    expect(store.latestScheduleAlert(0)).toMatchObject({ scheduleId: two, dueAt: 200 })
    store.dismissScheduleAlerts()
    expect(store.latestScheduleAlert(0)).toBeNull()
    expect(store.listScheduleRuns(0).map(({ dismissed }) => dismissed)).toEqual([true, true, true, false, false])
  })
})
