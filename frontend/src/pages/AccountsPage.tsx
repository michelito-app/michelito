import { useLocation, useSearchParams } from 'react-router'
import { AccountDetail } from '@/components/accounts/AccountDetail'
import { AccountsOverview } from '@/components/accounts/AccountsOverview'
import { DetailPage } from '@/components/accounts/DetailPage'
import { CashBoxCard } from '@/components/cashBox/CashBoxCard'
import { LoanCard } from '@/components/loans/LoanCard'
import { LoadError } from '@/components/LoadError'
import { PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import { Skeleton } from '@/components/ui/skeleton'
import type { Account, Loan } from '@/lib/api'
import { CASH_BOX_ID, CASH_BOX_KEY, CASH_KIND, localToday } from '@/lib/cashBox'
import { useLoans } from '@/lib/loanQueries'
import { loanIdOf } from '@/lib/loans'
import { useAccounts, useCashBox, useNetWorth } from '@/lib/queries'
import { useToday } from '@/lib/todayQueries'
import { cn } from '@/lib/utils'

/** Accounts screen. Without `?account=` it is the overview: a sentence with what the user has and
 * owes, net worth in one card and every account in grouped cards (the chart and the breakdown
 * live in Reports → Net worth). With
 * `?account=<key>` (a statement account, `loan-<id>` or the cash box) it is that account's page. */
export function AccountsPage() {
  const [params] = useSearchParams()
  const accounts = useAccounts()
  const cash = useCashBox()
  const loans = useLoans()
  const worth = useNetWorth()
  const location = useLocation()
  const month = localToday().slice(0, 7)
  const requested = params.get('account')
  const cashChosen =
    requested === CASH_BOX_KEY || (requested === null && location.hash === `#${CASH_BOX_ID}`)
  const loanId = loanIdOf(requested)
  // Which cards are due (and the server's today); the month does not change them. Only the
  // overview uses them, so an account's own page does not ask.
  const due = useToday(month, null, showsOverview(requested, cashChosen, loanId, accounts.data))

  if (accounts.isError) {
    return (
      <LoadError what={t('accounts.loadWhat')} error={accounts.error} onRetry={() => accounts.refetch()} />
    )
  }
  if (accounts.isPending) return <PageSkeleton />

  const today = localToday()
  const withStatements = accounts.data.filter((a) => a.kind !== CASH_KIND)
  const chosen = withStatements.find((a) => a.key === requested)

  if (loanId !== null) {
    const loan = loans.data?.find((l) => l.id === loanId)
    return (
      <DetailPage>
        <LoanPanel loan={loan} pending={loans.isPending} today={today} />
      </DetailPage>
    )
  }
  if (cashChosen) {
    return (
      <DetailPage>
        <CashBoxCard today={today} titled />
      </DetailPage>
    )
  }
  if (chosen !== undefined) return <AccountDetail account={chosen} today={today} />
  if (
    withStatements.length === 0 &&
    !cash.isPending &&
    !loans.isPending &&
    cash.data == null &&
    (loans.data ?? []).length === 0
  ) {
    return <NoAccounts />
  }
  // The list is built from four answers of very different heights, and the headline's second line
  // from the cards that are due: it waits for all of them behind one placeholder, instead of
  // growing (and pushing what is being read) as each arrives. A failed `due` only drops that line.
  if (worth.isPending || loans.isPending || cash.isPending || (due.isPending && !due.isError)) {
    return <PageSkeleton />
  }

  if (worth.isError) {
    return <LoadError what={t('accounts.netWorth.loadWhat')} error={worth.error} onRetry={() => worth.refetch()} />
  }

  return (
    <AccountsOverview
      accounts={withStatements}
      loans={loans.data ?? []}
      cash={cash.data ?? null}
      worth={worth.data}
      cardsDue={due.data?.cards_due ?? []}
      today={due.data?.today ?? today}
      month={month}
    />
  )
}

/** Whether the page will be the overview: no loan, no cash box and no known account was asked for
 * (an unknown key falls back to the overview). False while the accounts are still on their way. */
function showsOverview(
  requested: string | null,
  cashChosen: boolean,
  loanId: number | null,
  accounts: readonly Account[] | undefined,
): boolean {
  if (cashChosen || loanId !== null) return false
  if (requested === null) return true
  return accounts !== undefined && !accounts.some((a) => a.key === requested && a.kind !== CASH_KIND)
}

function LoanPanel({ loan, pending, today }: { loan: Loan | undefined; pending: boolean; today: string }) {
  if (loan !== undefined) return <LoanCard loan={loan} today={today} />
  if (pending) return <Skeleton className="h-96 rounded-2xl" />
  return (
    <div className={cn(PANEL, 'px-6 py-10 text-center')}>
      <h1 className="text-base font-semibold">{t('loans.card.unknown')}</h1>
    </div>
  )
}

function NoAccounts() {
  return (
    <div className={cn(PANEL, 'flex flex-col gap-2 px-6 py-10 text-center')}>
      <h1 className="text-xl font-bold tracking-tight">{t('accounts.title')}</h1>
      <p className="text-sm text-muted-foreground">
        {t('accounts.none.before')}{' '}
        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px] text-foreground">
          uv run michelito sync
        </code>
        .
      </p>
    </div>
  )
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('accounts.loading')} className="flex flex-col gap-5">
      <Skeleton className="h-9 w-48 rounded-[10px]" />
      <Skeleton className="h-64 rounded-2xl" />
      {[0, 1].map((i) => (
        <Skeleton key={i} className="h-40 rounded-2xl" />
      ))}
    </div>
  )
}
