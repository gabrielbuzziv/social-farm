import { describe, expect, it } from 'vitest'
import type { PhoneJob, PhoneProgress } from '@/lib/iphone'
import { approvalSecondsLeft, phoneMoment, recentActivity } from '@/lib/phone-progress'

const START = 1_800_000_000_000
const progress = (values: Partial<PhoneProgress>): PhoneProgress => ({
  started: START, likes: [], comments: [], searches: [], events: [], warning: '', ...values,
})
const job = (values?: Partial<PhoneProgress>): PhoneJob => ({
  id: 'a', accountId: 1, platform: 'tiktok', handle: 'bia', device: { id: 1, name: 'iPhone', system: 'ios', serial: null }, minutes: 2, status: 'running', detail: '', progress: values && progress(values),
})

describe('andamento da sessão no iPhone', () => {
  it('começa pelo perfil, sem contar tempo antes de ele ser confirmado', () => {
    expect(phoneMoment(job(), START)).toMatchObject({ stage: 'profile', activity: 'Preparando a sessão', elapsedSeconds: 0, videos: 0 })
    const opening = job({ started: 0, events: [{ at: START, message: 'Abrindo TikTok' }] })
    expect(phoneMoment(opening, START + 9000)).toMatchObject({ stage: 'profile', activity: 'Abrindo TikTok', elapsedSeconds: 0 })
  })

  it('soma o que já foi feito e só conta comentário publicado', () => {
    const comment = { id: '1', autor: '@nina', legenda: 'Mala', comentario: 'Amei' }
    expect(phoneMoment(job({
      videos: [{ author: '@nina', seconds: 20 }, { author: '@lia', seconds: 5 }],
      likes: ['@nina'],
      searches: ['mala'],
      comments: [{ ...comment, posted: true }, { ...comment, id: '2', posted: false }],
      events: [{ at: START + 60_000, message: 'Assistindo a @lia' }],
    }), START + 75_000)).toEqual({
      stage: 'browse', activity: 'Assistindo a @lia', elapsedSeconds: 75, totalSeconds: 120, videos: 2, likes: 1, comments: 1, searches: 1,
    })
  })

  it('não diz que ainda assiste depois que o tempo acaba', () => {
    const watching = { at: START + 100_000, message: 'Assistindo a @lia' }
    expect(phoneMoment(job({ events: [watching] }), START + 130_000)).toMatchObject({ stage: 'check', activity: 'Encerrando a navegação', elapsedSeconds: 120 })
    const checking = { at: START + 125_000, message: 'Conferindo curtidas' }
    expect(phoneMoment(job({ events: [watching, checking] }), START + 130_000).activity).toBe('Conferindo curtidas')
  })

  it('mostra o erro atual e não reaproveita o vídeo da tentativa anterior ao retomar', () => {
    const retry = job({ started: 0, elapsed: 30, events: [{ at: START, message: 'Assistindo a @lia' }] })
    retry.failures = [{ at: START + 1000, message: 'A conexão caiu.' }]
    expect(phoneMoment(retry, START + 4000)).toMatchObject({ activity: 'Preparando a sessão', elapsedSeconds: 30 })
    retry.progress!.issue = { at: START + 5000, kind: 'read_failed', message: 'A tela não respondeu.' }
    expect(phoneMoment(retry, START + 6000).activity).toBe('A tela não respondeu.')
  })

  it('conta o tempo para responder a partir do pedido, sem ficar negativo', () => {
    const waiting = progress({ events: [{ at: START - 9000, message: 'Assistindo a @lia' }, { at: START, message: 'Aguardando a aprovação de um comentário' }] })
    expect([0, 500, 44_100, 45_000, 90_000].map((after) => approvalSecondsLeft(waiting, START + after))).toEqual([45, 45, 1, 0, 0])
    expect(approvalSecondsLeft(progress({}), START)).toBe(0)
  })

  it('junta linhas repetidas seguidas e mostra a mais recente primeiro', () => {
    const events = ['a', 'b', 'b', 'a'].map((message, at) => ({ at, message }))
    expect(recentActivity(events)).toEqual([{ at: 3, message: 'a' }, { at: 1, message: 'b' }, { at: 0, message: 'a' }])
  })
})
