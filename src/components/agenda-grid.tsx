import { ClockIcon, FlameIcon, type LucideIcon, TriangleAlertIcon, VideoIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AccountName } from '@/components/account-name'
import { Portrait } from '@/components/portrait'
import { SoonTag } from '@/components/soon'
import { fromDay, toDay } from '@/lib/dates'
import { formatDay, formatMinutes, formatShortWeekday, formatTime, pluralize } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AgendaDay, AgendaRow } from '@/server/screens'

const looks = {
  warm: 'bg-orange-50 text-warm',
  planned: 'bg-card text-warm inset-ring inset-ring-warm/30',
  warning: 'bg-destructive/10 text-destructive',
  post: 'bg-accent text-accent-foreground',
} as const

interface EntryProps {
  look: keyof typeof looks
  Icon: LucideIcon
  children: ReactNode
}

const Entry = ({ look, Icon, children }: EntryProps): ReactNode => (
  <span className={cn('flex min-h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold whitespace-nowrap tabular-nums', looks[look])}>
    <Icon aria-hidden className="size-3.5 shrink-0" />{children}
  </span>
)

/** Vaga de uma postagem. Hoje só mostra onde ela vai aparecer. */
const EmptySlot = ({ className }: { className?: string }): ReactNode => (
  <span aria-hidden className={cn('block h-7 rounded-md border border-dashed border-input', className)} />
)

interface DayCellProps {
  entry: AgendaDay
  today: string
}

const DayCell = ({ entry: { day, minutes, hasWarning, posts, planned }, today }: DayCellProps): ReactNode => (
  <td className={cn('h-14 border-l px-1.5 py-2 align-middle', day === today && 'bg-accent/40')}>
    <div className="flex flex-col gap-1">
      {minutes > 0 && (
        <Entry look={hasWarning ? 'warning' : 'warm'} Icon={hasWarning ? TriangleAlertIcon : FlameIcon}>
          <span className="sr-only">Aquecimento{hasWarning && ' com aviso'}: </span>{formatMinutes(minutes)}
        </Entry>
      )}
      {posts > 0 && <Entry look="post" Icon={VideoIcon}><span className="sr-only">Postou </span>{pluralize(posts, 'vídeo', 'vídeos')}</Entry>}
      {planned.map((at) => <Entry key={at} look="planned" Icon={ClockIcon}><span className="sr-only">Aquecimento marcado para </span>{formatTime(at)}</Entry>)}
      {day > today && <EmptySlot />}
    </div>
  </td>
)

const Legend = (): ReactNode => (
  <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
    <li className="flex items-center gap-1.5"><FlameIcon aria-hidden className="size-4 text-warm" />Aquecimento</li>
    <li className="flex items-center gap-1.5"><ClockIcon aria-hidden className="size-4 text-warm" />Aquecimento agendado</li>
    <li className="flex items-center gap-1.5"><VideoIcon aria-hidden className="size-4 text-accent-foreground" />Vídeo postado no TikTok</li>
    <li className="flex items-center gap-2"><EmptySlot className="h-4 w-6 rounded-sm" />Postagem agendada<SoonTag /></li>
  </ul>
)

interface AgendaGridProps {
  rows: AgendaRow[]
}

const cellHead = 'sticky left-0 z-10 bg-card'

/** Quando a semana não cabe na tela, ela abre no dia de hoje. */
const showToday = (column: HTMLElement | null): void => column?.scrollIntoView({ block: 'nearest', inline: 'start' })

/** Uma linha por conta e uma coluna por dia. Em tela estreita a semana rola e a conta fica parada. */
export const AgendaGrid = ({ rows }: AgendaGridProps): ReactNode => {
  const today = toDay(new Date())
  const days = rows[0]?.days ?? []
  return (
    <div className="flex flex-col gap-4">
      <div role="region" aria-label="Semana por conta" tabIndex={0} className="panel relative overflow-x-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <table className="w-full min-w-[50rem] table-fixed @2xl/main:min-w-[57rem] border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={cn(cellHead, 'w-36 px-4 text-left font-medium text-muted-foreground @2xl/main:w-60 @2xl/main:px-5')}>Conta</th>
              {days.map(({ day }) => {
                const date = fromDay(day)
                return (
                  <th
                    key={day}
                    ref={day === today ? showToday : undefined}
                    scope="col"
                    aria-current={day === today ? 'date' : undefined}
                    className={cn(
                      'h-12 scroll-ml-36 border-l px-2 text-center font-medium text-muted-foreground tabular-nums @2xl/main:scroll-ml-60',
                      day === today && 'bg-accent/40 font-semibold text-accent-foreground',
                    )}
                  >
                    <span className="block text-xs">{formatShortWeekday(date)}</span><span className="whitespace-nowrap">{formatDay(date)}</span>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ persona, account, portrait, days: entries }) => (
              <tr key={account.id} className="border-t">
                <th scope="row" className={cn(cellHead, 'px-4 text-left font-normal @2xl/main:px-5')}>
                  <Link to={`/personas/${persona.id}?conta=${account.id}`} className="flex items-center gap-3 rounded-sm hover:text-primary">
                    <span className="hidden size-9 shrink-0 overflow-hidden rounded-full *:rounded-full @2xl/main:block"><Portrait personaId={persona.id} name={persona.name} file={portrait} /></span>
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{persona.name}</span>
                      <AccountName account={account} className="text-[13px] text-muted-foreground" />
                    </span>
                  </Link>
                </th>
                {entries.map((entry) => <DayCell key={entry.day} entry={entry} today={today} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Legend />
    </div>
  )
}
