import { FoldLine } from '@/components/calm/FoldLine'
import { CARD, CARD_BODY } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { ReviewItem } from '@/lib/api'
import { useEditTransaction, useMarkReviewed, useReviewHistory } from '@/lib/queries'
import { itemKey } from '@/lib/review'
import { cn } from '@/lib/utils'
import { ReviewRow } from './ReviewRow'

interface ReviewedThisMonthProps {
  month: string
  selection: Selection
}

/** "Already reviewed this month (3)": folded; each one can be reviewed again. Nothing when no
 * item of the month was reviewed. */
export function ReviewedThisMonth({ month, selection }: ReviewedThisMonthProps) {
  const history = useReviewHistory(selection)
  const mark = useMarkReviewed()
  const edit = useEditTransaction()
  const done = (history.data ?? []).filter((item) => item.month === month && item.reviewed)
  if (done.length === 0) return null

  function reviewed(item: ReviewItem, value: boolean) {
    mark.mutate({ kind: item.kind, fingerprint: item.fingerprint, reviewed: value })
  }

  function confirmOneOff(item: ReviewItem) {
    edit.mutate({ fingerprint: item.fingerprint, body: { one_off: true, scope: 'transaction' } })
  }

  const error = mark.error ?? edit.error
  return (
    <FoldLine label={t('review.reviewedFold', { count: done.length })} className="px-1">
      <ul className={cn(CARD, CARD_BODY, 'flex min-w-0 flex-col py-1')}>
        {done.map((item) => (
          <ReviewRow
            key={itemKey(item)}
            item={item}
            selection={selection}
            busy={mark.isPending || edit.isPending}
            onReviewed={reviewed}
            onOneOff={confirmOneOff}
          />
        ))}
      </ul>
      {error && (
        <p role="alert" className="text-[13px] text-over-ink">
          {t('review.saveError', { message: error.message })}
        </p>
      )}
    </FoldLine>
  )
}
