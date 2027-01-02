import { ChevronDownIcon, RotateCwIcon, SquareIcon } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { PhoneHistory } from '@/components/phone-history'
import { PhoneLive, PhoneProfile } from '@/components/phone-live'
import { usePhoneQueue } from '@/components/phone-queue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { formatDuration, formatMinutes, formatPostDate, formatTime } from '@/lib/format'
import { needsAttention, phoneRetryDelays, type PhoneJob } from '@/lib/iphone'
import { cn } from '@/lib/utils'
import type { WarmupOverview } from '@/server/warmup-overview'

const jobLabels: Record<PhoneJob['status'], string> = {
  queued: 'Na fila',
  running: 'Em andamento',
  retrying: 'Nova tentativa',
  done: 'Concluída',
  failed: 'Falhou',
  stopped: 'Interrompida',
}

const formatMoment = (milliseconds: number): string => `${formatPostDate(milliseconds / 1000)}, ${formatTime(milliseconds / 1000)}`

interface JobProps {
  job: PhoneJob
  warmup: WarmupOverview | undefined
}

const Job = ({ job, warmup }: JobProps): ReactNode => {
  const { attempt = 1, detail, minutes, progress, retryAt, status } = job
  const [open, setOpen] = useState(false)
  const stoppedAt = status === 'done' ? 0 : progress?.elapsed ?? 0
  const history = status !== 'queued' && !!(progress || job.failures?.length)
  const retrying = status === 'retrying'
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <PhoneProfile job={job} warmup={warmup} />
        <div className="@max-md/main:w-full @max-md/main:pl-12">
          <Badge role={retrying ? 'status' : undefined} variant={status === 'failed' ? 'destructive' : 'secondary'} className="tabular-nums">
            {retrying && retryAt
              ? `Tentativa ${attempt + 1} de ${job.maxAttempts ?? phoneRetryDelays.length + 1} às ${new Date(retryAt).toLocaleTimeString('pt-BR')}`
              : jobLabels[status]}
            {status === 'queued' && ` · ${formatMinutes(minutes)}`}
            {!retrying && attempt > 1 && ` · ${attempt} tentativas`}
          </Badge>
        </div>
      </div>
      {(detail || progress || history) && (
        <div className="flex flex-col gap-1.5 pl-12 text-muted-foreground">
          {detail && <p className="wrap-anywhere text-pretty tabular-nums">{detail}</p>}
          {stoppedAt > 0 && <p className="tabular-nums">Parou em {formatDuration(stoppedAt)} de {formatDuration(minutes * 60)}</p>}
          {history && (
            <details onToggle={(event) => setOpen(event.currentTarget.open)}>
              <summary className="w-fit rounded-sm">Ver histórico</summary>
              {open && <div className="mt-2 text-foreground"><PhoneHistory job={job} live={false} /></div>}
            </details>
          )}
        </div>
      )}
    </li>
  )
}

interface PhoneStatusProps {
  warmups: WarmupOverview[]
}

/** Andamento da fila ou o resultado da última vez que ela rodou. */
export const PhoneStatus = ({ warmups }: PhoneStatusProps): ReactNode => {
  const { batch, active, completed, busy, error, offline, send } = usePhoneQueue()
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const problem = offline ? `O painel não responde. ${active ? 'A fila continua rodando neste computador.' : 'Confira se ele está aberto no terminal.'}` : error
  if (!batch) return problem && <FieldError>{problem}</FieldError>
  // Quando deu tudo certo, basta uma linha. O resto fica a um clique.
  const expanded = needsAttention(batch) || open
  const running = active ? batch.jobs.find(({ status }) => status === 'running') : undefined
  const others = batch.jobs.filter((job) => job !== running)
  const warmupOf = ({ accountId }: PhoneJob): WarmupOverview | undefined => warmups.find(({ account }) => account.id === accountId)
  return (
    <Card>
      <CardHeader className="flex flex-wrap justify-between gap-3">
        <CardTitle>
          <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {active ? 'Aquecendo agora' : 'Última fila'}
            <span className="font-sans text-sm font-semibold tracking-normal text-muted-foreground tabular-nums">
              {completed} de {batch.jobs.length} {batch.jobs.length === 1 ? 'concluída' : 'concluídas'}
            </span>
          </h2>
        </CardTitle>
        <CardAction className="flex flex-wrap items-center gap-3">
          {active ? (
            <Button variant="destructive" disabled={busy || offline || batch.stopping} onClick={() => void send({ action: 'stop', id: batch.id })}>
              <SquareIcon data-icon="inline-start" />{batch.stopping ? 'Interrompendo…' : 'Parar fila'}
            </Button>
          ) : (
            <>
              <time dateTime={new Date(batch.created).toISOString()} className="text-muted-foreground tabular-nums">{formatMoment(batch.created)}</time>
              {batch.resumable && (
                <Button variant="outline" disabled={busy || offline} onClick={() => void send({ action: 'resume', id: batch.id })}>
                  <RotateCwIcon data-icon="inline-start" />Retomar
                </Button>
              )}
              {!needsAttention(batch) && (
                <Button variant="ghost" aria-expanded={open} aria-controls={open ? detailsId : undefined} onClick={() => setOpen(!open)}>
                  {open ? 'Ocultar' : 'Ver detalhes'}
                  <ChevronDownIcon data-icon="inline-end" className={cn('transition-[rotate] duration-150', open && 'rotate-180')} />
                </Button>
              )}
            </>
          )}
        </CardAction>
      </CardHeader>
      {(expanded || problem) && (
        <CardContent id={detailsId} className="flex flex-col gap-5">
          {problem && <FieldError>{problem}</FieldError>}
          {/* A chave recomeça a imagem e o relógio quando a fila passa para a próxima conta. */}
          {running && <PhoneLive key={running.id} batch={batch} job={running} warmup={warmupOf(running)} />}
          {expanded && others.length > 0 && (
            <ul className={cn('divide-y', running && 'border-t pt-4')}>
              {others.map((job) => <Job key={job.id} job={job} warmup={warmupOf(job)} />)}
            </ul>
          )}
        </CardContent>
      )}
    </Card>
  )
}
