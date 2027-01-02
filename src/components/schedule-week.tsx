import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { addDays } from '@/lib/dates'
import { accountLabel, formatTime, pluralize } from '@/lib/format'
import {
  type RunJob, type RunStatus, type ScheduleRun, accountsAt, dayNames, describeWhen, occurrencesBetween, runsAt, startOfWeek, timeOf,
} from '@/lib/schedule'
import { cn } from '@/lib/utils'
import type { AgendaScreen } from '@/server/screens'

type Tone = RunStatus | 'planned' | 'paused' | 'skipping'

interface Entry {
  key: string
  at: Date
  time: string
  device: string
  /** Posição do aparelho na lista, para a cor. */
  deviceIndex: number
  tone: Tone
  status: string
  /** A próxima a rodar. */
  next: boolean
  run: ScheduleRun | null
}

const runLabels: Record<RunStatus, (run: ScheduleRun) => string> = {
  waiting: () => 'Aguardando a fila',
  running: ({ done, total }) => `Rodando · ${done} de ${total}`,
  done: ({ done, total }) => `Feita · ${done} de ${total}`,
  partial: ({ done, total }) => `Parcial · ${done} de ${total}`,
  failed: () => 'Falhou',
  missed: () => 'Perdida',
  skipped: () => 'Não rodou',
}

export const describeRunStatus = (run: ScheduleRun): string => runLabels[run.status](run)

/** As execuções da semana: as que já têm registro e, daqui para a frente, os horários marcados. */
export const weekEntries = ({ schedules, devices, runs }: Pick<AgendaScreen, 'schedules' | 'devices' | 'runs'>, now: Date): Entry[] => {
  const monday = startOfWeek(now)
  const deviceOf = (scheduleId: number): { name: string; index: number; planned: (at: Date) => number } => {
    const schedule = schedules.find(({ id }) => id === scheduleId)
    const own = schedule?.deviceIds.flatMap((deviceId) => devices.find(({ id }) => id === deviceId) ?? []) ?? []
    // A cor é a do primeiro celular.
    const index = own[0] ? devices.indexOf(own[0]) : -1
    const accounts = own.flatMap((device) => device.accounts)
    return {
      name: own[0] ? `${own[0].name}${own.length > 1 ? ` +${own.length - 1}` : ''}` : 'Celular', index: Math.max(index, 0),
      planned: (at) => {
        const ids = schedule ? accountsAt(schedule, timeOf(at)) : []
        return accounts.filter(({ id, reason }) => ids.includes(id) && runsAt(reason, at, now)).length
      },
    }
  }
  const past = runs.map((run): Entry => {
    const { name, index } = deviceOf(run.scheduleId)
    const at = new Date(run.dueAt * 1000)
    return {
      key: `run-${run.id}`, at, time: formatTime(run.dueAt), device: name, deviceIndex: index, tone: run.status,
      status: describeRunStatus(run), next: false, run,
    }
  })
  const taken = new Set(runs.map(({ scheduleId, dueAt }) => `${scheduleId}-${dueAt}`))
  const future = schedules.filter(({ ended }) => !ended).flatMap((schedule) =>
    occurrencesBetween(schedule, now, new Date(addDays(monday, 7).getTime() - 1)).flatMap((at): Entry[] => {
      const dueAt = at.getTime() / 1000
      if (taken.has(`${schedule.id}-${dueAt}`)) return []
      const { name, index, planned } = deviceOf(schedule.id)
      const tone: Tone = !schedule.enabled ? 'paused' : schedule.skipAt === dueAt ? 'skipping' : 'planned'
      return [{
        key: `plan-${schedule.id}-${dueAt}`, at, time: formatTime(dueAt), device: name, deviceIndex: index, tone,
        status: tone === 'paused' ? 'Pausado' : tone === 'skipping' ? 'Vai pular' : pluralize(planned(at), 'perfil', 'perfis'),
        next: false, run: null,
      }]
    }))
  const entries = [...past, ...future].toSorted((a, b) => a.at.getTime() - b.at.getTime())
  const next = entries.find(({ tone }) => tone === 'planned')
  return entries.map((entry) => (entry === next ? { ...entry, next: true } : entry))
}

// Uma cor por aparelho, na ordem do cadastro. Do quarto em diante, as cores se repetem.
const deviceTones = [
  'bg-accent text-accent-foreground',
  'bg-orange-50 text-warm dark:bg-warm/15',
  'bg-secondary text-secondary-foreground',
]

const deviceTone = (index: number): string => deviceTones[index % deviceTones.length]!

const tones: Record<Tone, string> = {
  planned: '',
  waiting: 'bg-card text-foreground inset-ring inset-ring-border',
  running: 'bg-card text-foreground inset-ring-2 inset-ring-primary',
  done: 'bg-muted text-muted-foreground',
  partial: 'bg-card text-attention inset-ring inset-ring-border',
  failed: 'bg-destructive/10 text-destructive',
  missed: 'text-muted-foreground outline-1 -outline-offset-1 outline-input outline-dashed',
  skipped: 'text-muted-foreground outline-1 -outline-offset-1 outline-input outline-dashed',
  skipping: 'text-muted-foreground outline-1 -outline-offset-1 outline-input outline-dashed',
  paused: 'text-muted-foreground outline-1 -outline-offset-1 outline-input outline-dashed',
}

const jobLabels: Record<RunJob['status'], string> = {
  done: 'Feita', failed: 'Falhou', stopped: 'Não rodou', queued: 'Na fila', running: 'Rodando', retrying: 'Tentando de novo',
}

interface RunDetailsProps {
  run: ScheduleRun
  title: string
  /** A tela Hoje só mostra o log da fila mais recente. */
  latest: boolean
}

const RunDetails = ({ run, title, latest }: RunDetailsProps): ReactNode => (
  <>
    <PopoverHeader>
      <PopoverTitle>{title}</PopoverTitle>
      <PopoverDescription>{describeRunStatus(run)}{run.detail && run.jobs.length === 0 ? `. ${run.detail}` : ''}</PopoverDescription>
    </PopoverHeader>
    {run.jobs.length > 0 && (
      <ul className="grid gap-2 border-t pt-2.5">
        {run.jobs.map((job) => (
          <li key={job.platform + job.handle} className="grid gap-0.5">
            <span className="flex justify-between gap-2">
              <span className="font-medium wrap-anywhere">{accountLabel(job)}</span>
              <span className={cn('shrink-0', job.status === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>{jobLabels[job.status]}</span>
            </span>
            {job.detail && <span className="text-[13px] text-pretty wrap-anywhere text-muted-foreground">{job.detail}</span>}
          </li>
        ))}
      </ul>
    )}
    {latest && <Link to="/" className="font-medium text-accent-foreground underline-offset-4 hover:underline">Ver o log em Hoje</Link>}
  </>
)

interface RunChipProps {
  entry: Entry
  now: Date
  latestBatchId: string | null
}

const RunChip = ({ entry, now, latestBatchId }: RunChipProps): ReactNode => {
  const { time, device, tone, status, next, run } = entry
  const className = cn(
    'grid w-full gap-px rounded-lg px-2 py-1.5 text-left text-xs leading-tight',
    tone === 'planned' ? deviceTone(entry.deviceIndex) : tones[tone],
    next && 'inset-ring-2 inset-ring-ring',
  )
  const content = (
    <>
      <b className={cn('text-[13px] font-bold tabular-nums', tone === 'missed' && 'line-through')}>{time}</b>
      <span className="truncate">{device}</span>
      <span className="truncate font-semibold">{status}</span>
    </>
  )
  if (!run) return <div className={className}>{content}</div>
  const title = `${describeWhen(entry.at, now)} · ${device}`
  return (
    <Popover>
      <PopoverTrigger aria-label={`${title}: ${status}`} className={cn(className, 'cursor-pointer outline-none hover:brightness-95 focus-visible:ring-3 focus-visible:ring-ring/50')}>
        {content}
      </PopoverTrigger>
      <PopoverContent align="start"><RunDetails run={run} title={title} latest={run.batchId !== null && run.batchId === latestBatchId} /></PopoverContent>
    </Popover>
  )
}

interface ScheduleWeekProps {
  screen: AgendaScreen
  now: Date
}

/** A semana de segunda a domingo: o que já rodou, com o resultado, e o que ainda vai rodar. */
export const ScheduleWeek = ({ screen, now }: ScheduleWeekProps): ReactNode => {
  const monday = startOfWeek(now)
  const entries = weekEntries(screen, now)
  const used = screen.devices.flatMap((device, index) => (screen.schedules.some(({ deviceIds }) => deviceIds.includes(device.id)) ? [{ device, index }] : []))
  return (
    <section aria-labelledby="agenda-semana" className="panel grid gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="agenda-semana" className="section-title">Esta semana</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
          {used.map(({ device, index }) => (
            <li key={device.id} className="flex items-center gap-1.5">
              <span aria-hidden className={cn('size-2.5 rounded-[3px]', deviceTone(index), 'bg-current')} />{device.name}
            </li>
          ))}
        </ul>
      </div>
      <ol className="grid gap-x-2 gap-y-3 @4xl/main:grid-cols-7">
        {Array.from({ length: 7 }, (_, offset) => {
          const day = addDays(monday, offset)
          const own = entries.filter(({ at }) => at >= day && at < addDays(day, 1))
          const today = day <= now && now < addDays(day, 1)
          return (
            <li key={offset} className="grid min-w-0 content-start gap-1.5 @max-4xl/main:grid-cols-[3.25rem_1fr]" aria-current={today ? 'date' : undefined}>
              <h3 className={cn('flex items-baseline gap-1.5 text-[13px] font-semibold @max-4xl/main:flex-col @max-4xl/main:gap-0', today ? 'text-accent-foreground' : 'text-muted-foreground')}>
                {dayNames[day.getDay()]}
                <span className={cn('tabular-nums', today && 'rounded-full bg-primary px-1.5 text-primary-foreground')}>{day.getDate()}</span>
                {today && <span className="sr-only">hoje</span>}
              </h3>
              <div className="grid gap-1.5 @max-4xl/main:grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))]">
                {own.length === 0
                  ? <span className="py-1.5 text-xs text-muted-foreground">Nada marcado</span>
                  : own.map((entry) => <RunChip key={entry.key} entry={entry} now={now} latestBatchId={screen.latestBatchId} />)}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
