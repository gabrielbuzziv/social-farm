import { type ReactNode, Fragment, useEffect, useId, useRef, useState } from 'react'
import { type Control, useController, useWatch } from 'react-hook-form'
import { AccountName } from '@/components/account-name'
import { ChoiceField } from '@/components/form/choice-field'
import { MinutesField } from '@/components/form/minutes-field'
import { TextareaField } from '@/components/form/text-field'
import { usePhoneQueue } from '@/components/phone-queue'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { FieldDescription, FieldError, FieldSet, FieldTitle } from '@/components/ui/field'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { type AgentId, type AgentProblems, agentIds, agents } from '@/lib/agent'
import { type PhoneBatch, defaultPrompt } from '@/lib/iphone'
import { cn } from '@/lib/utils'
import { type PhoneSessionInput, phoneDurationSchema } from '@/schemas/iphone'
import type { SessionAccount } from '@/server/screens'

// O que a janela de aquecer agora e a de agendar têm em comum.

interface AccountsFieldProps {
  control: Control<PhoneSessionInput>
  accounts: SessionAccount[]
  /** Para outro dia, qualquer conta pode ser marcada: quem está de fora hoje pode voltar até lá. */
  scheduling?: boolean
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

const eligibleIds = (accounts: SessionAccount[], scheduling: boolean): number[] =>
  accounts.filter(({ reason }) => scheduling || !reason).map(({ id }) => id)

interface AccountListProps extends Pick<AccountsFieldProps, 'accounts' | 'scheduling'> {
  selected: number[]
  onChange: (ids: number[]) => void
}

const AccountList = ({ accounts, scheduling = false, selected, onChange }: AccountListProps): ReactNode => {
  const groups = groupByDevice(accounts)
  return groups.map((group) => (
    <Fragment key={group.name + group.accounts[0]?.id}>
      {groups.length > 1 && (
        <div className="sticky top-0 z-10 flex min-h-10 items-center justify-between gap-3 bg-popover px-3">
          <h3 className="truncate text-muted-foreground">{group.name}</h3>
          {eligibleIds(group.accounts, scheduling).length > 0 && (
            <Button type="button" variant="ghost" size="sm" aria-label={`Usar só ${group.name}`} onClick={() => onChange(eligibleIds(group.accounts, scheduling))}>Usar só este</Button>
          )}
        </div>
      )}
      {group.accounts.map(({ id, persona, reason, today, ...account }) => (
        <label key={id} className={cn('flex min-h-13 items-center gap-3 px-3 py-2 has-data-checked:bg-accent', reason && !scheduling ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted/50')}>
          <Checkbox
            disabled={reason !== '' && !scheduling}
            checked={selected.includes(id)}
            onCheckedChange={(checked) => onChange(checked ? [...selected, id] : selected.filter((other) => other !== id))}
          />
          <span className="min-w-0 flex-1 leading-snug">
            <span className="block truncate font-medium">{persona}</span>
            <AccountName account={account} className="text-[13px] text-muted-foreground" />
          </span>
          <span className="shrink-0 text-xs text-muted-foreground empty:hidden">{reason || (!scheduling && today > 0 && 'Já aqueceu hoje')}</span>
        </label>
      ))}
    </Fragment>
  ))
}

const listClass = 'divide-y overflow-y-auto rounded-lg border'

/** A fila roda na ordem em que as contas foram marcadas, somando as duas abas. */
const AccountsField = ({ control, accounts, scheduling = false }: AccountsFieldProps): ReactNode => {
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
  const eligible = eligibleIds(current?.accounts ?? [], scheduling)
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
                <AccountList accounts={tab.accounts} scheduling={scheduling} selected={selected} onChange={field.onChange} />
              </TabsContent>
            ))}
          </div>
        </Tabs>
      ) : (
        // Em tela alta, a lista cresce até onde a janela ainda cabe inteira.
        <div className={cn(listClass, 'max-h-56 sm:max-h-[max(14rem,calc(100svh-37rem))]')}>
          <AccountList accounts={accounts} scheduling={scheduling} selected={selected} onChange={field.onChange} />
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
const everyAgent = (problem: string): AgentProblems => ({ codex: problem, claude: problem, grok: problem })

/** O que falta para usar cada IA, conferido quando a janela abre. Nulo até a resposta chegar. */
export const useAgentProblems = (): AgentProblems | null => {
  const { check } = usePhoneQueue()
  const [problems, setProblems] = useState<AgentProblems | null>(null)
  useEffect(() => {
    let ignore = false
    void check().then((result) => {
      if (ignore) return
      setProblems(result.ok ? result.value.agents ?? everyAgent('O painel não informou as conexões. Reinicie o painel.') : everyAgent(result.error))
    })
    return () => {
      ignore = true
    }
  }, [check])
  return problems
}

/** As escolhas da última fila valem para a próxima. */
export const sessionDefaults = (batch: PhoneBatch | null): Required<Omit<PhoneSessionInput, 'ids'>> => ({
  minutes: batch?.minutes ?? 10,
  maxMinutes: batch ? batch.maxMinutes ?? '' : 15,
  prompt: batch?.prompt ?? defaultPrompt,
  agent: batch?.agent ?? 'codex',
})

interface SessionFieldsProps extends AccountsFieldProps {
  problems: AgentProblems | null
  /** Ninguém escolheu a IA ainda: marca a que estiver conectada. */
  suggestAgent: boolean
  note: (agent: string) => string
}

export const SessionFields = ({ control, accounts, scheduling, problems, suggestAgent, note }: SessionFieldsProps): ReactNode => {
  const [ids, minutes, maxMinutes] = useWatch({ control, name: ['ids', 'minutes', 'maxMinutes'] })
  const { field: { value: agent = 'codex', onChange: chooseAgent }, fieldState: { isDirty: agentChosen } } = useController({ control, name: 'agent' })
  const problem = problems?.[agent]

  // Na primeira sessão, quem só conectou uma das IAs já a encontra marcada. Depois, vale a escolha da pessoa.
  const suggested = useRef(false)
  useEffect(() => {
    if (!problems || suggested.current) return
    suggested.current = true
    if (!suggestAgent || agentChosen || !problems[agent]) return
    const ready = agentIds.find((id) => !problems[id])
    if (ready) chooseAgent(ready)
  }, [problems, suggestAgent, agent, agentChosen, chooseAgent])

  return (
    <>
      <AccountsField control={control} accounts={accounts} scheduling={scheduling} />
      <ChoiceField control={control} name="agent" label="Quem conduz a sessão" options={agentOptions} />
      <MinutesField control={control} />
      <PromptField control={control} />
      <FieldDescription>{note(agents[agent].name)}</FieldDescription>
      <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground">
        <span role="status">{connectionLabel(agent, problem)}</span>
        <span className="tabular-nums">{navigationTime(ids.length, { minutes, maxMinutes })}</span>
      </div>
      {problem && <FieldError>{problem}</FieldError>}
    </>
  )
}
