import type { UseQueryResult } from '@tanstack/react-query'
import { Headline } from '@/components/calm/Headline'
import { FIGURE, NOTE } from '@/components/calm/styles'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Pace } from '@/lib/homeQueries'
import { emphasize, headlineSub, headlineTitle, oneOffLine, projectionLine, roomLine } from '@/lib/summaryHeadline'
import { paydayLine } from '@/lib/payday'
import type { Payday, Room } from '@/lib/today'
import { cn } from '@/lib/utils'
import { usualVerdict } from '@/lib/usual'
import { CalmError } from './CalmError'
import { PaydayLine } from './PaydayLine'
import { Segments } from './Segments'
import { USUAL_CHART_HEIGHT, UsualChart } from './UsualChart'

interface SummaryLeadProps {
  pace: UseQueryResult<Pace>
  /** "Left to spend" (`/api/today`), null when there is nothing to measure against. */
  room: Room | null
  /** The next pay (`/api/today`), null without one or off the month in progress. */
  payday?: Payday | null
  /** The server's today. */
  today: string
  /** The month's expenses (where the chart leads). */
  spendingHref: string
  /** The month's title, the heading while the comparison loads or fails. */
  monthTitle: string
  /** The Summary's intro waits (setting up comes first). */
  introHidden?: boolean
  className?: string
}

/** The Summary's lead: what the month has spent (the sentence), the one-offs inside that figure,
 * what is usual by today and by how much the month is off it, how it would close at this pace, the
 * chart of both against each other and the "left to spend" line (or, when the next pay falls this
 * month, the line of the pay). */
export function SummaryLead({
  pace,
  room,
  payday = null,
  today,
  spendingHref,
  monthTitle,
  introHidden,
  className,
}: SummaryLeadProps) {
  if (pace.isError) {
    return (
      <Headline title={monthTitle} className={className}>
        <CalmError
          what={t('home.what.pace')}
          error={pace.error}
          onRetry={() => void pace.refetch()}
          className="mt-3"
        />
      </Headline>
    )
  }
  if (!pace.data) {
    return (
      <section aria-busy="true" className={cn('flex flex-col gap-3', className)} data-testid="summary-lead">
        <h1 className="sr-only">{monthTitle}</h1>
        {/* About the lead's own height (sentence, line, chart and legend, «left to spend»):
            what follows does not jump when it arrives. */}
        <Skeleton className="h-10 w-72 max-w-full rounded-lg" />
        <Skeleton className="h-5 w-80 max-w-full rounded-lg" />
        <Skeleton className="rounded-lg" style={{ height: USUAL_CHART_HEIGHT + 24 }} />
        <Skeleton className="h-7 rounded-lg" />
      </section>
    )
  }
  const data = pace.data
  const found = usualVerdict(data)
  const pay = paydayLine(payday, room, today)
  const leftLine = pay ? null : roomLine(room)
  const oneOffs = found.kind === 'compared' ? oneOffLine(data) : null
  const projection = found.kind === 'first' ? null : projectionLine(data)
  const sub = (
    <>
      {oneOffs && (
        <span className={cn(NOTE, 'mb-1.5 block [&_b]:font-bold [&_b]:text-ink')} data-one-offs="">
          <Segments parts={oneOffs} />
        </span>
      )}
      <span className="block" data-usual-line="">
        <Segments parts={headlineSub(data, found)} />
      </span>
      {projection && (
        <span className={cn(NOTE, 'mt-1.5 block tabular-nums')} data-projection="">
          {projection}
        </span>
      )}
    </>
  )
  return (
    <div
      data-testid="summary-lead"
      data-verdict={found.kind === 'compared' ? found.delta.direction : found.kind}
      className={cn('flex min-w-0 flex-col', className)}
    >
      <Headline title={headlineTitle(data, found)} sub={sub} intro="summary" introHidden={introHidden}>
        {found.kind !== 'first' && <UsualChart pace={data} href={spendingHref} />}
      </Headline>
      {pay && <PaydayLine line={pay} />}
      {leftLine && (
        <p
          data-testid="room-line"
          data-over={leftLine.over ? '' : undefined}
          className="mt-3.5 flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1 border-t border-track pt-3 text-[14.5px] text-ink-soft"
        >
          <span>
            {emphasize(leftLine.main, leftLine.amount).map((part, index) =>
              part.strong ? (
                <b key={index} className={cn(FIGURE, 'text-ink')}>
                  {part.text}
                </b>
              ) : (
                <span key={index}>{part.text}</span>
              ),
            )}
          </span>
          <span className="tabular-nums">{leftLine.side}</span>
        </p>
      )}
    </div>
  )
}
