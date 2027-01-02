import {
  CalendarCheckIcon, CalendarClockIcon, CalendarDaysIcon, CalendarPlusIcon, ChevronLeftIcon, ChevronRightIcon, ClockIcon, ListChecksIcon, TriangleAlertIcon,
} from 'lucide-react'
import { type ReactNode, useEffect } from 'react'
import { Link, type To, useLoaderData, useRevalidator, useSearchParams } from 'react-router'
import { AgendaGrid } from '@/components/agenda-grid'
import { LinkButton } from '@/components/link-button'
import { Page } from '@/components/page'
import { PendingButton } from '@/components/pending-button'
import { ScheduleDialog } from '@/components/schedule-form'
import { ScheduleRow } from '@/components/schedule-row'
import { ScheduleWeek, weekEntries } from '@/components/schedule-week'
import { Section } from '@/components/section'
import { SchedulePost } from '@/components/soon'
import { StatCard, StatGroup } from '@/components/stat'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { FieldError } from '@/components/ui/field'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAction } from '@/hooks/use-action'
import { dismissScheduleAlertsAction, runScheduleNowAction } from '@/lib/actions'
import { addDays, startOfWeek, toDay } from '@/lib/dates'
import { readWeek } from '@/lib/filters'
import { accountLabel, formatTime, formatWeek, pluralize } from '@/lib/format'
import { type ScheduleRun, accountsAt, describeWhen, joinList, nextOccurrences, runsAt, timeOf } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import type { AgendaScreen } from '@/server/screens'

const TITLE = 'Agenda'

interface ScreenProps {
  screen: AgendaScreen
  now: Date
}

const DeviceStatus = ({ screen: { devices, schedules } }: Pick<ScreenProps, 'screen'>): ReactNode => {
  const used = devices.filter(({ id }) => schedules.some(({ deviceIds }) => deviceIds.includes(id)))
  return (
    <div className="grid gap-2">
      <p className="text-pretty text-muted-foreground">
        As sessões começam sozinhas nos dias e horários marcados, com o painel aberto, o Mac acordado e o celular no cabo.
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] font-medium">
        {used.map(({ id, name, connected, problem }) => {
          const ready = connected && !problem
          return (
            <li key={id} className="flex items-center gap-1.5">
              <span aria-hidden className={cn('size-2 rounded-full', ready ? 'bg-success' : 'bg-foreground/25')} />
              {name} {ready ? 'conectado' : connected ? 'precisa de atenção' : 'desconectado'}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** O que roda agora, no topo, para ninguém precisar procurar na grade. */
const LiveRun = ({ screen: { runs, schedules, devices, queueActive } }: Pick<ScreenProps, 'screen'>): ReactNode => {
  const run = runs.findLast(({ status }) => status === 'running') ?? runs.findLast(({ status }) => status === 'waiting')
  if (!run && !queueActive) return null
  const watch = <Button variant="outline" nativeButton={false} render={<Link to="/" />}>Acompanhar em Hoje</Button>
  if (!run) {
    return (
      <div role="status" className="panel flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
        <p className="flex-[1_1_18rem] text-pretty">
          <strong className="font-semibold">Outra fila está rodando.</strong>{' '}
          <span className="text-muted-foreground">As execuções agendadas esperam ela terminar.</span>
        </p>
        {watch}
      </div>
    )
  }
  const own = schedules.find(({ id }) => id === run.scheduleId)?.deviceIds ?? []
  const names = devices.filter(({ id }) => own.includes(id)).map(({ name }) => name)
  const where = `execução das ${formatTime(run.dueAt)} no ${joinList(names) || 'celular'}`
  if (run.status === 'waiting') {
    return (
      <div role="status" className="panel flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3">
        <p className="flex-[1_1_18rem] text-pretty">
          <strong className="font-semibold">Aguardando a fila.</strong>{' '}
          <span className="text-muted-foreground">A {where} começa quando a fila em uso terminar.</span>
        </p>
        {watch}
      </div>
    )
  }
  const current = run.jobs.findIndex(({ status }) => status === 'running' || status === 'retrying')
  const job = run.jobs[current]
  return (
    <div role="status" className="panel grid gap-3 px-4 py-3 inset-ring-2 inset-ring-primary">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-primary motion-safe:animate-pulse" />
        <p className="grid flex-[1_1_18rem] gap-0.5 text-pretty">
          <span><strong className="font-semibold">Rodando agora</strong> <span className="text-muted-foreground">· {where}</span></span>
          <span className="text-[13px] wrap-anywhere text-muted-foreground">
            {job ? `Conta ${current + 1} de ${run.total}: ${accountLabel(job)}` : 'Preparando a próxima conta'} · {pluralize(run.done, 'feita', 'feitas')}
          </span>
        </p>
        {watch}
      </div>
      <div
        role="progressbar" aria-label="Contas feitas" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${run.total > 0 ? (run.done / run.total) * 100 : 0}%` }} />
      </div>
    </div>
  )
}

/** A última execução perdida ou com falha, com o motivo e um jeito de rodar de novo. */
const RunAlert = ({ alert, screen: { schedules, queueActive }, now }: ScreenProps & { alert: ScheduleRun }): ReactNode => {
  const run = useAction(() => runScheduleNowAction(alert.scheduleId))
  const dismiss = useAction(dismissScheduleAlertsAction)
  const when = describeWhen(new Date(alert.dueAt * 1000), now).toLowerCase().replace(',', ' às')
  const error = run.error ?? dismiss.error
  return (
    <div role="status" className="panel grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <TriangleAlertIcon aria-hidden className="size-[18px] shrink-0 text-attention" />
        <p className="flex-[1_1_18rem] text-pretty">
          <strong className="font-semibold">A execução de {when} {alert.status === 'missed' ? 'foi perdida' : 'falhou'}.</strong>{' '}
          <span className="wrap-anywhere text-muted-foreground">{alert.detail}</span>
        </p>
        <div className="flex gap-1.5">
          {schedules.some(({ id }) => id === alert.scheduleId) && (
            <PendingButton variant="outline" pending={run.pending} disabled={queueActive} onClick={run.run}>Rodar agora</PendingButton>
          )}
          <PendingButton variant="ghost" pending={dismiss.pending} onClick={dismiss.run}>Dispensar</PendingButton>
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </div>
  )
}

const Note = ({ children, className }: { children: ReactNode; className?: string }): ReactNode => (
  <span className={cn('text-xs font-medium tracking-normal text-muted-foreground', className)}>{children}</span>
)

const Stats = ({ screen, now }: ScreenProps): ReactNode => {
  const entries = weekEntries(screen, now)
  // A próxima pode cair na semana que vem, fora da grade.
  const [next] = screen.schedules.filter(({ enabled }) => enabled).flatMap((schedule) => {
    const at = nextOccurrences(schedule, now, 2).find((date) => date.getTime() / 1000 !== schedule.skipAt)
    const own = screen.devices.filter(({ id }) => schedule.deviceIds.includes(id))
    if (!at) return []
    const ids = accountsAt(schedule, timeOf(at))
    const planned = own.flatMap(({ accounts }) => accounts).filter(({ id, reason }) => ids.includes(id) && runsAt(reason, at, now)).length
    return [{ at, note: `${joinList(own.map(({ name }) => name)) || 'Celular'} · ${pluralize(planned, 'perfil', 'perfis')}` }]
  }).toSorted((a, b) => a.at.getTime() - b.at.getTime())
  const active = screen.schedules.filter(({ enabled }) => enabled).length
  const counted = entries.filter(({ tone }) => !['skipped', 'skipping', 'paused'].includes(tone))
  const today = counted.filter(({ at }) => toDay(at) === toDay(now))
  const finished = counted.filter(({ tone }) => ['done', 'partial', 'failed', 'missed'].includes(tone))
  const count = (list: typeof entries, ...tones: string[]): number => list.filter(({ tone }) => tones.includes(tone)).length
  const problems = [
    [count(finished, 'failed'), 'falhou', 'falharam'], [count(finished, 'missed'), 'perdida', 'perdidas'],
  ] as const
  return (
    <StatGroup overview>
      <StatCard icon={CalendarClockIcon} label="Próxima execução" value={next ? <>{describeWhen(next.at, now)} <Note>{next.note}</Note></> : 'Nenhuma'} />
      <StatCard icon={ListChecksIcon} label="Agendamentos ativos" value={`${active} de ${screen.schedules.length}`} />
      <StatCard icon={ClockIcon} label="Execuções hoje" value={`${count(today, 'done', 'partial')} de ${today.length}`} />
      <StatCard
        icon={CalendarCheckIcon}
        label="Nesta semana"
        value={<>
          {count(finished, 'done', 'partial')} de {finished.length}{' '}
          <Note className="text-attention">{problems.filter(([total]) => total > 0).map(([total, one, many]) => pluralize(total, one, many)).join(' · ')}</Note>
        </>}
      />
    </StatGroup>
  )
}

const toWeek = (start: Date): To => ({ search: `?semana=${toDay(start)}` })

interface WeekStepProps {
  week: Date
  label: string
  children: ReactNode
}

const WeekStep = ({ week, label, children }: WeekStepProps): ReactNode => (
  <Tooltip>
    <TooltipTrigger render={<LinkButton to={toWeek(week)} replace preventScrollReset variant="outline" size="icon" aria-label={label} />}>{children}</TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
)

interface WeekPickerProps {
  start: Date
}

const WeekPicker = ({ start }: WeekPickerProps): ReactNode => {
  const thisWeek = startOfWeek(new Date())
  return (
    <nav aria-label="Semana" className="flex items-center gap-1">
      <WeekStep week={addDays(start, -7)} label="Semana anterior"><ChevronLeftIcon /></WeekStep>
      <p aria-live="polite" className="min-w-44 px-2 text-center text-sm font-semibold tabular-nums">{formatWeek(start)}</p>
      <WeekStep week={addDays(start, 7)} label="Próxima semana"><ChevronRightIcon /></WeekStep>
      {toDay(start) !== toDay(thisWeek) && <LinkButton to={toWeek(thisWeek)} replace preventScrollReset variant="ghost">Esta semana</LinkButton>}
    </nav>
  )
}

/** O que cada conta fez na semana, com as setas para ver as outras. */
const AccountWeek = ({ rows }: Pick<AgendaScreen, 'rows'>): ReactNode => {
  const [params] = useSearchParams()
  if (rows.length === 0) return null
  return (
    <Section title="Contas na semana" action={<div className="flex flex-wrap items-center gap-2"><WeekPicker start={readWeek(params)} /><SchedulePost /></div>}>
      <AgendaGrid rows={rows} />
    </Section>
  )
}

/** Com fila rodando ou execução esperando, a tela confere mais vezes. */
const ACTIVE_REFRESH_MS = 15_000
const IDLE_REFRESH_MS = 60_000

export const AgendaPage = (): ReactNode => {
  const screen = useLoaderData<AgendaScreen>()
  const { revalidate } = useRevalidator()
  const now = new Date()

  // As execuções começam e terminam sem ninguém clicar: a tela busca os dados de novo sozinha e ao voltar para a aba.
  const inProgress = screen.queueActive || screen.runs.some(({ status }) => status === 'waiting' || status === 'running')
  useEffect(() => {
    const refresh = (): void => {
      if (document.visibilityState === 'visible') void revalidate()
    }
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, inProgress ? ACTIVE_REFRESH_MS : IDLE_REFRESH_MS)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [revalidate, inProgress])

  const { devices, schedules, rows } = screen
  const create = (
    <ScheduleDialog devices={devices} schedules={schedules} trigger={<Button><CalendarPlusIcon data-icon="inline-start" />Novo agendamento</Button>} />
  )

  if (schedules.length === 0 && rows.length === 0) {
    return (
      <Page title={TITLE}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarDaysIcon /></EmptyMedia>
            <EmptyTitle>A agenda mostra a semana das contas ativas. Ainda não há nenhuma.</EmptyTitle>
          </EmptyHeader>
          <EmptyContent><LinkButton to="/contas">Ver contas</LinkButton></EmptyContent>
        </Empty>
      </Page>
    )
  }

  if (schedules.length === 0 && !devices.some(({ accounts }) => accounts.length > 0)) {
    return (
      <Page title={TITLE}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarClockIcon /></EmptyMedia>
            <EmptyTitle>Marque as contas de um celular para agendar as sessões dele.</EmptyTitle>
          </EmptyHeader>
          <EmptyContent><Button nativeButton={false} render={<Link to="/aparelhos" />}>Ver aparelhos</Button></EmptyContent>
        </Empty>
        <AccountWeek rows={rows} />
      </Page>
    )
  }

  if (schedules.length === 0) {
    return (
      <Page title={TITLE}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><CalendarClockIcon /></EmptyMedia>
            <EmptyTitle>Nenhum agendamento ainda</EmptyTitle>
            <EmptyDescription>Escolha os dias, os horários, o celular e os perfis. As sessões começam sozinhas, com o painel aberto.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{create}</EmptyContent>
        </Empty>
        <AccountWeek rows={rows} />
      </Page>
    )
  }

  return (
    <Page title={TITLE} actions={create}>
      <DeviceStatus screen={screen} />
      <LiveRun screen={screen} />
      {screen.alert && <RunAlert alert={screen.alert} screen={screen} now={now} />}
      <Stats screen={screen} now={now} />
      <ScheduleWeek screen={screen} now={now} />
      <section aria-labelledby="agenda-lista">
        <h2 id="agenda-lista" className="section-title mb-4">Agendamentos</h2>
        <Card className="py-0">
          <ul className="divide-y">{schedules.map((schedule) => <ScheduleRow key={schedule.id} schedule={schedule} screen={screen} now={now} />)}</ul>
        </Card>
      </section>
      <AccountWeek rows={rows} />
    </Page>
  )
}
