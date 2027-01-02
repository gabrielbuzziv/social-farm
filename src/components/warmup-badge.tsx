import { CircleDashedIcon, FlameIcon, type LucideIcon, SnowflakeIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { type WarmupState, warmupLabels } from '@/lib/warmup'

interface StateLook {
  Icon: LucideIcon
  className: string
}

const looks: Record<WarmupState, StateLook> = {
  not_started: { Icon: CircleDashedIcon, className: 'bg-muted text-muted-foreground' },
  warming: { Icon: FlameIcon, className: 'bg-orange-50 text-warm dark:bg-warm/15' },
  warm: { Icon: FlameIcon, className: 'bg-emerald-50 text-success dark:bg-success/15 [&>svg]:fill-current' },
  cooled: { Icon: SnowflakeIcon, className: 'bg-sky-50 text-cold dark:bg-cold/15' },
  warning: { Icon: TriangleAlertIcon, className: 'bg-destructive/10 text-destructive' },
}

interface WarmupBadgeProps {
  state: WarmupState
  className?: string
}

export const WarmupBadge = ({ state, className }: WarmupBadgeProps): ReactNode => {
  const { Icon, className: look } = looks[state]
  return <Badge className={cn(look, className)}><Icon data-icon="inline-start" />{warmupLabels[state]}</Badge>
}
