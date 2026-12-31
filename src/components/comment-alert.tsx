import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { CommentReview } from '@/components/comment-review'
import { usePhoneQueue } from '@/components/phone-queue'
import { accountLabel } from '@/lib/format'

/** Leva o pedido de aprovação às outras telas, porque ele expira em 45 segundos. A tela Hoje já mostra a fila inteira. */
export const CommentAlert = (): ReactNode => {
  const { batch, active } = usePhoneQueue()
  const { pathname } = useLocation()
  const job = active && pathname !== '/' ? batch?.jobs.find(({ status, progress }) => status === 'running' && progress?.pending) : undefined
  if (!batch || !job) return null
  return (
    <section
      aria-label="Comentário para aprovar"
      className="fixed inset-x-3 bottom-3 z-40 flex animate-in flex-col gap-3 rounded-2xl bg-card p-4 text-sm text-card-foreground shadow-dialog ring-1 ring-foreground/10 duration-200 fade-in-0 slide-in-from-bottom-2 sm:left-auto sm:w-96"
    >
      <h2 className="font-semibold wrap-anywhere">{accountLabel(job)} quer comentar</h2>
      <CommentReview batch={batch} job={job} />
    </section>
  )
}
