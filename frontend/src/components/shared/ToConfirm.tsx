// "To confirm" on the Shared home: what /api/shared already suggests (deposits that look like a
// payment from someone who owes, expenses that look shared, "Review your people" once after the
// migration), each with one button.
import { SectionCard } from '@/components/calm/SectionCard'
import { AMOUNT, BUTTON_GHOST, BUTTON_PRIMARY, BUTTON_QUIET, NOTE, ROW, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { LinkedTx } from '@/lib/api'
import { displayName } from '@/lib/displayName'
import { formatMoney } from '@/lib/links'
import { shortDay } from '@/lib/months'
import { useMarkReviewed } from '@/lib/queries'
import type { PaymentSuggestion } from '@/lib/sharedApi'
import { confirmPossiblePayment, useLedgerWrite } from '@/lib/sharedQueries'
import { cn } from '@/lib/utils'

interface ToConfirmProps {
  payments: readonly PaymentSuggestion[]
  suggestions: readonly LinkedTx[]
  review: boolean
  onSplit: (tx: LinkedTx) => void
  onReview: () => void
}

export function ToConfirm({ payments, suggestions, review, onSplit, onReview }: ToConfirmProps) {
  const count = payments.length + suggestions.length + (review ? 1 : 0)
  if (count === 0) return null
  return (
    <SectionCard
      title={t('shared.confirm.title')}
      aside={<span className={cn(NOTE, 'shrink-0')}>{t('shared.confirm.count', { count })}</span>}
    >
      <ul className="mt-1 flex flex-col">
        {review && (
          <li className={ROW}>
            <span className="flex min-w-0 flex-col">
              <span className={ROW_NAME}>{t('shared.confirm.review')}</span>
              <span className={NOTE}>{t('shared.confirm.reviewText')}</span>
            </span>
            <button type="button" aria-haspopup="dialog" onClick={onReview} className={BUTTON_PRIMARY}>
              {t('shared.confirm.reviewOpen')}
            </button>
          </li>
        )}
        {payments.map((payment, index) => (
          <PaymentRow key={payment.fingerprint} payment={payment} primary={index === 0 && !review} />
        ))}
        {suggestions.map((tx, index) => {
          const merchant = displayName(tx.merchant)
          const first = index === 0 && !review && payments.length === 0
          return (
            <li key={tx.fingerprint} className={ROW}>
              <span className="flex min-w-0 flex-col">
                <span className={cn(ROW_NAME, 'break-words')}>{t('shared.confirm.shared', { merchant })}</span>
                <span className={NOTE}>
                  <span className={AMOUNT}>{formatMoney(Math.abs(tx.amount_cents), tx.currency)}</span>
                  {' · '}
                  {shortDay(tx.day)}
                </span>
              </span>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t('shared.confirm.splitLabel', { merchant })}
                onClick={() => onSplit(tx)}
                className={first ? BUTTON_PRIMARY : BUTTON_QUIET}
              >
                {t('shared.confirm.split')}
              </button>
            </li>
          )
        })}
      </ul>
    </SectionCard>
  )
}

/** "Is this deposit a payment from Luis?": its amount, day and account, then "Yes, from Luis"
 * (records it as Luis's payment, linked to the deposit, through the usual payment route) or "No"
 * (To review's "not a payment": it does not come back). */
function PaymentRow({ payment, primary }: { payment: PaymentSuggestion; primary: boolean }) {
  const record = useLedgerWrite()
  const dismiss = useMarkReviewed()
  const busy = record.isPending || dismiss.isPending
  const name = payment.contact_name
  const amount = formatMoney(Math.abs(payment.amount_cents), payment.currency)
  const error = record.error ?? dismiss.error
  function confirm() {
    record.mutate(() => confirmPossiblePayment({ ...payment, amount_cents: Math.abs(payment.amount_cents) }))
  }
  function decline() {
    dismiss.mutate({ kind: 'possible_payment', fingerprint: payment.fingerprint, reviewed: true })
  }
  return (
    <li className={cn(ROW, 'flex-wrap')} data-testid="payment-suggestion">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn(ROW_NAME, 'break-words')}>{t('shared.confirm.payment', { name })}</span>
        <span className={NOTE}>
          <span className={AMOUNT}>{amount}</span>
          {' · '}
          {shortDay(payment.day)}
          {' · '}
          {payment.account_label}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          aria-label={t('shared.confirm.paymentNoLabel', { amount, name })}
          disabled={busy}
          onClick={decline}
          className={BUTTON_GHOST}
        >
          {t('shared.confirm.paymentNo')}
        </button>
        <button
          type="button"
          aria-label={t('shared.confirm.paymentYesLabel', { amount, name })}
          disabled={busy}
          onClick={confirm}
          className={primary ? BUTTON_PRIMARY : BUTTON_QUIET}
        >
          {t('shared.confirm.paymentYes', { name })}
        </button>
      </span>
      {error && (
        <p role="alert" className="basis-full text-[13px] text-over-ink">
          {t('shared.confirm.saveError', { message: error.message })}
        </p>
      )}
    </li>
  )
}
