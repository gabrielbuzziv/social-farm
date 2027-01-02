import { PlusIcon, TriangleAlertIcon, UsersIcon, XIcon } from 'lucide-react'
import { Fragment, type KeyboardEvent, type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { type Control, useController, useFormState, useWatch } from 'react-hook-form'
import { ChoiceField } from '@/components/form/choice-field'
import { DialogForm, FormDialog } from '@/components/form/form-dialog'
import { useActionForm } from '@/components/form/use-action-form'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError, FieldLabel, FieldSet, FieldTitle } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { saveScheduleAction } from '@/lib/actions'
import { type AgentId, type AgentProblems, agentIds, agents } from '@/lib/agent'
import { accountLabel, pluralize } from '@/lib/format'
import {
  type LatePolicy, type Schedule, clashingTimes, dayNames, dayPresets, describeDays, describeReason, describeWhen, joinList,
  latePolicies, latePolicyIds, longestRun, maskTime, nextOccurrences, parseTime, pruneTimeAccounts, sortDays, staysOut, weekOrder,
} from '@/lib/schedule'
import { cn } from '@/lib/utils'
import { phoneDurationSchema } from '@/schemas/iphone'
import { type ScheduleInput, scheduleSchema } from '@/schemas/schedule'
import type { AgendaDevice } from '@/server/screens'

interface FieldProps {
  control: Control<ScheduleInput>
}

const presets = [
  { label: 'Dias úteis', days: dayPresets.weekdays },
  { label: 'Fim de semana', days: dayPresets.weekend },
  { label: 'Todos', days: dayPresets.all },
]

const DaysField = ({ control }: FieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'days' })
  const titleId = useId()
  return (
    <FieldSet aria-labelledby={titleId} className="gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <FieldTitle id={titleId}>Dias da semana</FieldTitle>
        <div className="flex">
          {presets.map(({ label, days }) => (
            <Button key={label} type="button" variant="ghost" size="sm" onClick={() => field.onChange(days)}>{label}</Button>
          ))}
        </div>
      </div>
      <ToggleGroup
        multiple
        variant="outline"
        size="lg"
        spacing={1.5}
        aria-labelledby={titleId}
        className="w-full"
        value={field.value.map(String)}
        onValueChange={(days: string[]) => field.onChange(sortDays(days.map(Number)))}
      >
        {weekOrder.map((day) => (
          <ToggleGroupItem
            key={day}
            value={String(day)}
            aria-invalid={fieldState.invalid}
            className="min-w-0 flex-1 px-0 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90"
          >
            {dayNames[day]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

type Account = AgendaDevice['accounts'][number]

interface TimeProfilesProps {
  time: string
  /** Os perfis marcados no agendamento. */
  accounts: Account[]
  /** Os que rodam neste horário. Sem escolha, todos. */
  chosen: number[] | undefined
  onChange: (ids: number[]) => void
}

/** Escolhe, entre os perfis do agendamento, os que rodam em um horário. */
const TimeProfiles = ({ time, accounts, chosen, onChange }: TimeProfilesProps): ReactNode => {
  const ids = chosen ?? accounts.map(({ id }) => id)
  const count = chosen ? `${chosen.length} de ${accounts.length}` : 'todos'
  return (
    <Popover>
      <PopoverTrigger
        render={<Button type="button" variant="ghost" size="sm" className="gap-1 px-1.5 font-normal" aria-label={`Perfis das ${time}: ${count}`} />}
      >
        <UsersIcon aria-hidden />
        <span className={cn('text-[13px]', chosen ? 'font-semibold text-primary' : 'text-muted-foreground')}>{count}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <PopoverHeader>
          <PopoverTitle>Perfis das {time}</PopoverTitle>
          <PopoverDescription>Só os marcados rodam neste horário.</PopoverDescription>
        </PopoverHeader>
        <div className="max-h-52 divide-y overflow-y-auto rounded-lg border">
          {accounts.map(({ id, platform, handle }) => (
            <label key={id} className="flex min-h-9 cursor-pointer items-center gap-2.5 px-2.5 py-1.5 hover:bg-muted/50 has-data-checked:bg-accent">
              <Checkbox
                checked={ids.includes(id)}
                // O horário precisa de pelo menos um perfil.
                disabled={ids.length === 1 && ids.includes(id)}
                onCheckedChange={(checked) => onChange(checked ? [...ids, id] : ids.filter((other) => other !== id))}
              />
              <span className="min-w-0 font-medium wrap-anywhere">{accountLabel({ platform, handle })}</span>
            </label>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" disabled={!chosen} onClick={() => onChange(accounts.map(({ id }) => id))}>Rodar todos neste horário</Button>
      </PopoverContent>
    </Popover>
  )
}

interface TimesFieldProps extends FieldProps {
  devices: AgendaDevice[]
}

const TimesField = ({ control, devices }: TimesFieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'times' })
  const own = useController({ control, name: 'timeAccounts' })
  const [deviceIds, accountIds] = useWatch({ control, name: ['deviceIds', 'accountIds'] })
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState('')
  const titleId = useId()
  const times = field.value
  const timeAccounts = own.field.value ?? {}
  const accounts = devices.filter(({ id }) => deviceIds.includes(id)).flatMap((device) => device.accounts).filter(({ id }) => accountIds.includes(id))
  // O horário removido e o perfil desmarcado saem das escolhas. Escolher todos é o mesmo que não escolher.
  const pruned = pruneTimeAccounts({ accountIds: accounts.map(({ id }) => id), timeAccounts }, times)
  const changed = JSON.stringify(pruned) !== JSON.stringify(timeAccounts)
  const setTimeAccounts = own.field.onChange
  useEffect(() => {
    if (changed) setTimeAccounts(pruned)
  })
  const add = (): void => {
    if (draft === '') return
    const time = parseTime(draft)
    if (!time) return setProblem('Use um horário como 09:30.')
    if (times.includes(time)) return setProblem(`${time} já está na lista.`)
    field.onChange([...times, time].toSorted())
    setDraft('')
    setProblem('')
  }
  // Sem isto, Enter no campo salvaria o agendamento sem o horário digitado.
  // Espaço e vírgula também adicionam, para digitar um horário atrás do outro.
  const addOnKey = (event: KeyboardEvent): void => {
    if (!['Enter', ' ', ','].includes(event.key)) return
    event.preventDefault()
    add()
  }
  // Quem digita o horário inteiro e vai direto salvar não perde o que digitou.
  const addWhenComplete = (): void => {
    if (/^\d{1,2}:\d{2}$/.test(draft)) add()
  }
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <FieldTitle id={titleId}>Horários</FieldTitle>
        {times.length > 2 && <span className="text-[13px] text-muted-foreground">Cada conta aquece no máximo 2 vezes por dia.</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {times.map((time) => (
          <span key={time} className="inline-flex h-9 items-center gap-0.5 rounded-lg bg-secondary pr-1 pl-3 font-semibold text-secondary-foreground tabular-nums">
            {time}
            {accounts.length > 1 && (
              <TimeProfiles time={time} accounts={accounts} chosen={pruned[time]} onChange={(ids) => setTimeAccounts({ ...pruned, [time]: ids })} />
            )}
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover ${time}`} onClick={() => field.onChange(times.filter((other) => other !== time))}>
              <XIcon aria-hidden />
            </Button>
          </span>
        ))}
        <span className="flex gap-1.5">
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={5}
            placeholder="09:30"
            aria-label="Novo horário"
            aria-invalid={fieldState.invalid || problem !== ''}
            className="h-9 w-20 text-center tabular-nums md:h-9"
            value={draft}
            onChange={(event) => {
              setDraft(maskTime(event.currentTarget.value))
              setProblem('')
            }}
            onKeyDown={addOnKey}
            onBlur={addWhenComplete}
          />
          {/* Sem tirar o foco do campo, dá para seguir digitando o próximo horário. */}
          <Button type="button" variant="outline" disabled={draft === ''} onMouseDown={(event) => event.preventDefault()} onClick={add}>
            <PlusIcon data-icon="inline-start" />Adicionar
          </Button>
        </span>
      </div>
      <FieldError errors={[problem ? { message: problem } : undefined, fieldState.error, own.fieldState.error].flat()} />
    </FieldSet>
  )
}

/** Marcados de início: os perfis do aparelho que ainda têm o que aquecer. */
const defaultAccounts = (device: AgendaDevice | undefined): number[] =>
  device?.accounts.filter(({ reason }) => !staysOut(reason)).map(({ id }) => id) ?? []

interface AccountsFieldProps extends FieldProps {
  devices: AgendaDevice[]
}

const AccountsField = ({ control, devices }: AccountsFieldProps): ReactNode => {
  const device = useController({ control, name: 'deviceIds' })
  const { field, fieldState } = useController({ control, name: 'accountIds' })
  const titleId = useId()
  const selected = field.value
  const chosen = devices.filter(({ id }) => device.field.value.includes(id))
  const accounts = chosen.flatMap((own) => own.accounts)
  const running = accounts.filter(({ id, reason }) => selected.includes(id) && !staysOut(reason)).length
  const allSelected = accounts.length > 0 && selected.length === accounts.length
  /** Marcar um celular traz os perfis dele que têm o que aquecer. Desmarcar leva todos embora. */
  const toggle = (own: AgendaDevice, checked: boolean): void => {
    device.field.onChange(devices.filter(({ id }) => (id === own.id ? checked : device.field.value.includes(id))).map(({ id }) => id))
    const theirs = own.accounts.map(({ id }) => id)
    const kept = selected.filter((id) => !theirs.includes(id))
    field.onChange(checked ? [...kept, ...defaultAccounts(own)] : kept)
  }
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={titleId}>
          {devices.length > 1 ? 'Celulares e perfis' : 'Perfis'}
          <span className="font-normal text-muted-foreground">
            {running === selected.length ? pluralize(selected.length, 'perfil', 'perfis') : `${running} de ${selected.length} rodam`}
          </span>
        </FieldTitle>
        <Button type="button" variant="ghost" size="sm" disabled={accounts.length === 0} onClick={() => field.onChange(allSelected ? [] : accounts.map(({ id }) => id))}>
          {allSelected ? 'Limpar seleção' : 'Selecionar todos'}
        </Button>
      </div>
      {devices.length > 1 && (
        <div role="group" aria-label="Celulares" className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2">
          {devices.map((own) => (
            <Label key={own.id} className="min-h-11 cursor-pointer rounded-lg border border-input px-3 py-2 has-data-checked:border-primary has-data-checked:bg-accent">
              <Checkbox checked={device.field.value.includes(own.id)} onCheckedChange={(checked) => toggle(own, checked)} />
              <span className="grid min-w-0 gap-1">
                <span className="truncate font-semibold">{own.name}</span>
                <span className="text-[13px] font-normal text-muted-foreground">
                  {pluralize(own.accounts.length, 'perfil', 'perfis')}{!(own.connected && !own.problem) && ' · desconectado'}
                </span>
              </span>
            </Label>
          ))}
        </div>
      )}
      {chosen.length === 0 && devices.length > 1 ? (
        <p className="text-pretty text-muted-foreground">Marque pelo menos um celular.</p>
      ) : accounts.length === 0 ? (
        <p className="text-pretty text-muted-foreground">
          {chosen.length > 1 ? 'Nenhuma conta nesses celulares. Marque as contas deles em Aparelhos.' : 'Nenhuma conta neste celular. Marque as contas dele em Aparelhos.'}
        </p>
      ) : (
        <div className="max-h-52 divide-y overflow-y-auto rounded-lg border">
          {chosen.map((own) => (
            <Fragment key={own.id}>
              {/* Com mais de um celular, a fila passa por um de cada vez, na ordem em que os perfis foram marcados. */}
              {chosen.length > 1 && (
                <p className="bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground">
                  {own.name}{own.accounts.length === 0 && ' · nenhuma conta'}
                </p>
              )}
              {own.accounts.map(({ id, platform, handle, reason }) => (
                <label key={id} className="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1.5 hover:bg-muted/50 has-data-checked:bg-accent">
                  <Checkbox
                    checked={selected.includes(id)}
                    onCheckedChange={(checked) => field.onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
                  />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                    <span className="font-medium wrap-anywhere">{accountLabel({ platform, handle })}</span>
                    <span className={cn('text-xs empty:hidden', staysOut(reason) ? 'font-medium text-success' : 'text-muted-foreground')}>{describeReason(reason)}</span>
                  </span>
                </label>
              ))}
            </Fragment>
          ))}
        </div>
      )}
      <FieldError errors={[device.fieldState.error, fieldState.error]} />
    </FieldSet>
  )
}

const DurationField = ({ control }: FieldProps): ReactNode => {
  const minimum = useController({ control, name: 'minutes', rules: { deps: 'maxMinutes' } })
  const maximum = useController({ control, name: 'maxMinutes' })
  const titleId = useId()
  const errorId = useId()
  const input = ({ field, fieldState }: typeof minimum | typeof maximum, label: string): ReactNode => (
    <Input
      {...field}
      type="number"
      min={1}
      inputMode="numeric"
      aria-label={label}
      aria-invalid={fieldState.invalid}
      aria-describedby={fieldState.invalid ? errorId : undefined}
      className="w-16 px-1 text-center tabular-nums [&::-webkit-inner-spin-button]:appearance-none"
      value={field.value === undefined || Number.isNaN(field.value) ? '' : field.value}
      onChange={(event) => {
        const value = event.currentTarget.valueAsNumber
        // Sem máximo, cada conta usa exatamente o mínimo.
        field.onChange(Number.isNaN(value) && field.name === 'maxMinutes' ? '' : value)
      }}
    />
  )
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <FieldTitle id={titleId}>Minutos por conta</FieldTitle>
      <div className="flex items-center gap-2">
        {input(minimum, 'Mínimo de minutos por conta')}
        <span className="text-muted-foreground">a</span>
        {input(maximum, 'Máximo de minutos por conta')}
        <span className="text-muted-foreground">min</span>
      </div>
      <FieldError id={errorId} errors={[minimum.fieldState.error ?? maximum.fieldState.error]} />
    </FieldSet>
  )
}

const lateOptions = latePolicyIds.map((value) => ({ value, label: latePolicies[value] }))

const LateField = ({ control }: FieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'late' })
  const id = useId()
  return (
    <Field data-invalid={fieldState.invalid}>
      <FieldLabel htmlFor={id}>Se o horário passar</FieldLabel>
      <Select items={lateOptions} value={field.value} onValueChange={field.onChange}>
        <SelectTrigger id={id} aria-invalid={fieldState.invalid} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>{lateOptions.map(({ value, label }) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectGroup>
        </SelectContent>
      </Select>
      <FieldError errors={[fieldState.error]} />
    </Field>
  )
}

interface CheckFieldProps extends FieldProps {
  name: 'notify' | 'stopWhenWarm'
  label: string
}

const CheckField = ({ control, name, label }: CheckFieldProps): ReactNode => {
  const { field } = useController({ control, name })
  return (
    <Label className="min-h-6 cursor-pointer leading-snug font-normal">
      <Checkbox checked={field.value} onCheckedChange={field.onChange} />
      {label}
    </Label>
  )
}

const agentOptions = agentIds.map((value) => ({ value, label: agents[value].name }))

const lateSummaries: Record<LatePolicy, string> = { wait: 'espera até 30 min', always: 'espera o quanto for', skip: 'pula se atrasar' }

const describeDuration = (values: Pick<ScheduleInput, 'minutes' | 'maxMinutes'>): string => {
  const duration = phoneDurationSchema.safeParse(values)
  if (!duration.success) return 'duração inválida'
  const { minutes, maxMinutes } = duration.data
  return `${maxMinutes === undefined ? minutes : `${minutes} a ${maxMinutes}`} min por conta`
}

/** O que quase ninguém muda fica na segunda aba. O resumo da janela mostra esses valores em uma linha. */
const describeSettings = ({ agent, late, ...duration }: Pick<ScheduleInput, 'agent' | 'minutes' | 'maxMinutes' | 'late'>): string =>
  `${agents[agent].name} · ${describeDuration(duration)} · ${lateSummaries[late]}`

const SettingsFields = ({ control }: FieldProps): ReactNode => (
  <>
    <div className="grid grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-4">
      <ChoiceField control={control} name="agent" label="Quem conduz" options={agentOptions} />
      <DurationField control={control} />
    </div>
    <LateField control={control} />
    <div className="grid gap-3">
      <CheckField control={control} name="notify" label="Avisar no Mac se falhar ou for perdida" />
      <CheckField control={control} name="stopWhenWarm" label="Encerrar quando todos os perfis aquecerem" />
    </div>
  </>
)

const lateEffects: Record<LatePolicy, string> = {
  wait: 'A execução espera a outra terminar, por até 30 min.',
  always: 'A execução espera a outra terminar.',
  skip: 'Se a outra ainda estiver rodando, a execução é pulada.',
}

interface AgentCheck {
  problems: AgentProblems
  /** Quem conduziu a última fila. */
  last: AgentId | null
}

/** Confere quais IAs estão conectadas neste Mac. Sem resposta, a janela segue sem o aviso. */
const readAgents = async (): Promise<AgentCheck | null> => {
  try {
    const response = await fetch('/api/iphone?check=1', { cache: 'no-store' })
    const data: { batch?: { agent?: AgentId } | null; agents?: AgentProblems } = await response.json()
    return response.ok && data.agents ? { problems: data.agents, last: data.batch?.agent ?? null } : null
  } catch (error) {
    console.error(error)
    return null
  }
}

interface SummaryProps extends FieldProps {
  devices: AgendaDevice[]
  /** Os outros agendamentos ligados. Só uma fila roda por vez. */
  others: Schedule[]
  /** O que falta para usar cada IA. Nulo enquanto o painel confere. */
  problems: AgentProblems | null
}

/** O que foi marcado, em uma frase, com as próximas execuções e o aviso de horários que se encostam. */
const Summary = ({ control, devices, others, problems }: SummaryProps): ReactNode => {
  const [days, times, deviceIds, accountIds, minutes, maxMinutes, late, agent] =
    useWatch({ control, name: ['days', 'times', 'deviceIds', 'accountIds', 'minutes', 'maxMinutes', 'late', 'agent'] })
  const problem = problems?.[agent]
  const now = new Date()
  const accounts = devices.flatMap((device) => device.accounts)
  const running = (ids: number[]): number => accounts.filter(({ id, reason }) => ids.includes(id) && !staysOut(reason)).length
  const duration = phoneDurationSchema.safeParse({ minutes, maxMinutes })
  const span = duration.success ? longestRun(running(accountIds), duration.data.minutes, duration.data.maxMinutes ?? null) : 0
  const clashes = clashingTimes({ days, times, span }, others.map((other) => ({
    days: other.days, times: other.times, span: longestRun(running(other.accountIds), other.minutes, other.maxMinutes),
  })))
  const upcoming = nextOccurrences({ days, times }, now, 3).map((date) => describeWhen(date, now).toLowerCase().replace(',', ''))
  // O celular marcado sem nenhum perfil não entra no agendamento.
  const used = devices.filter(({ id, accounts: own }) => deviceIds.includes(id) && own.some((account) => accountIds.includes(account.id)))
  const title = days.length === 0 ? 'Escolha os dias' : times.length === 0 ? 'Adicione um horário' : `${describeDays(days)}, às ${joinList(times)}`
  return (
    <div className="grid gap-3">
      {clashes.length > 0 && (
        <p role="alert" className="flex gap-2.5 rounded-lg bg-attention/10 px-3 py-2.5 text-[13px] text-pretty text-attention">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{joinList(clashes)} {clashes.length === 1 ? 'encosta' : 'encostam'} em outro agendamento. {lateEffects[late]}</span>
        </p>
      )}
      {problem && (
        <p role="alert" className="flex gap-2.5 rounded-lg bg-attention/10 px-3 py-2.5 text-[13px] text-pretty text-attention">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{problem} Até lá, as execuções deste agendamento falham.</span>
        </p>
      )}
      <p role="status" className="grid gap-0.5 leading-snug">
        <strong className="font-semibold text-pretty">{title}</strong>
        <span className="text-[13px] text-pretty text-muted-foreground">
          {running(accountIds) === 0
            ? 'Nenhum perfil para rodar agora'
            : `${upcoming.length > 0 ? `Próximas: ${upcoming.join(' · ')}` : 'Sem próximas execuções'}${devices.length > 1 ? ` · ${joinList(used.map(({ name }) => name))}` : ''}`}
        </span>
        <span className="text-[13px] text-pretty text-muted-foreground">{describeSettings({ agent, minutes, maxMinutes, late })}</span>
      </p>
    </div>
  )
}

const tabIds = ['schedule', 'settings'] as const
type TabId = (typeof tabIds)[number]
const tabNames: Record<TabId, string> = { schedule: 'Dias e perfis', settings: 'Configurações' }

interface TabPanelProps {
  id: TabId
  active: TabId
  children: ReactNode
}

/**
 * As duas abas ocupam o mesmo espaço, e a fechada só fica invisível. Assim a janela mantém a altura
 * e as abas não saem de baixo do cursor ao trocar. O painel fechado continua inerte e fora da leitura de tela.
 */
const TabPanel = ({ id, active, children }: TabPanelProps): ReactNode => (
  <TabsContent
    value={id}
    keepMounted
    hidden={false}
    aria-hidden={id !== active}
    className="col-start-1 row-start-1 flex min-w-0 flex-col gap-5 data-hidden:invisible"
  >
    {children}
  </TabsContent>
)

interface ScheduleFormProps {
  /** Sem agendamento, cria um novo. */
  schedule?: Schedule
  devices: AgendaDevice[]
  schedules: Schedule[]
  onSaved: () => void
}

const ScheduleForm = ({ schedule, devices, schedules, onSaved }: ScheduleFormProps): ReactNode => {
  // O primeiro aparelho com contas já vem escolhido.
  const first = devices.find(({ accounts }) => accounts.length > 0) ?? devices[0]
  // A conta que foi para um celular fora do agendamento não aparece na lista: se continuasse marcada, não daria para salvar.
  const onDevice = new Set(devices.flatMap(({ id, accounts }) => (schedule?.deviceIds.includes(id) ? accounts.map((account) => account.id) : [])))
  const form = useActionForm<ScheduleInput, null>({
    schema: scheduleSchema,
    defaultValues: schedule
      ? { ...schedule, accountIds: schedule.accountIds.filter((id) => onDevice.has(id)), maxMinutes: schedule.maxMinutes ?? '' }
      : {
          id: null, days: dayPresets.weekdays, times: ['09:00'], deviceIds: first ? [first.id] : [], accountIds: defaultAccounts(first), timeAccounts: {},
          agent: 'codex', minutes: 10, maxMinutes: 15, late: 'wait', notify: true, stopWhenWarm: true,
        },
    action: saveScheduleAction,
    onSuccess: onSaved,
  })
  const others = schedules.filter(({ id, enabled }) => enabled && id !== schedule?.id)

  const { field: { onChange: chooseAgent }, fieldState: { isDirty: agentChosen } } = useController({ control: form.control, name: 'agent' })
  const [check, setCheck] = useState<AgentCheck | null>(null)
  useEffect(() => {
    let ignore = false
    void readAgents().then((result) => {
      if (!ignore) setCheck(result)
    })
    return () => {
      ignore = true
    }
  }, [])
  // No agendamento novo, já vem marcada a IA da última fila ou, sem ela, a que está conectada. Depois, vale a escolha da pessoa.
  const suggested = useRef(false)
  useEffect(() => {
    if (!check || suggested.current) return
    suggested.current = true
    const ready = [check.last ?? 'codex', ...agentIds].find((id) => !check.problems[id])
    if (!schedule && !agentChosen && ready) chooseAgent(ready)
  }, [check, schedule, agentChosen, chooseAgent])

  const [tab, setTab] = useState<TabId>('schedule')
  const { errors, submitCount } = useFormState({ control: form.control })
  const wrong: Record<TabId, boolean> = {
    schedule: !!(errors.days ?? errors.times ?? errors.deviceIds ?? errors.accountIds ?? errors.timeAccounts),
    settings: !!(errors.agent ?? errors.minutes ?? errors.maxMinutes ?? errors.late),
  }
  // Um erro na aba fechada impediria salvar sem dizer onde está. Depois de cada tentativa, a janela vai até ele.
  const checked = useRef(0)
  useEffect(() => {
    if (submitCount === checked.current) return
    checked.current = submitCount
    const other = tab === 'schedule' ? 'settings' : 'schedule'
    if (!wrong[tab] && wrong[other]) setTab(other)
  }, [submitCount, tab, wrong.schedule, wrong.settings])

  return (
    <DialogForm
      form={form}
      submitLabel="Salvar agendamento"
      summary={<Summary control={form.control} devices={devices} others={others} problems={check?.problems ?? null} />}
    >
      <Tabs value={tab} onValueChange={(value: TabId) => setTab(value)} className="gap-4">
        <TabsList className="w-full group-data-horizontal/tabs:h-10">
          {tabIds.map((id) => (
            <TabsTrigger key={id} value={id}>
              {tabNames[id]}
              {wrong[id] && <span role="img" aria-label="tem erro" className="size-1.5 rounded-full bg-destructive" />}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="grid">
          <TabPanel id="schedule" active={tab}>
            <DaysField control={form.control} />
            <TimesField control={form.control} devices={devices} />
            <AccountsField control={form.control} devices={devices} />
          </TabPanel>
          <TabPanel id="settings" active={tab}>
            <SettingsFields control={form.control} />
          </TabPanel>
        </div>
      </Tabs>
    </DialogForm>
  )
}

interface ScheduleDialogProps extends Omit<ScheduleFormProps, 'onSaved'> {
  trigger: ReactElement
}

export const ScheduleDialog = ({ trigger, ...props }: ScheduleDialogProps): ReactNode => (
  <FormDialog title={props.schedule ? 'Editar agendamento' : 'Novo agendamento'} trigger={trigger}>
    {(close) => <ScheduleForm {...props} onSaved={close} />}
  </FormDialog>
)
