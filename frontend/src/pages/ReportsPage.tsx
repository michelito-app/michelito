import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { MonthSteps } from '@/components/calm/MonthSteps'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { BreakdownTab } from '@/components/reports/BreakdownTab'
import { ChangesTab } from '@/components/reports/ChangesTab'
import { NoReportMonths } from '@/components/reports/NoReportMonths'
import { ReportTabs } from '@/components/reports/ReportTabs'
import { TrendsTab } from '@/components/reports/TrendsTab'
import { WorthTab } from '@/components/reports/WorthTab'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { t } from '@/i18n'
import { neighbors, resolveMonth, returnTarget } from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import { useMonths } from '@/lib/queries'
import { FROM_PARAM, orderedRange, parseRange, type Range, TO_PARAM } from '@/lib/reports'
import { parseSpan, SHORT_SPAN, type Span, SPAN_PARAM } from '@/lib/reportTrends'
import {
  DEFAULT_REFERENCE,
  MONTH_PARAM,
  parseReference,
  parseTab,
  REFERENCE_PARAM,
  type ReportTab,
  TAB_PARAM,
  TABLE_VIEW,
  VIEW_PARAM,
} from '@/lib/reportTabs'
import { useAccountSelection } from '@/lib/useAccountSelection'

/** The account filter as a round header pill (the calm header's control on this screen). */
const FILTER_CHIP =
  'h-11 max-w-[60vw] rounded-full border-0 bg-card px-3.5 text-[14px] font-bold text-ink shadow-control hover:bg-chip data-[popup-open]:bg-chip sm:max-w-none'

/** Reports, one question per tab: «Compare» (what changed in the month's spending against a
 * reference), «Trends» (the last months and the months table), «Breakdown» (the month in detail)
 * and «Net worth». The header holds the account filter; the month tabs show their month steps
 * (‹ month ›) over the sentence, and a sideways swipe moves between months. The tab, the month, the
 * reference, the chart's span and the table's range live in the URL (`tab`, `month`, `vs`,
 * `span`, `view`, `from`, `to`). */
export function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const { selection, accounts, ready, select } = useAccountSelection()
  const months = useMonths(selection, ready)
  const tab = parseTab(params)
  const month = months.data ? resolveMonth(months.data, params.get(MONTH_PARAM)) : null
  usePublishNavMonth(months.data && month && returnTarget(months.data, month) ? month : null)

  /** Sets (or, with null, removes) URL parameters, keeping the rest. */
  const patch = useCallback(
    (changes: Record<string, string | null>, replace = false) => {
      setParams(
        (current) => {
          const copy = new URLSearchParams(current)
          for (const [key, value] of Object.entries(changes)) {
            if (value) copy.set(key, value)
            else copy.delete(key)
          }
          return copy
        },
        { replace },
      )
    },
    [setParams],
  )
  const goToMonth = useCallback((next: string) => patch({ [MONTH_PARAM]: next }), [patch])

  function changeRange(next: Range) {
    const ordered = orderedRange(next)
    patch({ [FROM_PARAM]: ordered.from, [TO_PARAM]: ordered.to })
  }

  const option = months.data?.find((o) => o.month === month)
  const reference = months.data && month ? parseReference(params, month, months.data) : DEFAULT_REFERENCE
  return (
    <Tabs
      value={tab}
      onValueChange={(next: ReportTab) => patch({ [TAB_PARAM]: next === 'compare' ? null : next })}
      className="min-w-0 gap-5"
    >
      {accounts.length > 1 && tab !== 'worth' && (
        <HeaderControls>
          <AccountPicker selection={selection} accounts={accounts} onChange={select} className={FILTER_CHIP} />
        </HeaderControls>
      )}
      <ReportTabs />
      {tab === 'worth' ? (
        // Net worth needs no months: it shows even when they fail to load.
        <TabsContent value="worth">
          <WorthTab />
        </TabsContent>
      ) : months.isError ? (
        <LoadError what={t('summary.page.months')} error={months.error} onRetry={() => months.refetch()} />
      ) : !ready || !months.data ? (
        <Skeleton className="h-[320px] rounded-card" />
      ) : month === null || option === undefined ? (
        <NoReportMonths />
      ) : (
        <>
          <div className="-mb-2 flex min-w-0 items-center">
            <MonthSteps
              month={month}
              label={option.label}
              months={months.data}
              neighbors={neighbors(months.data, month)}
              onNavigate={goToMonth}
            />
          </div>
          <TabsContent value="compare" className="flex min-w-0 flex-col">
            <ChangesTab
              month={month}
              months={months.data}
              reference={reference}
              onReference={(next) =>
                patch({ [REFERENCE_PARAM]: next === DEFAULT_REFERENCE ? null : next }, true)
              }
              selection={selection}
            />
          </TabsContent>
          <TabsContent value="trends" className="flex min-w-0 flex-col">
            <TrendsTab
              month={month}
              months={months.data}
              onMonth={goToMonth}
              selection={selection}
              span={parseSpan(params.get(SPAN_PARAM))}
              onSpan={(next: Span) => patch({ [SPAN_PARAM]: next === SHORT_SPAN ? null : String(next) }, true)}
              range={parseRange(params, months.data)}
              onRange={changeRange}
              table={params.get(VIEW_PARAM) === TABLE_VIEW}
              onTable={(open) => patch({ [VIEW_PARAM]: open ? TABLE_VIEW : null }, true)}
            />
          </TabsContent>
          <TabsContent value="breakdown" className="flex min-w-0 flex-col">
            <BreakdownTab month={month} months={months.data} selection={selection} accounts={accounts} />
          </TabsContent>
        </>
      )}
    </Tabs>
  )
}
