import { ChartNoAxesColumnIcon, EyeIcon, HeartIcon, UsersRoundIcon, VideoIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLoaderData, useSearchParams } from 'react-router'
import { SegmentedFilter, SelectFilter } from '@/components/filters'
import { LinkButton } from '@/components/link-button'
import { Page } from '@/components/page'
import { PersonaCard } from '@/components/persona-card'
import { Section } from '@/components/section'
import { StatCard, StatGroup } from '@/components/stat'
import { SyncButton } from '@/components/sync-button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { VideoCard } from '@/components/video-card'
import { periodOptions, personaSortOptions, pickOption, readPeriod, sortOverviews } from '@/lib/filters'
import { formatCount, formatPercent } from '@/lib/format'
import { summarize, timesMedian } from '@/lib/metrics'
import type { PersonaOverview } from '@/server/overview'
import type { PerformanceScreen } from '@/server/screens'

const TITLE = 'Desempenho'
const TOP_VIDEOS = 6

const NoAccounts = (): ReactNode => (
  <Page title={TITLE}>
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon"><ChartNoAxesColumnIcon /></EmptyMedia>
        <EmptyTitle>Ligue uma conta do TikTok para acompanhar seguidores, views e engajamento.</EmptyTitle>
      </EmptyHeader>
      <EmptyContent><LinkButton to="/contas">Ver contas</LinkButton></EmptyContent>
    </Empty>
  </Page>
)

interface TopVideosProps {
  overviews: PersonaOverview[]
}

const TopVideos = ({ overviews }: TopVideosProps): ReactNode => {
  const top = overviews
    .flatMap(({ persona, videos, periodVideos }) => periodVideos.map((video) => ({
      video,
      owner: persona.name,
      accountVideos: videos.filter(({ accountId }) => accountId === video.accountId),
    })))
    .toSorted((a, b) => b.video.views - a.video.views)
    .slice(0, TOP_VIDEOS)
  if (top.length === 0) return null
  return (
    <Section title="Vídeos com mais views">
      <div className="grid grid-cols-2 gap-3 @xl/main:grid-cols-3 @5xl/main:grid-cols-6">
        {top.map(({ video, owner, accountVideos }) => (
          <VideoCard key={video.id} video={video} owner={owner} times={timesMedian(video, accountVideos)} />
        ))}
      </div>
    </Section>
  )
}

export const PerformancePage = (): ReactNode => {
  const { overviews: unsorted } = useLoaderData<PerformanceScreen>()
  const [params] = useSearchParams()
  const period = readPeriod(params)
  const sort = pickOption(params, 'ordem', personaSortOptions, 'nome')
  const overviews = sortOverviews(unsorted, sort)
  if (overviews.length === 0) return <NoAccounts />

  const accounts = overviews.flatMap((overview) => overview.accounts).filter(({ platform }) => platform === 'tiktok')
  const total = summarize(overviews.flatMap(({ periodVideos }) => periodVideos))
  const followers = accounts.reduce((sum, account) => sum + (account.followers ?? 0), 0)

  return (
    <Page
      title={TITLE}
      actions={<SyncButton accounts={accounts} />}
      period={<SegmentedFilter name="dias" label="Período" value={period} options={periodOptions} />}
    >
      <StatGroup overview>
        <StatCard icon={UsersRoundIcon} label="Seguidores" value={formatCount(followers)} />
        <StatCard icon={VideoIcon} label="Vídeos postados" value={formatCount(total.posts)} />
        <StatCard icon={EyeIcon} label="Views nos vídeos" value={formatCount(total.views)} />
        <StatCard icon={HeartIcon} label="Engajamento" value={formatPercent(total.engagement)} />
      </StatGroup>
      <Section
        title="Personas"
        count={overviews.length}
        action={<SelectFilter name="ordem" label="Ordenar personas" value={sort} options={personaSortOptions} />}
      >
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17.75rem),1fr))] gap-4">
          {overviews.map((overview) => <PersonaCard key={overview.persona.id} overview={overview} period={period} />)}
        </div>
      </Section>
      <TopVideos overviews={overviews} />
    </Page>
  )
}
