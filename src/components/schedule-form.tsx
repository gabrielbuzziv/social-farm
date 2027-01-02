import { PlusIcon, XIcon } from 'lucide-react'
import { type ReactElement, type ReactNode, useId } from 'react'
import { type Control, useController } from 'react-hook-form'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { useActionForm } from '@/components/form/use-action-form'
import { IconButton } from '@/components/icon-button'
import { usePhoneQueue } from '@/components/phone-queue'
import { SessionFields, sessionDefaults, useAgentProblems } from '@/components/session-fields'
import { Button } from '@/components/ui/button'
import { FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { saveScheduleAction } from '@/lib/actions'
import { DAILY_LIMIT, DAILY_SESSIONS, scheduleReason } from '@/lib/iphone'
import { type Schedule, weekDayLabels, weekDays } from '@/lib/schedule'
import type { PhoneSessionInput } from '@/schemas/iphone'
import { type ScheduleInput, scheduleSchema } from '@/schemas/schedule'
import type { SessionAccount } from '@/server/screens'

interface FieldProps {
  control: Control<ScheduleInput>
}

const DaysField = ({ control }: FieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'days' })
  const titleId = useId()
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <FieldTitle id={titleId}>Dias</FieldTitle>
      <ToggleGroup
        multiple
        variant="outline"
        size="lg"
        spacing={1.5}
        aria-labelledby={titleId}
        className="w-full"
        value={field.value.map(String)}
        onValueChange={(days: string[]) => field.onChange(days.map(Number).toSorted())}
      >
        {weekDays.map((day) => (
          <ToggleGroupItem
            key={day}
            value={String(day)}
            aria-invalid={fieldState.invalid}
            className="h-10 min-w-0 flex-1 px-0 aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
          >
            {weekDayLabels[day]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

const SECOND_TIME = '15:00'

const TimesField = ({ control }: FieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'times' })
  const titleId = useId()
  const errorId = useId()
  const times = field.value
  const replace = (index: number, time: string): void => field.onChange(times.with(index, time))
  // O erro de um horário vem na posição dele; o da lista inteira, na raiz.
  const errors = Array.isArray(fieldState.error) ? [...fieldState.error, fieldState.error.root] : [fieldState.error]
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <FieldTitle id={titleId}>{times.length > 1 ? 'Horários' : 'Horário'}</FieldTitle>
      <div className="flex flex-wrap items-center gap-2">
        {times.map((time, index) => (
          <div key={index} className="flex items-center">
            <Input
              type="time"
              required
              aria-label={`${index + 1}º horário`}
              aria-invalid={fieldState.invalid}
              aria-describedby={fieldState.invalid ? errorId : undefined}
              className="h-10 w-28 tabular-nums md:h-10"
              value={time}
              onChange={(event) => replace(index, event.currentTarget.value)}
              onBlur={field.onBlur}
            />
            {times.length > 1 && (
              <IconButton type="button" label={`Remover ${time || 'o horário'}`} onClick={() => field.onChange(times.toSpliced(index, 1))}><XIcon /></IconButton>
            )}
          </div>
        ))}
        {times.length < DAILY_SESSIONS && (
          <Button type="button" variant="ghost" onClick={() => field.onChange([...times, times.includes(SECOND_TIME) ? '' : SECOND_TIME])}>
            <PlusIcon data-icon="inline-start" />Outro horário
          </Button>
        )}
      </div>
      <FieldError id={errorId} errors={errors} />
    </FieldSet>
  )
}

const note = (): string =>
  'Para começar sozinho, o painel precisa estar aberto, o Mac acordado e o celular no cabo e desbloqueado. Comentários sem sua aprovação em 45 segundos não são enviados.'

/** O que ainda vai valer nos próximos dias. Sem as abas: aqui, marcar uma conta aquecida só vale para quando ela esfriar. */
const forSchedule = (account: SessionAccount): SessionAccount => {
  const reason = scheduleReason(account.reason, account.warm)
  return { ...account, warm: false, reason: reason === DAILY_LIMIT ? '' : reason }
}

interface ScheduleFormProps {
  /** Sem agendamento, cria um novo. */
  schedule?: Schedule
  accounts: SessionAccount[]
  onSaved: () => void
}

const ScheduleForm = ({ schedule, accounts: sessionAccounts, onSaved }: ScheduleFormProps): ReactNode => {
  const accounts = sessionAccounts.map(forSchedule)
  const { batch } = usePhoneQueue()
  const problems = useAgentProblems()
  const form = useActionForm<ScheduleInput, null>({
    schema: scheduleSchema,
    defaultValues: schedule
      ? { ...schedule, maxMinutes: schedule.maxMinutes ?? '' }
      : {
          id: null, days: [...weekDays], times: ['09:00'],
          ids: accounts.filter(({ reason }) => !reason).map(({ id }) => id),
          ...sessionDefaults(batch),
        },
    action: saveScheduleAction,
    onSuccess: onSaved,
  })
  return (
    <DialogForm form={form} submitLabel={schedule ? 'Salvar' : 'Agendar'}>
      <DaysField control={form.control} />
      <TimesField control={form.control} />
      <SessionFields
        // O agendamento tem todos os campos de uma sessão, mas o tipo do React Hook Form não aceita um formulário maior.
        control={form.control as unknown as Control<PhoneSessionInput>}
        accounts={accounts}
        scheduling
        problems={problems}
        suggestAgent={!schedule && !batch}
        note={note}
      />
    </DialogForm>
  )
}

interface ScheduleDialogProps extends Omit<ScheduleFormProps, 'onSaved'> {
  trigger: ReactElement
}

export const ScheduleDialog = ({ trigger, ...props }: ScheduleDialogProps): ReactNode => (
  <FormDialog title={props.schedule ? 'Editar agendamento' : 'Agendar aquecimento'} trigger={trigger}>
    {(close) => <ScheduleForm {...props} onSaved={close} />}
  </FormDialog>
)
