import { Link } from 'react-router'
import { StatusPill } from '@/components/calm/StatusPill'
import { AMOUNT, BUTTON_GHOST, BUTTON_PRIMARY, FOCUS, NOTE, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { displayName } from '@/lib/displayName'
import type { Selection } from '@/lib/accountFilter'
import type { ReviewItem } from '@/lib/api'
import {
  amountText,
  itemHref,
  KIND_LABELS,
  KIND_TONES,
  metaText,
  openLabel,
  reviewedLabel,
  whySentence,
  hasSpecialActions,
} from '@/lib/review'
import { cn } from '@/lib/utils'
import { SpecialActions } from './ReviewActions'

interface ReviewRowProps {
  item: ReviewItem
  selection: Selection
  busy: boolean
  /** Marks or unmarks the movement as reviewed. */
  onReviewed: (item: ReviewItem, reviewed: boolean) => void
  /** Only for one-off expenses: "It is one-off" (marks it as a one-off expense). */
  onOneOff?: (item: ReviewItem) => void
}

/** A movement in the history (or among those already reviewed this month): kind, link to
 * Transactions, why and what to do. One already reviewed offers to review it again. */
export function ReviewRow({ item, selection, busy, onReviewed, onOneOff }: ReviewRowProps) {
  return (
    <li className="flex flex-col gap-2 py-3 [&+&]:border-t [&+&]:border-line">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={KIND_TONES[item.kind]}>{KIND_LABELS[item.kind]}</StatusPill>
        {item.reviewed && <StatusPill tone="neutral">{t('review.row.reviewed')}</StatusPill>}
      </div>
      {/* Name, amount and account open the movement in Transactions; the buttons do not. */}
      <Link
        to={itemHref(item, selection)}
        aria-label={openLabel(item)}
        className={cn(
          '-mx-2 flex min-w-0 flex-col gap-0.5 rounded-tile px-2 py-1 text-ink no-underline transition-colors hover:bg-chip',
          FOCUS,
        )}
      >
        <span className="flex min-w-0 items-baseline gap-3">
          <span className={cn(ROW_NAME, 'line-clamp-2 min-w-0 flex-1 break-words')} title={item.description}>
            {displayName(item.merchant)}
          </span>
          <span className={cn(AMOUNT, 'text-[15px] font-extrabold')}>{amountText(item)}</span>
        </span>
        <span className={cn(NOTE, 'truncate')} title={item.account_label}>
          {metaText(item)}
        </span>
      </Link>
      <p className="text-[14px] leading-[1.4] text-ink-soft">{whySentence(item)}</p>
      <div className="flex flex-wrap gap-2">
        <RowActions item={item} busy={busy} onReviewed={onReviewed} onOneOff={onOneOff} />
      </div>
    </li>
  )
}

function RowActions({ item, busy, onReviewed, onOneOff }: Omit<ReviewRowProps, 'selection'>) {
  if (item.reviewed) {
    return (
      <button
        type="button"
        className={BUTTON_GHOST}
        aria-label={t('review.row.reviewAgainLabel', { merchant: item.merchant })}
        disabled={busy}
        onClick={() => onReviewed(item, false)}
      >
        {t('review.row.reviewAgain')}
      </button>
    )
  }
  if (hasSpecialActions(item)) {
    return <SpecialActions item={item} busy={busy} onReviewed={onReviewed} />
  }
  if (item.kind === 'one_off') {
    return (
      <>
        <button
          type="button"
          className={BUTTON_PRIMARY}
          aria-label={t('review.row.oneOffLabel', { merchant: item.merchant })}
          disabled={busy || !onOneOff}
          onClick={() => onOneOff?.(item)}
        >
          {t('review.row.oneOff')}
        </button>
        <button
          type="button"
          className={BUTTON_GHOST}
          aria-label={reviewedLabel(item)}
          disabled={busy}
          onClick={() => onReviewed(item, true)}
        >
          {t('review.row.notOneOff')}
        </button>
      </>
    )
  }
  return (
    <button
      type="button"
      className={BUTTON_GHOST}
      aria-label={reviewedLabel(item)}
      disabled={busy}
      onClick={() => onReviewed(item, true)}
    >
      {item.kind === 'possible_rule' ? t('review.row.dismiss') : t('review.row.done')}
    </button>
  )
}
