import { type ReactNode, useId } from 'react'

interface SectionProps {
  title: string
  count?: number
  action?: ReactNode
  children: ReactNode
}

/** Parte de uma página, com título e, se ajudar, quantos itens tem. */
export const Section = ({ title, count, action, children }: SectionProps): ReactNode => {
  const id = useId()
  return (
    <section aria-labelledby={id} className="min-w-0">
      <div className="mb-3 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h2 id={id} className="section-title flex items-center gap-2">
          {title}
          {count !== undefined && <span className="rounded-md bg-foreground/[0.055] px-1.5 py-0.5 font-sans text-xs font-semibold tracking-normal text-muted-foreground tabular-nums">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}
