import { PencilIcon, PlayIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { IconButton } from '@/components/icon-button'
import { PendingButton } from '@/components/pending-button'
import { ScheduleDialog } from '@/components/schedule-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { deleteScheduleAction, runScheduleNowAction, setScheduleEnabledAction, skipNextRunAction } from '@/lib/actions'
import { agents } from '@/lib/agent'
import { toDay } from '@/lib/dates'
import { accountsAt, describeDays, describeWhen, joinList, nextOccurrences, pruneTimeAccounts, runsAt, staysOut } from '@/lib/schedule'
import { cn } from '@/lib/utils'
import type { AgendaScreen } from '@/server/screens'

interface ScheduleRowProps {
  schedule: AgendaScreen['schedules'][number]
  screen: AgendaScreen
  now: Date
}

export const ScheduleRow = ({ schedule, screen, now }: ScheduleRowProps): ReactNode => {
  const { id, days, times, enabled, ended, skipAt, minutes, maxMinutes, agent } = schedule
  const devices = schedule.deviceIds.flatMap((deviceId) => screen.devices.find((other) => other.id === deviceId) ?? [])
  const pool = devices.flatMap((device) => device.accounts)
  const accounts = schedule.accountIds.flatMap((accountId) => pool.find((account) => account.id === accountId) ?? [])
  const out = accounts.filter(({ reason }) => staysOut(reason))
  const name = describeDays(days)
  const [first, second] = nextOccurrences(schedule, now, 2)
  const skipping = first !== undefined && skipAt === first.getTime() / 1000
  const next = skipping ? second : first
  // Quem já fez as sessões de hoje só fica de fora se a próxima execução ainda for hoje.
  const resting = enabled && next && toDay(next) === toDay(now) ? accounts.filter(({ reason }) => !staysOut(reason) && !runsAt(reason, next, now)) : []

  const live = screen.runs.findLast((run) => run.scheduleId === id && run.status === 'running')

  const toggle = useAction(() => setScheduleEnabledAction(id, !enabled))
  const skip = useAction(() => skipNextRunAction(id, !skipping))
  const run = useAction(() => runScheduleNowAction(id))
  const error = toggle.error ?? skip.error ?? run.error

  return (
    <li className="grid gap-2 px-5 py-4">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <Switch
          className="mt-1"
          aria-label={`Agendamento ${name.toLowerCase()}, às ${joinList(times)}`}
          checked={enabled}
          disabled={toggle.pending}
          onCheckedChange={toggle.run}
        />
        <div className={cn('grid min-w-0 flex-[1_1_16rem] gap-1', !enabled && 'text-muted-foreground')}>
          <h3 className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
            {name}
            {times.map((time) => <Badge key={time} variant="secondary" className="tabular-nums">{time}</Badge>)}
          </h3>
          <p className="text-[13px] text-muted-foreground">
            {joinList(devices.map((device) => device.name)) || 'Celular removido'} · {agents[agent].name} · {maxMinutes === null ? `${minutes} min` : `${minutes} a ${maxMinutes} min`} por conta
          </p>
          <p className="text-[13px] text-pretty wrap-anywhere">{accounts.map(({ handle }) => `@${handle}`).join(', ') || 'Nenhum perfil'}</p>
          {Object.keys(pruneTimeAccounts(schedule, times)).map((time) => {
            const chosen = accountsAt(schedule, time).flatMap((accountId) => accounts.find((account) => account.id === accountId) ?? [])
            return (
              <p key={time} className="text-[13px] text-pretty wrap-anywhere text-muted-foreground">
                Às {time}, só {joinList(chosen.map(({ handle }) => `@${handle}`)) || 'nenhum perfil'}
              </p>
            )
          })}
          {out.length > 0 && (
            <p className="text-[13px] font-medium text-pretty text-success">
              {joinList(out.map(({ handle, reason }) => `@${handle} (${reason.toLowerCase()})`))} {out.length === 1 ? 'fica' : 'ficam'} de fora
            </p>
          )}
          {resting.length > 0 && (
            <p className="text-[13px] text-pretty text-muted-foreground">
              {joinList(resting.map(({ handle }) => `@${handle}`))} {resting.length === 1 ? 'já fez 2 sessões hoje e volta' : 'já fizeram 2 sessões hoje e voltam'} amanhã
            </p>
          )}
        </div>
        <div className="grid min-w-36 content-start gap-0.5 text-[13px]">
          {live && (
            <span className="mb-1 flex items-center gap-1.5 font-semibold text-primary">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse" />
              Rodando agora · {live.done} de {live.total}
            </span>
          )}
          {ended ? (
            <span className="font-medium text-success">Encerrado: todos os perfis aqueceram</span>
          ) : !enabled ? (
            <span className="text-muted-foreground">Pausado</span>
          ) : (
            <>
              <span className="text-muted-foreground">Próxima</span>
              <strong className="text-sm font-semibold tabular-nums">{next ? describeWhen(next, now) : 'Sem data'}</strong>
              {skipping && first && <span className="text-muted-foreground">Pulando {describeWhen(first, now).toLowerCase()}</span>}
              {first && (
                <Button variant="link" size="xs" className="h-auto justify-self-start p-0 text-[13px]" disabled={skip.pending} onClick={skip.run}>
                  {skipping ? 'Desfazer' : 'Pular esta'}
                </Button>
              )}
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <PendingButton variant="outline" pending={run.pending} disabled={screen.queueActive} onClick={run.run}>
            {!run.pending && <PlayIcon data-icon="inline-start" />}Rodar agora
          </PendingButton>
          <ScheduleDialog
            schedule={schedule}
            devices={screen.devices}
            schedules={screen.schedules}
            trigger={<IconButton label={`Editar o agendamento ${name.toLowerCase()}`}><PencilIcon /></IconButton>}
          />
          <ConfirmDialog
            trigger={<IconButton label={`Excluir o agendamento ${name.toLowerCase()}`}><Trash2Icon /></IconButton>}
            title="Excluir este agendamento?"
            message="As próximas execuções deixam de acontecer. Os aquecimentos já registrados não mudam."
            confirmLabel="Excluir agendamento"
            action={() => deleteScheduleAction(id)}
          />
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </li>
  )
}
