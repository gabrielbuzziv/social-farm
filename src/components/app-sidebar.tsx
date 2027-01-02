import {
  ArrowUpRightIcon, CalendarDaysIcon, ChartNoAxesColumnIcon, CheckIcon, ListChecksIcon, type LucideIcon, MenuIcon, PlusIcon,
  SmartphoneIcon, UsersRoundIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { LiveDot } from '@/components/live-dot'
import { NewPersona } from '@/components/new-persona'
import { usePhoneQueue } from '@/components/phone-queue'
import { Portrait } from '@/components/portrait'
import { SoonTag } from '@/components/soon'
import { useSync } from '@/components/sync-provider'
import { Button } from '@/components/ui/button'
import { ThemeButton } from '@/components/theme-button'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar'
import { UpdateButton } from '@/components/update-button'
import { WarmupRing } from '@/components/warmup-ring'
import mark from '@/icon.svg'
import { cn } from '@/lib/utils'
import courseIcon from '@/saas-do-zero-a-escala.png'
import type { NavPersona, Navigation } from '@/server/navigation'

const summarize = ({ paused, warmup }: NavPersona): string =>
  paused ? 'Pausada' : (warmup?.summary ?? 'Sem conta ligada')

interface PersonaItemProps {
  persona: NavPersona
}

const PersonaItem = ({ persona }: PersonaItemProps): ReactNode => {
  const { id, name, portrait, paused, hasMetrics, accountIds, warmup } = persona
  const { pathname } = useLocation()
  const [params] = useSearchParams()
  const period = params.get('dias')
  const { setOpenMobile } = useSidebar()
  const { syncing } = useSync()

  const home = `/personas/${id}`
  const active = pathname === home || pathname === `${home}/desempenho`
  // Trocar de persona mantém o assunto da tela: quem compara desempenho continua em desempenho, no mesmo período.
  const comparing = hasMetrics && /^\/personas\/\d+\/desempenho$/.test(pathname)
  const href = comparing ? `${home}/desempenho${period ? `?dias=${period}` : ''}` : home
  const summary = accountIds.some((accountId) => syncing.has(accountId)) ? 'Lendo o TikTok…' : summarize(persona)

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="lg"
        className="gap-2.5 px-2"
        isActive={active}
        tooltip={`${name}: ${summary}`}
        render={<Link to={href} aria-current={active ? 'page' : undefined} onClick={() => setOpenMobile(false)} />}
      >
        <WarmupRing warmup={paused ? null : warmup} className={cn('size-9', paused && 'opacity-60 grayscale dark:opacity-90')}>
          <Portrait personaId={id} name={name} file={portrait} />
        </WarmupRing>
        <span className="grid min-w-0 flex-1 gap-0.5 leading-tight">
          <span title={name} className="truncate text-sm font-semibold">{name}</span>
          <span className="flex items-center justify-between gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
            <span className="truncate">{summary}</span>
            {warmup?.doneToday && !paused && (
              <span title="Já aqueceu hoje"><CheckIcon aria-hidden className="size-3.5! text-success" /><span className="sr-only">Já aqueceu hoje</span></span>
            )}
          </span>
        </span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

interface PageItem {
  href: string
  label: string
  Icon: LucideIcon
  /** O que o selo ao lado diz, também para quem vê a barra recolhida. */
  status?: string
  badge?: ReactNode
}

interface PageLinkProps {
  page: PageItem
}

const PageLink = ({ page: { href, label, Icon, status, badge } }: PageLinkProps): ReactNode => {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={pathname === href}
        tooltip={status ? `${label}: ${status}` : label}
        render={<Link to={href} aria-current={pathname === href ? 'page' : undefined} onClick={() => setOpenMobile(false)} />}
      >
        <Icon aria-hidden />
        <span className="flex flex-1 items-center justify-between gap-1">{label}{badge}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

const PendingTag = ({ children }: { children: ReactNode }): ReactNode => (
  <span className="flex items-center gap-1.5 rounded-full bg-orange-50 px-2 py-0.5 text-xs font-semibold text-warm tabular-nums dark:bg-warm/15">{children}</span>
)

/** Com a fila rodando, o andamento dela. Parada, quantas contas ainda falta aquecer. */
const useTodayStatus = (pendingToday: number): Pick<PageItem, 'status' | 'badge'> => {
  const { batch, active, completed } = usePhoneQueue()
  if (batch && active) {
    const progress = `${completed} de ${batch.jobs.length}`
    return { status: `aquecendo, ${progress}`, badge: <PendingTag><LiveDot active={!batch.stopping} /><span className="sr-only">Aquecendo, </span>{progress}</PendingTag> }
  }
  if (pendingToday === 0) return {}
  const pending = pendingToday === 1 ? 'falta 1' : `faltam ${pendingToday}`
  return { status: `${pending} hoje`, badge: <PendingTag>{pending}</PendingTag> }
}

const Brand = (): ReactNode => (
  <Link to="/" className="inline-flex shrink-0 items-center gap-2.5 rounded-md font-heading text-lg font-bold tracking-tight text-foreground">
    <img src={mark} alt="" width="28" height="28" />
    Social Farm
  </Link>
)

const course = {
  title: 'SaaS do Zero à Escala',
  highlight: '883 alunos · 44 aulas',
  href: 'https://gabrielbuzzi.com/aplicativos?utm_source=social_farm&utm_medium=referral&utm_campaign=saas_do_zero_a_escala&utm_content=app',
}

const CoursePromo = (): ReactNode => (
  <SidebarMenuButton
    className="h-auto gap-2.5 rounded-xl bg-muted/70 p-3 text-foreground md:h-auto"
    tooltip={`${course.title} · ${course.highlight}`}
    render={<a href={course.href} target="_blank" rel="noopener noreferrer" />}
  >
    <img src={courseIcon} width="40" height="40" alt="" className="shrink-0" />
    <span className="grid gap-0.5 leading-tight">
      <span className="font-bold whitespace-normal">{course.title}</span>
      <span className="text-[13px] font-normal whitespace-normal text-muted-foreground">{course.highlight}</span>
      <span className="mt-1 flex items-center gap-1 text-[13px] text-accent-foreground">
        Conhecer o curso <ArrowUpRightIcon aria-hidden className="size-3.5!" />
        <span className="sr-only">(abre em nova aba)</span>
      </span>
    </span>
  </SidebarMenuButton>
)

interface AppSidebarProps {
  navigation: Navigation
}

export const AppSidebar = ({ navigation: { personas, pendingToday } }: AppSidebarProps): ReactNode => {
  const { open, openMobile, setOpenMobile, toggleSidebar } = useSidebar()
  const pages: PageItem[] = [
    { href: '/', label: 'Hoje', Icon: ListChecksIcon, ...useTodayStatus(pendingToday) },
    { href: '/contas', label: 'Contas', Icon: UsersRoundIcon },
    { href: '/agenda', label: 'Agenda', Icon: CalendarDaysIcon, status: 'em breve', badge: <SoonTag /> },
    { href: '/desempenho', label: 'Desempenho', Icon: ChartNoAxesColumnIcon },
    { href: '/aparelhos', label: 'Aparelhos', Icon: SmartphoneIcon },
  ]
  return (
    <>
      <header className="flex h-15 items-center justify-between border-b bg-sidebar pr-2 pl-4 md:hidden">
        <Brand />
        <Button variant="ghost" size="icon-lg" aria-label="Menu" aria-expanded={openMobile} onClick={toggleSidebar}>
          <MenuIcon aria-hidden className="size-5" />
        </Button>
      </header>
      <Sidebar collapsible="icon">
        <SidebarHeader className="hidden h-19 shrink-0 flex-row items-center justify-between overflow-hidden px-5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 md:flex">
          {open && <Brand />}
          <SidebarTrigger aria-expanded={open} className="text-muted-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted [&_svg]:size-[18px]" />
        </SidebarHeader>
        <SidebarContent className="px-3 pb-4">
          <SidebarGroup className="p-0">
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {pages.map((page) => <PageLink key={page.href} page={page} />)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarGroup className="mt-4 border-t border-sidebar-border px-0 pt-4 pb-0">
            <SidebarGroupLabel className="mb-1 px-3 text-xs font-semibold text-muted-foreground group-data-[collapsible=icon]:mb-0">Personas</SidebarGroupLabel>
            <NewPersona
              onCreated={() => setOpenMobile(false)}
              trigger={
                <SidebarGroupAction className="top-4 right-1 w-8 text-muted-foreground after:-inset-1 md:after:block" aria-label="Nova persona" title="Nova persona">
                  <PlusIcon />
                </SidebarGroupAction>
              }
            />
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {personas.map((persona) => <PersonaItem key={persona.id} persona={persona} />)}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="shrink-0 border-t border-sidebar-border px-3 pt-3 pb-2">
          <CoursePromo />
          <ThemeButton />
          <UpdateButton />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
    </>
  )
}
