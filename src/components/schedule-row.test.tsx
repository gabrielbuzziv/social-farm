// @vitest-environment jsdom
import '@/test/dom'
import { cleanup, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ScheduleRow } from '@/components/schedule-row'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { ScheduleRun } from '@/lib/schedule'
import type { AgendaDevice, AgendaScreen } from '@/server/screens'
import { renderAt } from '@/test/render-at'

// Quarta, 30 de dezembro de 2026, 13:00.
const now = new Date(2026, 11, 30, 13)

const device = (id: number, name: string, accounts: [number, string, string][]): AgendaDevice => ({
  id, name, system: 'ios', serial: null, connected: true, problem: null,
  accounts: accounts.map(([accountId, handle, reason]) => (
    { id: accountId, platform: 'tiktok', handle, reason, today: 0, device: { id, name, system: 'ios', serial: null } }
  )),
})
const devices = [device(1, 'iPhone 16', [[1, 'clara.dicas', ''], [2, 'nina.organiza', 'Aviso recente'], [3, 'bia.viaja', 'Já aquecida'], [4, 'ana.fit', 'Limite diário']])]

type Planned = AgendaScreen['schedules'][number]
const show = (change: Partial<Planned> = {}, page: Partial<AgendaScreen> = {}): HTMLElement => {
  const schedule: Planned = {
    id: 1, deviceIds: [1], days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], accountIds: [1, 2, 3, 4], agent: 'codex', minutes: 10, maxMinutes: 15,
    late: 'wait', notify: true, stopWhenWarm: true, enabled: true, skipAt: null, checkedAt: 0, ended: false, timeAccounts: {}, ...change,
  }
  const agenda: AgendaScreen = { schedules: [schedule], devices, runs: [], alert: null, latestBatchId: null, queueActive: false, rows: [], ...page }
  renderAt(<TooltipProvider><ul><ScheduleRow schedule={schedule} screen={agenda} now={now} /></ul></TooltipProvider>)
  return screen.getByRole('listitem')
}

describe('linha do agendamento', () => {
  it('diz quem fica de fora e por quê, sem contar quem só bateu o limite de hoje', () => {
    const row = show()
    expect(row).toHaveTextContent('@clara.dicas, @nina.organiza, @bia.viaja, @ana.fit')
    expect(row).toHaveTextContent('@nina.organiza (aviso recente) e @bia.viaja (já aquecida) ficam de fora')
    expect(row).not.toHaveTextContent('limite diário')
  })

  it('avisa quem já fez as sessões de hoje, só enquanto a próxima execução for hoje', () => {
    expect(show()).toHaveTextContent('@ana.fit já fez 2 sessões hoje e volta amanhãPróximaHoje, 15:00')
  })

  it('não fala do limite de hoje quando a próxima execução é amanhã', () => {
    expect(show({ skipAt: new Date(2026, 11, 30, 15).getTime() / 1000 })).not.toHaveTextContent('sessões hoje')
  })

  it('não fala do limite de hoje com o agendamento pausado', () => {
    expect(show({ enabled: false })).not.toHaveTextContent('sessões hoje')
  })

  it('junta os perfis que já fizeram as sessões de hoje', () => {
    const limited = [device(1, 'iPhone 16', [[1, 'clara.dicas', 'Limite diário'], [4, 'ana.fit', 'Limite diário']])]
    const row = show({ accountIds: [1, 4] }, { devices: limited })
    expect(row).toHaveTextContent('@clara.dicas e @ana.fit já fizeram 2 sessões hoje e voltam amanhã')
    expect(row).not.toHaveTextContent('de fora')
  })

  it('mostra os horários que rodam só alguns perfis', () => {
    const row = show({ timeAccounts: { '15:00': [4, 1] } })
    expect(row).toHaveTextContent('Às 15:00, só @clara.dicas e @ana.fit')
    expect(row).not.toHaveTextContent('Às 09:00')
    cleanup()
    expect(show()).not.toHaveTextContent('Às 15:00')
  })

  it('junta os nomes e os perfis de todos os celulares do agendamento', () => {
    const two = [device(1, 'iPhone 16', [[1, 'clara.dicas', '']]), device(2, 'iPhone 11', [[4, 'ana.fit', '']])]
    const row = show({ deviceIds: [1, 2], accountIds: [1, 4] }, { devices: two })
    expect(row).toHaveTextContent('iPhone 16 e iPhone 11 · GPT · 10 a 15 min por conta')
    expect(row).toHaveTextContent('@clara.dicas, @ana.fit')
  })

  it('mostra o tempo fixo e a IA escolhida', () => {
    expect(show({ agent: 'claude', maxMinutes: null, accountIds: [1] })).toHaveTextContent('iPhone 16 · Claude · 10 min por conta@clara.dicasPróxima')
  })

  it('não oferece pular nem mostra a próxima quando está pausado ou encerrado', () => {
    const row = show({ enabled: false })
    expect(row).toHaveTextContent('Pausado')
    expect(screen.queryByRole('button', { name: 'Pular esta' })).toBeNull()
    expect(screen.getByRole('switch')).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Rodar agora' })).toBeEnabled()
  })

  it('destaca o agendamento que está rodando agora, com o andamento', () => {
    const run: ScheduleRun = { id: 1, scheduleId: 1, dueAt: 0, status: 'running', batchId: 'fila', total: 4, done: 1, detail: '', jobs: [], dismissed: false }
    const other: ScheduleRun = { ...run, id: 2, scheduleId: 2 }
    const finished: ScheduleRun = { ...run, id: 3, status: 'done' }
    expect(show({}, { runs: [finished, run], queueActive: true })).toHaveTextContent('Rodando agora · 1 de 4Próxima')
    cleanup()
    expect(show({}, { runs: [finished, other], queueActive: true })).not.toHaveTextContent('Rodando agora')
  })

  it('trava o Rodar agora com a fila em uso', () => {
    show({}, { queueActive: true })
    expect(screen.getByRole('button', { name: 'Rodar agora' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('mostra a execução seguinte quando a próxima vai ser pulada', () => {
    const row = show({ skipAt: new Date(2026, 11, 30, 15).getTime() / 1000 })
    expect(row).toHaveTextContent('PróximaAmanhã, 09:00Pulando hoje, 15:00Desfazer')
  })

  it('ignora o pedido de pular um horário que não é o próximo', () => {
    const row = show({ skipAt: new Date(2026, 11, 31, 15).getTime() / 1000 })
    expect(row).toHaveTextContent('PróximaHoje, 15:00Pular esta')
  })

  it('aguenta o agendamento que ficou sem celular, sem perfis e sem dias', () => {
    const row = show({ deviceIds: [99], days: [] })
    expect(row).toHaveTextContent('Celular removido · GPT · 10 a 15 min por conta')
    expect(row).toHaveTextContent('Nenhum perfil')
    expect(row).toHaveTextContent('PróximaSem data')
    expect(row).not.toHaveTextContent('de fora')
    expect(screen.queryByRole('button', { name: 'Pular esta' })).toBeNull()
  })

  it('deixa de listar a conta que saiu do celular', () => {
    expect(show({ accountIds: [1, 77] })).toHaveTextContent('por conta@clara.dicasPróxima')
  })
})
