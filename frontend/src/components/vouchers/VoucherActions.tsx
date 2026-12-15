import { useState } from 'react'
import { AddSheet } from '@/components/add/AddSheet'
import {
  Action,
  ConfirmBox,
  Failure,
  SECTION,
  SECTION_TITLE,
} from '@/components/transactions/linkParts'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { useDeleteVoucher, useUnconfirmVoucher } from '@/lib/voucherQueries'

interface VoucherActionsProps {
  tx: Tx
  /** After deleting it there is no row left: closes the detail. */
  onDeleted: () => void
}

/** In the detail of a transfer voucher: while it waits for its statement, edit (its form) and
 * delete (after a confirmation; an own transfer's two legs go together); once a statement
 * confirmed it, "not this transaction" undoes that match. A card provisional (no voucher) shows
 * nothing. */
export function VoucherActions({ tx, onDeleted }: VoucherActionsProps) {
  const voucher = tx.voucher
  if (!voucher) return null
  return (
    <section aria-label={t('vouchers.actions.title')} className={SECTION} data-testid="voucher-actions">
      <h3 className={SECTION_TITLE}>{t('vouchers.actions.title')}</h3>
      {voucher.state === 'open' ? (
        <OpenActions tx={tx} own={voucher.mode === 'own'} onDeleted={onDeleted} />
      ) : (
        <ConfirmedActions fingerprint={tx.fingerprint} />
      )}
    </section>
  )
}

interface OpenActionsProps {
  tx: Tx
  own: boolean
  onDeleted: () => void
}

function OpenActions({ tx, own, onDeleted }: OpenActionsProps) {
  const remove = useDeleteVoucher()
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Action onClick={() => setEditing(true)}>{t('vouchers.actions.edit')}</Action>
        <Action onClick={() => setConfirming(true)}>{t('vouchers.actions.delete')}</Action>
      </div>
      {confirming && (
        <ConfirmBox
          label={t('vouchers.actions.deleteLabel')}
          confirmLabel={t('vouchers.actions.deleteConfirm')}
          busy={remove.isPending}
          onConfirm={() =>
            remove.mutate(tx.fingerprint, {
              onSuccess: () => {
                setConfirming(false)
                onDeleted()
              },
            })
          }
          onCancel={() => setConfirming(false)}
        >
          {own ? t('vouchers.actions.deleteOwnWarning') : t('vouchers.actions.deleteWarning')}
        </ConfirmBox>
      )}
      <Failure error={remove.error} />
      {editing && (
        // Escape closes the form only, not the phone's detail screen around it.
        <div
          className="contents"
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.stopPropagation()
          }}
        >
          <AddSheet start="transfer" editing={tx} onClose={() => setEditing(false)} />
        </div>
      )}
    </>
  )
}

function ConfirmedActions({ fingerprint }: { fingerprint: string }) {
  const unconfirm = useUnconfirmVoucher()
  return (
    <>
      <p className="text-[13px] text-ink-2">{t('vouchers.actions.unconfirmHint')}</p>
      <div className="flex flex-wrap gap-2">
        <Action disabled={unconfirm.isPending} onClick={() => unconfirm.mutate(fingerprint)}>
          {t('vouchers.actions.unconfirm')}
        </Action>
      </div>
      <Failure error={unconfirm.error} />
    </>
  )
}
