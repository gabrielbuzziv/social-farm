import { CalendarClockIcon, CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon, SmartphoneIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { type To, useLoaderData, useSearchParams } from 'react-router'
import { AgendaGrid } from '@/components/agenda-grid'
import { LinkButton } from '@/components/link-button'
import { Page } from '@/components/page'
import { ScheduleAlert } from '@/components/schedule-alert'
import { ScheduleDialog } from '@/components/schedule-form'
import { ScheduleList } from '@/components/schedule-list'
import { SchedulePost } from '@/components/soon'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useRefresh } from '@/hooks/use-refresh'
import { addDays, startOfWeek, toDay } from '@/lib/dates'
import { readWeek } from '@/lib/filters'
import { formatWeek } from '@/lib/format'
import type { AgendaScreen } from '@/server/screens'

const TITLE = 'Agenda'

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

export const AgendaPage = (): ReactNode => {
  const { rows, schedules, sessionAccounts, devices, alert } = useLoaderData<AgendaScreen>()
  const [params] = useSearchParams()
  useRefresh()
  if (rows.length === 0) {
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
  const schedule = devices.length === 0
    ? <LinkButton to="/aparelhos"><SmartphoneIcon data-icon="inline-start" />Conectar aparelho</LinkButton>
    : <ScheduleDialog accounts={sessionAccounts} trigger={<Button><CalendarClockIcon data-icon="inline-start" />Agendar aquecimento</Button>} />
  return (
    <Page title={TITLE} period={<WeekPicker start={readWeek(params)} />} actions={<><SchedulePost />{schedule}</>}>
      {alert && <ScheduleAlert run={alert} />}
      {schedules.length > 0 && <ScheduleList schedules={schedules} accounts={sessionAccounts} />}
      <AgendaGrid rows={rows} />
    </Page>
  )
}
