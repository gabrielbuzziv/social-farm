import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentId } from '@/lib/agent'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import type { ScheduleRun } from '@/lib/schedule'
import type { ScheduleSettings } from '@/server/store'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-agenda-'))
vi.stubEnv('UGC_DATA_DIR', dir)
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { defaultPrompt } = await import('@/lib/iphone')
const { latestBatch } = await import('@/server/iphone-runner')
const { ALL_WARM, resetScheduler, runScheduleNow, runSchedules } = await import('@/server/scheduler')

// Quarta, 30 de dezembro de 2026.
const at = (hour: number, minute = 0, day = 30): Date => new Date(2026, 11, day, hour, minute)
const seconds = (date: Date): number => date.getTime() / 1000
const go = (date: Date): void => {
  vi.setSystemTime(date)
}

// A migração já deixa um iPhone cadastrado.
const [first] = store.listDevices()
const phone = first!.id
const otherPhone = store.insertDevice({ name: 'iPhone 11', system: 'ios', serial: 'SERIE-FICTICIA' })
store.renameDevice(phone, 'iPhone 16')
const account = (handle: string, device = phone): number => store.insertAccount(store.insertPersona(handle, ''), handle, 'tiktok', device)
const clara = account('clara.dicas')
const nina = account('nina.organiza')
const bia = account('bia.viaja')
const ana = account('ana.fit', otherPhone)

interface Started {
  ids: number[]
  minutes: number
  prompt: string
  maxMinutes?: number
  agent?: AgentId
}

const started: Started[] = []
const notices: string[] = []
const notify = (text: string): void => {
  notices.push(text)
}

/** Grava a fila como o painel gravaria, sem abrir nenhum processo. */
const start = async (ids: number[], minutes: number, prompt: string, maxMinutes?: number, agent: AgentId = 'codex'): Promise<PhoneBatch> => {
  started.push({ ids, minutes, prompt, maxMinutes, agent })
  const device = { ...first!, name: 'iPhone 16' }
  const jobs = ids.map((accountId): PhoneJob => (
    { id: randomUUID(), accountId, platform: 'tiktok', handle: store.getAccount(accountId)!.handle, device, minutes, status: 'queued', detail: '' }
  ))
  const batch: PhoneBatch = { id: randomUUID(), created: Date.now(), minutes, maxMinutes, prompt, agent, jobs, active: true, stopping: false, pid: process.pid }
  getDb().prepare('INSERT INTO phone_batches VALUES (?,1,?,?)').run(batch.id, Date.now(), JSON.stringify(batch))
  return batch
}

/** Encerra a fila ativa com o resultado de cada conta, na ordem. */
const finish = (...results: [PhoneJob['status'], string?][]): void => {
  const batch = latestBatch()!
  for (const [index, job] of batch.jobs.entries()) {
    job.status = results[index]?.[0] ?? 'stopped'
    job.detail = results[index]?.[1] ?? ''
  }
  getDb().prepare('UPDATE phone_batches SET active=0, payload=? WHERE id=?').run(JSON.stringify({ ...batch, active: false }), batch.id)
}

/** Uma fila que a pessoa iniciou pela tela de aquecimento. */
const openManualQueue = (): Promise<PhoneBatch> => start([ana], 5, 'manual').finally(() => started.pop())

const check = async (): Promise<void> => {
  // A fila de verdade avisa que está viva a cada 5 segundos.
  getDb().prepare('UPDATE phone_batches SET heartbeat=? WHERE active=1').run(Date.now())
  await runSchedules({ now: new Date(), start, notify })
}

/** Passa o tempo conferindo de 30 em 30 segundos, como o painel aberto. */
const waitUntil = async (date: Date): Promise<void> => {
  while (Date.now() + 30_000 <= date.getTime()) {
    go(new Date(Date.now() + 30_000))
    await check()
  }
  go(date)
  await check()
}

const settings: ScheduleSettings = {
  deviceIds: [phone], days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], accountIds: [clara, nina, bia], agent: 'codex',
  minutes: 10, maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: false, timeAccounts: {},
}
const create = (change: Partial<ScheduleSettings> = {}): number => store.insertSchedule({ ...settings, ...change })
const runs = (): ScheduleRun[] => store.listScheduleRuns(0)
const summary = (): string[] => runs().map(({ dueAt, status }) => {
  const date = new Date(dueAt * 1000)
  return `${date.getDate()} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')} ${status}`
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  go(at(8))
  // Cria a tabela das filas, que nasce no primeiro uso.
  latestBatch()
  const db = getDb()
  db.exec('DELETE FROM schedules; DELETE FROM phone_batches; DELETE FROM warmup_sessions; UPDATE accounts SET marked_warm_at = NULL')
  for (const persona of store.listPersonas()) store.updatePersona(persona.id, persona.name, '', 'active')
  for (const id of [clara, nina, bia]) store.setAccountDevice(id, phone)
  started.length = 0
  notices.length = 0
  resetScheduler()
})

afterAll(() => {
  vi.useRealTimers()
  getDb().close()
  rmSync(dir, { recursive: true })
})

describe('agendador', () => {
  it('abre a fila no horário, com os perfis na ordem marcada e as opções do agendamento', async () => {
    create({ accountIds: [nina, clara], agent: 'claude', maxMinutes: null })
    await waitUntil(at(8, 59, 30))
    expect(runs()).toEqual([])
    expect(started).toEqual([])
    await waitUntil(at(9))
    expect(started).toEqual([{ ids: [nina, clara], minutes: 10, prompt: defaultPrompt, maxMinutes: undefined, agent: 'claude' }])
    expect(runs()).toMatchObject([{ dueAt: seconds(at(9)), status: 'running', total: 2, done: 0, batchId: latestBatch()!.id }])
    expect(notices).toEqual([])
  })

  it('não conta horários de antes de o agendamento existir', async () => {
    go(at(10))
    create()
    await check()
    await waitUntil(at(14, 59))
    expect(runs()).toEqual([])
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 15:00 running'])
  })

  it('não abre a mesma execução duas vezes em conferências seguidas ou simultâneas', async () => {
    create()
    go(at(9))
    await Promise.all([check(), check()])
    await check()
    finish(['done'], ['done'], ['done'])
    await waitUntil(at(9, 5))
    expect(started).toHaveLength(1)
    expect(summary()).toEqual(['30 09:00 done'])
  })

  it('registra o resultado quando a fila termina e não avisa quando deu tudo certo', async () => {
    create()
    await waitUntil(at(9))
    finish(['done', '10 min · 4 até o fim'], ['done'], ['done'])
    await waitUntil(at(9, 30))
    expect(runs()).toMatchObject([{ status: 'done', total: 3, done: 3, detail: '', jobs: [{ handle: 'clara.dicas', status: 'done', detail: '10 min · 4 até o fim' }, {}, {}] }])
    expect(notices).toEqual([])
  })

  it('avisa no Mac quando parte das contas falha, com o motivo', async () => {
    create()
    await waitUntil(at(9))
    finish(['done'], ['failed', 'Não trocou de perfil.'], ['done'])
    await waitUntil(at(9, 30))
    expect(runs()).toMatchObject([{ status: 'partial', total: 3, done: 2, detail: '@nina.organiza: Não trocou de perfil.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 terminou com 2 de 3 perfis. @nina.organiza: Não trocou de perfil.'])
  })

  it('avisa no Mac quando nenhuma conta roda e só uma vez', async () => {
    create()
    await waitUntil(at(9))
    finish(['failed', 'iPhone 16 não respondeu.'], ['stopped', 'iPhone 16 não respondeu.'])
    await waitUntil(at(9, 30))
    expect(runs()).toMatchObject([{ status: 'failed', total: 3, done: 0, detail: '@clara.dicas: iPhone 16 não respondeu.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 falhou. @clara.dicas: iPhone 16 não respondeu.'])
  })

  it('não avisa quando o agendamento não pediu aviso', async () => {
    create({ notify: false, times: ['09:00'] })
    await waitUntil(at(9))
    finish(['failed', 'Falhou.'])
    go(at(15, 31))
    resetScheduler()
    await check()
    expect(notices).toEqual([])
  })

  it('acompanha a fila que a pessoa retomou depois de uma falha', async () => {
    create()
    await waitUntil(at(9))
    finish(['done'], ['failed', 'Falhou.'], ['stopped'])
    await waitUntil(at(9, 10))
    expect(summary()).toEqual(['30 09:00 partial'])
    const batch = latestBatch()!
    for (const job of batch.jobs) if (job.status !== 'done') job.status = 'queued'
    getDb().prepare('UPDATE phone_batches SET active=1, heartbeat=?, payload=? WHERE id=?').run(Date.now(), JSON.stringify({ ...batch, active: true }), batch.id)
    await waitUntil(at(9, 11))
    expect(summary()).toEqual(['30 09:00 running'])
    finish(['done'], ['done'], ['done'])
    await waitUntil(at(9, 20))
    expect(runs()).toMatchObject([{ status: 'done', done: 3, detail: '' }])
    expect(notices).toHaveLength(1)
  })

  it('marca como falha a execução cuja fila sumiu do banco', async () => {
    create()
    await waitUntil(at(9))
    getDb().exec('DELETE FROM phone_batches')
    await waitUntil(at(9, 1))
    expect(runs()).toMatchObject([{ status: 'failed', detail: 'A fila desta execução não foi encontrada.' }])
  })

  it('registra e avisa quando a fila não abre', async () => {
    create()
    go(at(9))
    await runSchedules({ now: new Date(), notify, start: async () => { throw Error('O GPT não está pronto neste Mac.') } })
    expect(runs()).toMatchObject([{ status: 'failed', total: 3, done: 0, detail: 'O GPT não está pronto neste Mac.', batchId: null }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 não começou. O GPT não está pronto neste Mac.'])
    await waitUntil(at(9, 10))
    expect(started).toEqual([])
  })
})

describe('perfis que ficam de fora', () => {
  it('roda só quem ainda precisa aquecer e está neste celular', async () => {
    create()
    store.setMarkedWarm(bia, seconds(at(8)))
    store.setAccountDevice(nina, otherPhone)
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[clara]])
    expect(runs()).toMatchObject([{ status: 'running', total: 1 }])
  })

  it('deixa de fora a persona pausada e a conta que já fez duas sessões hoje', async () => {
    create()
    store.updatePersona(store.getAccount(nina)!.personaId, 'nina.organiza', '', 'paused')
    for (const hour of [6, 7]) store.insertWarmup(clara, { startedAt: seconds(at(hour)), minutes: 10, videosWatched: 1, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' })
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[bia]])
  })

  it('deixa de fora quem bateu o limite só hoje: a conta volta a rodar no dia seguinte', async () => {
    const id = create({ accountIds: [clara, nina], stopWhenWarm: true })
    const session = { minutes: 10, videosWatched: 1, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' }
    for (const hour of [6, 7]) store.insertWarmup(clara, { ...session, startedAt: seconds(at(hour)) })
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[nina]])
    // A sessão das 09:00 foi a segunda da outra conta: às 15:00 ninguém pode rodar.
    for (const hour of [7, 9]) store.insertWarmup(nina, { ...session, startedAt: seconds(at(hour)) })
    finish(['done'])
    await waitUntil(at(15))
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['done', ''], ['skipped', 'Nenhum perfil podia rodar neste horário.']])
    expect(store.getSchedule(id)?.enabled).toBe(true)
    expect(notices).toEqual([])
    await waitUntil(at(9, 0, 31))
    expect(summary()).toEqual(['30 09:00 done', '30 15:00 skipped', '31 09:00 running'])
    expect(started.map(({ ids }) => ids)).toEqual([[nina], [clara, nina]])
  })

  it('pula a execução sem avisar quando ninguém pode rodar e continua nos próximos horários', async () => {
    const id = create()
    for (const account of [clara, nina, bia]) store.setAccountDevice(account, otherPhone)
    await waitUntil(at(9))
    expect(runs()).toMatchObject([{ status: 'skipped', detail: 'Nenhum perfil podia rodar neste horário.' }])
    expect(started).toEqual([])
    expect(notices).toEqual([])
    expect(store.getSchedule(id)?.enabled).toBe(true)
    for (const account of [clara, nina, bia]) store.setAccountDevice(account, phone)
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 09:00 skipped', '30 15:00 running'])
  })

  it('encerra o agendamento quando todos aqueceram, se ele pediu isso', async () => {
    const stops = create({ stopWhenWarm: true, accountIds: [clara, nina] })
    const keeps = create({ stopWhenWarm: false, accountIds: [clara, nina], times: ['09:01'] })
    for (const account of [clara, nina]) store.setMarkedWarm(account, seconds(at(8)))
    await waitUntil(at(9, 1))
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['skipped', ALL_WARM], ['skipped', 'Nenhum perfil podia rodar neste horário.']])
    expect(store.getSchedule(stops)?.enabled).toBe(false)
    expect(store.getSchedule(keeps)?.enabled).toBe(true)
    await waitUntil(at(15, 1))
    expect(runs().filter(({ scheduleId }) => scheduleId === stops)).toHaveLength(1)
  })

  it('encerra o agendamento quando a última conta aquece na própria execução', async () => {
    const id = create({ stopWhenWarm: true, accountIds: [clara] })
    await waitUntil(at(9))
    store.setMarkedWarm(clara, seconds(at(9)))
    finish(['done'])
    await waitUntil(at(9, 20))
    expect(summary()).toEqual(['30 09:00 done'])
    expect(store.getSchedule(id)?.enabled).toBe(false)
  })
})

describe('perfis de cada horário', () => {
  it('roda em cada horário só os perfis escolhidos para ele, na ordem do agendamento, e todos onde nada foi escolhido', async () => {
    create({ timeAccounts: { '15:00': [bia, clara] } })
    await waitUntil(at(9))
    finish(['done'], ['done'], ['done'])
    await waitUntil(at(15))
    expect(started.map(({ ids }) => ids)).toEqual([[clara, nina, bia], [clara, bia]])
    expect(runs()).toMatchObject([{ status: 'done', total: 3 }, { status: 'running', total: 2 }])
  })

  it('pula o horário cujos perfis não podem rodar, sem encerrar o agendamento que ainda tem o que aquecer', async () => {
    const id = create({ stopWhenWarm: true, timeAccounts: { '09:00': [bia] } })
    store.setMarkedWarm(bia, seconds(at(8)))
    await waitUntil(at(9))
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['skipped', 'Nenhum perfil podia rodar neste horário.']])
    expect(store.getSchedule(id)?.enabled).toBe(true)
    await waitUntil(at(15))
    expect(started.map(({ ids }) => ids)).toEqual([[clara, nina]])
  })

  it('encerra o agendamento só quando todos os perfis dele aqueceram, e não só os do horário', async () => {
    const id = create({ stopWhenWarm: true, timeAccounts: { '09:00': [bia] } })
    for (const account of [clara, nina, bia]) store.setMarkedWarm(account, seconds(at(8)))
    await waitUntil(at(9))
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['skipped', ALL_WARM]])
    expect(store.getSchedule(id)?.enabled).toBe(false)
  })

  it('fora do horário, rodar agora chama todos os perfis do agendamento', async () => {
    const id = create({ timeAccounts: { '09:00': [nina], '15:00': [bia] } })
    go(at(10, 12))
    expect(await runScheduleNow(id, start)).toEqual({ ok: true, value: null })
    expect(started.map(({ ids }) => ids)).toEqual([[clara, nina, bia]])
  })
})

describe('mais de um celular', () => {
  it('abre uma fila só, com os perfis de todos os celulares na ordem marcada', async () => {
    create({ deviceIds: [phone, otherPhone], accountIds: [clara, ana, nina] })
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[clara, ana, nina]])
    expect(runs()).toMatchObject([{ status: 'running', total: 3 }])
  })

  it('deixa de fora o perfil que foi para um celular que não está no agendamento', async () => {
    create({ deviceIds: [phone], accountIds: [clara, ana] })
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[clara]])
  })

  it('escolhe os perfis de cada horário entre os de todos os celulares', async () => {
    create({ deviceIds: [phone, otherPhone], accountIds: [clara, ana], timeAccounts: { '09:00': [ana] } })
    await waitUntil(at(9))
    expect(started.map(({ ids }) => ids)).toEqual([[ana]])
  })

  it('cita todos os celulares no aviso de falha', async () => {
    create({ deviceIds: [phone, otherPhone], accountIds: [clara, ana] })
    await waitUntil(at(9))
    finish(['failed', 'O app fechou.'], ['stopped'])
    await waitUntil(at(9, 30))
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 e iPhone 11 falhou. @clara.dicas: O app fechou.'])
  })
})

describe('horário que passa', () => {
  it('espera a fila em uso terminar e roda com atraso de até 30 minutos', async () => {
    create()
    await openManualQueue()
    await waitUntil(at(9, 20))
    expect(summary()).toEqual(['30 09:00 waiting'])
    expect(started).toEqual([])
    finish(['done'])
    await waitUntil(at(9, 21))
    expect(summary()).toEqual(['30 09:00 running'])
    expect(notices).toEqual([])
  })

  it('perde a execução e avisa quando a outra fila passa dos 30 minutos', async () => {
    create()
    await openManualQueue()
    await waitUntil(at(9, 30))
    expect(summary()).toEqual(['30 09:00 waiting'])
    await waitUntil(at(9, 31))
    expect(runs()).toMatchObject([{ status: 'missed', detail: 'Outra fila estava rodando.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 foi perdida. Outra fila estava rodando.'])
    finish(['done'])
    await waitUntil(at(9, 40))
    expect(started).toEqual([])
  })

  it('pula na hora, se foi o que o agendamento pediu', async () => {
    create({ late: 'skip' })
    await openManualQueue()
    await waitUntil(at(9))
    expect(runs()).toMatchObject([{ status: 'missed', detail: 'Outra fila estava rodando.' }])
    finish(['done'])
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 09:00 missed', '30 15:00 running'])
  })

  it('espera o quanto for, até a fila liberar', async () => {
    create({ late: 'always', times: ['09:00'] })
    await openManualQueue()
    await waitUntil(at(13))
    expect(summary()).toEqual(['30 09:00 waiting'])
    finish(['done'])
    await waitUntil(at(13, 1))
    expect(summary()).toEqual(['30 09:00 running'])
    expect(notices).toEqual([])
  })

  it('roda ao acordar se o Mac dormiu por menos de 30 minutos', async () => {
    create()
    await waitUntil(at(8, 50))
    go(at(9, 25))
    await check()
    expect(summary()).toEqual(['30 09:00 running'])
  })

  it('perde a execução se o Mac dormiu por mais tempo e diz o motivo', async () => {
    create()
    await waitUntil(at(8, 50))
    go(at(9, 45))
    await check()
    expect(runs()).toMatchObject([{ status: 'missed', detail: 'O Mac estava dormindo.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 foi perdida. O Mac estava dormindo.'])
    expect(started).toEqual([])
  })

  it('com a opção de pular, perde a execução depois de um cochilo curto do Mac', async () => {
    create({ late: 'skip' })
    await waitUntil(at(8, 50))
    go(at(9, 3))
    await check()
    expect(runs()).toMatchObject([{ status: 'missed', detail: 'O Mac estava dormindo.' }])
  })

  it('ao abrir o painel depois de horas, perde as antigas em silêncio e decide só a mais recente', async () => {
    create({ late: 'always' })
    go(at(15, 20))
    await check()
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['missed', 'O painel estava fechado.'], ['running', '']])
    expect(notices).toEqual([])
    expect(started).toHaveLength(1)
  })

  it('ao abrir o painel tarde demais, avisa uma vez só', async () => {
    create()
    go(at(16))
    await check()
    expect(summary()).toEqual(['30 09:00 missed', '30 15:00 missed'])
    expect(notices).toEqual(['A execução das 15:00 no iPhone 16 foi perdida. O painel estava fechado.'])
  })

  it('não lista mais de uma semana de execuções perdidas', async () => {
    create({ days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00'], late: 'skip' })
    go(new Date(2027, 0, 20, 12))
    await check()
    expect(summary()).toEqual(['14 09:00 missed', '15 09:00 missed', '16 09:00 missed', '17 09:00 missed', '18 09:00 missed', '19 09:00 missed', '20 09:00 missed'])
    expect(notices).toHaveLength(1)
  })

  it('abre uma fila por vez quando dois agendamentos caem no mesmo horário', async () => {
    create({ accountIds: [clara] })
    create({ deviceIds: [otherPhone], accountIds: [ana] })
    await waitUntil(at(9))
    expect(summary()).toEqual(['30 09:00 running', '30 09:00 waiting'])
    finish(['done'])
    await waitUntil(at(9, 1))
    expect(summary()).toEqual(['30 09:00 done', '30 09:00 running'])
    expect(started.map(({ ids }) => ids)).toEqual([[clara], [ana]])
  })
})

describe('casos raros', () => {
  it('avisa sem motivo quando a fila foi parada e nenhuma conta explicou a falha', async () => {
    create()
    await waitUntil(at(9))
    finish(['done'], ['stopped'], ['stopped'])
    await waitUntil(at(9, 1))
    expect(runs()).toMatchObject([{ status: 'partial', total: 3, done: 1, detail: '' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 terminou com 1 de 3 perfis.'])
  })

  it('usa um texto padrão quando a fila falha sem dizer por quê', async () => {
    create()
    go(at(9))
    await runSchedules({ now: new Date(), notify, start: () => Promise.reject('sem mensagem') })
    expect(runs()).toMatchObject([{ status: 'failed', total: 3, detail: 'A fila não começou.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 não começou. A fila não começou.'])
  })

  it('corta o motivo comprido demais para caber no aviso', async () => {
    create()
    go(at(9))
    await runSchedules({ now: new Date(), notify, start: () => Promise.reject(Error('x'.repeat(2000))) })
    expect(runs()[0]?.detail).toHaveLength(500)
  })

  it('encerra como falha a execução cuja fila morreu e deu lugar a outra', async () => {
    create()
    await waitUntil(at(9))
    // A fila morreu sem gravar o fim, e a pessoa abriu outra pela tela de aquecimento.
    getDb().exec('UPDATE phone_batches SET active=0')
    await openManualQueue()
    await waitUntil(at(9, 1))
    expect(runs()).toMatchObject([{ status: 'failed', total: 3, done: 0, detail: '' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 falhou.'])
    await waitUntil(at(9, 5))
    expect(notices).toHaveLength(1)
  })

  it('desiste da execução antiga, sem avisar, quando o horário seguinte chega com a fila ainda em uso', async () => {
    create({ late: 'always' })
    await openManualQueue()
    await waitUntil(at(15))
    expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['missed', 'O horário seguinte chegou antes desta começar.'], ['waiting', '']])
    expect(notices).toEqual([])
    finish(['done'])
    await waitUntil(at(15, 1))
    expect(summary()).toEqual(['30 09:00 missed', '30 15:00 running'])
  })

  it('perde a execução que passou do limite no instante em que a fila liberou', async () => {
    create()
    await openManualQueue()
    await waitUntil(at(9, 30))
    finish(['done'])
    await waitUntil(new Date(2026, 11, 30, 9, 30, 30))
    expect(runs()).toMatchObject([{ status: 'missed', detail: 'O horário passou.' }])
    expect(notices).toEqual(['A execução das 09:00 no iPhone 16 foi perdida. O horário passou.'])
    expect(started).toEqual([])
  })

  it('segue em frente quando o agendamento é excluído com a fila dele rodando', async () => {
    const id = create()
    await waitUntil(at(9))
    store.deleteSchedule(id)
    finish(['failed', 'Falhou.'])
    await waitUntil(at(9, 5))
    expect(runs()).toEqual([])
    expect(notices).toEqual([])
  })

  it('registra o resultado da fila que terminou com o agendamento já pausado', async () => {
    const id = create()
    await waitUntil(at(9))
    store.setScheduleEnabled(id, false)
    finish(['done'], ['done'], ['done'])
    await waitUntil(at(15, 5))
    expect(summary()).toEqual(['30 09:00 done'])
  })

  it('não começa nada com a agenda vazia nem quando só há agendamentos pausados', async () => {
    await waitUntil(at(9, 1))
    store.setScheduleEnabled(create(), false)
    await waitUntil(at(15, 1))
    expect(runs()).toEqual([])
    expect(started).toEqual([])
  })

  it('roda cada horário do dia e recomeça no dia seguinte', async () => {
    create({ accountIds: [clara], times: ['09:00', '12:00', '15:00'] })
    for (const hour of [9, 12, 15]) {
      await waitUntil(at(hour))
      finish(['done'])
    }
    await waitUntil(at(9, 0, 31))
    expect(summary()).toEqual(['30 09:00 done', '30 12:00 done', '30 15:00 done', '31 09:00 running'])
    expect(started).toHaveLength(4)
  })

  it('não roda nos dias que não foram marcados', async () => {
    // Dia 30 é quarta: sábado e domingo ficam para depois.
    create({ days: [6, 0], times: ['09:00'], accountIds: [clara] })
    await waitUntil(at(10, 0, 31))
    expect(runs()).toEqual([])
    go(new Date(2027, 0, 2, 8, 59, 30))
    await check()
    await waitUntil(new Date(2027, 0, 2, 9))
    expect(summary()).toEqual(['2 09:00 running'])
  })

  describe('mudanças feitas enquanto outra fila tentava abrir', () => {
    // A primeira execução falha ao abrir; a segunda seria a próxima na mesma conferência.
    const during = async (change: (second: number) => void): Promise<void> => {
      create({ accountIds: [clara], times: ['09:00'] })
      const second = create({ accountIds: [nina], times: ['09:00'] })
      go(at(9))
      let attempts = 0
      await runSchedules({
        now: new Date(), notify,
        start: (...order) => {
          attempts += 1
          if (attempts > 1) return start(...order)
          change(second)
          return Promise.reject(Error('Falhou.'))
        },
      })
    }

    it('sem mudança, a segunda abre logo em seguida', async () => {
      await during(() => undefined)
      expect(summary()).toEqual(['30 09:00 failed', '30 09:00 running'])
      expect(started.map(({ ids }) => ids)).toEqual([[nina]])
    })

    it('não abre a fila de um agendamento excluído', async () => {
      await during((second) => store.deleteSchedule(second))
      expect(summary()).toEqual(['30 09:00 failed'])
      expect(started).toEqual([])
      expect(notices).toEqual(['A execução das 09:00 no iPhone 16 não começou. Falhou.'])
    })

    it('não abre a fila de um agendamento que acabou de ser editado', async () => {
      await during((second) => store.updateSchedule(second, { ...settings, accountIds: [bia], times: ['09:00', '18:00'] }))
      expect(summary()).toEqual(['30 09:00 failed'])
      expect(started).toEqual([])
      await waitUntil(at(18))
      expect(started.map(({ ids }) => ids)).toEqual([[bia]])
    })

    it('desiste da execução de um agendamento que acabou de ser pausado', async () => {
      await during((second) => store.setScheduleEnabled(second, false))
      expect(runs().map(({ status, detail }) => [status, detail])).toEqual([['failed', 'Falhou.'], ['skipped', 'O agendamento foi pausado.']])
      expect(started).toEqual([])
    })

    it('usa as opções novas quando só o que não mexe nos horários mudou', async () => {
      await during((second) => getDb().prepare("UPDATE schedules SET agent = 'claude', minutes = 20 WHERE id = ?").run(second))
      expect(started).toMatchObject([{ ids: [nina], agent: 'claude', minutes: 20 }])
    })
  })

  it('recusa rodar agora no mesmo segundo de uma execução que já existe', async () => {
    const id = create()
    go(at(9))
    store.insertScheduleRun(id, seconds(at(9)), 'skipped', 'Você pulou esta execução.')
    expect(await runScheduleNow(id, start)).toEqual({ ok: false, error: 'Esse agendamento acabou de rodar. Tente de novo em instantes.' })
    expect(started).toEqual([])
    expect(summary()).toEqual(['30 09:00 skipped'])
  })

  it('libera a agenda depois de um erro inesperado na conferência', async () => {
    create()
    go(at(9))
    const broken = (): never => { throw Error('aviso quebrou') }
    await expect(runSchedules({ now: new Date(), notify: broken, start: () => Promise.reject(Error('Falhou.')) })).rejects.toThrow('aviso quebrou')
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 09:00 failed', '30 15:00 running'])
  })
})

describe('pausar e pular', () => {
  it('não roda pausado e não cobra os horários que passaram quando volta', async () => {
    const id = create()
    store.setScheduleEnabled(id, false)
    await waitUntil(at(9, 10))
    expect(runs()).toEqual([])
    store.setScheduleEnabled(id, true)
    await waitUntil(at(9, 20))
    expect(runs()).toEqual([])
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 15:00 running'])
  })

  it('desiste da execução que esperava a fila quando o agendamento é pausado', async () => {
    const id = create()
    await openManualQueue()
    await waitUntil(at(9, 5))
    store.setScheduleEnabled(id, false)
    finish(['done'])
    await waitUntil(at(9, 6))
    expect(runs()).toMatchObject([{ status: 'skipped', detail: 'O agendamento foi pausado.' }])
    expect(started).toEqual([])
  })

  it('pula só a execução pedida e volta ao normal na seguinte', async () => {
    const id = create()
    store.setScheduleSkip(id, seconds(at(9)))
    await waitUntil(at(9, 10))
    expect(runs()).toMatchObject([{ status: 'skipped', detail: 'Você pulou esta execução.' }])
    expect(store.getSchedule(id)?.skipAt).toBeNull()
    expect(started).toEqual([])
    await waitUntil(at(15))
    expect(summary()).toEqual(['30 09:00 skipped', '30 15:00 running'])
    expect(notices).toEqual([])
  })

  it('esquece o pedido de pular e a espera quando os horários mudam', async () => {
    const id = create()
    await openManualQueue()
    await waitUntil(at(9, 5))
    store.setScheduleSkip(id, seconds(at(15)))
    store.updateSchedule(id, { ...settings, times: ['09:10'] })
    expect(runs()).toEqual([])
    expect(store.getSchedule(id)).toMatchObject({ skipAt: null, times: ['09:10'] })
    finish(['done'])
    await waitUntil(at(9, 10))
    expect(summary()).toEqual(['30 09:10 running'])
  })
})

describe('rodar agora', () => {
  it('abre a fila na hora, registra a execução e tira os avisos do agendamento', async () => {
    const id = create()
    const other = create({ deviceIds: [otherPhone], accountIds: [ana] })
    store.insertScheduleRun(id, seconds(at(7)), 'missed', 'O Mac estava dormindo.')
    store.insertScheduleRun(other, seconds(at(7)), 'failed', 'Falhou.')
    go(at(10, 12))
    expect(await runScheduleNow(id, start)).toEqual({ ok: true, value: null })
    expect(started.map(({ ids }) => ids)).toEqual([[clara, nina, bia]])
    expect(runs().at(-1)).toMatchObject({ scheduleId: id, dueAt: seconds(at(10, 12)), status: 'running', total: 3 })
    expect(store.latestScheduleAlert(0)).toMatchObject({ scheduleId: other })
    finish(['done'], ['done'], ['done'])
    await waitUntil(at(10, 40))
    expect(runs().at(-1)).toMatchObject({ status: 'done', done: 3 })
  })

  it('roda mesmo com o agendamento pausado', async () => {
    const id = create()
    store.setScheduleEnabled(id, false)
    expect((await runScheduleNow(id, start)).ok).toBe(true)
    expect(started).toHaveLength(1)
  })

  it('recusa com outra fila em uso, sem registrar nada', async () => {
    const id = create()
    await openManualQueue()
    expect(await runScheduleNow(id, start)).toEqual({ ok: false, error: 'Já existe uma fila em uso. Espere terminar ou pare a fila.' })
    expect(runs()).toEqual([])
    expect(started).toEqual([])
  })

  it('explica quando nenhum perfil pode rodar ou a fila não abre, sem deixar execução na semana', async () => {
    const id = create({ accountIds: [bia] })
    store.setMarkedWarm(bia, seconds(at(7)))
    expect(await runScheduleNow(id, start)).toEqual({ ok: false, error: 'Nenhum perfil podia rodar neste horário.' })
    store.setMarkedWarm(bia, null)
    expect(await runScheduleNow(id, async () => { throw Error('O iPhone CLI (iph) não está instalado neste Mac.') }))
      .toEqual({ ok: false, error: 'O iPhone CLI (iph) não está instalado neste Mac.' })
    expect(runs()).toEqual([])
    expect(store.latestScheduleAlert(0)).toBeNull()
  })

  it('recusa um agendamento que não existe mais', async () => {
    expect(await runScheduleNow(999, start)).toEqual({ ok: false, error: 'Esse agendamento não existe mais.' })
  })
})
