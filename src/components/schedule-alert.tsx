import { TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { PendingButton } from '@/components/pending-button'
import { usePhoneQueue } from '@/components/phone-queue'
import { Card } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field'
import { useAction } from '@/hooks/use-action'
import { dismissRunAction, retryRunAction } from '@/lib/actions'
import { type ScheduleRun, describeWhen } from '@/lib/schedule'

const resultOf = ({ status, done, total }: ScheduleRun): string =>
  status === 'missed' ? 'não rodou' : done > 0 ? `terminou com ${done} de ${total} contas` : 'falhou'

interface ScheduleAlertProps {
  run: ScheduleRun
}

/** O último aquecimento automático que não deu certo, com o motivo e um jeito de rodar agora. */
export const ScheduleAlert = ({ run }: ScheduleAlertProps): ReactNode => {
  const { active } = usePhoneQueue()
  const retry = useAction(() => retryRunAction(run.id))
  const dismiss = useAction(() => dismissRunAction(run.id))
  const error = retry.error ?? dismiss.error
  return (
    <Card role="status" className="gap-2 px-4 py-3 @xl/main:px-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <TriangleAlertIcon aria-hidden className="size-5 shrink-0 self-start text-attention @xl/main:self-center" />
        <div className="min-w-0 flex-[1_1_16rem]">
          <p className="font-semibold text-pretty tabular-nums">O aquecimento de {describeWhen(run.dueAt)} {resultOf(run)}</p>
          <p className="text-pretty wrap-anywhere text-muted-foreground">{run.detail}</p>
        </div>
        <div className="flex gap-2">
          <PendingButton variant="ghost" pending={dismiss.pending} onClick={dismiss.run}>Dispensar</PendingButton>
          <PendingButton variant="outline" pending={retry.pending} disabled={active} onClick={retry.run}>Rodar agora</PendingButton>
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </Card>
  )
}
