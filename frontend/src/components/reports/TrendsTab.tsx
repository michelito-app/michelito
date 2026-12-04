import { LoadError } from '@/components/LoadError'
import { NoReportMonths } from '@/components/reports/NoReportMonths'
import { FOCUS } from '@/components/summary/styles'
import { TrendBars } from '@/components/summary/TrendBars'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { MonthOption } from '@/lib/api'
import { useComparison, useSummary } from '@/lib/queries'
import type { Range } from '@/lib/reports'
import { cn } from '@/lib/utils'
import { CompareTable } from './CompareTable'

interface TrendsTabProps {
  month: string
  months: MonthOption[]
  onMonth: (month: string) => void
  selection: Selection
  range: Range
  onRange: (range: Range) => void
  /** The months × categories grid is open (`view=table`). */
  table: boolean
  onTable: (open: boolean) => void
}

/** «Trends»: income and spending of the last twelve months up to the month in view (a bar picks
 * its month) and, on request, the months × categories table with its own range. */
export function TrendsTab({ month, months, onMonth, selection, range, onRange, table, onTable }: TrendsTabProps) {
  const summary = useSummary(month, selection)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {summary.isError ? (
        <LoadError what={t('summary.page.summary')} error={summary.error} onRetry={() => summary.refetch()} />
      ) : summary.data ? (
        <div aria-busy={summary.isPlaceholderData} className={cn('min-w-0', summary.isPlaceholderData && 'opacity-60')}>
          <TrendBars trend={summary.data.trend} month={month} onSelect={onMonth} />
        </div>
      ) : (
        <Skeleton className="h-[280px] rounded-2xl" />
      )}
      <button
        type="button"
        aria-expanded={table}
        onClick={() => onTable(!table)}
        className={cn(
          'flex min-h-11 items-center self-start rounded-[10px] border border-border bg-card px-3 text-sm font-semibold text-primary hover:bg-muted',
          FOCUS,
        )}
      >
        {table ? t('reports.trends.hideTable') : t('reports.trends.showTable')}
      </button>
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
  if (!comparison.data) return <Skeleton className="h-[320px] rounded-2xl" />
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
