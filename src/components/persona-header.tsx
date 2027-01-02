import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import { PersonaActions } from '@/components/persona-actions'
import { Portrait } from '@/components/portrait'
import { Badge } from '@/components/ui/badge'
import type { Persona } from '@/lib/types'
import { cn } from '@/lib/utils'

interface PersonaHeaderProps {
  persona: Persona
  portrait: string | null
  /** A aba de desempenho depende de uma conta do TikTok. */
  hasMetrics: boolean
}

/** Cabeçalho igual nas duas páginas da persona, com as abas que levam de uma à outra. */
export const PersonaHeader = ({ persona, portrait, hasMetrics }: PersonaHeaderProps): ReactNode => {
  const { pathname } = useLocation()
  const home = `/personas/${persona.id}`
  const tabs = [{ href: home, label: 'Contas' }, { href: `${home}/desempenho`, label: 'Desempenho' }]
  return (
    <div className={cn('panel flex flex-col gap-3 px-4 pt-4 @xl/main:px-5', !hasMetrics && 'pb-4')}>
      <div className="flex items-center gap-3 @xl/main:gap-4">
        <div className={cn('h-16 w-13 shrink-0 overflow-hidden rounded-xl', persona.status === 'paused' && 'opacity-70 grayscale dark:opacity-90')}>
          <Portrait personaId={persona.id} name={persona.name} file={portrait} className="rounded-xl" />
        </div>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
          <h1 className="font-heading text-xl leading-tight font-bold tracking-[-0.03em] wrap-anywhere @xl/main:text-2xl">{persona.name}</h1>
          {persona.status === 'paused' && <Badge variant="secondary">Pausada</Badge>}
        </div>
        <PersonaActions persona={persona} />
      </div>
      {hasMetrics && (
        <nav aria-label={`Páginas de ${persona.name}`} className="flex gap-6 border-t">
          {tabs.map(({ href, label }) => (
            <Link
              key={href}
              to={href}
              aria-current={href === pathname ? 'page' : undefined}
              className={cn(
                'relative flex h-11 items-center text-sm font-semibold text-muted-foreground transition-colors duration-150 hover:text-primary',
                href === pathname && 'text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary',
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  )
}
