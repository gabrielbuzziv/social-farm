import { z } from 'zod'
import { agentIds } from '@/lib/agent'
import { latePolicyIds } from '@/lib/schedule'
import { idSchema } from '@/schemas/id'
import { phoneDurationSchema } from '@/schemas/iphone'

const once = <Item>(items: Item[]): boolean => new Set(items).size === items.length

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use um horário como 09:00.')

/** O que o formulário de agendamento envia. `id` null cria um agendamento; preenchido, edita. */
export const scheduleSchema = phoneDurationSchema.safeExtend({
  id: idSchema.nullable(),
  days: z.array(z.number().int().min(0).max(6))
    .min(1, 'Escolha pelo menos um dia.')
    .refine(once, 'Escolha cada dia uma vez só.'),
  times: z.array(time)
    .min(1, 'Adicione pelo menos um horário.')
    .max(24, 'Use até 24 horários.')
    .refine(once, 'Use cada horário uma vez só.'),
  deviceIds: z.array(idSchema)
    .min(1, 'Escolha pelo menos um celular.')
    .refine(once, 'Escolha cada celular uma vez só.'),
  accountIds: z.array(idSchema)
    .min(1, 'Selecione pelo menos um perfil.')
    .max(100, 'Selecione até 100 perfis.')
    .refine(once, 'Selecione cada perfil uma vez só.'),
  /** Perfis escolhidos para um horário. Sem o horário aqui, rodam todos. */
  timeAccounts: z.record(time, z.array(idSchema).min(1, 'Escolha pelo menos um perfil para cada horário.').refine(once, 'Use cada perfil uma vez só.'))
    .default({}),
  agent: z.enum(agentIds, 'Escolha GPT ou Claude.'),
  late: z.enum(latePolicyIds, 'Escolha o que fazer se o horário passar.'),
  notify: z.boolean(),
  stopWhenWarm: z.boolean(),
}).refine(
  ({ times, accountIds, timeAccounts }) => Object.entries(timeAccounts).every(([at, ids]) => times.includes(at) && ids.every((id) => accountIds.includes(id))),
  { path: ['timeAccounts'], message: 'Os perfis de um horário não estão mais no agendamento. Confira os horários.' },
)

export type ScheduleInput = z.input<typeof scheduleSchema>
export type ScheduleFields = z.output<typeof scheduleSchema>
