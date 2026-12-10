import { useId } from 'react'
import { Link } from 'react-router'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { FOCUS, NOTE, ROW_AMOUNT } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Loan } from '@/lib/api'
import { isLoanFinished, loanCaption } from '@/lib/debts'
import { formatMoney } from '@/lib/links'
import { balanceText, loanAccountKey, remainingLine } from '@/lib/loans'
import { cn } from '@/lib/utils'

/** A loan in «Cuotas»: its name and balance, the rate, installment and end, a bar of what is
 * paid against the amount lent and how many installments are left. The row opens the loan's
 * detail in Accounts. */
export function LoanRow({ loan }: { loan: Loan }) {
  const detailsId = useId()
  const isDone = isLoanFinished(loan)
  return (
    <article data-testid="loan-summary" className="py-3.5 last:pb-1 [&+&]:border-t [&+&]:border-line">
      <Link
        to={`/accounts?account=${loanAccountKey(loan.id)}`}
        aria-label={t('loans.list.openLabel', { name: loan.name })}
        aria-describedby={detailsId}
        className={cn('-mx-2 block rounded-tile px-2 py-1 text-ink no-underline hover:bg-ground', FOCUS)}
      >
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="min-w-0 text-[15.5px] font-extrabold break-words">{loan.name}</h3>
          <b className={ROW_AMOUNT}>{balanceText(loan)}</b>
        </div>
        <div id={detailsId}>
          <p className={cn(NOTE, 'mt-0.5 tabular-nums')}>{loanCaption(loan)}</p>
          <ProgressBar value={loan.paid_cents} max={loan.principal_cents} className="mt-2.5" />
          <p className={cn(NOTE, 'mt-[7px] flex justify-between gap-3 tabular-nums')}>
            <b className="font-bold text-ink">
              {t('installments.loan.paid', { amount: formatMoney(loan.paid_cents, loan.currency) })}
            </b>
            <span className="text-right">
              {isDone
                ? remainingLine(loan)
                : t('installments.loan.toGo', { count: loan.installments_left })}
            </span>
          </p>
        </div>
      </Link>
    </article>
  )
}
