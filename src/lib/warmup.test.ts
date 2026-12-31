import { describe, expect, it } from 'vitest'
import type { WarmupSession } from '@/lib/types'
import {
  type WarmupAssessment, assessWarmup, describeActions, describeDeadline, describeStage, explainWarmup, glanceAt, isCoolingSoon,
  needsWarmupToday, totalWarmup, warmupDays,
} from '@/lib/warmup'

const now = new Date(2026, 11, 28, 15)
const rule = { days: 3, minutes: 45, pauseDays: 7 }
const daysAgo = (days: number, hour = 10): number => new Date(2026, 11, 28 - days, hour).getTime() / 1000
const session = (days: number, overrides: Partial<WarmupSession> = {}): WarmupSession => ({
  id: days, accountId: 1, startedAt: daysAgo(days), minutes: 15, videosWatched: 10, videosPartial: 3, likes: 5, comments: 1, follows: 1,
  saves: 2, searches: '', notes: '', warning: '', ...overrides,
})
const assess = (sessions: WarmupSession[], extra: { postedAt?: number[]; markedWarmAt?: number } = {}) =>
  assessWarmup({ sessions, postedAt: extra.postedAt ?? [], markedWarmAt: extra.markedWarmAt ?? null, rule, now })

describe('assessWarmup', () => {
  it('não começou sem aquecimentos, mesmo com vídeos postados', () => {
    expect(assess([])).toMatchObject({ state: 'not_started', days: 0, idleDays: null })
    expect(assess([], { postedAt: [daysAgo(1)] }).state).toBe('not_started')
  })
  it('conta dias diferentes, não sessões', () => {
    const twiceToday = [session(0), session(0, { startedAt: daysAgo(0, 14), minutes: 60 })]
    expect(assess(twiceToday)).toMatchObject({ state: 'warming', days: 1, minutes: 75, doneToday: true })
  })
  it('exige os dias e também os minutos', () => {
    expect(assess([session(2, { minutes: 5 }), session(1), session(0)]).state).toBe('warming')
    expect(assess([session(2), session(1), session(0)]).state).toBe('warm')
  })
  it('esfria depois da pausa, no limite do dia', () => {
    const until = (last: number): WarmupSession[] => [session(last + 2), session(last + 1), session(last)]
    expect(assess(until(7)).state).toBe('warm')
    expect(assess(until(8))).toMatchObject({ state: 'cooled', idleDays: 8, days: 0 })
  })
  it('recomeça a contagem depois de esfriar', () => {
    expect(assess([session(20), session(19), session(18), session(0)])).toMatchObject({ state: 'warming', days: 1 })
  })
  it('mantém a conta aquecida enquanto ela posta', () => {
    expect(assess([session(20), session(19), session(18)], { postedAt: [daysAgo(12), daysAgo(6), daysAgo(1)] }).state).toBe('warm')
  })
  it('aceita conta marcada como aquecida, que também esfria', () => {
    expect(assess([], { markedWarmAt: daysAgo(2) }).state).toBe('warm')
    expect(assess([], { markedWarmAt: daysAgo(9) }).state).toBe('cooled')
  })
  it('aviso recente vem antes de tudo e some depois de 3 dias', () => {
    const base = [session(4), session(1), session(0)]
    expect(assess([...base, session(2, { warning: 'Ação bloqueada' })])).toMatchObject({ state: 'warning', warning: 'Ação bloqueada' })
    expect(assess([...base, session(3, { warning: 'Ação bloqueada' })]).state).toBe('warm')
  })
  it('não volta a aquecer só porque a conta postou depois de esfriar', () => {
    const cooled = [session(20), session(19), session(18)]
    expect(assess(cooled, { postedAt: [daysAgo(1)] })).toMatchObject({ state: 'cooled', days: 0, idleDays: 1 })
    expect(assess([...cooled, session(0)], { postedAt: [daysAgo(1)] })).toMatchObject({ state: 'warming', days: 1 })
  })
  it('diz o dia em que esfria, contando a partir da última atividade', () => {
    expect(assess([session(6)])).toMatchObject({ state: 'warming', coolDay: '2026-12-30' })
    expect(assess([session(6)], { postedAt: [daysAgo(1)] }).coolDay).toBe('2027-01-04')
    expect(assess([], { markedWarmAt: daysAgo(0) })).toMatchObject({ state: 'warm', coolDay: '2027-01-05' })
    expect([assess([]), assess([session(9)])].map(({ coolDay }) => coolDay)).toEqual([null, null])
  })
  it('diz o dia em que o aviso deixa de segurar a conta', () => {
    const warned = assess([session(1, { warning: 'Ação bloqueada' })])
    expect(warned).toMatchObject({ releaseDay: '2026-12-30', coolDay: null })
    expect(assessWarmup({ sessions: [session(1, { warning: 'Ação bloqueada' })], postedAt: [], markedWarmAt: null, rule, now: new Date(2026, 11, 30, 0, 1) }))
      .toMatchObject({ state: 'warming', releaseDay: null })
  })
})

describe('needsWarmupToday', () => {
  const needs = (assessment: WarmupAssessment, status: 'active' | 'paused' = 'active'): boolean =>
    needsWarmupToday({ persona: { status }, assessment })

  it('pede quem não começou, quem está no meio e quem esfriou', () => {
    expect([assess([]), assess([session(1)]), assess([session(9)])].map((assessment) => needs(assessment))).toEqual([true, true, true])
  })
  it('deixa de fora quem já aqueceu hoje, quem está aquecida, quem tem aviso e a persona pausada', () => {
    const others = [
      assess([session(0)]), assess([], { markedWarmAt: daysAgo(1) }), assess([session(1, { warning: 'Ação bloqueada' })]),
    ]
    expect(others.map((assessment) => needs(assessment))).toEqual([false, false, false])
    expect(needs(assess([]), 'paused')).toBe(false)
  })
})

describe('glanceAt', () => {
  const glance = (sessions: WarmupSession[], extra = {}) => glanceAt(assess(sessions, extra), rule)

  it('mostra primeiro os dias que faltam e, com eles cumpridos, os minutos', () => {
    expect(glance([session(1), session(0)]).summary).toBe('Aquecendo, 2 de 3 dias')
    expect(glance([session(2, { minutes: 5 }), session(1), session(0)]).summary).toBe('Aquecendo, 35 de 45 min')
  })
  it('mede o anel pelo critério mais atrasado', () => {
    expect(glance([session(1, { minutes: 5 }), session(0, { minutes: 4 })]).progress).toBeCloseTo(9 / 45)
    expect(glance([session(0, { minutes: 300 })]).progress).toBeCloseTo(1 / 3)
  })
  it('enche o anel da conta aquecida, mesmo marcada à mão', () => {
    expect(glance([], { markedWarmAt: daysAgo(1) })).toEqual({ state: 'warm', summary: 'Aquecida', progress: 1, doneToday: false })
  })
  it('resume só com a situação quem não está no meio do caminho', () => {
    expect(glance([])).toMatchObject({ summary: 'Não começou', progress: 0 })
    expect(glance([session(9)])).toMatchObject({ summary: 'Esfriou', progress: 0 })
    expect(glance([session(0, { warning: 'Ação bloqueada' })])).toMatchObject({ summary: 'Com aviso', doneToday: true })
  })
})

describe('prazo', () => {
  const deadline = (sessions: WarmupSession[], extra = {}): string => describeDeadline(assess(sessions, extra), now)

  it('avisa até quando a conta pode ficar parada', () => {
    expect(deadline([], { markedWarmAt: daysAgo(1) })).toBe('Esfria em 4 de jan se ficar parada')
    expect(deadline([session(7)])).toBe('Perde o progresso amanhã se ficar parada')
  })
  it('diz quando a conta com aviso volta', () => {
    expect(deadline([session(2, { warning: 'Ação bloqueada' })])).toBe('Volta a aquecer amanhã')
  })
  it('não inventa prazo para quem não tem o que perder', () => {
    expect([deadline([]), deadline([session(9)])]).toEqual(['', ''])
  })
  it('só chama a atenção nos dois últimos dias', () => {
    const soon = (sessions: WarmupSession[]): boolean => isCoolingSoon(assess(sessions), now)
    expect([soon([session(5)]), soon([session(6)]), soon([session(7)]), soon([session(9)]), soon([])]).toEqual([false, true, true, false, false])
  })
})

describe('describeStage', () => {
  const stage = (sessions: WarmupSession[], extra = {}): string => describeStage(assess(sessions, extra), rule, now)

  it('resume cada situação em poucas palavras', () => {
    expect(stage([])).toBe('Nenhum aquecimento')
    expect(stage([session(1), session(0)])).toBe('2 de 3 dias, 30 de 45 min')
    expect(stage([], { markedWarmAt: daysAgo(0) })).toBe('Esfria em 5 de jan se ficar parada')
    expect(stage([session(0, { warning: 'Ação bloqueada' })])).toBe('Volta a aquecer em 31 de dez')
  })
  it('separa quem parou de quem só posta', () => {
    expect(stage([session(9)])).toBe('Parada há 9 dias')
    expect(stage([session(20)], { postedAt: [daysAgo(1)] })).toBe('Recomeça do zero')
  })
})

describe('explainWarmup', () => {
  const explain = (sessions: WarmupSession[], extra: { markedWarmAt?: number } = {}): string =>
    explainWarmup(assess(sessions, extra), rule, extra.markedWarmAt !== undefined)

  it('diz só o que falta', () => {
    expect(explain([session(0)])).toBe('Ainda precisa de 2 dias e 30 min.')
    expect(explain([session(0, { minutes: 45 })])).toBe('Ainda precisa de 2 dias.')
    expect(explain([session(2, { minutes: 5 }), session(1), session(0)])).toBe('Ainda precisa de 10 min.')
    expect(explain([session(1), session(0)])).toBe('Ainda precisa de 1 dia e 15 min.')
  })
  it('separa quem cumpriu a regra de quem foi marcada à mão', () => {
    expect(explain([session(2), session(1), session(0)])).toBe('Cumpriu os dias e os minutos da regra.')
    expect(explain([], { markedWarmAt: daysAgo(1) })).toBe('Marcada por você como aquecida.')
  })
  it('explica as outras situações', () => {
    expect(explain([])).toBe('Nenhum aquecimento registrado.')
    expect(explain([session(9)])).toBe('Parada há 9 dias. A contagem recomeça no próximo aquecimento.')
    expect(explain([session(1, { warning: 'Ação bloqueada' })])).toBe('O TikTok avisou: Ação bloqueada')
  })
})

describe('relatório', () => {
  it('soma tudo o que foi feito', () => {
    expect(totalWarmup([session(1), session(0)])).toEqual({ minutes: 30, videosWatched: 20, videosPartial: 6, likes: 10, comments: 2, follows: 2, saves: 4 })
    expect(totalWarmup([]).minutes).toBe(0)
  })
  it('lista só as interações que aconteceram, no singular e no plural', () => {
    expect(describeActions(session(0))).toEqual(['5 curtidas', '1 comentário', '1 perfil seguido', '2 salvos'])
    expect(describeActions(session(0, { likes: 1, comments: 0, follows: 0, saves: 0 }))).toEqual(['1 curtida'])
    expect(describeActions(totalWarmup([]))).toEqual([])
  })
  it('monta a régua terminando hoje', () => {
    const days = warmupDays([session(0), session(0, { startedAt: daysAgo(0, 9) }), session(1, { warning: 'x' })], 3, now)
    expect(days.map(({ minutes, hasWarning }) => [minutes, hasWarning])).toEqual([[0, false], [15, true], [30, false]])
  })
})
