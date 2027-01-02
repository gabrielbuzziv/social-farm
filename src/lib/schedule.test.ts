import { describe, expect, it } from 'vitest'
import { describeDays, describeWhen, joinList, nextOccurrence, occurrencesBetween } from '@/lib/schedule'

// Quarta, 30 de dezembro de 2026.
const at = (day: number, hour = 0, minute = 0): Date => new Date(2026, 11, day, hour, minute)
const weekdays = [1, 2, 3, 4, 5]

describe('dias e horários por extenso', () => {
  it('usa o nome dos conjuntos comuns e lista os demais na ordem da semana', () => {
    expect([[6, 5, 4, 3, 2, 1, 0], [5, 4, 3, 2, 1], [6, 0], [5, 1, 3], [4]].map(describeDays))
      .toEqual(['Todos os dias', 'De segunda a sexta', 'Sábado e domingo', 'Segunda, quarta e sexta', 'Quinta'])
    expect(joinList(['09:00', '15:00'])).toBe('09:00 e 15:00')
  })

  it('diz o dia pela distância de hoje', () => {
    const when = (date: Date): string => describeWhen(date.getTime() / 1000, at(30, 13))
    expect([at(29, 20), at(30, 15), at(31, 9), new Date(2027, 0, 2, 11)].map(when))
      .toEqual(['ontem às 20:00', 'hoje às 15:00', 'amanhã às 09:00', 'sáb às 11:00'])
  })
})

describe('horários marcados', () => {
  it('lista os dias escolhidos em ordem, sem o instante inicial e com o final', () => {
    const timing = { days: weekdays, times: ['15:00', '09:00'] }
    expect(occurrencesBetween(timing, at(30, 9), at(31, 15))).toEqual([at(30, 15), at(31, 9), at(31, 15)])
    expect(occurrencesBetween(timing, at(30, 15), at(30, 9))).toEqual([])
  })

  it('atravessa a virada do ano e pula os dias não marcados', () => {
    expect(occurrencesBetween({ days: [6, 0], times: ['11:00'] }, at(30), new Date(2027, 0, 4)))
      .toEqual([new Date(2027, 0, 2, 11), new Date(2027, 0, 3, 11)])
  })

  it('acha o próximo mesmo quando ele só se repete na outra semana', () => {
    expect(nextOccurrence({ days: [3], times: ['09:00'] }, at(30, 9))).toEqual(new Date(2027, 0, 6, 9))
    expect(nextOccurrence({ days: [], times: ['09:00'] }, at(30))).toBeNull()
  })
})
