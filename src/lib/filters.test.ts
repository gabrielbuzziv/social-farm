import { describe, expect, it } from 'vitest'
import { toDay } from '@/lib/dates'
import { inStage, readStage, readWeek, stageOptions } from '@/lib/filters'
import type { Persona } from '@/lib/types'
import { type WarmupState, assessWarmup } from '@/lib/warmup'
import type { WarmupOverview } from '@/server/warmup-overview'

const rule = { days: 7, minutes: 100, pauseDays: 7 }
const warmupAt = (state: WarmupState, status: Persona['status'] = 'active'): WarmupOverview => ({
  persona: { id: 1, name: 'Bia', about: '', status },
  account: {
    id: 1, personaId: 1, platform: 'tiktok', handle: 'bia', nickname: null, bio: null, avatarFile: null, followers: null, likes: null,
    videoCount: null, lastSyncedAt: null, lastAttemptAt: null, lastError: null, markedWarmAt: null, deviceId: 1,
  },
  device: null, portrait: null, sessions: [], postedAt: [],
  assessment: { ...assessWarmup({ sessions: [], postedAt: [], markedWarmAt: null, rule }), state },
})

describe('situação das contas', () => {
  const warmups = [warmupAt('warm'), warmupAt('warning'), warmupAt('warm'), warmupAt('warm', 'paused')]
  const options = stageOptions(warmups)
  const read = (search: string): string => readStage(new URLSearchParams(search), options)

  it('oferece só as que existem, com quantas contas há em cada uma', () => {
    expect(options.map(({ label, count }) => [label, count])).toEqual([['Todas', 4], ['Com aviso', 1], ['Aquecidas', 2], ['Pausadas', 1]])
    expect(stageOptions([])).toEqual([{ value: 'todas', label: 'Todas', count: 0 }])
  })
  it('trata a conta de persona pausada só como pausada', () => {
    expect(warmups.map((warmup) => inStage(warmup, 'warm'))).toEqual([true, false, true, false])
    expect(warmups.map((warmup) => inStage(warmup, 'paused'))).toEqual([false, false, false, true])
    expect(warmups.every((warmup) => inStage(warmup, 'todas'))).toBe(true)
  })
  it('volta a mostrar todas quando a situação do endereço não tem mais nenhuma conta', () => {
    expect([read('situacao=warm'), read('situacao=cooled'), read('situacao=qualquer'), read('')]).toEqual(['warm', 'todas', 'todas', 'todas'])
  })
})

describe('semana da agenda', () => {
  const week = (search: string): string => toDay(readWeek(new URLSearchParams(search), new Date(2026, 11, 31, 23, 50)))

  it('abre no domingo da semana pedida', () => {
    expect([week('semana=2026-12-20'), week('semana=2026-12-26'), week('semana=2027-01-02')]).toEqual(['2026-12-20', '2026-12-20', '2026-12-27'])
  })
  it('usa a semana atual sem data ou com data inválida', () => {
    expect([week(''), week('semana=ontem'), week('semana=2026-13-40')]).toEqual(['2026-12-27', '2026-12-27', '2026-12-27'])
  })
})
