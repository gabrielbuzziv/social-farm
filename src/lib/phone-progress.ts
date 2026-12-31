import type { PhoneJob, PhoneProgress } from '@/lib/iphone'

/** Etapas de cada conta, na ordem em que acontecem. */
export type PhoneStage = 'profile' | 'browse' | 'check'

export interface PhoneMoment {
  stage: PhoneStage
  /** O que o agente está fazendo agora. */
  activity: string
  elapsedSeconds: number
  totalSeconds: number
  videos: number
  likes: number
  comments: number
  searches: number
}

/** Resume o que o aparelho está fazendo no instante `now`, em milissegundos. */
export const phoneMoment = ({ minutes, progress, failures }: PhoneJob, now: number): PhoneMoment => {
  const totalSeconds = minutes * 60
  const started = progress?.started ?? 0
  // Ao retomar, o tempo já feito aparece mesmo antes de o perfil ser confirmado de novo.
  const elapsedSeconds = started ? Math.min(totalSeconds, Math.max(0, Math.floor((now - started) / 1000))) : progress?.elapsed ?? 0
  const stage = !started ? 'profile' : elapsedSeconds < totalSeconds ? 'browse' : 'check'
  const event = progress?.events.at(-1)
  const last = event && event.at > (failures?.at(-1)?.at ?? 0) ? event : undefined
  // O último vídeo continua como evento mais recente até o agente reabrir o TikTok.
  const browsingEnded = stage === 'check' && last !== undefined && last.at < started + totalSeconds * 1000
  return {
    stage,
    activity: progress?.issue?.message ?? (browsingEnded ? 'Encerrando a navegação' : last?.message ?? 'Preparando a sessão'),
    elapsedSeconds,
    totalSeconds,
    videos: progress?.videos?.length ?? 0,
    likes: progress?.likes.length ?? 0,
    comments: progress?.comments.filter(({ posted }) => posted).length ?? 0,
    searches: progress?.searches.length ?? 0,
  }
}

/** Quanto a ponte espera por uma resposta, em `scripts/iphone-session.mjs`. */
const APPROVAL_MS = 45_000

/** Segundos até o comentário sugerido expirar. O pedido de aprovação é sempre o último evento. */
export const approvalSecondsLeft = ({ events }: PhoneProgress, now: number): number =>
  Math.max(0, Math.ceil(((events.at(-1)?.at ?? 0) + APPROVAL_MS - now) / 1000))

/** Mais recente primeiro. Um vídeo longo é visto em partes e viraria várias linhas iguais. */
export const recentActivity = (events: PhoneProgress['events']): PhoneProgress['events'] =>
  events.filter(({ message }, index) => message !== events[index - 1]?.message).toReversed()
