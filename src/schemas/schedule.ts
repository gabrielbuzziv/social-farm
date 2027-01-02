import { z } from 'zod'
import { DAILY_SESSIONS } from '@/lib/iphone'
import { idSchema } from '@/schemas/id'
import { phoneSessionSchema } from '@/schemas/iphone'

const isUnique = <Item>(items: Item[]): boolean => new Set(items).size === items.length

/** Uma sessão no celular com dia e hora. `id` null cria um agendamento; preenchido, edita. */
export const scheduleSchema = phoneSessionSchema.safeExtend({
  id: idSchema.nullable(),
  days: z.array(z.number().int().min(0).max(6)).min(1, 'Escolha pelo menos um dia.').refine(isUnique, 'Escolha cada dia uma vez só.'),
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Preencha o horário.'))
    .min(1, 'Escolha pelo menos um horário.')
    .max(DAILY_SESSIONS, `Use até ${DAILY_SESSIONS} horários.`)
    .refine(isUnique, 'Use horários diferentes.'),
})

export type ScheduleInput = z.input<typeof scheduleSchema>
