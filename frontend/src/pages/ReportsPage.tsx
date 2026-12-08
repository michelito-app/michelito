import { useSearchParams } from 'react-router'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { MonthHeader } from '@/components/MonthHeader'
import { BreakdownTab } from '@/components/reports/BreakdownTab'
import { ChangesTab, ReferenceSelect } from '@/components/reports/ChangesTab'
import { NoReportMonths } from '@/components/reports/NoReportMonths'
import { TrendsTab } from '@/components/reports/TrendsTab'
import { WorthTab } from '@/components/reports/WorthTab'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t } from '@/i18n'
import { scopeText } from '@/lib/accountFilter'
import { neighbors, resolveMonth, returnTarget } from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import { useMonths } from '@/lib/queries'
import { FROM_PARAM, orderedRange, parseRange, type Range, TO_PARAM } from '@/lib/reports'
import {
  DEFAULT_REFERENCE,
  MONTH_PARAM,
  parseReference,
  parseTab,
  REFERENCE_PARAM,
  type ReportTab,
  TAB_LABELS,
  TAB_PARAM,
  TABLE_VIEW,
  TABS,
  VIEW_PARAM,
} from '@/lib/reportTabs'
import { useAccountSelection } from '@/lib/useAccountSelection'

/** Reports, one question per tab under one month control: «Compare» (what changed in the
 * month's spending against a reference), «Trends» (the last twelve months and the months
 * table), «Breakdown» (the month in detail) and «Net worth». The tab, the month, the reference
 * and the table's range live in the URL (`tab`, `month`, `vs`, `view`, `from`, `to`). */
export function ReportsPage() {
  const [params, setParams] = useSearchParams()
  const { selection, accounts, ready, select } = useAccountSelection()
  const months = useMonths(selection, ready)
  const tab = parseTab(params)
  const month = months.data ? resolveMonth(months.data, params.get(MONTH_PARAM)) : null
  usePublishNavMonth(months.data && month && returnTarget(months.data, month) ? month : null)

  /** Sets (or, with null, removes) URL parameters, keeping the rest. */
  function patch(changes: Record<string, string | null>, replace = false) {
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
  }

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
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[26px] font-bold tracking-[-0.02em] sm:text-[30px]">{t('reports.page.title')}</h1>
          {accounts.length > 1 && tab !== 'worth' && (
            <AccountPicker selection={selection} accounts={accounts} onChange={select} />
          )}
        </div>
        <TabsList
          aria-label={t('reports.tabs.label')}
          className="h-auto w-full gap-0.5 rounded-xl p-1 group-data-horizontal/tabs:h-auto sm:w-fit"
        >
          {TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="h-10 min-w-0 rounded-lg px-1.5 text-[13px] font-semibold text-ink-2 data-active:text-foreground sm:px-4 sm:text-sm"
            >
              {TAB_LABELS[value]}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tab === 'worth' ? (
        // Net worth needs no months: it shows even when they fail to load.
        <TabsContent value="worth">
          <WorthTab />
        </TabsContent>
      ) : months.isError ? (
        <LoadError what={t('summary.page.months')} error={months.error} onRetry={() => months.refetch()} />
      ) : !ready || !months.data ? (
        <Skeleton className="h-[320px] rounded-2xl" />
      ) : month === null || option === undefined ? (
        <NoReportMonths />
      ) : (
        <>
          <MonthHeader
            month={month}
            label={option.label}
            months={months.data}
            neighbors={neighbors(months.data, month)}
            onNavigate={(next) => patch({ [MONTH_PARAM]: next })}
            home={returnTarget(months.data, month)}
            onReturn={() => patch({ [MONTH_PARAM]: null })}
            // Only the breakdown is about those days alone: Compare says its own basis and
            // Trends spans twelve months.
            scope={tab === 'breakdown' ? scopeText(selection, accounts) : null}
            title={t('reports.period.label')}
            heading="h2"
          >
            {tab === 'compare' && (
              <ReferenceSelect
                month={month}
                months={months.data}
                value={reference}
                onChange={(next) =>
                  patch({ [REFERENCE_PARAM]: next === DEFAULT_REFERENCE ? null : next }, true)
                }
              />
            )}
          </MonthHeader>
          <TabsContent value="compare" className="flex min-w-0 flex-col">
            <ChangesTab month={month} reference={reference} selection={selection} />
          </TabsContent>
          <TabsContent value="trends" className="flex min-w-0 flex-col">
            <TrendsTab
              month={month}
              months={months.data}
              onMonth={(next) => patch({ [MONTH_PARAM]: next })}
              selection={selection}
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
