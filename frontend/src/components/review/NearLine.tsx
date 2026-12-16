import type { ReactNode } from 'react'
import { AMOUNT, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { formatExactMoney } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { signedExactMoney } from '@/lib/near'
import { cn } from '@/lib/utils'

export interface NearLineProps {
  day: string
  /** The statement's text (or the alert's merchant text). */
  description: string
  amount_cents: number
  currency: string
  /** The statement row's amount minus the alert's (signed). */
  difference_cents: number
  /** How the difference reads (`{amount}` is the signed difference); by default «… from the
   * alert», for a statement row. */
  differenceKey?: 'review.near.difference' | 'transactions.near.difference'
  /** The line's action at its right ("It is this one"), when it has one. */
  children?: ReactNode
  testId?: string
}

/** One side of a near match, to compare with the other: the day, the text and the amount to the
 * cent, and how far it is from the alert ("+RD$ 250.00 from the alert"). Review lists the
 * near statement rows under an alert with it; a statement row's detail shows the alert. */
export function NearLine({
  day,
  description,
  amount_cents,
  currency,
  difference_cents,
  differenceKey = 'review.near.difference',
  children,
  testId,
}: NearLineProps) {
  const difference = signedExactMoney(difference_cents, currency)
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-tile border border-line px-3 py-2.5"
    >
      <div className="flex min-w-[12rem] flex-1 flex-col gap-0.5">
        <span
          className="line-clamp-2 min-w-0 text-[14.5px] leading-[1.35] font-bold break-words text-ink"
          title={description}
        >
          {description}
        </span>
        <span className={NOTE}>
          <span className="whitespace-nowrap">
            {shortDay(day)} · <span className={cn(AMOUNT, 'font-bold text-ink')}>{formatExactMoney(amount_cents, currency)}</span>
          </span>
          {' · '}
          <span className={AMOUNT} data-near-difference>
            {t(differenceKey, { amount: difference })}
          </span>
        </span>
      </div>
      {children}
    </div>
  )
}
