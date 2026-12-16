// Near statement matches of unconfirmed alerts (pure): a statement row with another amount that
// may be the charge an alert announced. Review lists them under the alert; Transactions marks the
// row that stands in for the alert.
import { t } from '@/i18n'
import { ApiError, type NearAlert, type Tx } from './api'
import { formatDop, formatExactMoney, formatUsd } from './money'

const MINUS = '−'

/** A difference to the cent with an explicit sign: "+RD$ 250.00", "−US$ 4.30", "RD$ 0.00". */
export function signedExactMoney(cents: number, currency: string): string {
  const amount = formatExactMoney(Math.abs(cents), currency)
  if (cents === 0) return amount
  return `${cents < 0 ? MINUS : '+'}${amount}`
}

/** The alert's amount, short: "RD$ 900", "US$ 11.99". */
export function alertAmountText(alert: Pick<NearAlert, 'amount_cents' | 'currency'>): string {
  return alert.currency === 'USD' ? formatUsd(alert.amount_cents) : formatDop(alert.amount_cents)
}

/** The row's amount minus the alert's (both as positive amounts of the same direction). */
export function alertDifference(tx: Pick<Tx, 'amount_cents'>, alert: Pick<NearAlert, 'amount_cents'>): number {
  return Math.abs(tx.amount_cents) - Math.abs(alert.amount_cents)
}

/** The row's question when it stands in for an alert: the near-alert question with its amount; null without. */
export function nearQuestion(tx: Pick<Tx, 'near_alert'>): string | null {
  if (!tx.near_alert) return null
  return t('transactions.question.nearAlert', { amount: alertAmountText(tx.near_alert) })
}

/** HTTP 409 on a link: the statement row is no longer near the alert (claimed meanwhile, or it
 * got edits of its own). */
const CONFLICT = 409

/** A failed "It is this one", said in words when the row is gone; any other error as it came. */
export function linkError(error: unknown): unknown {
  if (error instanceof ApiError && error.status === CONFLICT) return new Error(t('review.near.gone'))
  return error
}
