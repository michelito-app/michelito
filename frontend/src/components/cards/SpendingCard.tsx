import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { DeltaChip } from '@/components/compare/DeltaChip'
import { PACE_CHART_HEIGHT, PaceChart } from '@/components/compare/PaceChart'
import { VarianceRow } from '@/components/compare/VarianceRow'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { monthSpendingHref, reportsMonthHref } from '@/lib/home'
import { type Pace, usePace } from '@/lib/homeQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { monthName } from '@/lib/months'
import { provisionalNote } from '@/lib/summary'
import {
  againstText,
  averageComparison,
  isEarly,
  type Mover,
  moverHref,
  movers,
  monthSubject,
  oneOffsTotal,
  type Verdict,
  verdict,
  verdictHeadline,
} from '@/lib/verdict'
import { cn } from '@/lib/utils'
import { ABOVE, Card, FIGURE } from './Card'
import { CardError } from './CardError'

const NOTE = 'text-[13px] leading-snug text-ink-2'
const FINE = 'text-[12.5px] leading-snug text-muted-foreground'

interface SpendingCardProps {
  summary: Summary
  selection: Selection
  className?: string
}

/** «Month spending», the Summary's hero: the verdict (how the month is going against last month
 * up to the same day, without one-off expenses) with the difference in RD$, the month's total,
 * the comparison with the average of the months before, the one-offs apart, the cumulative
 * curve of both months and the categories that changed most. The card leads to the month's
 * expenses; each category row, to its expenses; each one-off dot, to its transaction. */
export function SpendingCard({ summary, selection, className }: SpendingCardProps) {
  const month = summary.option.month
  const pace = usePace(month, selection)
  const provisional = provisionalNote(summary.provisional_cents)
  const data = pace.data
  // Without a comparison (first month, nothing spent yet) there is no change to explain.
  const rows = data && verdict(data).kind === 'compared' ? movers(data.categories) : []
  return (
    <Card
      id="spending"
      title={t('home.spending.title')}
      href={monthSpendingHref(month, selection)}
      label={`${t('home.spending.title')}: ${formatDop(summary.total_cents)}`}
      className={className}
    >
      <div className="@container">
        <div
          className={cn(
            'grid grid-cols-1 gap-x-8 gap-y-4',
            rows.length > 0 && '@2xl:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]',
          )}
        >
          <div className="flex min-w-0 flex-col gap-3">
            {data ? <VerdictHead pace={data} /> : pace.isPending && <HeadSkeleton />}
            <p className="flex flex-wrap items-baseline gap-x-2">
              <span data-testid="spending-total" className={cn(FIGURE, 'text-[26px] leading-none')}>
                {unbreakableDop(formatDop(summary.total_cents))}
              </span>
              <span className={FINE}>
                {data?.finished ? t('home.spending.totalWhole') : t('home.spending.total')}
              </span>
            </p>
            {provisional && (
              <p data-testid="provisional-total" className={FINE}>
                {unbreakableDop(provisional)}
              </p>
            )}
            {data && <VerdictNotes pace={data} />}
            {pace.isPending ? (
              <Skeleton className="rounded-xl" style={{ height: PACE_CHART_HEIGHT }} />
            ) : pace.isError ? (
              <CardError what={t('home.what.pace')} error={pace.error} onRetry={() => pace.refetch()} />
            ) : (
              <PaceChart pace={pace.data} selection={selection} />
            )}
          </div>
          {data && rows.length > 0 && <Movers pace={data} rows={rows} selection={selection} />}
        </div>
      </div>
    </Card>
  )
}

function HeadSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-2">
      <Skeleton className="h-7 w-4/5 max-w-80 rounded-lg" />
      <Skeleton className="h-7 w-44 rounded-full" />
    </div>
  )
}

/** The headline («February is running above January») and, under it, the difference in RD$ as
 * a chip or what there is to say when nothing can be compared yet. */
function VerdictHead({ pace }: { pace: Pace }) {
  const found = verdict(pace)
  return (
    <div className="flex flex-col gap-2">
      <p
        data-testid="verdict"
        data-verdict={found.kind === 'compared' ? found.delta.direction : found.kind}
        className="text-[22px] leading-[1.15] font-bold tracking-[-0.02em] text-balance sm:text-[26px]"
      >
        {verdictHeadline(found, pace)}
      </p>
      {found.kind === 'compared' ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <DeltaChip delta={found.delta} />
          <span data-testid="verdict-against" className={NOTE}>
            {againstText(pace)}
          </span>
        </p>
      ) : (
        <p data-testid="verdict-note" className={NOTE}>
          {unbreakableDop(noComparisonNote(found, pace))}
        </p>
      )}
    </div>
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
function VerdictNotes({ pace }: { pace: Pace }) {
  const found = verdict(pace)
  const average = found.kind === 'compared' ? averageComparison(pace) : null
  const oneOffs = oneOffsTotal(pace)
  if (found.kind !== 'compared' && oneOffs.count === 0) return null
  return (
    <div className="flex flex-col gap-1">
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
function Movers({ pace, rows, selection }: { pace: Pace; rows: Mover[]; selection: Selection }) {
  const scale = Math.max(...rows.flatMap((row) => [row.current, row.previous]))
  const headingId = 'card-spending-movers'
  return (
    <section data-testid="movers" aria-labelledby={headingId} className="flex min-w-0 flex-col gap-1">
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
              scale={scale}
              href={moverHref(row.category, pace.month, selection)}
            />
          </li>
        ))}
      </ul>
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
    </section>
  )
}
