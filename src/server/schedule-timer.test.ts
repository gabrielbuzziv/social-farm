import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SCHEDULE_INTERVAL_MS, watchSchedules } from '@/server/schedule-timer'

describe('conferência periódica da agenda', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('confere quando o painel abre, a cada 30 segundos e para quando ele fecha', async () => {
    const server = new EventEmitter()
    const check = vi.fn(async () => undefined)
    watchSchedules(server, check, true)
    expect(check).not.toHaveBeenCalled()
    server.emit('listening')
    expect(check).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(SCHEDULE_INTERVAL_MS * 3)
    expect(check).toHaveBeenCalledTimes(4)
    server.emit('close')
    await vi.advanceTimersByTimeAsync(SCHEDULE_INTERVAL_MS * 3)
    expect(check).toHaveBeenCalledTimes(4)
  })

  it('continua conferindo depois de uma falha', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const server = new EventEmitter()
    const check = vi.fn().mockRejectedValueOnce(new Error('banco ocupado')).mockResolvedValue(undefined)
    watchSchedules(server, check, true)
    await vi.advanceTimersByTimeAsync(SCHEDULE_INTERVAL_MS * 2)
    expect(check).toHaveBeenCalledTimes(2)
    expect(errors).toHaveBeenCalledTimes(1)
    server.emit('close')
  })

  it('só o painel aberto pelo pnpm dev ou pnpm start confere a agenda', async () => {
    const check = vi.fn(async () => undefined)
    const server = new EventEmitter()
    vi.stubEnv('UGC_PAINEL', '')
    watchSchedules(server, check)
    watchSchedules(null, check, true)
    server.emit('listening')
    await vi.advanceTimersByTimeAsync(SCHEDULE_INTERVAL_MS * 2)
    expect(check).not.toHaveBeenCalled()

    vi.stubEnv('UGC_PAINEL', '1')
    watchSchedules(server, check)
    server.emit('listening')
    expect(check).toHaveBeenCalledTimes(1)
    server.emit('close')
  })
})
