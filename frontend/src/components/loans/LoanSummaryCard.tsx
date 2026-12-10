import { ChevronRight } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import type { Loan } from '@/lib/api'
import { formatMoney } from '@/lib/links'
import { balanceText, loanAccountKey, progress, rateText, remainingLine } from '@/lib/loans'
import { cn } from '@/lib/utils'

/** A loan in «Deudas»: what is owed, how much is paid off and when it ends; it opens the
 * loan's card in Accounts. */
export function LoanSummaryCard({ loan }: { loan: Loan }) {
  const titleId = useId()
  const share = progress(loan)
  return (
    <article
      data-testid="loan-summary"
      aria-labelledby={titleId}
      className={cn(PANEL, 'flex flex-col gap-3 p-4')}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 id={titleId} className="text-[16px] font-extrabold break-words text-ink">
            {loan.name}
          </h3>
          <span className="text-[13px] text-ink-soft tabular-nums">
            {t('loans.card.rate', { rate: rateText(loan.rate_bp) })} ·{' '}
            {t('loans.card.of', { amount: formatMoney(loan.principal_cents, loan.currency) })}
          </span>
        </div>
        <span className="text-[16px] font-extrabold whitespace-nowrap text-ink tabular-nums">{balanceText(loan)}</span>
      </header>
      <div aria-hidden="true" className="h-2 w-full overflow-hidden rounded-full bg-track">
        <div
          className="h-full origin-left rounded-full bg-teal transition-transform duration-300"
          style={{ transform: `scaleX(${share})` }}
        />
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] font-semibold tabular-nums">{remainingLine(loan)}</span>
        <Link
          to={`/accounts?account=${loanAccountKey(loan.id)}`}
          aria-label={t('loans.list.openLabel', { name: loan.name })}
          className={cn(
            '-mx-1 inline-flex min-h-11 items-center gap-1 rounded-full px-1 text-[13px] font-bold text-teal no-underline hover:bg-chip',
            FOCUS,
          )}
        >
          {t('loans.list.open')}
          <ChevronRight size={15} aria-hidden="true" />
        </Link>
      </footer>
    </article>
  )
}
