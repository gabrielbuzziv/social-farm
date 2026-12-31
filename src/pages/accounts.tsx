import { UserRoundPlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useLoaderData, useSearchParams } from 'react-router'
import { AccountRow } from '@/components/account-row'
import { ChipFilter } from '@/components/filters'
import { LinkAccount } from '@/components/link-account'
import { NewPersona } from '@/components/new-persona'
import { Page } from '@/components/page'
import { Portrait } from '@/components/portrait'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { EditWarmupRule } from '@/components/warmup-rule'
import { inStage, readStage, stageOptions } from '@/lib/filters'
import { cn } from '@/lib/utils'
import type { AccountsScreen, PersonaAccounts } from '@/server/screens'

const TITLE = 'Contas'

interface PersonaGroupProps extends Pick<AccountsScreen, 'rule' | 'devices'> {
  group: PersonaAccounts
}

const PersonaGroup = ({ group: { persona, portrait, warmups }, rule, devices }: PersonaGroupProps): ReactNode => {
  const paused = persona.status === 'paused'
  return (
    <Card className="grid gap-0 py-0 @4xl/main:grid-cols-[14rem_minmax(0,1fr)] @5xl/main:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="flex min-w-0 items-center gap-3 self-start px-4 py-3 @xl/main:px-5">
        <span className={cn('size-10 shrink-0 overflow-hidden rounded-lg', paused && 'opacity-70 grayscale')}>
          <Portrait personaId={persona.id} name={persona.name} file={portrait} className="rounded-lg" />
        </span>
        <div className="flex min-w-0 flex-col items-start">
          <div className="flex max-w-full items-center gap-2">
            <h2 className="truncate text-[15px] leading-[22px] font-semibold tracking-[-0.015em]">
              <Link to={`/personas/${persona.id}`} title={persona.name} className="transition-colors duration-150 hover:text-primary">{persona.name}</Link>
            </h2>
            {paused && <Badge variant="secondary" className="shrink-0">Pausada</Badge>}
          </div>
          {/* A área de toque cresce para baixo e para os lados, sem cobrir o nome. */}
          <LinkAccount
            persona={persona}
            devices={devices}
            variant="link"
            className={cn(
              '-ml-1 h-[18px] gap-1 rounded-sm px-0 text-[13px] after:-inset-x-2 after:top-0 after:-bottom-3 has-data-[icon=inline-start]:pl-0 md:h-[18px] [&_svg:not([class*="size-"])]:size-3.5',
              warmups.length > 0 && 'text-muted-foreground hover:text-primary',
            )}
          />
        </div>
      </div>
      {warmups.length > 0 && (
        <ul className="divide-y border-t @4xl/main:border-t-0 @4xl/main:border-l">
          {warmups.map((warmup) => <AccountRow key={warmup.account.id} warmup={warmup} rule={rule} devices={devices} />)}
        </ul>
      )}
    </Card>
  )
}

export const AccountsPage = (): ReactNode => {
  const { rule, personas, devices } = useLoaderData<AccountsScreen>()
  const [params] = useSearchParams()
  const options = stageOptions(personas.flatMap(({ warmups }) => warmups))
  const stage = readStage(params, options)
  const filtered = stage !== options[0]?.value
  const groups = personas
    .map((group) => ({ ...group, warmups: group.warmups.filter((warmup) => inStage(warmup, stage)) }))
    .filter(({ warmups }) => !filtered || warmups.length > 0)

  return (
    <Page title={TITLE} actions={personas.length > 0 && <><EditWarmupRule rule={rule} /><NewPersona /></>}>
      {personas.length === 0 ? (
        <Empty className="min-h-[min(50svh,28rem)]">
          <EmptyHeader>
            <EmptyMedia variant="icon"><UserRoundPlusIcon /></EmptyMedia>
            <EmptyTitle>Crie uma persona para reunir as contas dela.</EmptyTitle>
          </EmptyHeader>
          <EmptyContent><NewPersona /></EmptyContent>
        </Empty>
      ) : (
        <>
          {/* Com uma situação só, o filtro não separa nada. */}
          {options.length > 2 && <ChipFilter name="situacao" label="Situação" value={stage} options={options} />}
          <div className="flex flex-col gap-3">
            {groups.map((group) => <PersonaGroup key={group.persona.id} group={group} rule={rule} devices={devices} />)}
          </div>
        </>
      )}
    </Page>
  )
}
