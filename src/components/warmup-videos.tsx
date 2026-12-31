import { InfoIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatCount, pluralize } from '@/lib/format'

interface WarmupVideosProps {
  complete: number
  partial: number
}

/** Total de vídeos assistidos. Mouse, toque ou teclado abrem a divisão entre vistos até o fim e em parte. */
export const WarmupVideos = ({ complete, partial }: WarmupVideosProps): ReactNode => {
  const label = pluralize(complete + partial, 'vídeo assistido', 'vídeos assistidos')
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={80}
        aria-label={label}
        className="relative inline-flex items-center gap-1.5 rounded-sm text-left outline-none after:absolute after:-inset-x-1 after:-inset-y-2 hover:text-chart-1 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        {label}<InfoIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" aria-label={label} className="w-40">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 tabular-nums">
          <dt className="text-muted-foreground">Até o fim</dt><dd className="text-right font-medium">{formatCount(complete)}</dd>
          <dt className="text-muted-foreground">Em parte</dt><dd className="text-right font-medium">{formatCount(partial)}</dd>
        </dl>
      </PopoverContent>
    </Popover>
  )
}
