import { describe, expect, it } from 'vitest'
import { type PhoneBatch, type PhoneJob, needsAttention, openJob } from '@/lib/iphone'

const now = new Date(2026, 11, 28, 9)
const job = (accountId: number, status: PhoneJob['status']): PhoneJob => ({
  id: String(accountId), accountId, platform: 'tiktok', handle: 'bia', device: { id: 1, name: 'iPhone', system: 'ios', serial: null },
  minutes: 5, status, detail: '',
})
const batchOf = (jobs: PhoneJob[], values: Partial<PhoneBatch> = {}): PhoneBatch => ({
  id: 'fila', created: new Date(2026, 11, 28, 1).getTime(), minutes: 5, prompt: 'livros', agent: 'codex', jobs, active: false, stopping: false, ...values,
})

describe('needsAttention', () => {
  it('chama a atenção enquanto roda e quando parou hoje sem terminar', () => {
    expect(needsAttention(batchOf([job(1, 'done')], { active: true }), now)).toBe(true)
    expect(needsAttention(batchOf([job(1, 'done'), job(2, 'failed')]), now)).toBe(true)
    expect(needsAttention(batchOf([job(1, 'stopped')]), now)).toBe(true)
  })
  it('fica quieta quando deu tudo certo e quando a falha é de outro dia', () => {
    expect(needsAttention(batchOf([job(1, 'done')]), now)).toBe(false)
    expect(needsAttention(batchOf([job(1, 'failed')], { created: new Date(2026, 11, 27, 23, 59).getTime() }), now)).toBe(false)
  })
})

describe('openJob', () => {
  const statuses: PhoneJob['status'][] = ['queued', 'running', 'retrying', 'done', 'failed', 'stopped']
  const jobs = statuses.map((status, index) => job(index, status))

  it('acha a vez da conta só enquanto a sessão dela não terminou', () => {
    const active = batchOf(jobs, { active: true })
    expect(statuses.map((_, accountId) => openJob(active, accountId)?.status)).toEqual(['queued', 'running', 'retrying', undefined, undefined, undefined])
    expect(openJob(active, 99)).toBeUndefined()
  })
  it('ignora a fila parada ou que nunca existiu', () => {
    expect(openJob(batchOf(jobs), 0)).toBeUndefined()
    expect(openJob(null, 0)).toBeUndefined()
  })
})
