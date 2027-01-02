import { expect, it } from 'vitest'
import { scheduleSchema } from '@/schemas/schedule'

const valid = { id: null, days: [1, 3], times: ['09:00'], ids: [1], minutes: 10, maxMinutes: '', prompt: 'Receitas', agent: 'claude' }
const firstError = (change: object): string | undefined => scheduleSchema.safeParse({ ...valid, ...change }).error?.issues[0]?.message

it('aceita um agendamento completo e trata o máximo vazio como tempo fixo', () => {
  expect(scheduleSchema.parse(valid)).toEqual({ ...valid, maxMinutes: undefined })
})

it.each([
  [{ days: [] }, 'Escolha pelo menos um dia.'],
  [{ days: [1, 1] }, 'Escolha cada dia uma vez só.'],
  [{ times: [] }, 'Escolha pelo menos um horário.'],
  [{ times: [''] }, 'Preencha o horário.'],
  [{ times: ['24:00'] }, 'Preencha o horário.'],
  [{ times: ['09:00', '09:00'] }, 'Use horários diferentes.'],
  [{ times: ['09:00', '12:00', '15:00'] }, 'Use até 2 horários.'],
  [{ ids: [] }, 'Selecione pelo menos uma conta.'],
  [{ maxMinutes: 5 }, 'O máximo deve ser pelo menos 1 minuto maior que o mínimo.'],
])('recusa %j', (change, message) => {
  expect(firstError(change)).toBe(message)
})
