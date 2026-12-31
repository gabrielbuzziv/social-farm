import type { ReactNode } from 'react'
import { AccountName } from '@/components/account-name'
import { CommentReview } from '@/components/comment-review'
import { LiveDot } from '@/components/live-dot'
import { PhoneHistory } from '@/components/phone-history'
import { PhoneScreen } from '@/components/phone-screen'
import { Portrait } from '@/components/portrait'
import { Stat } from '@/components/stat'
import { useNow } from '@/hooks/use-now'
import { formatCount, formatDuration } from '@/lib/format'
import { phoneRetryDelays, type PhoneBatch, type PhoneJob } from '@/lib/iphone'
import { type PhoneMoment, type PhoneStage, phoneMoment } from '@/lib/phone-progress'
import { cn } from '@/lib/utils'
import type { WarmupOverview } from '@/server/warmup-overview'

interface PhoneProfileProps {
  job: PhoneJob
  warmup: WarmupOverview | undefined
  className?: string
}

/** De quem é a sessão. A conta pode ter saído do painel depois da execução. */
export const PhoneProfile = ({ job, warmup, className }: PhoneProfileProps): ReactNode => (
  <div className="flex min-w-0 items-center gap-3">
    <span className={cn('size-9 shrink-0 overflow-hidden rounded-full [&>*]:rounded-full', className)}>
      <Portrait personaId={warmup?.persona.id ?? job.accountId} name={warmup?.persona.name ?? job.handle} file={warmup?.portrait ?? null} />
    </span>
    <div className="min-w-0">
      <h3 className="truncate font-medium">{warmup?.persona.name ?? <AccountName account={job} />}</h3>
      <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        {warmup && <><AccountName account={job} /><span aria-hidden>·</span></>}
        <span className="max-w-1/2 shrink-0 truncate">{job.device.name}</span>
      </p>
    </div>
  </div>
)

const stages: { id: PhoneStage; label: string; className: string }[] = [
  { id: 'profile', label: 'Perfil', className: 'flex-1' },
  { id: 'browse', label: 'Navegação', className: 'flex-3' },
  { id: 'check', label: 'Revisão', className: 'flex-1' },
]

interface StagesProps {
  moment: PhoneMoment
}

/** O trecho do meio enche com o tempo de navegação; os outros dois não têm duração conhecida. */
const Stages = ({ moment: { stage, elapsedSeconds, totalSeconds } }: StagesProps): ReactNode => {
  const current = stages.findIndex(({ id }) => id === stage)
  return (
    <ol className="flex gap-1.5">
      {stages.map(({ id, label, className }, index) => {
        const filled = index < current ? 1 : index > current ? 0 : id === 'browse' ? elapsedSeconds / totalSeconds : 0.5
        return (
          <li key={id} aria-current={index === current ? 'step' : undefined} className={cn('min-w-0', className)}>
            <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-foreground/8">
              <div style={{ width: `${filled * 100}%` }} className="h-full rounded-full bg-warm transition-[width] duration-1000 ease-linear" />
            </div>
            <span className={cn('mt-1.5 block truncate text-xs', index === current ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
          </li>
        )
      })}
    </ol>
  )
}

interface PhoneLiveProps {
  batch: PhoneBatch
  job: PhoneJob
  warmup: WarmupOverview | undefined
}

/** A conta que está no aparelho agora: a tela, o que está acontecendo e o que já foi feito. */
export const PhoneLive = ({ batch, job, warmup }: PhoneLiveProps): ReactNode => {
  const moment = phoneMoment(job, useNow())
  const attempt = job.attempt && job.attempt > 1 ? `Tentativa ${job.attempt} de ${job.maxAttempts ?? phoneRetryDelays.length + 1} · ` : ''
  return (
    <div className="grid gap-6 @xl/main:grid-cols-[13rem_minmax(0,1fr)] @2xl/main:gap-8">
      {/* Em uma coluna só, a imagem vai para o fim: um comentário para aprovar expira em 45 segundos e precisa aparecer antes. */}
      <PhoneScreen device={job.device.name} className="order-last mx-auto w-52 @xl/main:order-none" />
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <PhoneProfile job={job} warmup={warmup} className="size-12" />
          <p className="shrink-0 text-muted-foreground tabular-nums">
            <span className="text-2xl font-semibold text-foreground">{formatDuration(moment.elapsedSeconds)}</span> de {formatDuration(moment.totalSeconds)}
          </p>
        </div>
        <Stages moment={moment} />
        <p role="status" className="flex gap-2.5 text-lg/7 font-medium wrap-anywhere tabular-nums">
          <span className="flex h-7 items-center"><LiveDot active={!batch.stopping} /></span>
          {batch.stopping ? 'Interrompendo a sessão' : attempt + moment.activity}
        </p>
        {job.progress?.pending && <CommentReview batch={batch} job={job} className="rounded-lg bg-muted p-3" />}
        <dl className="grid grid-cols-2 gap-4 border-y py-4 @2xl/main:grid-cols-4">
          <Stat label={moment.videos === 1 ? 'Vídeo visto' : 'Vídeos vistos'} value={formatCount(moment.videos)} />
          <Stat label={moment.likes === 1 ? 'Curtida' : 'Curtidas'} value={formatCount(moment.likes)} />
          <Stat label={moment.comments === 1 ? 'Comentário' : 'Comentários'} value={formatCount(moment.comments)} />
          <Stat label={moment.searches === 1 ? 'Busca' : 'Buscas'} value={formatCount(moment.searches)} />
        </dl>
        <PhoneHistory job={job} live />
      </div>
    </div>
  )
}
