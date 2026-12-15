import { Clock, ShieldAlert } from 'lucide-react'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { noteDetail } from '@/lib/vouchers'

/** In the detail: the movement comes from a bank alert or a transfer voucher and its statement
 * has not arrived yet. It counts like any other; the statement confirms it (keeping the edits)
 * when it arrives. */
export function ProvisionalNote({ tx }: { tx: Tx }) {
  const approved = tx.approved ? <ApprovedNote /> : null
  if (!tx.provisional) return approved
  return (
    <>
      <Pending tx={tx} />
      {approved}
    </>
  )
}

function Pending({ tx }: { tx: Tx }) {
  const detail = tx.voucher ? noteDetail(tx) : t('transactions.provisional.detail')
  return (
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
