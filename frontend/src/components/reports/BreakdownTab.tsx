import { CoveragePill } from '@/components/cards/CoveragePill'
import { Headline } from '@/components/calm/Headline'
import { LoadError } from '@/components/LoadError'
import { MonthReading } from '@/components/summary/MonthReading'
import { Disclosure } from '@/components/ui/disclosure'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { type AccountRef, includesCard, scopeText, type Selection } from '@/lib/accountFilter'
import type { MonthOption } from '@/lib/api'
import { lastDay, monthName } from '@/lib/months'
import { useSummary } from '@/lib/queries'
import { breakdownHeadline } from '@/lib/reportBreakdown'
import { cn } from '@/lib/utils'
import { CardsCard } from './CardsCard'
import { CategoriesCard } from './CategoriesCard'
import { FlowCard } from './FlowCard'
import { InsightsSection } from './InsightsSection'
import { SpendSources } from './SpendSources'

interface BreakdownTabProps {
  month: string
  months: MonthOption[]
  selection: Selection
  accounts: readonly AccountRef[]
}

/** «Breakdown»: the month's result in a sentence, what came in and what went out (shown even when
 * statements are still missing, with a line that says so), where the spending comes from, the
 * categories, the cards and accounts, the month's reading and, folded, the saved analysis. */
export function BreakdownTab({ month, months, selection, accounts }: BreakdownTabProps) {
  const summary = useSummary(month, selection)
  const option = months.find((o) => o.month === month) ?? months[0]
  if (summary.isError) {
    return <LoadError what={t('summary.page.summary')} error={summary.error} onRetry={() => summary.refetch()} />
  }
  if (!summary.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-[420px] rounded-card" />
      </div>
    )
  }
  const data = summary.data
  const headline = breakdownHeadline(data)
  const scope = t('months.headerScope', { last: lastDay(month), month: monthName(month), scope: scopeText(selection, accounts) })
  return (
    <div
      aria-busy={summary.isPlaceholderData}
      className={cn('flex min-w-0 flex-col gap-4 transition-opacity', summary.isPlaceholderData && 'opacity-60')}
    >
      <Headline intro="reports" title={headline.title} sub={headline.sub}>
        <div className="mt-3 flex">
          <CoveragePill coverage={data.coverage} scope={scope} />
        </div>
      </Headline>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <FlowCard key={`flow-${month}`} summary={data} selection={selection} />
          <SpendSources key={`sources-${month}`} summary={data} selection={selection} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <CategoriesCard key={`cat-${month}`} month={month} categories={data.categories} selection={selection} />
          <CardsCard
            key={`cards-${month}`}
            month={month}
            accounts={data.by_account}
            rate={data.rate}
            selection={selection}
            withCards={selection === null || includesCard(selection, accounts)}
          />
        </div>
      </div>
      <MonthReading
        key={`reading-${month}`}
        month={month}
        point={data.trend.find((point) => point.month === month)}
        whatHappened={data.what_happened}
        changes={data.changes}
        partial={data.option.partial}
        comparable={data.habitual_cents !== null}
        selection={selection}
      />
      <Disclosure key={`analysis-${month}`} summary={t('reports.breakdown.analysis', { label: option.label })}>
        <InsightsSection months={[option]} selection={selection} />
      </Disclosure>
    </div>
  )
}
