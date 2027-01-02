import { SmartphoneIcon } from 'lucide-react'
import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { type Control, useController, useWatch } from 'react-hook-form'
import { AccountName } from '@/components/account-name'
import { ChoiceField } from '@/components/form/choice-field'
import { DialogForm } from '@/components/form/form-dialog'
import { MinutesField } from '@/components/form/minutes-field'
import { TextareaField } from '@/components/form/text-field'
import { useActionForm } from '@/components/form/use-action-form'
import { usePhoneQueue } from '@/components/phone-queue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { FieldDescription, FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type AgentId, type AgentProblems, agentIds, agents } from '@/lib/agent'
import { defaultPrompt } from '@/lib/iphone'
import { pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'
import { type PhoneSessionInput, phoneDurationSchema, phoneSessionSchema } from '@/schemas/iphone'
import type { SessionAccount } from '@/server/screens'

interface AccountsFieldProps {
  control: Control<PhoneSessionInput>
  accounts: SessionAccount[]
}

interface DeviceGroup {
  name: string
  accounts: SessionAccount[]
}

/** Primeiro quem falta aquecer hoje, depois quem pode repetir e, no fim, quem não pode entrar. */
const rank = ({ reason, pending }: SessionAccount): number => (reason ? 2 : pending ? 0 : 1)

/** Contas de cada aparelho. As que ainda não têm um ficam por último. */
const groupByDevice = (accounts: SessionAccount[]): DeviceGroup[] => {
  const groups = [...Map.groupBy(accounts.toSorted((a, b) => rank(a) - rank(b)), ({ device }) => device?.id ?? null)]
  return groups
    .toSorted(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
    .map(([, own]) => ({ name: own[0]?.device?.name ?? 'Sem aparelho', accounts: own }))
}

const eligibleIds = (accounts: SessionAccount[]): number[] => accounts.filter(({ reason }) => !reason).map(({ id }) => id)

interface AccountListProps {
  accounts: SessionAccount[]
  selected: number[]
  onChange: (ids: number[]) => void
}

const AccountList = ({ accounts, selected, onChange }: AccountListProps): ReactNode => {
  const groups = groupByDevice(accounts)
  return groups.map((group) => (
    <Fragment key={group.name + group.accounts[0]?.id}>
      {groups.length > 1 && (
        <div className="sticky top-0 z-10 flex min-h-10 items-center justify-between gap-3 bg-popover px-3">
          <h3 className="truncate text-muted-foreground">{group.name}</h3>
          {group.accounts.some(({ reason }) => !reason) && (
            <Button type="button" variant="ghost" size="sm" aria-label={`Usar só ${group.name}`} onClick={() => onChange(eligibleIds(group.accounts))}>Usar só este</Button>
          )}
        </div>
      )}
      {group.accounts.map(({ id, persona, reason, today, ...account }) => (
        <label key={id} className={cn('flex min-h-13 items-center gap-3 px-3 py-2 has-data-checked:bg-accent', reason ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted/50')}>
          <Checkbox
            disabled={reason !== ''}
            checked={selected.includes(id)}
            onCheckedChange={(checked) => onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
          />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="block truncate font-medium">{persona}</span>
            <AccountName account={account} className="text-[13px] text-muted-foreground" />
          </span>
          <span className="shrink-0 text-xs text-muted-foreground empty:hidden">{reason || (today > 0 && 'Já aqueceu hoje')}</span>
        </label>
      ))}
    </Fragment>
  ))
}

const listClass = 'divide-y overflow-y-auto rounded-lg border'

/** A fila roda na ordem em que as contas foram marcadas, somando as duas abas. */
const AccountsField = ({ control, accounts }: AccountsFieldProps): ReactNode => {
  const { field, fieldState } = useController({ control, name: 'ids' })
  const titleId = useId()
  const selected = field.value
  const tabs = [
    { value: 'pending', label: 'Para aquecer', accounts: accounts.filter(({ warm }) => !warm) },
    { value: 'warm', label: 'Aquecidas', accounts: accounts.filter(({ warm }) => warm) },
  ].filter((tab) => tab.accounts.length > 0)
  // Quem abre a janela por uma conta aquecida já a encontra à vista.
  const [chosen, setChosen] = useState(() => (accounts.some(({ id, warm }) => warm && id === selected[0]) ? 'warm' : 'pending'))
  const current = tabs.find(({ value }) => value === chosen) ?? tabs[0]
  const eligible = eligibleIds(current?.accounts ?? [])
  const allSelected = eligible.length > 0 && eligible.every((id) => selected.includes(id))
  const toggleAll = (): void => {
    const others = selected.filter((id) => !eligible.includes(id))
    field.onChange(allSelected ? others : [...others, ...eligible])
  }
  return (
    <FieldSet aria-labelledby={titleId} className="gap-2">
      <div className="flex items-center justify-between gap-2">
        <FieldTitle id={titleId}>Contas ({selected.length})</FieldTitle>
        <Button type="button" variant="ghost" size="sm" disabled={eligible.length === 0} onClick={toggleAll}>
          {allSelected ? 'Limpar seleção' : 'Selecionar todas'}
        </Button>
      </div>
      {tabs.length > 1 ? (
        <Tabs value={current?.value} onValueChange={(value) => setChosen(String(value))}>
          <TabsList aria-labelledby={titleId} className="w-full rounded-[10px] bg-foreground/[0.055] p-1 group-data-horizontal/tabs:h-auto">
            {tabs.map((tab) => {
              const count = tab.accounts.filter(({ id }) => selected.includes(id)).length
              return (
                <TabsTrigger key={tab.value} value={tab.value} className="h-9 text-[13px] font-semibold text-muted-foreground tabular-nums transition-colors data-active:bg-card group-data-[variant=default]/tabs-list:data-active:shadow-control md:h-8">
                  {count > 0 ? `${tab.label} (${count})` : tab.label}
                </TabsTrigger>
              )
            })}
          </TabsList>
          {/* As duas listas ocupam o mesmo lugar, para a janela não mudar de altura ao trocar de aba. */}
          <div className="grid max-h-56 sm:max-h-[max(14rem,calc(100svh-40rem))]">
            {tabs.map((tab) => (
              <TabsContent
                key={tab.value}
                value={tab.value}
                keepMounted
                hidden={false}
                style={{ visibility: tab === current ? undefined : 'hidden' }}
                className={cn(listClass, 'col-start-1 row-start-1 min-h-0 focus-visible:ring-3 focus-visible:ring-ring/50')}
              >
                <AccountList accounts={tab.accounts} selected={selected} onChange={field.onChange} />
              </TabsContent>
            ))}
          </div>
        </Tabs>
      ) : (
        // Em tela alta, a lista cresce até onde a janela ainda cabe inteira.
        <div className={cn(listClass, 'max-h-56 sm:max-h-[max(14rem,calc(100svh-37rem))]')}>
          <AccountList accounts={accounts} selected={selected} onChange={field.onChange} />
        </div>
      )}
      <FieldError errors={[fieldState.error]} />
    </FieldSet>
  )
}

/** O texto vem da última fila e quase nunca muda, então aparece resumido até alguém querer editar. */
const PromptField = ({ control }: Pick<AccountsFieldProps, 'control'>): ReactNode => {
  const prompt = useWatch({ control, name: 'prompt' })
  const [editing, setEditing] = useState(false)
  const label = 'Prompt de conteúdo'
  if (editing) return <TextareaField control={control} name="prompt" label={label} autoFocus className="min-h-28" />
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <FieldTitle>{label}</FieldTitle>
        <p className="mt-1 line-clamp-2 text-muted-foreground">{prompt}</p>
      </div>
      <Button type="button" variant="ghost" size="sm" aria-label={`Editar ${label.toLowerCase()}`} onClick={() => setEditing(true)}>Editar</Button>
    </div>
  )
}

const submitLabel = (count: number): string => (count === 0 ? 'Selecione as contas' : `Aquecer ${pluralize(count, 'conta', 'contas')}`)

const navigationTime = (count: number, values: Pick<PhoneSessionInput, 'minutes' | 'maxMinutes'>): string => {
  const duration = phoneDurationSchema.safeParse(values)
  if (!duration.success) return ''
  const { minutes, maxMinutes = minutes } = duration.data
  const from = count * minutes
  const to = count * maxMinutes
  return from === to ? `${from} min de navegação` : `${from} a ${to} min de navegação`
}

const agentOptions = agentIds.map((value) => ({ value, label: agents[value].name }))

const connectionLabel = (agent: AgentId, problem: string | undefined): string => {
  if (problem === undefined) return 'Verificando a conexão…'
  return problem ? 'Conexão indisponível' : `${agents[agent].name} conectado`
}

/** Quando o próprio painel falha, nenhuma IA pode ser usada. */
const everyAgent = (problem: string): AgentProblems => ({ codex: problem, claude: problem })

interface PhoneSessionFormProps {
  accounts: SessionAccount[]
  selected: number[]
  /** Nulo enquanto o painel confere as conexões. */
  problems: AgentProblems | null
  onStarted: () => void
}

const PhoneSessionForm = ({ accounts, selected, problems, onStarted }: PhoneSessionFormProps): ReactNode => {
  const { batch, busy, send } = usePhoneQueue()
  const form = useActionForm({
    schema: phoneSessionSchema,
    defaultValues: {
      ids: selected,
      minutes: batch?.minutes ?? 10,
      maxMinutes: batch ? batch.maxMinutes ?? '' : 15,
      prompt: batch?.prompt ?? defaultPrompt,
      agent: batch?.agent ?? 'codex',
    },
    action: (values) => send({ action: 'start', ...values }),
    onSuccess: onStarted,
  })
  const [ids, minutes, maxMinutes] = useWatch({ control: form.control, name: ['ids', 'minutes', 'maxMinutes'] })
  const { field: { value: agent = 'codex', onChange: chooseAgent }, fieldState: { isDirty: agentChosen } } =
    useController({ control: form.control, name: 'agent' })
  const problem = problems?.[agent]
  const count = ids.length

  // Na primeira sessão, quem só conectou uma das IAs já a encontra marcada. Depois, vale a escolha da pessoa.
  const suggested = useRef(false)
  useEffect(() => {
    if (!problems || suggested.current) return
    suggested.current = true
    if (batch || agentChosen || !problems[agent]) return
    const ready = agentIds.find((id) => !problems[id])
    if (ready) chooseAgent(ready)
  }, [problems, batch, agent, agentChosen, chooseAgent])

  return (
    <DialogForm
      form={form}
      disabled={problem !== '' || count === 0 || busy}
      submitLabel={submitLabel(count)}
    >
      <AccountsField control={form.control} accounts={accounts} />
      <ChoiceField control={form.control} name="agent" label="Quem conduz a sessão" options={agentOptions} />
      <MinutesField control={form.control} />
      <PromptField control={form.control} />
      <FieldDescription>O {agents[agent].name} recebe leituras e capturas dos apps selecionados. Comentários exigem sua aprovação em até 45 segundos.</FieldDescription>
      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span role="status">{connectionLabel(agent, problem)}</span>
        <span className="tabular-nums">{navigationTime(count, { minutes, maxMinutes })}</span>
      </div>
      {problem && <FieldError>{problem}</FieldError>}
    </DialogForm>
  )
}

interface StartPhoneSessionProps {
  accounts: SessionAccount[]
  /** Contas que já chegam marcadas, na ordem em que a fila vai rodar. */
  selected: number[]
  label: string
  /** Nome completo do botão, quando há outros iguais na tela. */
  description?: string
  variant?: 'default' | 'outline'
}

/** Aquece pelo celular. Com as contas já marcadas, a janela serve só para conferir e começar. */
export const StartPhoneSession = ({ accounts, selected, label, description, variant = 'default' }: StartPhoneSessionProps): ReactNode => {
  const { active, busy, check } = usePhoneQueue()
  const [open, setOpen] = useState(false)
  const [problems, setProblems] = useState<AgentProblems | null>(null)

  const toggle = async (next: boolean): Promise<void> => {
    setOpen(next)
    if (!next) return
    setProblems(null)
    const result = await check()
    setProblems(result.ok ? result.value.agents ?? everyAgent('O painel não informou as conexões. Reinicie o painel.') : everyAgent(result.error))
  }

  return (
    <Dialog open={open && !active} onOpenChange={(next) => void toggle(next)}>
      <DialogTrigger render={<Button variant={variant} disabled={busy || active} aria-label={description} />}>
        <SmartphoneIcon data-icon="inline-start" />{label}
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader><DialogTitle>Aquecer contas</DialogTitle></DialogHeader>
        <PhoneSessionForm accounts={accounts} selected={selected} problems={problems} onStarted={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}
