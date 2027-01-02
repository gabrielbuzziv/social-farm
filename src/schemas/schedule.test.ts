import { describe, expect, it } from 'vitest'
import { type ScheduleInput, scheduleSchema } from '@/schemas/schedule'

const valid: ScheduleInput = {
  id: null, days: [1, 2, 3, 4, 5], times: ['09:00', '15:00'], deviceIds: [1], accountIds: [3, 4], agent: 'codex',
  minutes: 10, maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: true,
}
const problem = (change: Partial<Record<keyof ScheduleInput, unknown>>): string | undefined => {
  const parsed = scheduleSchema.safeParse({ ...valid, ...change })
  return parsed.success ? undefined : `${parsed.error.issues[0]?.path.join('.')}: ${parsed.error.issues[0]?.message}`
}

describe('agendamento', () => {
  it('aceita um agendamento completo e mantém os valores', () => {
    expect(scheduleSchema.parse(valid)).toEqual({ ...valid, timeAccounts: {} })
    const chosen = { ...valid, deviceIds: [1, 2], timeAccounts: { '15:00': [4] } }
    expect(scheduleSchema.parse(chosen)).toEqual(chosen)
  })

  it('aceita os minutos digitados como texto e o máximo vazio como tempo fixo', () => {
    expect(scheduleSchema.parse({ ...valid, minutes: '12', maxMinutes: '' })).toMatchObject({ minutes: 12, maxMinutes: undefined })
    expect(scheduleSchema.parse({ ...valid, id: 7, maxMinutes: undefined })).toMatchObject({ id: 7, minutes: 10 })
  })

  it('exige pelo menos um dia, um horário e um perfil', () => {
    expect(problem({ days: [] })).toBe('days: Escolha pelo menos um dia.')
    expect(problem({ times: [] })).toBe('times: Adicione pelo menos um horário.')
    expect(problem({ accountIds: [] })).toBe('accountIds: Selecione pelo menos um perfil.')
  })

  it('recusa dia, horário, perfil e celular inválidos ou repetidos', () => {
    expect(problem({ days: [7] })).toMatch(/^days\.0/)
    expect(problem({ days: [-1] })).toMatch(/^days\.0/)
    expect(problem({ days: [1.5] })).toMatch(/^days\.0/)
    expect(problem({ days: [1, 1] })).toBe('days: Escolha cada dia uma vez só.')
    expect(problem({ times: ['9:00'] })).toBe('times.0: Use um horário como 09:00.')
    expect(problem({ times: ['24:00'] })).toBe('times.0: Use um horário como 09:00.')
    expect(problem({ times: ['09:60'] })).toBe('times.0: Use um horário como 09:00.')
    expect(problem({ times: ['09:00', '09:00'] })).toBe('times: Use cada horário uma vez só.')
    expect(problem({ times: Array.from({ length: 25 }, (_, hour) => `${String(hour % 24).padStart(2, '0')}:0${Math.floor(hour / 24)}`) })).toBe('times: Use até 24 horários.')
    expect(problem({ accountIds: [3, 3] })).toBe('accountIds: Selecione cada perfil uma vez só.')
    expect(problem({ accountIds: [0] })).toMatch(/^accountIds\.0/)
    expect(problem({ deviceIds: [0] })).toMatch(/^deviceIds\.0/)
    expect(problem({ deviceIds: [] })).toBe('deviceIds: Escolha pelo menos um celular.')
    expect(problem({ deviceIds: [1, 1] })).toBe('deviceIds: Escolha cada celular uma vez só.')
    expect(problem({ deviceIds: undefined })).toMatch(/^deviceIds/)
    const gone = 'timeAccounts: Os perfis de um horário não estão mais no agendamento. Confira os horários.'
    expect(problem({ timeAccounts: { '20:00': [3] } })).toBe(gone)
    expect(problem({ timeAccounts: { '09:00': [9] } })).toBe(gone)
    expect(problem({ timeAccounts: { '09:00': [] } })).toBe('timeAccounts.09:00: Escolha pelo menos um perfil para cada horário.')
    expect(problem({ timeAccounts: { '09:00': [3, 3] } })).toBe('timeAccounts.09:00: Use cada perfil uma vez só.')
    expect(problem({ timeAccounts: { '9h': [3] } })).toMatch(/^timeAccounts/)
  })

  it('aceita os horários das pontas do dia', () => {
    expect(problem({ times: ['00:00', '23:59'] })).toBeUndefined()
  })

  it('recusa duração, IA e regra de atraso inválidas', () => {
    expect(problem({ minutes: 0 })).toBe('minutes: Informe a duração em minutos.')
    expect(problem({ minutes: Number.NaN })).toBe('minutes: Informe a duração em minutos.')
    expect(problem({ maxMinutes: 10 })).toBe('maxMinutes: O máximo deve ser pelo menos 1 minuto maior que o mínimo.')
    expect(problem({ agent: 'outra' })).toBe('agent: Escolha GPT ou Claude.')
    expect(problem({ late: 'nunca' })).toBe('late: Escolha o que fazer se o horário passar.')
    expect(problem({ notify: 'sim' })).toMatch(/^notify/)
    expect(problem({ stopWhenWarm: 1 })).toMatch(/^stopWhenWarm/)
  })
})
