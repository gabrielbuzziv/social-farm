import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentId } from '@/lib/agent'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import type { ScheduleSettings } from '@/lib/schedule'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-'))
vi.stubEnv('UGC_DATA_DIR', dir)
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { latestBatch } = await import('@/server/iphone-runner')
const { jobFolder } = await import('@/server/iphone-files')
const { resetScheduler, retryRun, runSchedules } = await import('@/server/scheduler')

// Quarta, 30 de dezembro de 2026.
const at = (hour: number, minute = 0, day = 30): Date => new Date(2026, 11, day, hour, minute)
const seconds = (date: Date): number => date.getTime() / 1000

// A migração já deixa um iPhone cadastrado.
const phone = store.listDevices()[0]!
const galaxy = store.insertDevice({ name: 'Galaxy', system: 'android', serial: 'SERIE-FICTICIA' })
const account = (handle: string, device = phone.id): number => store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', device)
const clara = account('clara')
const nina = account('nina')
const bia = account('bia', galaxy)

const started: { ids: number[]; minutes: number; prompt: string; maxMinutes?: number; agent?: string }[] = []
const notices: string[] = []
const asleep = new Set<number>()
const checked: string[] = []

/** Grava a fila como o painel gravaria, sem abrir nenhum processo nem tocar no celular. */
const start = async (ids: number[], minutes: number, prompt: string, maxMinutes?: number, agent: AgentId = 'codex'): Promise<PhoneBatch> => {
  started.push({ ids, minutes, prompt, maxMinutes, agent })
  const jobs = ids.map((accountId): PhoneJob => (
    { id: randomUUID(), accountId, platform: 'tiktok', handle: store.getAccount(accountId)!.handle, device: phone, minutes, status: 'queued', detail: '' }
  ))
  const batch: PhoneBatch = { id: randomUUID(), created: Date.now(), minutes, maxMinutes, prompt, agent, jobs, active: true, stopping: false, pid: process.pid }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run(batch.id, Date.now(), JSON.stringify(batch))
  return batch
}
const checkDevice = async ({ device }: Pick<PhoneJob, 'device'>): Promise<void> => {
  checked.push(device.name)
  if (device.id && asleep.has(device.id)) throw Error(`${device.name} não respondeu.`)
}
const tools = { start, checkDevice, notify: (text: string): void => { notices.push(text) } }

/** Grava a fila mais recente com outra situação para cada conta, na ordem. */
const setJobs = (active: boolean, ...results: [PhoneJob['status'], string?][]): void => {
  const batch = latestBatch()!
  const jobs = batch.jobs.map((job, index) => ({ ...job, status: results[index]?.[0] ?? 'stopped', detail: results[index]?.[1] ?? '' }))
  getDb().prepare('UPDATE phone_batches SET active=?, heartbeat=?, payload=? WHERE id=?')
    .run(Number(active), Date.now(), JSON.stringify({ ...batch, active, jobs }), batch.id)
}

const check = async (date = new Date()): Promise<void> => {
  vi.setSystemTime(date)
  // A fila de verdade avisa que está viva a cada 5 segundos.
  getDb().prepare('UPDATE phone_batches SET heartbeat=? WHERE active=1').run(Date.now())
  await runSchedules({ ...tools, now: new Date() })
}
/** Passa o tempo conferindo de minuto em minuto, como o painel aberto. */
const waitUntil = async (date: Date): Promise<void> => {
  while (Date.now() + 60_000 <= date.getTime()) await check(new Date(Date.now() + 60_000))
}

const settings: ScheduleSettings = {
  days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], ids: [clara, nina], agent: 'claude', minutes: 10, maxMinutes: 15, prompt: 'Receitas',
}
const create = (change: Partial<ScheduleSettings> = {}): number => store.saveSchedule(null, { ...settings, ...change })
const runs = (): [string, string][] => getDb().prepare('SELECT due_at, status, detail FROM schedule_runs ORDER BY id').all()
  .map(({ due_at, status, detail }) => [`${new Date(Number(due_at) * 1000).getHours()}h ${status}`, String(detail)])
const alert = () => store.latestScheduleAlert(0)
const session = (date: Date) => (
  { startedAt: seconds(date), minutes: 10, videosWatched: 1, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' }
)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at(8))
  // Cria a tabela das filas, que nasce no primeiro uso.
  latestBatch()
  getDb().exec('DELETE FROM schedules; DELETE FROM phone_batches; DELETE FROM warmup_sessions; UPDATE accounts SET marked_warm_at = NULL')
  for (const list of [started, notices, checked]) list.length = 0
  asleep.clear()
  resetScheduler()
})
afterAll(() => {
  vi.useRealTimers()
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('no horário', () => {
  it('abre a fila uma vez só, com as opções do agendamento, e guarda o resultado', async () => {
    create()
    await waitUntil(at(8, 59))
    expect(started).toEqual([])
    await Promise.all([check(at(9)), runSchedules({ ...tools, now: at(9) })])
    await check()
    expect(started).toEqual([{ ids: [clara, nina], minutes: 10, prompt: 'Receitas', maxMinutes: 15, agent: 'claude' }])
    expect(runs()).toEqual([['9h running', '']])
    setJobs(false, ['done'], ['done'])
    await waitUntil(at(9, 30))
    expect(runs()).toEqual([['9h done', '']])
    expect(notices).toEqual([])
    await waitUntil(at(15))
    expect(started).toHaveLength(2)
  })

  it('não conta o que passou antes de criar, mudar ou religar', async () => {
    vi.setSystemTime(at(10))
    const id = create()
    await check(at(10, 1))
    store.setScheduleEnabled(id, false)
    await waitUntil(at(15, 5))
    store.setScheduleEnabled(id, true)
    await check(at(15, 6))
    store.saveSchedule(id, { ...settings, times: ['15:07'] })
    await check(at(15, 7))
    expect(started).toHaveLength(1)
    expect(runs()).toEqual([['15h running', '']])
  })

  it('põe na frente quem perde o progresso antes e deixa de fora quem não pode aquecer', async () => {
    store.insertWarmup(clara, session(at(9, 0, 29)))
    store.insertWarmup(nina, session(at(9, 0, 26)))
    store.setMarkedWarm(bia, seconds(at(8)))
    create({ ids: [clara, nina, bia] })
    await check(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[nina, clara]])
  })

  it('não abre a fila nem avisa quando ninguém pode aquecer', async () => {
    for (const hour of [6, 7]) store.insertWarmup(clara, session(at(hour)))
    create({ ids: [clara] })
    await check(at(9))
    expect(runs()).toEqual([['9h skipped', 'Nenhuma conta podia aquecer neste horário.']])
    expect([started, checked, notices]).toEqual([[], [], []])
    await check(at(9, 0, 31))
    expect(started).toHaveLength(1)
  })
})

describe('quando algo impede', () => {
  it('espera o celular ser desbloqueado, com um aviso só', async () => {
    asleep.add(phone.id)
    create()
    await check(at(9))
    await waitUntil(at(9, 40))
    expect(runs()).toEqual([['9h waiting', 'iPhone não respondeu.']])
    expect(notices).toEqual(['O aquecimento das 09:00 está esperando. iPhone não respondeu.'])
    asleep.clear()
    await waitUntil(at(9, 41))
    expect(runs()).toEqual([['9h running', '']])
  })

  it('começa com um aparelho só respondendo: a fila cuida do outro', async () => {
    asleep.add(phone.id)
    create({ ids: [clara, bia] })
    await check(at(9))
    expect(started[0]?.ids.toSorted()).toEqual([clara, bia])
  })

  it('desiste depois de duas horas, avisa e dá para rodar na mão', async () => {
    asleep.add(phone.id)
    create({ times: ['09:00'] })
    await check(at(9))
    await waitUntil(at(11, 1))
    expect(runs()).toEqual([['9h missed', 'iPhone não respondeu.']])
    expect(notices.at(-1)).toBe('O aquecimento das 09:00 não rodou. iPhone não respondeu.')
    const missed = alert()!
    expect(await retryRun(missed.id, start)).toEqual({ ok: true, value: null })
    expect(runs()).toEqual([['9h running', '']])
    expect(alert()).toBeNull()
  })

  it('espera a fila que já está rodando', async () => {
    create()
    await start([bia], 5, 'manual')
    await check(at(9))
    expect(runs()).toEqual([['9h waiting', 'Outra fila em uso.']])
    expect(checked).toEqual([])
    setJobs(false, ['done'])
    await check(at(9, 20))
    expect(started.at(-1)?.ids).toEqual([clara, nina])
  })

  it('volta a esperar se a pessoa abrir uma fila enquanto o celular é conferido', async () => {
    create()
    vi.setSystemTime(at(9))
    await runSchedules({
      ...tools, now: at(9), checkDevice: async () => void await start([bia], 5, 'manual'), start: async () => { throw Error('Já existe uma fila em uso.') },
    })
    expect(runs()).toEqual([['9h waiting', 'Outra fila em uso.']])
  })

  it('não abre a fila do agendamento excluído ou pausado enquanto o celular é conferido', async () => {
    const id = create()
    vi.setSystemTime(at(9))
    await runSchedules({ ...tools, now: at(9), checkDevice: async () => store.setScheduleEnabled(id, false) })
    store.setScheduleEnabled(id, true)
    vi.setSystemTime(at(15))
    await runSchedules({ ...tools, now: at(15), checkDevice: async () => store.deleteSchedule(id) })
    expect(started).toEqual([])
  })

  it('acorda dentro do prazo e roda só o horário mais recente; fora dele, diz que o Mac dormia', async () => {
    create({ times: ['09:00', '10:00'] })
    await check(at(8, 1))
    await check(at(10, 30))
    expect(runs()).toEqual([['10h running', '']])
    setJobs(false, ['done'], ['done'])
    await check(at(10, 31))
    await check(at(18, 0, 31))
    expect(runs().at(-1)).toEqual(['10h missed', 'O Mac estava dormindo.'])
  })

  it('reaberto dias depois, o painel só fala do último horário perdido', async () => {
    create()
    await check(at(8, 1))
    resetScheduler()
    await check(new Date(2027, 0, 5, 12))
    expect(runs()).toEqual([['9h missed', 'O painel estava fechado.']])
    expect(notices).toHaveLength(1)
  })

  it('guarda e avisa o motivo quando a fila não abre', async () => {
    create()
    vi.setSystemTime(at(9))
    await runSchedules({ ...tools, now: at(9), start: async () => { throw Error('O Claude não está pronto neste Mac.') } })
    expect(runs()).toEqual([['9h failed', 'O Claude não está pronto neste Mac.']])
    expect(notices).toEqual(['O aquecimento das 09:00 não começou. O Claude não está pronto neste Mac.'])
  })
})

describe('depois que a fila termina', () => {
  it('avisa a falha com o motivo e acompanha a fila retomada', async () => {
    create()
    await check(at(9))
    setJobs(false, ['done'], ['failed', 'A tela travou.'])
    await check(at(9, 30))
    expect(alert()).toMatchObject({ status: 'failed', done: 1, total: 2, detail: '@nina: A tela travou.' })
    expect(notices).toEqual(['O aquecimento das 09:00 terminou com 1 de 2 contas. @nina: A tela travou.'])
    setJobs(true, ['done'], ['running'])
    await check(at(9, 31))
    expect(runs()).toEqual([['9h running', '']])
    setJobs(false, ['done'], ['done'])
    await check(at(9, 50))
    expect(runs()).toEqual([['9h done', '']])
    expect(alert()).toBeNull()
  })

  it('não trata como falha a fila que a pessoa parou', async () => {
    create()
    await check(at(9))
    const folder = jobFolder(latestBatch()!.jobs[0]!.id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'stop-batch'), '')
    setJobs(false, ['stopped', 'Interrompida pelo usuário.'])
    await check(at(9, 5))
    expect(runs()).toEqual([['9h skipped', 'Você parou a fila.']])
    expect(notices).toEqual([])
  })

  it('o aviso some ao ser dispensado ou quando o agendamento volta a rodar bem', async () => {
    create()
    const broken = { ...tools, start: async () => { throw Error('Falhou.') } }
    vi.setSystemTime(at(9))
    await runSchedules({ ...broken, now: at(9) })
    store.dismissScheduleRun(alert()!.id)
    expect(alert()).toBeNull()
    vi.setSystemTime(at(15))
    await runSchedules({ ...broken, now: at(15) })
    expect(alert()).not.toBeNull()
    await check(at(9, 0, 31))
    setJobs(false, ['done'], ['done'])
    await check(at(9, 30, 31))
    expect(alert()).toBeNull()
  })

  it('recusa rodar na mão sem agendamento, com outra fila ou sem quem aquecer', async () => {
    asleep.add(phone.id)
    create({ times: ['09:00'] })
    await check(at(9))
    await check(at(11, 1))
    const { id } = alert()!
    const error = async (): Promise<unknown> => (await retryRun(id, start) as { error?: string }).error
    await start([bia], 5, 'manual')
    expect(await error()).toMatch('Outra fila em uso')
    setJobs(false, ['done'])
    for (const warm of [clara, nina]) store.setMarkedWarm(warm, seconds(at(8)))
    expect(await error()).toBe('Nenhuma conta deste agendamento pode aquecer agora.')
    getDb().exec('DELETE FROM schedules')
    expect(await error()).toBe('Esse agendamento não existe mais.')
  })
})
