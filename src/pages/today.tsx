import { CircleCheckIcon, ClockIcon, SmartphoneIcon, UserRoundPlusIcon, UsersRoundIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLoaderData } from 'react-router'
import { LinkButton } from '@/components/link-button'
import { NewPersona } from '@/components/new-persona'
import { Page } from '@/components/page'
import { usePhoneQueue } from '@/components/phone-queue'
import { StartPhoneSession } from '@/components/phone-session'
import { PhoneStatus } from '@/components/phone-status'
import { ScheduleAlert } from '@/components/schedule-alert'
import { Section } from '@/components/section'
import { SchedulePost } from '@/components/soon'
import { DoneRow, PendingRow, ReadyRow, WarningRow } from '@/components/today-rows'
import { Card } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { useRefresh } from '@/hooks/use-refresh'
import { formatWeekday, pluralize } from '@/lib/format'
import { needsAttention, openJob } from '@/lib/iphone'
import { describeWhen } from '@/lib/schedule'
import { needsWarmupToday } from '@/lib/warmup'
import type { TodayScreen } from '@/server/screens'

const TITLE = 'Hoje'

const FirstPersona = (): ReactNode => (
  <Page title={TITLE}>
    <Empty className="min-h-[min(50svh,28rem)]">
      <EmptyHeader>
        <EmptyMedia variant="icon"><UserRoundPlusIcon /></EmptyMedia>
        <EmptyTitle>Crie sua primeira persona</EmptyTitle>
        <EmptyDescription>Informe o @ dela no TikTok e no Instagram. As contas aparecem aqui todo dia em que precisarem aquecer.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent><NewPersona /></EmptyContent>
    </Empty>
  </Page>
)

interface NoAccountsProps {
  allPaused: boolean
}

const NoAccounts = ({ allPaused }: NoAccountsProps): ReactNode => (
  <Page title={TITLE}>
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><UsersRoundIcon /></EmptyMedia>
        <EmptyTitle>{allPaused ? 'Todas as personas com conta estão pausadas.' : 'Ligue uma conta do TikTok ou do Instagram para começar a aquecer.'}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent><LinkButton to="/contas">Ver contas</LinkButton></EmptyContent>
    </Empty>
  </Page>
)

const WarmUp = ({ sessionAccounts, devices }: Pick<TodayScreen, 'sessionAccounts' | 'devices'>): ReactNode => {
  const { active } = usePhoneQueue()
  if (active) return null
  if (devices.length === 0) {
    return <LinkButton to="/aparelhos"><SmartphoneIcon data-icon="inline-start" />Conectar aparelho</LinkButton>
  }
  const selected = sessionAccounts.filter(({ pending, reason }) => pending && !reason).map(({ id }) => id)
  return selected.length > 0
    ? <StartPhoneSession accounts={sessionAccounts} selected={selected} label={`Aquecer ${pluralize(selected.length, 'conta', 'contas')}`} />
    : <StartPhoneSession accounts={sessionAccounts} selected={selected} label="Aquecer contas" variant="outline" />
}

const NextRun = ({ at }: { at: number }): ReactNode => (
  <Link to="/agenda" className="flex items-center gap-1.5 rounded-sm text-sm font-medium text-muted-foreground tabular-nums hover:text-primary">
    <ClockIcon aria-hidden className="size-4" />Automático {describeWhen(at)}
  </Link>
)

export const TodayPage = (): ReactNode => {
  const { rule, warmups, sessionAccounts, devices, hasPersonas, nextRunAt, alert } = useLoaderData<TodayScreen>()
  const { batch, active } = usePhoneQueue()
  useRefresh()
  const current = warmups.filter(({ persona }) => persona.status === 'active')
  if (!hasPersonas) return <FirstPersona />
  if (current.length === 0) return <NoAccounts allPaused={warmups.length > 0} />

  const warned = current.filter(({ assessment }) => assessment.state === 'warning')
  // Quem já está na fila aparece no andamento dela.
  const pending = current.filter((warmup) => needsWarmupToday(warmup) && !openJob(batch, warmup.account.id))
  const done = current
    .filter(({ assessment }) => assessment.doneToday)
    .toSorted((a, b) => (b.sessions[0]?.startedAt ?? 0) - (a.sessions[0]?.startedAt ?? 0))
  const ready = current.filter(({ assessment }) => assessment.state === 'warm')
  const obstacles = new Map(sessionAccounts.map(({ id, reason }) => [id, reason]))
  const queueFirst = batch !== null && needsAttention(batch)

  return (
    <Page title={TITLE} detail={formatWeekday(new Date())} actions={<WarmUp sessionAccounts={sessionAccounts} devices={devices} />}>
      {/* A falha da última fila já aparece no cartão dela, com o botão Retomar. */}
      {alert && !active && (batch === null || alert.batchId !== batch.id) && <ScheduleAlert run={alert} />}
      {queueFirst && <PhoneStatus warmups={warmups} />}
      <div className="grid items-start gap-6 @4xl/main:grid-cols-[minmax(0,1fr)_20rem] @5xl/main:gap-8">
        <div className="@container/list flex min-w-0 flex-col gap-6">
          {warned.length > 0 && (
            <Section title="Com aviso" count={warned.length}>
              <Card className="py-0"><ul className="divide-y">{warned.map((warmup) => <WarningRow key={warmup.account.id} warmup={warmup} rule={rule} />)}</ul></Card>
            </Section>
          )}
          {pending.length > 0 && (
            <Section title="Falta aquecer" count={pending.length} action={nextRunAt !== null && <NextRun at={nextRunAt} />}>
              <Card className="py-0">
                <ul className="divide-y">
                  {pending.map((warmup) => <PendingRow key={warmup.account.id} warmup={warmup} rule={rule} obstacle={obstacles.get(warmup.account.id) ?? ''} />)}
                </ul>
              </Card>
            </Section>
          )}
          {pending.length === 0 && !active && (
            <Card className="flex-row items-center justify-center gap-2.5 px-5 font-medium"><CircleCheckIcon aria-hidden className="size-5 text-success" />Tudo aquecido por hoje</Card>
          )}
          {done.length > 0 && (
            <Section title="Feito hoje" count={done.length}>
              <Card className="py-0"><ul className="divide-y">{done.map((warmup) => <DoneRow key={warmup.account.id} warmup={warmup} rule={rule} />)}</ul></Card>
            </Section>
          )}
          {!queueFirst && <PhoneStatus warmups={warmups} />}
        </div>
        <div className="@container/list min-w-0">
          <Section title="Prontas para postar" count={ready.length}>
            <Card className="gap-0 py-0">
              {ready.length > 0
                ? <ul className="divide-y">{ready.map((warmup) => <ReadyRow key={warmup.account.id} warmup={warmup} rule={rule} />)}</ul>
                : <p className="px-5 py-4 text-muted-foreground">Quando uma conta terminar de aquecer, ela aparece aqui.</p>}
              <div className="border-t p-4"><SchedulePost className="w-full" /></div>
            </Card>
          </Section>
        </div>
      </div>
    </Page>
  )
}
