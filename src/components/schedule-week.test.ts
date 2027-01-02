import { describe, expect, it } from 'vitest'
import { describeRunStatus, weekEntries } from '@/components/schedule-week'
import type { ScheduleRun } from '@/lib/schedule'
import type { AgendaDevice, AgendaScreen } from '@/server/screens'

// Quarta, 30 de dezembro de 2026, 13:00. A semana vai de segunda 28 a domingo 3.
const now = new Date(2026, 11, 30, 13)
const at = (day: number, hour: number, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime() / 1000

const device = (id: number, name: string, accounts: [number, string][]): AgendaDevice => ({
  id, name, system: 'ios', serial: null, connected: true, problem: null,
  accounts: accounts.map(([accountId, reason]) => (
    { id: accountId, platform: 'tiktok', handle: `conta${accountId}`, reason, today: 0, device: { id, name, system: 'ios', serial: null } }
  )),
})
const devices = [device(1, 'iPhone 16', [[1, ''], [2, 'Limite diário'], [3, 'Já aquecida']]), device(2, 'iPhone 11', [[4, '']])]

type Planned = AgendaScreen['schedules'][number]
const schedule = (change: Partial<Planned> = {}): Planned => ({
  id: 1, deviceIds: [1], days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], accountIds: [1, 2, 3], agent: 'codex', minutes: 10, maxMinutes: 15,
  late: 'wait', notify: true, stopWhenWarm: true, enabled: true, skipAt: null, checkedAt: 0, ended: false, timeAccounts: {}, ...change,
})
const run = (change: Partial<ScheduleRun> = {}): ScheduleRun => ({
  id: 1, scheduleId: 1, dueAt: at(30, 9), status: 'done', batchId: 'fila', total: 3, done: 3, detail: '', jobs: [], dismissed: false, ...change,
})
const entries = (screen: Partial<Pick<AgendaScreen, 'schedules' | 'devices' | 'runs'>>): string[] =>
  weekEntries({ schedules: [schedule()], devices, runs: [], ...screen }, now)
    .map(({ at: date, time, device: name, status, tone, next }) => `${date.getDate()} ${time} ${name} · ${status} [${tone}]${next ? ' próxima' : ''}`)

describe('execuções da semana', () => {
  it('descreve cada situação de uma execução', () => {
    const labels = (['waiting', 'running', 'done', 'partial', 'failed', 'missed', 'skipped'] as const)
      .map((status) => describeRunStatus(run({ status, total: 3, done: 2 })))
    expect(labels).toEqual(['Aguardando a fila', 'Rodando · 2 de 3', 'Feita · 2 de 3', 'Parcial · 2 de 3', 'Falhou', 'Perdida', 'Não rodou'])
  })

  it('lista o que rodou e, daqui até domingo, os horários marcados, com quantos perfis rodam', () => {
    // A conta que bateu o limite diário fica de fora só das execuções de hoje.
    expect(entries({ runs: [run()] })).toEqual([
      '30 09:00 iPhone 16 · Feita · 3 de 3 [done]',
      '30 15:00 iPhone 16 · 1 perfil [planned] próxima',
      '31 09:00 iPhone 16 · 2 perfis [planned]',
      '31 15:00 iPhone 16 · 2 perfis [planned]',
      '1 09:00 iPhone 16 · 2 perfis [planned]',
      '1 15:00 iPhone 16 · 2 perfis [planned]',
    ])
  })

  it('conta em cada horário só os perfis escolhidos para ele', () => {
    // Às 15:00 só roda a conta que bateu o limite de hoje: ela volta amanhã.
    expect(entries({ schedules: [schedule({ timeAccounts: { '15:00': [2] } })] }).slice(0, 3)).toEqual([
      '30 15:00 iPhone 16 · 0 perfis [planned] próxima',
      '31 09:00 iPhone 16 · 2 perfis [planned]',
      '31 15:00 iPhone 16 · 1 perfil [planned]',
    ])
  })

  it('soma os perfis de todos os celulares do agendamento, com a cor do primeiro', () => {
    const both = schedule({ deviceIds: [2, 1], accountIds: [1, 4] })
    const [first] = weekEntries({ schedules: [both], devices, runs: [] }, now)
    expect([first?.device, first?.deviceIndex, first?.status]).toEqual(['iPhone 11 +1', 1, '2 perfis'])
  })

  it('não repete o horário que já tem execução registrada', () => {
    // O relógio da tela pode estar um instante atrás do servidor, que já registrou a execução das 15:00.
    expect(entries({ runs: [run({ dueAt: at(30, 15), status: 'running', total: 2, done: 0 })] }).slice(0, 2)).toEqual([
      '30 15:00 iPhone 16 · Rodando · 0 de 2 [running]',
      '31 09:00 iPhone 16 · 2 perfis [planned] próxima',
    ])
  })

  it('marca como próxima a primeira que vai mesmo rodar', () => {
    const paused = schedule({ id: 2, deviceIds: [2], accountIds: [4], times: ['14:00'], enabled: false })
    const skipping = schedule({ skipAt: at(30, 15) })
    expect(entries({ schedules: [skipping, paused] }).slice(0, 3)).toEqual([
      '30 14:00 iPhone 11 · Pausado [paused]',
      '30 15:00 iPhone 16 · Vai pular [skipping]',
      '31 09:00 iPhone 16 · 2 perfis [planned] próxima',
    ])
  })

  it('esconde os horários do agendamento encerrado, mas mantém o que ele já rodou', () => {
    expect(entries({ schedules: [schedule({ enabled: false, ended: true })], runs: [run()] })).toEqual(['30 09:00 iPhone 16 · Feita · 3 de 3 [done]'])
  })

  it('não mostra nada depois de domingo nem antes de agora sem execução registrada', () => {
    const all = entries({ schedules: [schedule({ days: [0, 1, 2, 3, 4, 5, 6], times: ['00:00', '23:59'] })] })
    expect(all[0]).toBe('30 23:59 iPhone 16 · 1 perfil [planned] próxima')
    expect(all.at(-1)).toBe('3 23:59 iPhone 16 · 2 perfis [planned]')
    expect(all).toHaveLength(9)
  })

  it('aguenta a execução de um agendamento ou celular que não está mais na tela', () => {
    const orphan = run({ scheduleId: 99 })
    const lost = schedule({ id: 2, deviceIds: [99], times: ['15:00'] })
    const result = weekEntries({ schedules: [lost], devices, runs: [orphan] }, now)
    expect(result.slice(0, 2).map(({ device: name, deviceIndex, status }) => [name, deviceIndex, status])).toEqual([
      ['Celular', 0, 'Feita · 3 de 3'], ['Celular', 0, '0 perfis'],
    ])
  })
})
