import { type ReactNode, useCallback, useState } from 'react'
import { CashReviewList } from '@/components/cashBox/CashReviewList'
import { FoldLine } from '@/components/calm/FoldLine'
import { Headline } from '@/components/calm/Headline'
import { CARD, CARD_BODY, NOTE } from '@/components/calm/styles'
import { ReviewHistory } from '@/components/reports/ReviewHistory'
import { UndoToast } from '@/components/calm/UndoToast'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { ReviewItem } from '@/lib/api'
import { cashReviewCount } from '@/lib/cashBox'
import { itemPayments } from '@/lib/coverPlan'
import { useUndo } from '@/lib/logQueries'
import {
  useCashBox,
  useEditTransaction,
  useMarkExchange,
  useMarkReviewed,
  useRecurring,
  useReview,
} from '@/lib/queries'
import { cardTitle, findPriceChange, headlineSub, headlineText, itemKey } from '@/lib/review'
import { ledger, useLedgerWrite } from '@/lib/sharedQueries'
import { cn } from '@/lib/utils'
import { ReviewedThisMonth } from './ReviewedThisMonth'
import { ReviewItemCard } from './ReviewItemCard'

const NONE: ReadonlySet<string> = new Set()

interface ReviewScreenProps {
  month: string
  selection: Selection
  /** What goes under the sentence: the AI's open proposals. */
  children?: ReactNode
  /** What goes after what waits: what an AI already recorded. */
  after?: ReactNode
}

/** The review list of a month: the sentence, one card per item, the cash account's own items,
 * and folded at the end what was already reviewed this month and the last 12 months. */
export function ReviewScreen({ month, selection, children, after }: ReviewScreenProps) {
  const review = useReview(month, selection)
  const cash = useCashBox()
  const cashCount = cashReviewCount(cash.data)
  const hasPriceUp = (review.data ?? []).some((item) => item.kind === 'price_up')
  const recurring = useRecurring(month, selection, hasPriceUp)
  const edit = useEditTransaction()
  const mark = useMarkReviewed()
  const pay = useLedgerWrite()
  const exchange = useMarkExchange()
  const undo = useUndo()
  // After "It is a currency exchange": a toast with «Undo» (its change-log entry, when known).
  const [toast, setToast] = useState<{ logId: number | null } | null>(null)
  const closeToast = useCallback(() => setToast(null), [])
  // What was decided leaves the list at once; when new data arrives the server rules.
  const updatedAt = review.dataUpdatedAt
  const [decided, setDecided] = useState<{ at: number; keys: ReadonlySet<string> }>({
    at: updatedAt,
    keys: NONE,
  })
  const hidden = decided.at === updatedAt ? decided.keys : NONE

  if (review.isPending) return <Skeleton className="h-[320px] rounded-card" />

  const items = (review.data ?? []).filter((item) => !hidden.has(itemKey(item)))
  const count = items.length + cashCount
  const series = recurring.data?.items ?? []

  function hide(item: ReviewItem) {
    setDecided((current) => ({
      at: updatedAt,
      keys: new Set([...(current.at === updatedAt ? current.keys : NONE), itemKey(item)]),
    }))
  }

  function confirmOneOff(item: ReviewItem) {
    edit.mutate(
      { fingerprint: item.fingerprint, body: { one_off: true, scope: 'transaction' } },
      { onSuccess: () => hide(item) },
    )
  }

  function markExchange(item: ReviewItem) {
    exchange.mutate(
      { fingerprint: item.fingerprint, withFingerprint: item.exchange_with?.fingerprint ?? null },
      {
        onSuccess: (answer) => {
          hide(item)
          setToast({ logId: answer.log_id })
        },
      },
    )
  }

  function reviewed(item: ReviewItem) {
    if (item.kind === 'possible_cover') {
      const group = item.group_id
      if (group == null) return
      pay.mutate(() => ledger.dismissCovers(group, itemPayments(item)), { onSuccess: () => hide(item) })
      return
    }
    mark.mutate(
      { kind: item.kind, fingerprint: item.fingerprint, reviewed: true },
      { onSuccess: () => hide(item) },
    )
  }

  const error = edit.error ?? mark.error ?? pay.error ?? exchange.error ?? undo.error
  const undoId = toast?.logId ?? null
  const busy = edit.isPending || mark.isPending || pay.isPending || exchange.isPending || undo.isPending
  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <section aria-labelledby="review-title" className="flex min-w-0 flex-col gap-3.5">
        <Headline title={headlineText(count, month)} sub={headlineSub(count, month)} className="px-1 pb-1.5" />
        <h2 id="review-title" className="sr-only">
          {cardTitle(count)}
        </h2>
        {children}
        {review.isError && (
          <p role="alert" className={cn(CARD, CARD_BODY, NOTE)}>
            {t('review.loadError', { message: review.error.message })}
          </p>
        )}
        {error && (
          <p role="alert" className="px-1 text-[13px] text-over-ink">
            {t('review.saveError', { message: error.message })}
          </p>
        )}
        {cash.data && cashCount > 0 && (
          <div className={cn(CARD, CARD_BODY)}>
            <CashReviewList box={cash.data} />
          </div>
        )}
        {items.length > 0 && (
          <ul className="flex min-w-0 flex-col gap-3.5">
            {items.map((item) => (
              <ReviewItemCard
                key={itemKey(item)}
                item={item}
                selection={selection}
                series={findPriceChange(item, series)}
                busy={busy}
                onReviewed={reviewed}
                onOneOff={confirmOneOff}
                onDone={hide}
                onExchange={markExchange}
              />
            ))}
          </ul>
        )}
      </section>
      {after}
      <ReviewedThisMonth month={month} selection={selection} />
      <FoldLine label={t('review.historyFold')} className="px-1">
        <ReviewHistory selection={selection} />
      </FoldLine>
      {toast && (
        <UndoToast
          message={t('review.card.exchangeDone')}
          onUndo={undoId === null ? undefined : () => undo.mutate(undoId)}
          undoing={undo.isPending}
          onClose={closeToast}
        />
      )}
    </div>
  )
}
