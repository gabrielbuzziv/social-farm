import { describe, expect, it } from 'vitest'
import { phoneCommandSchema, phoneSessionSchema } from '@/schemas/iphone'

const session = { ids: [1, 2], minutes: '12', prompt: ' enxoval ' }
const messages = (change: object): string[] =>
  phoneSessionSchema.safeParse({ ...session, ...change }).error?.issues.map(({ message }) => message) ?? []

describe('phoneSessionSchema', () => {
  it('mantém a ordem das contas e converte os minutos', () => {
    expect(phoneSessionSchema.parse({ ...session, ids: [2, 1] })).toEqual({ ids: [2, 1], minutes: 12, prompt: 'enxoval', agent: 'codex' })
  })
  it('aceita duração fixa ou um intervalo de minutos inteiros sem teto', () => {
    expect(phoneSessionSchema.parse({ ...session, minutes: '3', maxMinutes: '' }).maxMinutes).toBeUndefined()
    expect(phoneSessionSchema.parse({ ...session, minutes: '3', maxMinutes: '4' })).toMatchObject({ minutes: 3, maxMinutes: 4 })
    expect(phoneSessionSchema.parse({ ...session, minutes: 1, maxMinutes: '601' })).toMatchObject({ minutes: 1, maxMinutes: 601 })
  })
  it('guarda a IA escolhida e recusa uma desconhecida', () => {
    expect(phoneSessionSchema.parse({ ...session, agent: 'claude' }).agent).toBe('claude')
    expect(messages({ agent: 'outra' })).toEqual(['Escolha GPT, Claude ou Grok.'])
  })
  it.each(['', 0, -1, true, null, [3], 'abc', Infinity])('recusa duração inválida %o', (minutes) => {
    expect(phoneSessionSchema.safeParse({ ...session, minutes }).success).toBe(false)
  })
  it('explica o que corrigir', () => {
    expect(messages({ ids: [] })).toEqual(['Selecione pelo menos uma conta.'])
    expect(messages({ ids: [1, 1] })).toEqual(['Selecione cada conta uma vez só.'])
    expect(messages({ maxMinutes: '9' })).toEqual(['O máximo deve ser pelo menos 1 minuto maior que o mínimo.'])
    expect(messages({ maxMinutes: '12' })).toEqual(['O máximo deve ser pelo menos 1 minuto maior que o mínimo.'])
    expect(messages({ maxMinutes: 12.5 })).toEqual(['Use minutos inteiros.'])
    expect(messages({ minutes: '' })).toEqual(['Informe a duração em minutos.'])
    expect(messages({ minutes: 12.5 })).toEqual(['Use minutos inteiros.'])
    expect(messages({ prompt: '  ' })).toEqual(['Escreva o que o agente deve buscar.'])
  })
})

describe('phoneCommandSchema', () => {
  const id = crypto.randomUUID()
  it('aceita iniciar, parar e responder a um comentário', () => {
    expect(phoneCommandSchema.parse({ action: 'start', ...session })).toMatchObject({ action: 'start', ids: [1, 2] })
    expect(phoneCommandSchema.parse({ action: 'stop', id })).toEqual({ action: 'stop', id })
    expect(phoneCommandSchema.parse({ action: 'approve', id, suggestion: id })).toEqual({ action: 'approve', id, suggestion: id })
  })
  it.each([
    [{ action: 'start', ...session, maxMinutes: 3 }],
    [{ action: 'apagar', id: '1' }],
    [{ action: 'stop' }],
    [{ action: 'stop', id: '../fora' }],
    [null],
  ])('recusa %o', (command) =>
    expect(phoneCommandSchema.safeParse(command).success).toBe(false))
})
