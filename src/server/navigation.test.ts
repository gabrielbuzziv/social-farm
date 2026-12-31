import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-navegacao-'))
process.env.UGC_DATA_DIR = dir
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { getNavigation } = await import('@/server/navigation')
const { nowInSeconds } = await import('@/lib/dates')

const entry = { minutes: 15, videosWatched: 0, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' }
const today = nowInSeconds()

describe('getNavigation', () => {
  const accounts: Record<string, number> = {}

  beforeAll(() => {
    const addPersona = (name: string, ...handles: string[]): number => {
      const personaId = store.insertPersona(name, '')
      for (const handle of handles) accounts[handle] = store.insertAccount(personaId, handle)
      return personaId
    }
    addPersona('Clara', 'clara.fria', 'clara.aviso')
    addPersona('Ana', 'ana')
    addPersona('Bia', 'bia')
    addPersona('Duda')
    const paused = addPersona('Eva', 'eva')
    store.updatePersona(paused, 'Eva', '', 'paused')
    store.insertWarmup(accounts['bia'] ?? 0, { ...entry, startedAt: today })
    store.insertWarmup(accounts['clara.aviso'] ?? 0, { ...entry, startedAt: today, warning: 'Ação bloqueada' })
  })
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true })
  })

  it('lista toda persona, inclusive sem conta e pausada', () => {
    const { personas } = getNavigation()
    expect(personas.map(({ name, paused }) => [name, paused])).toEqual([
      ['Ana', false], ['Bia', false], ['Clara', false], ['Duda', false], ['Eva', true],
    ])
    expect(personas.find(({ name }) => name === 'Duda')).toMatchObject({ accountIds: [], warmup: null })
  })

  it('só oferece desempenho a quem tem conta do TikTok', () => {
    const personaId = store.insertPersona('Gil', '')
    store.insertAccount(personaId, 'gil', 'instagram')
    const metrics = (): Record<string, boolean> => Object.fromEntries(getNavigation().personas.map(({ name, hasMetrics }) => [name, hasMetrics]))
    expect(metrics()).toMatchObject({ Ana: true, Duda: false, Gil: false })
    store.insertAccount(personaId, 'gil')
    expect(metrics()).toMatchObject({ Gil: true })
    store.deletePersona(personaId)
  })

  it('mostra o aquecimento da conta que mais precisa de atenção', () => {
    const clara = getNavigation().personas.find(({ name }) => name === 'Clara')
    expect(clara?.accountIds).toEqual([accounts['clara.aviso'], accounts['clara.fria']])
    expect(clara?.warmup).toMatchObject({ state: 'warning', summary: 'Com aviso' })
  })

  it('conta o que falta hoje sem a pausada, a que já aqueceu e a que levou aviso', () => {
    expect(getNavigation().pendingToday).toBe(2)
    store.setMarkedWarm(accounts['ana'] ?? 0, today)
    expect(getNavigation().pendingToday).toBe(1)
  })
})
