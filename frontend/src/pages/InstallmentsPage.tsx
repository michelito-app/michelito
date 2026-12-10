import { Plus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { FoldLine } from '@/components/calm/FoldLine'
import { Headline } from '@/components/calm/Headline'
import { SectionCard } from '@/components/calm/SectionCard'
import { BUTTON_QUIET, CARD, NOTE, ROW_AMOUNT } from '@/components/calm/styles'
import { ComingUpCard } from '@/components/installments/ComingUpCard'
import { LoanRow } from '@/components/installments/LoanRow'
import { NewPlanSheet } from '@/components/installments/NewPlanSheet'
import { PlanRow } from '@/components/installments/PlanRow'
import { LoanFormSheet } from '@/components/loans/LoanFormSheet'
import { LoadError } from '@/components/LoadError'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { InstallmentPlan, Loan } from '@/lib/api'
import {
  activeLoans,
  activePlans,
  headlineSub,
  headlineTitle,
  isLoanFinished,
  isPlanFinished,
  owedParts,
  totalText,
  upcoming,
} from '@/lib/debts'
import { useInstallments } from '@/lib/installmentQueries'
import { useLoans } from '@/lib/loanQueries'
import { useMonths, useRecurring, useSummary } from '@/lib/queries'
import { useToday } from '@/lib/todayQueries'
import { cn } from '@/lib/utils'

type Creating = 'loan' | 'plan' | null

/** «Cuotas»: one sentence with what is owed and paid a month, the next installments, the loans
 * and the purchases in installments; the finished ones fold at the end. No month: it is always
 * today's picture. */
export function InstallmentsPage() {
  const loans = useLoans()
  const plans = useInstallments()
  const [creating, setCreating] = useState<Creating>(null)
  const rate = useLatestRate(
    [...(loans.data ?? []), ...(plans.data ?? [])].some((one) => one.currency === 'USD'),
  )

  if (loans.isError || plans.isError) {
    return (
      <div className="flex max-w-[960px] flex-col gap-3.5">
        {loans.isError && (
          <LoadError what={t('loans.section.loadWhat')} error={loans.error} onRetry={() => loans.refetch()} />
        )}
        {plans.isError && (
          <LoadError
            what={t('installments.plans.loadWhat')}
            error={plans.error}
            onRetry={() => plans.refetch()}
          />
        )}
      </div>
    )
  }
  // With US$ the totals wait for the rate too, so they never jump from "RD$ … + US$ …" to "≈".
  if (loans.isPending || plans.isPending || rate.isPending) return <PageSkeleton />
  return (
    <>
      <Debts loans={loans.data} plans={plans.data} rate={rate.value} onCreate={setCreating} />
      {creating === 'plan' && (
        <NewPlanSheet onClose={() => setCreating(null)} onCreated={() => setCreating(null)} />
      )}
      {creating === 'loan' && <LoanFormSheet loan={null} onClose={() => setCreating(null)} />}
    </>
  )
}

interface DebtsProps {
  loans: readonly Loan[]
  plans: readonly InstallmentPlan[]
  rate: string | null
  onCreate: (what: Creating) => void
}

function Debts({ loans, plans, rate, onCreate }: DebtsProps) {
  // A plan's day comes from Recurring: without it (still loading, or failed) the plans simply
  // stay out of "Coming up", which never guesses a day.
  const recurring = useRecurring(null)
  // "Coming up" counts from the server's today (its own month: no month is asked for); until it
  // arrives there is no next installment rather than one measured by the browser's clock.
  const isOwing = activeLoans(loans).length + activePlans(plans).length > 0
  const today = useToday('', null, isOwing).data?.today ?? null
  const next = upcoming(loans, plans, recurring.data?.items ?? [], today)
  const finishedLoans = loans.filter(isLoanFinished)
  const finishedPlans = plans.filter(isPlanFinished)
  const finishedCount = finishedLoans.length + finishedPlans.length
  return (
    <>
      <header>
        <Headline
          title={headlineTitle(loans, plans, rate)}
          sub={headlineSub(loans, plans, next[0]?.day ?? null, today)}
        />
      </header>
      <div className="flex max-w-[960px] flex-col gap-3.5">
        {today !== null && <ComingUpCard next={next} today={today} />}
        <DebtCard
          title={t('installments.loans.title')}
          total={totalText(owedParts(loans, []), rate)}
          isEmpty={activeLoans(loans).length === 0}
          empty={[t('loans.section.empty.title'), t('loans.section.empty.hint')]}
          action={t('loans.section.new')}
          onNew={() => onCreate('loan')}
          testId="loans"
        >
          {activeLoans(loans).map((loan) => (
            <LoanRow key={loan.id} loan={loan} />
          ))}
        </DebtCard>
        <DebtCard
          title={t('installments.plans.card')}
          total={totalText(owedParts([], plans), rate)}
          isEmpty={activePlans(plans).length === 0}
          empty={[t('installments.page.empty.title'), t('installments.page.empty.hint')]}
          action={t('installments.page.new')}
          onNew={() => onCreate('plan')}
          testId="installment-plans"
        >
          {activePlans(plans).map((plan) => (
            <PlanRow key={plan.id} plan={plan} />
          ))}
        </DebtCard>
        {finishedCount > 0 && (
          <FoldLine label={t('installments.finished', { count: finishedCount })}>
            <div data-testid="debts-finished" className={cn(CARD, 'px-4 py-1')}>
              {finishedLoans.map((loan) => (
                <LoanRow key={`loan-${loan.id}`} loan={loan} />
              ))}
              {finishedPlans.map((plan) => (
                <PlanRow key={`plan-${plan.id}`} plan={plan} />
              ))}
            </div>
          </FoldLine>
        )}
      </div>
    </>
  )
}

/** The newest month's rate (US$ → RD$), asked for only when some amount is in US$; pending
 * while it is on its way (a failed question is not pending: the totals go unconverted). No
 * endpoint carries just the rate, so it comes from that month's Summary. */
function useLatestRate(isNeeded: boolean): { value: string | null; isPending: boolean } {
  const months = useMonths(null, isNeeded)
  const newest = isNeeded ? (months.data?.[0]?.month ?? null) : null
  const summary = useSummary(newest)
  const isPending = isNeeded && (months.isPending || (newest !== null && summary.isPending))
  return { value: summary.data?.rate?.value ?? null, isPending }
}

interface DebtCardProps {
  title: string
  total: string
  isEmpty: boolean
  /** Title and hint when there is nothing to list. */
  empty: [string, string]
  action: string
  onNew: () => void
  testId: string
  children: ReactNode
}

/** "Loans" or "Purchases in installments": the total at the right of the title, the rows (or
 * what to do when there are none) and the button that adds one. */
function DebtCard({ title, total, isEmpty, empty, action, onNew, testId, children }: DebtCardProps) {
  return (
    <SectionCard
      title={title}
      aside={!isEmpty && <b className={cn(ROW_AMOUNT, 'text-[14px]')}>{total}</b>}
    >
      {isEmpty ? (
        <div className="mt-1.5 flex flex-col gap-1">
          <p className="text-[15px] font-bold text-ink">{empty[0]}</p>
          <p className={NOTE}>{empty[1]}</p>
        </div>
      ) : (
        <div data-testid={testId} className="mt-1 flex flex-col">
          {children}
        </div>
      )}
      <div className="mt-3 flex">
        <button type="button" aria-haspopup="dialog" onClick={onNew} className={BUTTON_QUIET}>
          <Plus size={16} aria-hidden="true" />
          {action}
        </button>
      </div>
    </SectionCard>
  )
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('loans.page.loading')} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-72 max-w-full rounded-[10px]" />
        <Skeleton className="h-5 w-64 max-w-full" />
      </div>
      <div className="flex max-w-[960px] flex-col gap-3.5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-36 rounded-card" />
        ))}
      </div>
    </div>
  )
}
