import { CalendarPlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface SoonProps {
  className?: string
}

/** Marca o que já tem lugar na tela e ainda não funciona. */
export const SoonTag = ({ className }: SoonProps): ReactNode => (
  <Badge className={cn('shrink-0 bg-accent text-accent-foreground', className)}>Em breve</Badge>
)

/** Lugar do agendamento de postagens. Quem usa teclado ou leitor de tela também encontra o botão e o aviso. */
export const SchedulePost = ({ className }: SoonProps): ReactNode => (
  <Button
    variant="outline"
    disabled
    focusableWhenDisabled
    className={cn('border-dashed text-muted-foreground shadow-none data-disabled:opacity-100', className)}
  >
    <CalendarPlusIcon data-icon="inline-start" />Agendar postagem<SoonTag />
  </Button>
)
