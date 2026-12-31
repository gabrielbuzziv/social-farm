import { ArrowLeftIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { LinkButton } from '@/components/link-button'
import { type PageLink, useListOrigin } from '@/components/list-origin'
import {
  Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { cn } from '@/lib/utils'

interface PageProps {
  title: string
  /** Complemento curto ao lado do título, como a data. */
  detail?: string
  /** Título da aba do navegador, quando o da página não basta. */
  tabTitle?: string
  /** Com a lista de origem, o título vira caminho e o h1 fica no perfil. */
  parent?: PageLink
  actions?: ReactNode
  period?: ReactNode
  children: ReactNode
}

export const Page = ({ title, detail, tabTitle = `${title} · Social Farm`, parent, actions, period, children }: PageProps): ReactNode => {
  const back = useListOrigin(parent)
  return (
    <div className="@container/main mx-auto flex w-full max-w-[90rem] flex-col gap-5 px-3 pt-5 pb-10 min-[360px]:px-4 sm:gap-6 sm:px-6 sm:pt-7 lg:px-8 2xl:px-10">
      <title>{tabTitle}</title>
      <header className="flex min-h-10 flex-wrap items-center gap-3 @3xl/main:gap-x-5">
        {back ? (
          <>
            <LinkButton to={back.href} variant="outline" size="icon" aria-label={`Voltar para ${back.label}`}><ArrowLeftIcon aria-hidden /></LinkButton>
            <Breadcrumb className="min-w-0 flex-[1_1_8rem]">
              <BreadcrumbList className="flex-nowrap font-medium">
                <BreadcrumbItem className="shrink-0"><BreadcrumbLink render={<Link to={back.href} />}>{back.label}</BreadcrumbLink></BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem className="min-w-0"><BreadcrumbPage className="truncate font-semibold">{title}</BreadcrumbPage></BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h1 className="font-heading text-[22px] leading-tight font-bold tracking-[-0.035em] @xl/main:text-[26px]">{title}</h1>
            {detail && <p className="text-[15px] text-muted-foreground tabular-nums">{detail}</p>}
          </div>
        )}
        {period && <div className="order-last w-full @2xl/main:order-none @2xl/main:w-auto">{period}</div>}
        {actions && (
          <div className={cn(
            'ml-auto flex flex-wrap items-center gap-2 empty:hidden @xl/main:gap-2.5',
            !back && '@max-md/main:w-full @max-md/main:*:flex-auto',
          )}>
            {actions}
          </div>
        )}
      </header>
      {children}
    </div>
  )
}
