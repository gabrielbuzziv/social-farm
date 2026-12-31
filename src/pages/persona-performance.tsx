import { VideoIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, useLoaderData, useSearchParams } from 'react-router'
import { SegmentedFilter, SelectFilter } from '@/components/filters'
import { Page } from '@/components/page'
import { PersonaHeader } from '@/components/persona-header'
import { PostingStrip } from '@/components/posting-strip'
import { Section } from '@/components/section'
import { StatCard, StatGroup } from '@/components/stat'
import { SyncButton } from '@/components/sync-button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { VideoCard } from '@/components/video-card'
import { ViewsChart } from '@/components/views-chart'
import { periodOptions, pickOption, readPeriod, videoSortOptions } from '@/lib/filters'
import { formatCount, formatLastPost, formatPercent } from '@/lib/format'
import { engagementOf, postingDays, timesMedian } from '@/lib/metrics'
import type { Video } from '@/lib/types'
import type { PersonaOverview } from '@/server/overview'
import type { PersonaPerformanceScreen } from '@/server/screens'

const STRIP_DAYS = 56

const videoRank: Record<string, (video: Video) => number> = {
  recentes: ({ postedAt }) => postedAt,
  views: ({ views }) => views,
  engajamento: (video) => engagementOf(video) ?? 0,
}

interface VideosProps {
  overview: PersonaOverview
  sort: string
}

const Videos = ({ overview, sort }: VideosProps): ReactNode => {
  const { videos, periodVideos } = overview
  const rank = videoRank[sort] ?? (({ postedAt }: Video): number => postedAt)
  const videosByAccount = Map.groupBy(videos, ({ accountId }) => accountId)
  return (
    <Section
      title="Vídeos"
      action={periodVideos.length > 1 && <SelectFilter name="videos" label="Ordenar vídeos" value={sort} options={videoSortOptions} />}
    >
      {periodVideos.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><VideoIcon /></EmptyMedia>
            <EmptyTitle>{videos.length > 0 ? 'Nenhum vídeo postado neste período.' : 'Nenhum vídeo lido desta conta ainda.'}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(calc(50%-0.375rem),11.5rem),1fr))] gap-3">
          {periodVideos.toSorted((a, b) => rank(b) - rank(a)).map((video) => (
            <VideoCard key={video.id} video={video} times={timesMedian(video, videosByAccount.get(video.accountId) ?? [])} />
          ))}
        </div>
      )}
    </Section>
  )
}

export const PersonaPerformancePage = (): ReactNode => {
  const { overview } = useLoaderData<PersonaPerformanceScreen>()
  const [params] = useSearchParams()
  const period = readPeriod(params)
  const { persona, accounts, videos, periodVideos, summary, followers, growth, lastPostedAt, portrait } = overview
  // Sem conta do TikTok não há números; quem desligou a última cai nas contas.
  if (!accounts.some(({ platform }) => platform === 'tiktok')) return <Navigate to={`/personas/${persona.id}`} replace />

  return (
    <Page
      title={persona.name}
      tabTitle={`${persona.name} · Desempenho · Social Farm`}
      parent={{ href: `/desempenho?dias=${period}`, label: 'Desempenho' }}
      actions={<SyncButton accounts={accounts} compact />}
    >
      <PersonaHeader persona={persona} portrait={portrait} hasMetrics />
      <div className="@container/metrics flex min-w-0 flex-col gap-4">
        <SegmentedFilter name="dias" label="Período" value={period} options={periodOptions} />
        <StatGroup className="@md/metrics:grid-cols-3 @xl/metrics:grid-cols-5">
          <StatCard label="Seguidores" value={formatCount(followers)} change={growth} />
          <StatCard label="Vídeos postados" value={formatCount(summary.posts)} />
          <StatCard label="Views nos vídeos" value={formatCount(summary.views)} />
          <StatCard label="Mediana por vídeo" value={formatCount(summary.medianViews)} />
          <StatCard label="Engajamento" value={formatPercent(summary.engagement)} />
        </StatGroup>
        {periodVideos.length > 1 && summary.medianViews !== null && <ViewsChart videos={periodVideos} median={summary.medianViews} />}
        <Card>
          <CardHeader>
            <CardTitle><h2>Postagens nas últimas 8 semanas</h2></CardTitle>
            <CardAction className="text-muted-foreground">{formatLastPost(lastPostedAt)}</CardAction>
          </CardHeader>
          <CardContent><PostingStrip days={postingDays(videos, STRIP_DAYS)} className="h-10" /></CardContent>
        </Card>
      </div>
      <Videos overview={overview} sort={pickOption(params, 'videos', videoSortOptions, 'recentes')} />
    </Page>
  )
}
