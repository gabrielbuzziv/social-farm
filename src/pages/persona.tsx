import { UsersRoundIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLoaderData } from 'react-router'
import { AccountCard } from '@/components/account-card'
import { LinkAccount } from '@/components/link-account'
import { Page } from '@/components/page'
import { PersonaHeader } from '@/components/persona-header'
import { PhotoGallery } from '@/components/photo-gallery'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { WarmupHistory } from '@/components/warmup-history'
import { cn } from '@/lib/utils'
import type { PersonaScreen } from '@/server/screens'

export const PersonaPage = (): ReactNode => {
  const { persona, portrait, photos, rule, warmups, sessionAccounts, devices } = useLoaderData<PersonaScreen>()
  const empty = warmups.length === 0
  return (
    <Page
      title={persona.name}
      parent={{ href: '/contas', label: 'Contas' }}
      actions={!empty && <LinkAccount persona={persona} devices={devices} />}
    >
      <PersonaHeader persona={persona} portrait={portrait} hasMetrics={warmups.some(({ account }) => account.platform === 'tiktok')} />
      <div className="grid items-start gap-6 @4xl/main:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="@container/list flex min-w-0 flex-col gap-6">
          {empty ? (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon"><UsersRoundIcon /></EmptyMedia>
                <EmptyTitle>Ligue a conta do TikTok ou do Instagram de {persona.name}.</EmptyTitle>
              </EmptyHeader>
              <EmptyContent><LinkAccount persona={persona} devices={devices} variant="default" /></EmptyContent>
            </Empty>
          ) : (
            <>
              <div className={cn('grid gap-x-4 gap-y-5', warmups.length > 1 && '@xl/list:grid-cols-2')}>
                {warmups.map((warmup) => (
                  <AccountCard key={warmup.account.id} warmup={warmup} rule={rule} devices={devices} sessionAccounts={sessionAccounts} />
                ))}
              </div>
              <WarmupHistory warmups={warmups} />
            </>
          )}
        </div>
        <aside className="grid min-w-0 items-start gap-4 @2xl/main:grid-cols-2 @4xl/main:grid-cols-1">
          {persona.about && (
            <Card>
              <CardHeader><CardTitle><h2>Quem é</h2></CardTitle></CardHeader>
              <CardContent><p className="leading-relaxed whitespace-pre-line">{persona.about}</p></CardContent>
            </Card>
          )}
          <PhotoGallery personaId={persona.id} photos={photos} />
        </aside>
      </div>
    </Page>
  )
}
