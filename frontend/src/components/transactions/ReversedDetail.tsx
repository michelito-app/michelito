import { ArrowLeft, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { HistorySection } from '@/components/log/HistorySection'
import { FOCUS } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { amountLines, dayLabel, originText } from '@/lib/transactions'
import { cn } from '@/lib/utils'
import { ProvisionalNote } from './ProvisionalNote'
import { DETAIL_TITLE_ID, SHEET_QUERY } from './TransactionDetail'

interface ReversedDetailProps {
  tx: Tx
  /** Phone: a full-screen page with «Back» on top; wider, the panel or bottom sheet. */
  mobile: boolean
  inList: boolean
  onSaved: (tx: Tx) => void
  onClose: () => void
  onShowMerchant: (merchant: string) => void
  onShowMonth?: ((tx: Tx) => void) | null
}

/** The detail of a reversed provisional: it counts nowhere and the server refuses edits on it
 * until the reversal is undone, so it shows only what it was, the "Reversed" note with "Not
 * reversed", the way to the merchant (and its month) and its history. Undoing it brings the full
 * detail back (the list's row is no longer reversed). */
export function ReversedDetail({
  tx,
  mobile,
  inList,
  onSaved,
  onClose,
  onShowMerchant,
  onShowMonth = null,
}: ReversedDetailProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (mobile || window.matchMedia(SHEET_QUERY).matches) heading.current?.focus({ preventScroll: true })
  }, [mobile])
  return (
    <div
      data-testid="reversed-detail"
      className="flex flex-col gap-5"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose()
      }}
    >
      {mobile && (
        <div className="sticky top-0 z-10 -mx-4 flex items-center border-b border-border bg-card/95 px-2 py-1 backdrop-blur">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              'inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-[15px] font-semibold text-primary',
              FOCUS,
            )}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            {t('transactions.detail.back')}
          </button>
        </div>
      )}
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
          <span className="text-[13px] text-muted-foreground">
            {dayLabel(tx.day)} · {tx.account_label}
          </span>
          <h2
            id={DETAIL_TITLE_ID}
            ref={heading}
            tabIndex={-1}
            className="max-w-full text-[22px] leading-tight font-bold tracking-[-0.01em] break-words outline-none"
          >
            {tx.merchant}
          </h2>
          <span className="text-[28px] leading-tight font-bold text-ink-soft tabular-nums line-through">
            {amountLines(tx).main}
          </span>
          <span className="text-[13px] text-muted-foreground">{originText(tx)}</span>
          <ProvisionalNote tx={tx} onDecided={onSaved} />
        </div>
        {!mobile && (
          <button
            type="button"
            aria-label={t('transactions.detail.close')}
            onClick={onClose}
            className={cn(
              '-mt-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-foreground xl:hidden',
              FOCUS,
            )}
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface-sunken px-3.5 py-3">
        <span className="text-xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
          {t('transactions.detail.statement')}
        </span>
        <span className="font-mono text-[13px] break-all text-ink-2">{tx.description}</span>
      </div>

      {tx.note && <p className="text-[13px] break-words text-ink-2">{tx.note}</p>}

      {!inList && (
        <p className="text-[13px] text-muted-foreground">{t('transactions.detail.notInList')}</p>
      )}

      <div className="flex flex-wrap gap-2.5">
        <Button
          variant="outline"
          className="h-11 flex-[1_1_140px] rounded-xl border-input bg-card text-sm font-semibold text-ink-2"
          onClick={() => onShowMerchant(tx.merchant)}
        >
          {t('transactions.detail.showMerchant')}
        </Button>
        {onShowMonth && (
          <Button
            variant="outline"
            className="h-11 flex-[1_1_140px] rounded-xl border-input bg-card text-sm font-semibold text-ink-2"
            onClick={() => onShowMonth(tx)}
          >
            {t('transactions.detail.showMonth')}
          </Button>
        )}
      </div>

      <HistorySection fingerprint={tx.fingerprint} />
    </div>
  )
}
