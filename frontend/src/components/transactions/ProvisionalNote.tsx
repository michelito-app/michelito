import { Clock, ShieldAlert, Undo2 } from 'lucide-react'
import { Action, Failure } from '@/components/transactions/linkParts'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { useDecideProvisional } from '@/lib/queries'
import { canReverse, noteDetail } from '@/lib/vouchers'

interface ProvisionalNoteProps {
  tx: Tx
  /** After "Reversed" or "Not reversed": the row as it is now, so the page's pinned copy of it
   * (shown while the row is outside the list) says the same as the list. */
  onDecided?: (tx: Tx) => void
}

/** In the detail: the movement comes from a bank alert or a transfer voucher and its statement
 * has not arrived yet. It counts like any other; the statement confirms it (keeping the edits)
 * when it arrives. "Reversed" (the merchant reversed it and no alert said so) takes it out of
 * every total; a reversed one says so, with "Not reversed" to undo it. */
export function ProvisionalNote({ tx, onDecided }: ProvisionalNoteProps) {
  const approved = tx.approved ? <ApprovedNote /> : null
  if (tx.reversal) return <Reversed tx={tx} onDecided={onDecided} />
  if (!tx.provisional) return approved
  return (
    <>
      <Pending tx={tx} onDecided={onDecided} />
      {approved}
    </>
  )
}

function Pending({ tx, onDecided }: ProvisionalNoteProps) {
  const decide = useDecideProvisional()
  const detail = tx.voucher ? noteDetail(tx) : t('transactions.provisional.detail')
  return (
    <div className="flex flex-col items-start gap-2">
      <p
        data-testid="provisional-note"
        className="flex items-start gap-1.5 rounded-xl bg-warning-soft px-3 py-2 text-[13px] text-warning-ink"
      >
        <Clock size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          <strong className="font-semibold">{t('transactions.provisional.title')}</strong>{' '}
          {detail}
        </span>
      </p>
      {canReverse(tx) && (
        <Action
          disabled={decide.isPending}
          label={t('transactions.reverse.label', { merchant: tx.merchant })}
          onClick={() =>
            decide.mutate(
              { fingerprint: tx.fingerprint, decision: 'reverse' },
              { onSuccess: () => onDecided?.({ ...tx, reversal: 'pending' }) },
            )
          }
        >
          {t('transactions.reverse.action')}
        </Action>
      )}
      <Failure error={decide.error} />
    </div>
  )
}

/** A reversed provisional: listed (struck through) but counted nowhere. "Not reversed" forgets
 * the decision: it counts again as a provisional. */
function Reversed({ tx, onDecided }: ProvisionalNoteProps) {
  const decide = useDecideProvisional()
  const confirmed = tx.reversal === 'confirmed'
  return (
    <div className="flex flex-col items-start gap-2">
      <p
        data-testid="reversed-note"
        className="flex items-start gap-1.5 rounded-xl bg-chip px-3 py-2 text-[13px] text-chip-ink"
      >
        <Undo2 size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span className="flex flex-col">
          <strong className="font-semibold">
            {confirmed ? t('transactions.reversed.confirmed') : t('transactions.reversed.pending')}
          </strong>
          <span>
            {confirmed ? t('transactions.reversed.confirmedDetail') : t('transactions.reversed.pendingDetail')}
          </span>
        </span>
      </p>
      <Action
        disabled={decide.isPending}
        onClick={() =>
          decide.mutate(
            { fingerprint: tx.fingerprint, decision: null },
            { onSuccess: () => onDecided?.({ ...tx, reversal: null }) },
          )
        }
      >
        {t('transactions.reverse.undo')}
      </Action>
      <Failure error={decide.error} />
    </div>
  )
}

/** In the detail (hosted): it entered because the person approved an email that could not be
 * verified as the bank's; it can be taken back in Settings. */
function ApprovedNote() {
  return (
    <p
      data-testid="approved-note"
      className="flex items-start gap-1.5 rounded-xl bg-danger-soft px-3 py-2 text-[13px] text-danger-ink"
    >
      <ShieldAlert size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>{t('forwarding.badge.approvedDetail')}</span>
    </p>
  )
}
