import { z } from 'zod'
import { agentIds } from '@/lib/agent'
import { idSchema } from '@/schemas/id'
import { sessionMinutesSchema } from '@/schemas/warmup'

/** Sem máximo, cada conta usa exatamente a duração informada. */
export const phoneDurationSchema = z.object({
  minutes: sessionMinutesSchema,
  maxMinutes: z.preprocess(
    (value: string | number | undefined) => value === '' ? undefined : value,
    sessionMinutesSchema.optional(),
  ),
}).refine(({ minutes, maxMinutes }) => maxMinutes === undefined || maxMinutes > minutes, {
  path: ['maxMinutes'],
  error: 'O máximo deve ser pelo menos 1 minuto maior que o mínimo.',
})

export const phoneSessionSchema = phoneDurationSchema.safeExtend({
  ids: z.array(idSchema)
    .min(1, 'Selecione pelo menos uma conta.')
    .max(100, 'Selecione até 100 contas.')
    .refine((ids) => new Set(ids).size === ids.length, 'Selecione cada conta uma vez só.'),
  prompt: z.string().trim().min(1, 'Escreva o que o agente deve buscar.').max(1500, 'Use até 1.500 letras.'),
  /** Sem escolha explícita, os pedidos antigos continuam no GPT. */
  agent: z.enum(agentIds, 'Escolha GPT, Claude ou Grok.').default('codex'),
})

/** Pedidos que `POST /api/iphone` aceita. */
export const phoneCommandSchema = z.discriminatedUnion('action', [
  phoneSessionSchema.safeExtend({ action: z.literal('start') }),
  z.object({ action: z.enum(['stop', 'resume', 'approve', 'skip']), id: z.uuid(), suggestion: z.uuid().optional() }),
])

export type PhoneSessionInput = z.input<typeof phoneSessionSchema>
export type PhoneCommand = z.input<typeof phoneCommandSchema>
