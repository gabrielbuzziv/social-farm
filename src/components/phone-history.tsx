import { type ReactNode, useEffect, useState } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { AgentLogEntry } from '@/lib/agent-log'
import type { PhoneJob } from '@/lib/iphone'
import { recentActivity } from '@/lib/phone-progress'
import { cn } from '@/lib/utils'

const REFRESH_MS = 2000

interface LogState {
  entries: AgentLogEntry[] | null
  error: boolean
}

/** Lê o log ao abrir e, com a sessão em andamento, de novo a cada 2 segundos. */
const useAgentLog = (jobId: string, live: boolean): LogState => {
  const [state, setState] = useState<LogState>({ entries: null, error: false })
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const read = async (): Promise<void> => {
      try {
        const response = await fetch(`/api/iphone/log/${jobId}`, { cache: 'no-store', signal })
        if (!response.ok) throw new Error(`O log respondeu ${response.status}`)
        const { entries }: { entries: AgentLogEntry[] } = await response.json()
        if (!signal.aborted) setState({ entries, error: false })
      } catch (error) {
        if (signal.aborted) return
        console.error(error)
        setState(({ entries }) => ({ entries, error: true }))
      }
    }
    void read()
    const timer = live ? setInterval(() => void read(), REFRESH_MS) : undefined
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [jobId, live])
  return state
}

interface HistoryLine {
  at: number
  text: string
  className?: string
}

interface HistoryListProps {
  label: string
  lines: HistoryLine[]
}

const HistoryList = ({ label, lines }: HistoryListProps): ReactNode => (
  <ol aria-label={label} tabIndex={0} className="max-h-48 overflow-y-auto rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
    {lines.map(({ at, text, className }, index) => (
      <li key={lines.length - index} className="flex gap-3 py-1">
        <time dateTime={new Date(at).toISOString()} className="shrink-0 text-muted-foreground tabular-nums">{new Date(at).toLocaleTimeString('pt-BR')}</time>
        <span className={cn('min-w-0 wrap-anywhere', className)}>{text}</span>
      </li>
    ))}
  </ol>
)

const logClasses: Record<AgentLogEntry['kind'], string> = {
  message: '',
  tool: 'line-clamp-3 font-mono text-xs/5 text-muted-foreground',
  error: 'text-destructive',
}

interface AgentLogProps {
  jobId: string
  live: boolean
}

const AgentLog = ({ jobId, live }: AgentLogProps): ReactNode => {
  const { entries, error } = useAgentLog(jobId, live)
  if (!entries) return <p className="py-1 text-muted-foreground">{error ? 'Não foi possível ler o log.' : 'Carregando o log…'}</p>
  if (entries.length === 0) return <p className="py-1 text-muted-foreground">Nada registrado ainda.</p>
  return <HistoryList label="Log do agente" lines={entries.map(({ at, kind, text }) => ({ at, text, className: logClasses[kind] }))} />
}

type View = 'activity' | 'log'

const views: { value: View; label: string }[] = [
  { value: 'activity', label: 'Atividade' },
  { value: 'log', label: 'Log do agente' },
]

interface PhoneHistoryProps {
  job: PhoneJob
  live: boolean
}

/** O que foi feito, em resumo, ou tudo o que o agente disse e chamou. */
export const PhoneHistory = ({ job, live }: PhoneHistoryProps): ReactNode => {
  const [view, setView] = useState<View>('activity')
  const events = job.progress?.events ?? []
  const activity = recentActivity(job.failures?.length ? [...events, ...job.failures].sort((a, b) => a.at - b.at) : events)
  return (
    <div className="flex flex-col gap-2">
      <ToggleGroup
        aria-label="Histórico"
        spacing={0}
        value={[view]}
        onValueChange={([next]) => next && setView(next as View)}
        className="rounded-lg bg-muted p-[3px]"
      >
        {views.map(({ value, label }) => (
          <ToggleGroupItem
            key={value}
            value={value}
            size="sm"
            className="rounded-md! px-2.5! text-muted-foreground hover:text-foreground aria-pressed:bg-background dark:aria-pressed:bg-input aria-pressed:text-foreground aria-pressed:shadow-sm"
          >
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {view === 'log'
        ? <AgentLog jobId={job.id} live={live} />
        : activity.length > 0
          ? <HistoryList label="Atividade" lines={activity.map(({ at, message }, index) => ({ at, text: message, className: index > 0 ? 'text-muted-foreground' : '' }))} />
          : <p className="py-1 text-muted-foreground">Nada registrado ainda.</p>}
    </div>
  )
}
