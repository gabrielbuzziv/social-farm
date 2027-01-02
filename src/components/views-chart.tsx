import type { ReactElement, ReactNode } from 'react'
import { Bar, type BarShapeProps, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { type ChartConfig, ChartContainer, ChartTooltip } from '@/components/ui/chart'
import { formatCount, formatPostDate, videoUrl } from '@/lib/format'
import { CEILING_TIMES_MEDIAN, axisTicks, chartCeiling } from '@/lib/metrics'
import type { Video } from '@/lib/types'

const config = { views: { label: 'Views', color: 'var(--chart-1)' } } satisfies ChartConfig

interface Point {
  video: Video
  /** Views até o topo do gráfico. O que passa disso ganha um corte na barra. */
  height: number
  clipped: boolean
}

const VideoBar = ({ x, y, width, height, background, payload }: BarShapeProps & { payload?: Point }): ReactElement | null => {
  if (!payload) return null
  const { video, clipped } = payload
  const barHeight = Math.max(height, 2)
  const top = y + height - barHeight
  const radius = Math.min(3, width / 2, barHeight)
  const bar = `M${x},${y + height}v${radius - barHeight}q0,${-radius} ${radius},${-radius}h${width - 2 * radius}q${radius},0 ${radius},${radius}v${barHeight - radius}z`
  return (
    <a
      href={videoUrl(video)}
      target="_blank"
      rel="noreferrer"
      aria-label={`${formatPostDate(video.postedAt)}: ${formatCount(video.views)} views`}
      className="group/bar outline-none"
    >
      {/* A coluna inteira abre o vídeo, não só a barra. */}
      {background && <rect x={background.x ?? x} y={background.y ?? y} width={background.width} height={background.height} fill="transparent" />}
      <path d={bar} className="fill-(--color-views) group-focus-visible/bar:stroke-ring group-focus-visible/bar:stroke-3" />
      {clipped && <rect x={x} y={top + 10} width={width} height={3} className="fill-card" />}
    </a>
  )
}

interface VideoTooltipProps {
  active?: boolean
  payload?: ReadonlyArray<{ payload?: Point }>
}

const VideoTooltip = ({ active, payload }: VideoTooltipProps): ReactNode => {
  const video = payload?.[0]?.payload?.video
  if (!active || !video) return null
  return (
    <div className="flex max-w-56 flex-col gap-0.5 rounded-lg bg-popover px-2.5 py-2 text-xs shadow-md ring-1 ring-foreground/10">
      <p className="font-medium tabular-nums">{formatCount(video.views)} views</p>
      <p className="text-muted-foreground">{formatPostDate(video.postedAt)}</p>
      <p className="line-clamp-2">{video.description || 'Sem legenda'}</p>
    </div>
  )
}

interface ViewsChartProps {
  videos: Video[]
  median: number
}

export const ViewsChart = ({ videos, median }: ViewsChartProps): ReactNode => {
  const ordered = videos.toSorted((a, b) => a.postedAt - b.postedAt)
  const ceiling = chartCeiling(ordered.map(({ views }) => views))
  const points = ordered.map((video): Point => ({ video, height: Math.min(video.views, ceiling), clipped: video.views > ceiling }))
  const dates = new Map(ordered.map(({ id, postedAt }) => [id, formatPostDate(postedAt)]))
  return (
    <Card>
      <CardHeader>
        <CardTitle><h2>Views de cada vídeo</h2></CardTitle>
        <CardAction className="flex items-center gap-2 text-muted-foreground tabular-nums">
          <span aria-hidden className="w-5 border-t border-dashed border-foreground" />Mediana: {formatCount(median)}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <ChartContainer config={config} className="aspect-auto h-56 w-full">
          <BarChart accessibilityLayer={false} data={points} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} syncWithTicks />
            <XAxis dataKey="video.id" tickFormatter={(id: string) => dates.get(id) ?? ''} tick={{ fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} tickMargin={8} minTickGap={40} />
            <YAxis domain={[0, ceiling]} ticks={axisTicks(ceiling)} tickFormatter={formatCount} tick={{ fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} width={48} />
            <ChartTooltip content={<VideoTooltip />} isAnimationActive={false} />
            <Bar dataKey="height" maxBarSize={56} isAnimationActive={false} shape={VideoBar} />
            <ReferenceLine y={median} stroke="var(--foreground)" strokeDasharray="4 4" />
          </BarChart>
        </ChartContainer>
        {points.some(({ clipped }) => clipped) && (
          <p className="text-xs text-muted-foreground">Barras com corte passam de {CEILING_TIMES_MEDIAN}× a mediana.</p>
        )}
      </CardContent>
    </Card>
  )
}
