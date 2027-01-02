import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { addDays, startOfDay, startOfWeek, toDay } from '@/lib/dates'
import type { TikTokVideo } from '@/server/tiktok'

const dir = mkdtempSync(path.join(tmpdir(), 'ugc-telas-'))
process.env.UGC_DATA_DIR = dir
// A Agenda confere os aparelhos no cabo: nada aqui chega a um celular.
vi.mock('@/server/devices', async (original) => ({
  ...await original<typeof import('@/server/devices')>(), connectedDevices: async () => [],
}))
const store = await import('@/server/store')
const { getDb } = await import('@/server/db')
const { accountsScreen, agendaScreen, performanceScreen, personaScreen, todayScreen } = await import('@/server/screens')

const entry = { minutes: 15, videosWatched: 0, videosPartial: 0, likes: 0, comments: 0, follows: 0, saves: 0, searches: '', notes: '', warning: '' }
const today = startOfDay(new Date())
/** Meio-dia, para o teste não depender da hora em que roda. */
const daysAgo = (days: number, base = today): number => addDays(base, -days).getTime() / 1000 + 12 * 60 * 60
const video = (id: string, postedAt: number): TikTokVideo => ({
  id, description: '', postedAt, duration: 20, coverUrl: null, views: 10, likes: 1, comments: 0, shares: 0, saves: 0,
})

describe('telas', () => {
  const accounts: Record<string, number> = {}
  const personas: Record<string, number> = {}

  beforeAll(() => {
    const add = (name: string, handle: string, platform: 'tiktok' | 'instagram' = 'tiktok'): number => {
      personas[name] ??= store.insertPersona(name, '')
      return accounts[`${handle}.${platform}`] = store.insertAccount(personas[name], handle, platform)
    }
    // O prazo da Zoe acaba antes do da Lia, que acaba antes do da Ana.
    store.insertWarmup(add('Zoe', 'zoe'), { ...entry, startedAt: daysAgo(6) })
    store.insertWarmup(add('Ana', 'ana'), { ...entry, startedAt: daysAgo(1) })
    add('Lia', 'lia', 'instagram')
    store.setMarkedWarm(add('Lia', 'lia'), daysAgo(3))
    personas['Duda'] = store.insertPersona('Duda', '')
    add('Eva', 'eva')
    store.updatePersona(personas['Eva'] ?? 0, 'Eva', '', 'paused')
  })
  afterAll(() => {
    getDb().close()
    rmSync(dir, { recursive: true })
  })

  it('em Hoje, quem perde o progresso antes vem primeiro, na lista e na fila do celular', () => {
    const { warmups, sessionAccounts } = todayScreen()
    const names = warmups.map(({ persona }) => persona.name)
    expect(names.slice(0, 3)).toEqual(['Zoe', 'Lia', 'Ana'])
    expect(sessionAccounts.map(({ persona }) => persona)).toEqual(names)
    expect(Object.fromEntries(sessionAccounts.map(({ id, pending, warm, reason }) => [id, [pending, warm, reason]]))).toEqual({
      [accounts['zoe.tiktok'] ?? 0]: [true, false, ''],
      [accounts['ana.tiktok'] ?? 0]: [true, false, ''],
      [accounts['lia.instagram'] ?? 0]: [true, false, ''],
      [accounts['lia.tiktok'] ?? 0]: [false, true, ''],
      [accounts['eva.tiktok'] ?? 0]: [false, false, 'Pausada'],
    })
  })

  it('nas telas de cadastro, as contas não mudam de lugar quando a situação muda', () => {
    const order = (): string[] => accountsScreen().personas.flatMap(({ warmups }) => warmups.map(({ account }) => `${account.handle}.${account.platform}`))
    const before = order()
    expect(before).toEqual(['ana.tiktok', 'lia.instagram', 'lia.tiktok', 'zoe.tiktok', 'eva.tiktok'])
    expect(personaScreen(String(personas['Lia']))?.warmups.map(({ account }) => account.platform)).toEqual(['instagram', 'tiktok'])
    store.insertWarmup(accounts['lia.tiktok'] ?? 0, { ...entry, startedAt: daysAgo(0), warning: 'Ação bloqueada' })
    expect(todayScreen().warmups.find(({ account }) => account.id === accounts['lia.tiktok'])?.assessment.state).toBe('warning')
    expect(order()).toEqual(before)
  })

  it('em Contas, a persona sem conta também aparece', () => {
    expect(accountsScreen().personas.map(({ persona, warmups }) => [persona.name, warmups.length])).toEqual([
      ['Ana', 1], ['Duda', 0], ['Lia', 2], ['Zoe', 1], ['Eva', 1],
    ])
  })

  it('em Desempenho, só entra quem tem conta do TikTok', () => {
    const personaId = store.insertPersona('Gil', '')
    store.insertAccount(personaId, 'gil', 'instagram')
    expect(performanceScreen(30).overviews.map(({ persona }) => persona.name)).toEqual(['Ana', 'Lia', 'Zoe', 'Eva'])
    store.deletePersona(personaId)
  })

  it('na Agenda, junta o que foi feito e o que foi postado em cada dia da semana', async () => {
    const sunday = startOfWeek(addDays(today, -14))
    const ana = accounts['ana.tiktok'] ?? 0
    for (const values of [
      { startedAt: daysAgo(0, sunday), minutes: 10 }, { startedAt: daysAgo(0, sunday) + 3600, minutes: 5 },
      { startedAt: daysAgo(-6, sunday), minutes: 20, warning: 'Ação bloqueada' },
      // Fora da semana: véspera e domingo seguinte.
      { startedAt: daysAgo(1, sunday), minutes: 40 }, { startedAt: daysAgo(-7, sunday), minutes: 50 },
    ]) store.insertWarmup(ana, { ...entry, ...values })
    store.saveVideos(ana, [video('1', daysAgo(-2, sunday)), video('2', daysAgo(-2, sunday) + 60), video('3', daysAgo(-7, sunday))], new Map(), toDay(today))

    const { rows } = await agendaScreen(sunday)
    expect(rows.map(({ account }) => `${account.handle}.${account.platform}`)).toEqual(['ana.tiktok', 'lia.instagram', 'lia.tiktok', 'zoe.tiktok'])
    const days = rows[0]?.days ?? []
    expect(days.map(({ day }) => day)).toEqual(Array.from({ length: 7 }, (_, index) => toDay(addDays(sunday, index))))
    expect(days.map(({ minutes, hasWarning, posts }) => [minutes, hasWarning, posts])).toEqual([
      [15, false, 0], [0, false, 0], [0, false, 2], [0, false, 0], [0, false, 0], [0, false, 0], [20, true, 0],
    ])
  })
})
