import { z } from 'zod'
import { nowInSeconds } from '@/lib/dates'
import { idSchema } from '@/schemas/id'

const CLOCK_TOLERANCE_SECONDS = 5 * 60

/** O campo do navegador manda texto e a API manda número; vazio vale zero. */
const counterSchema = z.coerce.number<string | number | null>('Use um número.')
  .int('Use um número inteiro.')
  .min(0, 'Use zero ou mais.')
  .max(5000, 'Use até 5.000.')
  .default(0)

const textSchema = (limit: number): z.ZodType<string, string | null | undefined> =>
  z.string().trim().max(limit, `Use até ${limit.toLocaleString('pt-BR')} letras.`).nullish().transform((value) => value ?? '')

const durationError = 'Informe a duração em minutos.'

export const sessionMinutesSchema = z.preprocess(
  (value: string | number) => typeof value === 'string' ? Number(value) : value,
  z.number(durationError).int('Use minutos inteiros.').min(1, durationError),
)

export const warmupEntrySchema = z.object({
  /** Entra como `2026-12-28T13:00`, no horário deste computador, e sai em segundos. */
  startedAt: z.string('Informe o dia e a hora.')
    .transform((value) => Math.floor(new Date(value).getTime() / 1000))
    .refine(Number.isFinite, { error: 'Informe o dia e a hora.', abort: true })
    .refine((value) => value <= nowInSeconds() + CLOCK_TOLERANCE_SECONDS, 'O aquecimento não pode estar no futuro.'),
  minutes: sessionMinutesSchema,
  videosWatched: counterSchema,
  videosPartial: counterSchema,
  likes: counterSchema,
  comments: counterSchema,
  follows: counterSchema,
  saves: counterSchema,
  searches: textSchema(1000),
  notes: textSchema(5000),
  warning: textSchema(1000),
})

/** O que o formulário de aquecimento envia. `sessionId` null cria uma sessão; preenchido, edita. */
export const saveWarmupSchema = warmupEntrySchema.extend({
  accountId: idSchema,
  sessionId: idSchema.nullable(),
})

export const warmupRuleSchema = z.object({
  days: z.coerce.number<string | number>('Informe os dias.')
    .int('Use dias inteiros.').min(1, 'Use pelo menos 1 dia.').max(60, 'Use até 60 dias.'),
  minutes: z.coerce.number<string | number>('Informe os minutos.')
    .int('Use minutos inteiros.').min(1, 'Use pelo menos 1 minuto.').max(6000, 'Use até 6.000 minutos.'),
  pauseDays: z.coerce.number<string | number>('Informe os dias.')
    .int('Use dias inteiros.').min(1, 'Use pelo menos 1 dia.').max(60, 'Use até 60 dias.'),
})

export type SaveWarmupInput = z.input<typeof saveWarmupSchema>
export type WarmupRuleInput = z.input<typeof warmupRuleSchema>
