import { useSearchParams } from 'react-router'
import { BudgetHeadline, InactiveHeadline } from '@/components/budget/BudgetHeadline'
import { CategoryBudget } from '@/components/budget/CategoryBudget'
import { ReservesSection } from '@/components/budget/ReservesSection'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { MonthSteps } from '@/components/calm/MonthSteps'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { HostedEmpty } from '@/components/onboarding/HostedEmpty'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { ACCOUNTS_PARAM } from '@/lib/accountFilter'
import type { Budget } from '@/lib/budget'
import { budgetStanding } from '@/lib/budgetCalm'
import { useBudget, useReserves } from '@/lib/budgetQueries'
import { isHosted, useMode } from '@/lib/demo'
import { localToday, neighbors, resolveMonth, returnTarget } from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import { useCategories, useMonths } from '@/lib/queries'
import { useAccountSelection } from '@/lib/useAccountSelection'
import { cn } from '@/lib/utils'

/** Budget screen: the month (`?month=`, the header's month steps ‹ month ›, which also take the sideways
 * swipe) and the chosen accounts. A sentence on how the whole budget goes, then the categories
 * (caps and spending) and the reserves. */
export function BudgetPage() {
  const [params, setParams] = useSearchParams()
  const { selection, accounts, ready, select } = useAccountSelection()
  const months = useMonths(selection, ready)
  const month = months.data ? resolveMonth(months.data, params.get('month')) : null
  const budget = useBudget(month, selection)
  const reserves = useReserves(selection, ready)
  const categories = useCategories()
  const home = months.data && month ? returnTarget(months.data, month) : null
  usePublishNavMonth(home ? month : null)
  const today = localToday()

  function goTo(target: string | null) {
    const next = new URLSearchParams(target ? { month: target } : {})
    const chosen = params.get(ACCOUNTS_PARAM)
    if (chosen) next.set(ACCOUNTS_PARAM, chosen)
    setParams(next)
  }

  if (months.isError) {
    return <LoadError what={t('budget.load.months')} error={months.error} onRetry={() => months.refetch()} />
  }
  if (!ready || months.isPending) return <Skeleton className="h-[300px] rounded-card" />
  if (month === null) {
    return <NoStatements />
  }
  const option = months.data.find((o) => o.month === month) ?? months.data[0]
  return (
    <>
      <HeaderControls>
        <MonthSteps
          month={month}
          label={option.label}
          months={months.data}
          neighbors={neighbors(months.data, month)}
          onNavigate={goTo}
          alignEnd
        />
      </HeaderControls>
      <div
        aria-busy={budget.isPlaceholderData}
        className={cn(
          'flex max-w-[720px] min-w-0 flex-col gap-3.5 transition-opacity',
          budget.isPlaceholderData && 'opacity-60',
        )}
      >
        {budget.isError ? (
          <LoadError what={t('budget.load.budget')} error={budget.error} onRetry={() => budget.refetch()} />
        ) : budget.data ? (
          <>
            <Lead budget={budget.data} today={today} />
            {accounts.length > 1 && (
              <div className="flex min-w-0">
                <AccountPicker
                  selection={selection}
                  accounts={accounts}
                  onChange={select}
                  className="rounded-full border-0 bg-card px-3.5 text-[14px] font-bold text-ink shadow-control hover:bg-chip"
                />
              </div>
            )}
            <CategoryBudget budget={budget.data} categories={categories.data} />
          </>
        ) : (
          <Skeleton className="h-[300px] rounded-card" />
        )}
        {reserves.isError ? (
          <LoadError
            what={t('budget.load.reserves')}
            error={reserves.error}
            onRetry={() => reserves.refetch()}
          />
        ) : reserves.data && categories.data ? (
          <ReservesSection
            data={reserves.data}
            categories={categories.data}
            today={today.slice(0, 7)}
            selection={selection}
          />
        ) : (
          <Skeleton className="h-[200px] rounded-card" />
        )}
      </div>
    </>
  )
}

function Lead({ budget, today }: { budget: Budget; today: string }) {
  const content = budget.active ? (
    <BudgetHeadline standing={budgetStanding(budget, today)} />
  ) : (
    <InactiveHeadline />
  )
  return <div className="mb-2.5">{content}</div>
}

function NoStatements() {
  if (isHosted(useMode())) return <HostedEmpty view="budget" />
  return <p className="text-sm text-ink-soft">{t('budget.noStatements')}</p>
}
