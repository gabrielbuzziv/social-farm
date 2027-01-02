import { PencilIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { IconButton } from '@/components/icon-button'
import { LiveDot } from '@/components/live-dot'
import { ScheduleDialog } from '@/components/schedule-form'
import { Section } from '@/components/section'
import { Card } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { deleteScheduleAction, setScheduleEnabledAction } from '@/lib/actions'
import { agents } from '@/lib/agent'
import { pluralize } from '@/lib/format'
import { describeDays, describeWhen, joinList } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import type { ScheduleOverview, SessionAccount } from '@/server/screens'

/** O que acontece agora ou, se nada acontece, quando é o próximo. */
const ScheduleStatus = ({ schedule: { current, nextAt } }: { schedule: ScheduleOverview }): ReactNode => {
  if (current?.status === 'running') {
    return (
      <Link to="/" className="flex items-center gap-2 rounded-sm font-semibold text-primary underline-offset-4 hover:underline">
        <LiveDot active />Aquecendo agora, {current.done} de {current.total}
      </Link>
    )
  }
  if (current) {
    return (
      <div>
        <p className="font-semibold text-attention">O de {describeWhen(current.dueAt)} está esperando</p>
        {current.detail && <p className="text-[13px] text-pretty wrap-anywhere text-muted-foreground">{current.detail}</p>}
      </div>
    )
  }
  return <p className="text-muted-foreground">{nextAt === null ? 'Pausado' : <>Próximo <span className="font-semibold text-foreground">{describeWhen(nextAt)}</span></>}</p>
}

interface ScheduleRowProps {
  schedule: ScheduleOverview
  accounts: SessionAccount[]
}

const ScheduleRow = ({ schedule, accounts }: ScheduleRowProps): ReactNode => {
  const { id, days, times, ids, enabled, minutes, maxMinutes, agent } = schedule
  const toggle = useAction(() => setScheduleEnabledAction(id, !enabled))
  const name = `${describeDays(days)}, às ${joinList(times.toSorted())}`
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5 @xl/main:px-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 text-sm @2xl/main:grid-cols-[auto_minmax(0,1.2fr)_minmax(0,1fr)_auto]">
        <Switch aria-label={name} checked={enabled} disabled={toggle.pending} onCheckedChange={toggle.run} />
        <div className={cn('min-w-0', !enabled && 'text-muted-foreground')}>
          <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-pretty tabular-nums">{name}</h3>
          <p className="text-[13px] text-muted-foreground tabular-nums">
            {ids.length === 0 ? 'Nenhuma conta' : pluralize(ids.length, 'conta', 'contas')} · {maxMinutes === null ? minutes : `${minutes} a ${maxMinutes}`} min cada · {agents[agent].name}
          </p>
        </div>
        <div className="col-start-2 row-start-2 tabular-nums @2xl/main:col-start-3 @2xl/main:row-start-1"><ScheduleStatus schedule={schedule} /></div>
        <div className="col-start-3 row-start-1 flex @2xl/main:col-start-4">
          <ScheduleDialog schedule={schedule} accounts={accounts} trigger={<IconButton label={`Editar: ${name}`}><PencilIcon /></IconButton>} />
          <ConfirmDialog
            trigger={<IconButton label={`Excluir: ${name}`}><Trash2Icon /></IconButton>}
            title="Excluir este agendamento?"
            message="Os próximos aquecimentos deixam de começar sozinhos. O histórico não muda."
            confirmLabel="Excluir agendamento"
            action={() => deleteScheduleAction(id)}
          />
        </div>
      </div>
      {toggle.error && <FieldError>{toggle.error}</FieldError>}
    </li>
  )
}

interface ScheduleListProps {
  schedules: ScheduleOverview[]
  accounts: SessionAccount[]
}

export const ScheduleList = ({ schedules, accounts }: ScheduleListProps): ReactNode => (
  <Section title="Aquecimento automático">
    <Card className="py-0">
      <ul className="divide-y">{schedules.map((schedule) => <ScheduleRow key={schedule.id} schedule={schedule} accounts={accounts} />)}</ul>
    </Card>
  </Section>
)
