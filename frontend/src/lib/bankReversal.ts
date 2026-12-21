// A bank debit given back by a "DEV ..." credit (`Tx.bank_reversal`): the texts of its detail
// section and its list badge, and the way to the other half. The server pairs them
// (src/michelito/analysis/reversals.py).
import { t } from '@/i18n'
import type { Tx } from './api'
import { formatMoney, shortDay } from './links'

export interface BankReversalView {
  title: string
  body: string
  /** The other half's place in Transactions (its month, selected). */
  href: string
  linkText: string
}

/** The detail section of either half; null for any other row. */
export function bankReversalView(tx: Tx): BankReversalView | null {
  const other = tx.bank_reversal
  if (!other) return null
  const day = shortDay(other.day)
  const params = new URLSearchParams({ month: other.day.slice(0, 7), tx: other.fingerprint })
  const href = `/transactions?${params.toString()}`
  if (other.role === 'returned') {
    return {
      title: t('transactions.bankReversal.returnedTitle'),
      body: t('transactions.bankReversal.returnedBody', {
        amount: formatMoney(Math.abs(other.amount_cents), other.currency),
        day,
      }),
      href,
      linkText: t('transactions.bankReversal.seeReturn'),
    }
  }
  return {
    title: t('transactions.bankReversal.returnOfTitle'),
    body: t('transactions.bankReversal.returnOfBody', { merchant: other.merchant, day }),
    href,
    linkText: t('transactions.bankReversal.seeOriginal'),
  }
}

/** The list badge: "Returned" on the debit, "Return" on the credit; null for any other row. */
export function bankReversalBadge(tx: Tx): string | null {
  const other = tx.bank_reversal
  if (!other) return null
  return other.role === 'returned'
    ? t('transactions.badge.returned')
    : t('transactions.badge.returnOf')
}
