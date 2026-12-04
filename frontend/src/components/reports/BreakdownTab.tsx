import { LoadError } from '@/components/LoadError'
import { ByAccount } from '@/components/summary/ByAccount'
import { CategoryTable } from '@/components/summary/CategoryTable'
import { InterestCard } from '@/components/summary/InterestCard'
import { Kpis } from '@/components/summary/Kpis'
import { MonthReading } from '@/components/summary/MonthReading'
import { Disclosure } from '@/components/ui/disclosure'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { type AccountRef, includesCard, type Selection } from '@/lib/accountFilter'
import type { Coverage, MonthOption } from '@/lib/api'
import { useSummary } from '@/lib/queries'
import { partialNote } from '@/lib/summary'
import { cn } from '@/lib/utils'
import { InsightsSection } from './InsightsSection'

interface BreakdownTabProps {
  month: string
  months: MonthOption[]
  selection: Selection
  accounts: readonly AccountRef[]
}

/** «Breakdown»: where the month's money went (where the Summary's «Flow» card leads). The
 * figures, the month's reading, the categories table, the spending by account and, folded, the
 * month's saved analysis. */
export function BreakdownTab({ month, months, selection, accounts }: BreakdownTabProps) {
  const summary = useSummary(month, selection)
  const option = months.find((o) => o.month === month) ?? months[0]
  return (
    <section aria-labelledby="month-detail" className="flex min-w-0 flex-col gap-6">
      <h2 id="month-detail" className="sr-only">
        {t('reports.month.title')}
      </h2>
      {summary.isError ? (
        <LoadError what={t('summary.page.summary')} error={summary.error} onRetry={() => summary.refetch()} />
      ) : summary.data ? (
        <div
          aria-busy={summary.isPlaceholderData}
          className={cn(
            'flex min-w-0 flex-col gap-6 transition-opacity',
            summary.isPlaceholderData && 'opacity-60',
          )}
        >
          <Kpis key={month} summary={summary.data} selection={selection} />
          <MonthReading
            key={`reading-${month}`}
            month={month}
            point={summary.data.trend.find((point) => point.month === month)}
            whatHappened={summary.data.what_happened}
            changes={summary.data.changes}
            partial={summary.data.option.partial}
            comparable={summary.data.habitual_cents !== null}
            selection={selection}
          />
          <CategoryTable
            key={`cat-${month}`}
            month={month}
            categories={summary.data.categories}
            selection={selection}
          />
          <div className="grid items-stretch gap-6 md:grid-cols-2">
            <ByAccount key={`acc-${month}`} accounts={summary.data.by_account} rate={summary.data.rate} />
            {(selection === null || includesCard(selection, accounts)) && (
              <InterestCard month={month} selection={selection} />
            )}
          </div>
          <MonthNote option={summary.data.option} newest={months[0]} coverage={summary.data.coverage} />
        </div>
      ) : (
        <Skeleton className="h-[420px] rounded-2xl" />
      )}
      <Disclosure key={`analysis-${month}`} summary={t('reports.breakdown.analysis', { label: option.label })}>
        <InsightsSection months={[option]} selection={selection} />
      </Disclosure>
    </section>
  )
}

interface MonthNoteProps {
  option: MonthOption
  newest: MonthOption
  coverage: Coverage[]
}

/** The month's note: incomplete (with how far each account reaches) or another in progress. */
function MonthNote({ option, newest, coverage }: MonthNoteProps) {
  const note = option.partial
    ? partialNote(option.label, coverage)
    : newest.partial && newest.month > option.month
      ? t('summary.page.inProgress', { label: newest.label })
      : null
  return note ? <p className="text-[13px] text-muted-foreground">{note}</p> : null
}
