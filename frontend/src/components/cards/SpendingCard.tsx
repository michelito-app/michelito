import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { DeltaChip } from '@/components/compare/DeltaChip'
import { PACE_CHART_HEIGHT, PaceChart } from '@/components/compare/PaceChart'
import { VarianceRow } from '@/components/compare/VarianceRow'
import { referenceLabel } from '@/lib/categories'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { monthSpendingHref, reportsMonthHref } from '@/lib/home'
import { type Pace, usePace } from '@/lib/homeQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { monthName, monthShortName } from '@/lib/months'
import {
  averageComparison,
  bandHeadline,
  bandLine,
  isEarly,
  type Mover,
  moverHref,
  movers,
  monthSubject,
  oneOffsTotal,
  type Verdict,
  verdict,
} from '@/lib/verdict'
import { cn } from '@/lib/utils'
import { ABOVE, Card, FIGURE } from './Card'
import { CardError } from './CardError'

const NOTE = 'text-[13px] leading-snug text-ink-2'
const FINE = 'text-[12.5px] leading-snug text-muted-foreground'
/** The four route colours along the band's bottom edge, like the stripe of a route sign. */
const ROUTE_RULE = ['bg-route-red', 'bg-route-mango', 'bg-route-green', 'bg-route-blue'] as const
const BAND_HEADING_ID = 'spending-verdict'

interface SpendingCardProps {
  summary: Summary
  selection: Selection
  className?: string
}

/** «Month spending», the Summary's hero: the destination band (the verdict in big letters: how
 * the month is going against last month up to the same day, without one-off expenses, by how
 * much and mainly because of what), then the route panel with the month's total, the cumulative
 * route of both months, the small print (average, one-offs, early days) and the categories that
 * changed most. The band and the panel lead to the month's expenses; each category row, to its
 * expenses; each one-off dot, to its transaction. */
export function SpendingCard({ summary, selection, className }: SpendingCardProps) {
  const month = summary.option.month
  const pace = usePace(month, selection)
  const href = monthSpendingHref(month, selection)
  const data = pace.data
  // Without a comparison (first month, nothing spent yet) there is no change to explain.
  const rows = data && verdict(data).kind === 'compared' ? movers(data.categories) : []
  return (
    <div data-card="spending" className={cn('flex min-w-0 flex-col gap-3', className)}>
      {data ? (
        <VerdictBand pace={data} href={href} />
      ) : (
        pace.isPending && <BandSkeleton />
      )}
      <Card
        id="spending-route"
        title={t('home.spending.title')}
        href={href}
        label={`${t('home.spending.title')}: ${formatDop(summary.total_cents)}`}
        className="flex-1"
      >
        <div className="@container">
          <div
            className={cn(
              'grid grid-cols-1 gap-x-8 gap-y-3 @2xl:gap-y-4',
              rows.length > 0 &&
                '@2xl:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] @2xl:grid-rows-[auto_1fr]',
            )}
          >
            <div className="flex min-w-0 flex-col gap-3">
              <MonthTotal summary={summary} finished={data?.finished ?? false} />
              {pace.isPending ? (
                <Skeleton className="rounded-lg" style={{ height: PACE_CHART_HEIGHT }} />
              ) : pace.isError ? (
                <CardError what={t('home.what.pace')} error={pace.error} onRetry={() => pace.refetch()} />
              ) : (
                <PaceChart pace={pace.data} selection={selection} />
              )}
            </div>
            {/* On a phone the categories come right after the route, before the small print, so
                the first screen reaches them; side by side they take the right column. */}
            {data && rows.length > 0 && (
              <Movers
                pace={data}
                rows={rows}
                selection={selection}
                className="@2xl:col-start-2 @2xl:row-span-2 @2xl:row-start-1"
              />
            )}
            {data && <VerdictNotes pace={data} provisional={summary.provisional_cents} />}
            {data && rows.length > 0 && (
              <ReportsLink pace={data} selection={selection} />
            )}
          </div>
        </div>
      </Card>
    </div>
  )
}

/** The month's total (provisional charges included), secondary to the verdict, and what of it
 * the bank has not confirmed yet. */
function MonthTotal({ summary, finished }: { summary: Summary; finished: boolean }) {
  return (
    <div className="-mt-1 flex flex-col gap-0.5">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span
          data-testid="spending-total"
          className={cn(FIGURE, 'font-heading text-[24px] leading-none font-bold tracking-[0.01em]')}
        >
          {unbreakableDop(formatDop(summary.total_cents))}
        </span>
        <span className={FINE}>
          {finished ? t('home.spending.totalWhole') : t('home.spending.total')}
        </span>
      </p>
    </div>
  )
}

function BandSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-2.5 rounded-lg bg-band px-4 pt-4 pb-6">
      <Skeleton className="h-9 w-4/5 max-w-80 rounded-md bg-band-muted/25" />
      <Skeleton className="h-4 w-3/5 max-w-64 rounded-md bg-band-muted/25" />
    </div>
  )
}

/** The destination band: a full-width ink plate with the verdict in condensed caps («Vas RD$
 * 2,140 arriba»), one plain line under it (against what, mainly because of what) and the route
 * colours along its bottom edge. The whole band leads to the month's expenses. */
function VerdictBand({ pace, href }: { pace: Pace; href: string }) {
  const found = verdict(pace)
  return (
    <section aria-labelledby={BAND_HEADING_ID}>
      <Link
        to={href}
        data-testid="verdict-band"
        className="relative block overflow-hidden rounded-lg bg-band px-4 pt-3.5 pb-5 text-band-foreground no-underline outline-none transition-transform duration-100 focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-[0.99] sm:px-5"
      >
        <h2
          id={BAND_HEADING_ID}
          data-testid="verdict"
          data-verdict={found.kind === 'compared' ? found.delta.direction : found.kind}
          className="font-heading text-[38px] leading-[0.95] font-extrabold tracking-[0.02em] text-balance uppercase sm:text-[44px]"
        >
          {unbreakableDop(bandHeadline(found, pace))}
        </h2>
        <p
          data-testid={found.kind === 'compared' ? 'verdict-against' : 'verdict-note'}
          className="mt-2 max-w-[60ch] text-[14px] leading-snug text-band-muted"
        >
          {unbreakableDop(found.kind === 'compared' ? bandLine(found, pace) : noComparisonNote(found, pace))}
        </p>
        <span aria-hidden="true" className="absolute inset-x-0 bottom-0 flex h-1.5">
          {ROUTE_RULE.map((colour) => (
            <span key={colour} className={cn('flex-1', colour)} />
          ))}
        </span>
      </Link>
    </section>
  )
}

function noComparisonNote(found: Exclude<Verdict, { kind: 'compared' }>, pace: Pace): string {
  if (found.kind === 'first' || found.previous <= 0) return t('home.verdict.firstNote')
  return t('home.verdict.notStartedNote', {
    previous: monthSubject(pace.previous_month),
    amount: formatDop(found.previous),
  })
}

/** The small print under the total: what the comparison counts, the average of the months
 * before, the one-off expenses kept apart and the warning of the first days. */
function VerdictNotes({ pace, provisional }: { pace: Pace; provisional: number }) {
  const found = verdict(pace)
  const average = found.kind === 'compared' ? averageComparison(pace) : null
  const oneOffs = oneOffsTotal(pace)
  if (found.kind !== 'compared' && oneOffs.count === 0 && provisional === 0) return null
  return (
    <div className="flex min-w-0 flex-col gap-1 @2xl:col-start-1">
      {provisional > 0 && (
        <p data-testid="provisional-total" className={NOTE}>
          {unbreakableDop(t('home.spending.provisional', { amount: formatDop(provisional) }))}
        </p>
      )}
      {found.kind === 'compared' && (
        <p data-testid="verdict-basis" className={NOTE}>
          {unbreakableDop(
            t('home.verdict.basis', {
              current: formatDop(found.current),
              amount: formatDop(found.previous),
              previous: monthName(pace.previous_month),
            }),
          )}
        </p>
      )}
      {average && (
        <p data-testid="verdict-average" className={cn(NOTE, 'flex flex-wrap items-center gap-x-2')}>
          <span>
            {unbreakableDop(
              pace.finished
                ? t('home.verdict.averageWhole', {
                    count: average.months,
                    amount: formatDop(average.average),
                  })
                : t('home.verdict.average', {
                    count: average.months,
                    amount: formatDop(average.average),
                  }),
            )}
          </span>
          <DeltaChip delta={average.delta} variant="plain" />
        </p>
      )}
      {oneOffs.count > 0 && (
        <p data-testid="verdict-one-offs" className={FINE}>
          {unbreakableDop(
            t('home.verdict.oneOffs', { count: oneOffs.count, amount: formatDop(oneOffs.cents) }),
          )}
        </p>
      )}
      {found.kind === 'compared' && isEarly(pace) && (
        <p data-testid="verdict-early" className={FINE}>
          {t('home.verdict.early')}
        </p>
      )}
    </div>
  )
}

/** «What changed most»: the three categories that moved most against last month to the same
 * day, each opening its expenses of the month; the rest lives in Reports. */
interface MoversProps {
  pace: Pace
  rows: Mover[]
  selection: Selection
  className?: string
}

function Movers({ pace, rows, selection, className }: MoversProps) {
  // The rows compare with last month at the same day (or all of last month once this one is over).
  const reference = referenceLabel(pace.finished ? 'lastMonth' : 'toDate', pace.previous_month)
  const headingId = 'card-spending-movers'
  return (
    <section
      data-testid="movers"
      aria-labelledby={headingId}
      className={cn('flex min-w-0 flex-col gap-1', className)}
    >
      <h3 id={headingId} className="text-[13px] font-semibold text-foreground">
        {t('home.movers.title', { previous: monthName(pace.previous_month) })}
      </h3>
      <ul className="flex flex-col">
        {rows.map((row) => (
          <li key={row.category}>
            <VarianceRow
              label={row.category}
              current={row.current}
              previous={row.previous}
              delta={row.delta}
              reference={reference}
              shortReference={monthShortName(pace.previous_month)}
              href={moverHref(row.category, pace.month, selection)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The card's last line: the rest of the comparison lives in Reports. */
function ReportsLink({ pace, selection }: { pace: Pace; selection: Selection }) {
  return (
    <Link
      to={reportsMonthHref(pace.month, selection)}
      className={cn(
        ABOVE,
        '-mx-2 inline-flex min-h-11 items-center gap-0.5 self-start rounded-lg px-2 text-[13px] font-semibold text-primary no-underline outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
      )}
      >
      {t('home.movers.all')}
      <ChevronRight size={14} strokeWidth={2.4} aria-hidden="true" className="mt-px" />
    </Link>
  )
}
