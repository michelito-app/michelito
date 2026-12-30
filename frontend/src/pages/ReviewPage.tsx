import { useSearchParams } from 'react-router'
import { MonthSteps } from '@/components/calm/MonthSteps'
import { ProposalsPanel } from '@/components/connector/ProposalsPanel'
import { RecordedPanel } from '@/components/connector/RecordedPanel'
import { useAnsweredProposals } from '@/lib/proposals'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { NoMonths } from '@/components/cards/NoMonths'
import { ReviewScreen } from '@/components/review/ReviewScreen'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { ACCOUNTS_PARAM } from '@/lib/accountFilter'
import { localToday, neighbors, resolveMonth, returnTarget } from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import { useMonths } from '@/lib/queries'
import { chipLabel } from '@/lib/summaryLabels'
import { useAccountSelection } from '@/lib/useAccountSelection'

/** The review list (`/review?month=…`): a link of its own in the menu, and where the Summary's
 * «To review» card leads. On top, the Summary's row of filters: «‹ month ›» (the year only outside
 * this one) and the accounts. Then a sentence that says how many items wait and every item of the
 * month as its own card with its actions; under the sentence, the AI's open proposals
 * (`?proposal=…` is the one its link named); after them, what an AI recorded directly
 * (`?recorded=1`, its link); at the end, folded, what was reviewed this month and
 * the last 12 months. */
export function ReviewPage() {
  const [params, setParams] = useSearchParams()
  // Above the month-keyed screen, so an answered proposal keeps its outcome when the month changes.
  const answers = useAnsweredProposals()
  const { selection, accounts, ready, select } = useAccountSelection()
  const months = useMonths(selection, ready)
  const month = months.data ? resolveMonth(months.data, params.get('month')) : null
  usePublishNavMonth(months.data && month && returnTarget(months.data, month) ? month : null)

  function goTo(target: string | null) {
    const next = new URLSearchParams(target ? { month: target } : {})
    const chosen = params.get(ACCOUNTS_PARAM)
    if (chosen) next.set(ACCOUNTS_PARAM, chosen)
    setParams(next)
  }

  if (months.isError) {
    return <LoadError what={t('summary.page.months')} error={months.error} onRetry={() => months.refetch()} />
  }
  if (!ready || months.isPending) return <Skeleton className="h-[320px] rounded-card" />
  if (month === null) return <NoMonths />
  const option = months.data.find((o) => o.month === month) ?? months.data[0]
  const proposal = Number(params.get('proposal')) || null
  return (
    <>
      <div data-testid="review-header" className="flex flex-wrap items-center gap-2">
        <MonthSteps
          month={month}
          label={chipLabel(option, localToday())}
          months={months.data}
          neighbors={neighbors(months.data, month)}
          onNavigate={goTo}
        />
        {accounts.length > 1 && (
          <AccountPicker
            selection={selection}
            accounts={accounts}
            onChange={select}
            className="h-11 rounded-full border-0 bg-card shadow-control"
          />
        )}
      </div>
      <ReviewScreen
        key={`${month}-${selection?.join(',') ?? 'all'}`}
        month={month}
        selection={selection}
        after={<RecordedPanel focused={params.has('recorded')} />}
      >
        <ProposalsPanel chosen={proposal} answers={answers} />
      </ReviewScreen>
    </>
  )
}
