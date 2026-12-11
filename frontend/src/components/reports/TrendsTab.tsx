import { Headline } from '@/components/calm/Headline'
import { LoadError } from '@/components/LoadError'
import { NoReportMonths } from '@/components/reports/NoReportMonths'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { MonthOption } from '@/lib/api'
import { useComparison, useSummary } from '@/lib/queries'
import type { Range } from '@/lib/reports'
import { LONG_SPAN, type Span, trendHeadline, trendWindow } from '@/lib/reportTrends'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'
import { MonthByMonth } from './MonthByMonth'
import { TrendChart } from './TrendChart'

interface TrendsTabProps {
  month: string
  months: MonthOption[]
  onMonth: (month: string) => void
  selection: Selection
  /** Months the chart shows (6 by default, 12 with «See 12»). */
  span: Span
  onSpan: (span: Span) => void
  range: Range
  onRange: (range: Range) => void
  /** The months × categories grid is open (`view=table`). */
  table: boolean
  onTable: (open: boolean) => void
}

/** «Trends»: a sentence from the months on record, the last months as paired bars (a column picks
 * its month) and «Month by month», whose «See all months» opens the months × categories table. */
export function TrendsTab(props: TrendsTabProps) {
  const { month, months, onMonth, selection, span, onSpan, range, onRange, table, onTable } = props
  const summary = useSummary(month, selection)
  if (summary.isError) {
    return <LoadError what={t('summary.page.summary')} error={summary.error} onRetry={() => summary.refetch()} />
  }
  if (!summary.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-[280px] rounded-card" />
      </div>
    )
  }
  const shown = trendWindow(summary.data.trend, month, span)
  const headline = trendHeadline(shown)
  const rows = [...trendWindow(summary.data.trend, month, LONG_SPAN)].reverse()
  return (
    <div
      aria-busy={summary.isPlaceholderData}
      className={cn('flex min-w-0 flex-col gap-4 transition-opacity', summary.isPlaceholderData && 'opacity-60')}
    >
      <Headline intro="reports" title={headline.title} sub={headline.sub} />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <TrendChart points={shown} month={month} span={span} onSpan={onSpan} onSelect={onMonth} />
        <MonthByMonth rows={rows} month={month} selection={selection} table={table} onTable={onTable} />
      </div>
      {table && <MonthsTable months={months} selection={selection} range={range} onRange={onRange} />}
    </div>
  )
}

type MonthsTableProps = Pick<TrendsTabProps, 'months' | 'selection' | 'range' | 'onRange'>

function MonthsTable({ months, selection, range, onRange }: MonthsTableProps) {
  const comparison = useComparison(range, selection)
  if (comparison.isError) {
    return <LoadError what={t('reports.page.comparison')} error={comparison.error} onRetry={() => comparison.refetch()} />
  }
  if (!comparison.data) return <Skeleton className="h-[320px] rounded-card" />
  return (
    <div aria-busy={comparison.isPlaceholderData} className={cn('min-w-0', comparison.isPlaceholderData && 'opacity-60')}>
      {comparison.data.months.length === 0 ? (
        <NoReportMonths />
      ) : (
        <CompareTable data={comparison.data} options={months} range={range} onRange={onRange} selection={selection} />
      )}
    </div>
  )
}
