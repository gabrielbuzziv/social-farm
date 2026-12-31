import { describe, expect, it } from 'vitest'
import { formatCount, formatDeadline, formatDuration, formatLastPost, formatShortCount, formatWeek } from '@/lib/format'

const now = new Date(2026, 11, 28, 0, 30)

describe('format', () => {
  it('encurta números grandes em português', () => {
    expect(formatCount(null)).toBe('–')
    expect(formatCount(9999)).toBe('9.999')
    expect(formatCount(15_300).replace(/\s/g, ' ')).toBe('15,3 mil')
  })
  it('usa k e M nas reações, sem mostrar 1000k', () => {
    expect([999, 3735, 999_949, 999_950].map(formatShortCount)).toEqual(['999', '3,7k', '999,9k', '1M'])
  })
  it('conta os dias pelo calendário, não por 24 horas', () => {
    expect(formatLastPost(new Date(2026, 11, 27, 23, 50).getTime() / 1000, now)).toBe('Postou ontem')
    expect(formatLastPost(new Date(2026, 11, 25, 23).getTime() / 1000, now)).toBe('Sem postar há 3 dias')
    expect(formatLastPost(null, now)).toBe('Nenhum vídeo ainda')
  })
  it('troca o prazo próximo por palavras', () => {
    expect(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'].map((day) => formatDeadline(day, now))).toEqual(['hoje', 'hoje', 'amanhã', 'em 30 de dez'])
  })
  it('mostra a semana inteira, mesmo na virada do ano', () => {
    expect(formatWeek(new Date(2026, 11, 27))).toBe('27 de dez a 2 de jan')
  })
  it('mostra carrossel como fotos', () => {
    expect([formatDuration(null), formatDuration(80), formatDuration(5)]).toEqual(['Fotos', '1:20', '0:05'])
  })
})
