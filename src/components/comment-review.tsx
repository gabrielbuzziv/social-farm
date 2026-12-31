import type { ReactNode } from 'react'
import { usePhoneQueue } from '@/components/phone-queue'
import { Button } from '@/components/ui/button'
import { useNow } from '@/hooks/use-now'
import type { PhoneBatch, PhoneJob } from '@/lib/iphone'
import { approvalSecondsLeft } from '@/lib/phone-progress'
import { cn } from '@/lib/utils'

interface CommentReviewProps {
  batch: PhoneBatch
  job: PhoneJob
  className?: string
}

/** Nenhum comentário sai sem a aprovação de quem está no painel. */
export const CommentReview = ({ batch, job: { progress }, className }: CommentReviewProps): ReactNode => {
  const { busy, send } = usePhoneQueue()
  const now = useNow()
  const suggestion = progress?.pending
  if (!suggestion) return null
  const disabled = busy || batch.stopping
  const secondsLeft = approvalSecondsLeft(progress, now)
  const answer = (action: 'approve' | 'skip'): void => void send({ action, id: batch.id, suggestion: suggestion.id })
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div role="status" className="flex flex-col gap-1">
        <p className="text-muted-foreground">{suggestion.autor} · {suggestion.legenda}</p>
        <blockquote className="font-medium">{suggestion.comentario}</blockquote>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => answer('approve')}>Aprovar e publicar</Button>
        <Button variant="outline" disabled={disabled} onClick={() => answer('skip')}>Ignorar</Button>
        {secondsLeft > 0 && <span role="timer" className="ml-1 text-muted-foreground tabular-nums">Expira em {secondsLeft} s</span>}
      </div>
    </div>
  )
}
