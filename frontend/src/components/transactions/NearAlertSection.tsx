import { NearLine } from '@/components/review/NearLine'
import { Action, Failure, SECTION, SECTION_TITLE } from '@/components/transactions/linkParts'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { alertDifference } from '@/lib/near'
import { useDecideProvisional, useLinkProvisional } from '@/lib/queries'

interface NearAlertSectionProps {
  tx: Tx
  /** After "Yes, it is this one" the row takes the alert's fingerprint, so this one is gone: closes the
   * detail (the list shows the linked row). */
  onLinked: () => void
  /** After "Reversed" or "Keep both": the row as it is now (no `near_alert`), so the
   * page's pinned copy of it (shown while the row is outside the list) is not stale. */
  onDecided: (tx: Tx) => void
}

/** In the detail of a statement row that stands in for an unconfirmed alert with another amount
 * (`near_alert`): the alert, and the same choice as in Review. "Yes, it is this one" links the alert to
 * this row; "Reversed" reverses the alert (never charged: it counts nowhere); "Keep both" says it is
 * another charge (the alert counts again). Nothing for any other row. */
export function NearAlertSection({ tx, onLinked, onDecided }: NearAlertSectionProps) {
  const link = useLinkProvisional()
  const decide = useDecideProvisional()
  const alert = tx.near_alert
  if (!alert) return null
  const pending = link.isPending || decide.isPending
  const merchant = alert.merchant
  // The row no longer stands in for the alert: the page's copy of it drops the question too.
  const choose = (decision: 'reverse' | 'keep') => {
    link.reset()
    decide.mutate(
      { fingerprint: alert.fingerprint, decision },
      { onSuccess: () => onDecided({ ...tx, near_alert: null }) },
    )
  }
  return (
    <section aria-label={t('transactions.near.title')} className={SECTION} data-testid="near-alert">
      <h3 className={SECTION_TITLE}>{t('transactions.near.title')}</h3>
      <p className="text-[13px] text-ink-2">{t('transactions.near.intro')}</p>
      <div className="flex flex-col gap-1">
        <span className="text-[12px] font-semibold text-muted-foreground">{t('transactions.near.alertLabel')}</span>
        <NearLine
          day={alert.day}
          description={alert.merchant}
          amount_cents={alert.amount_cents}
          currency={alert.currency}
          difference_cents={alertDifference(tx, alert)}
          differenceKey="transactions.near.difference"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Action
          primary
          disabled={pending}
          label={t('transactions.near.yesLabel', { merchant })}
          onClick={() => {
            decide.reset()
            link.mutate({ fingerprint: alert.fingerprint, row: tx.fingerprint }, { onSuccess: onLinked })
          }}
        >
          {t('transactions.near.yes')}
        </Action>
        <Action
          disabled={pending}
          label={t('transactions.reverse.label', { merchant })}
          onClick={() => choose('reverse')}
        >
          {t('transactions.reverse.action')}
        </Action>
        <Action
          disabled={pending}
          label={t('transactions.near.keepLabel', { merchant })}
          onClick={() => choose('keep')}
        >
          {t('transactions.near.keep')}
        </Action>
      </div>
      <Failure error={link.error ?? decide.error} />
    </section>
  )
}
