import { useId } from 'react'
import { Link } from 'react-router'
import { StatusPill } from '@/components/calm/StatusPill'
import {
  AMOUNT,
  BUTTON_GHOST,
  BUTTON_PRIMARY,
  BUTTON_QUIET,
  CARD,
  CARD_BODY,
  FOCUS,
  NOTE,
} from '@/components/calm/styles'
import { t } from '@/i18n'
import { displayName } from '@/lib/displayName'
import type { Selection } from '@/lib/accountFilter'
import type { RecurringItem, ReviewItem } from '@/lib/api'
import {
  exchangeHint,
  itemHref,
  KIND_LABELS,
  KIND_TONES,
  mainAmountText,
  metaText,
  openLabel,
  originalAmountText,
  whySentence,
  hasSpecialActions,
} from '@/lib/review'
import { cn } from '@/lib/utils'
import { SpecialActions } from './ReviewActions'

export interface ReviewItemCardProps {
  item: ReviewItem
  selection: Selection
  /** The recurring series of a price rise (for what it costs a year), when known. */
  series: RecurringItem | null
  busy: boolean
  onReviewed: (item: ReviewItem) => void
  onOneOff: (item: ReviewItem) => void
  onDone: (item: ReviewItem) => void
  /** "It is a currency exchange" (an unusual income): paired with its `exchange_with`, if any. */
  onExchange: (item: ReviewItem) => void
}

/** One item to review, as its own card: the kind's pill, the name and the amount (they open the
 * movement), a whole sentence saying why it is here, the day and the account, and two buttons
 * that say what they do. */
export function ReviewItemCard({
  item,
  selection,
  series,
  busy,
  onReviewed,
  onOneOff,
  onDone,
  onExchange,
}: ReviewItemCardProps) {
  const why = useId()
  const original = originalAmountText(item)
  const isIncome = item.kind === 'unusual_income'
  const hint = exchangeHint(item)
  return (
    <li className={cn(CARD, CARD_BODY, 'flex min-w-0 flex-col')} data-review-item={item.kind}>
      <StatusPill tone={KIND_TONES[item.kind]} className="self-start">
        {KIND_LABELS[item.kind]}
      </StatusPill>
      <Link
        to={itemHref(item, selection)}
        aria-label={openLabel(item)}
        aria-describedby={why}
        className={cn(
          '-mx-2 mt-1.5 flex min-h-11 min-w-0 items-baseline gap-3 rounded-tile px-2 py-1.5 text-ink no-underline transition-colors hover:bg-chip',
          FOCUS,
        )}
      >
        <span
          className="line-clamp-2 min-w-0 flex-1 text-[16px] leading-[1.3] font-extrabold break-words"
          title={item.description}
        >
          {displayName(item.merchant)}
        </span>
        <span className={cn(AMOUNT, 'text-[17px] font-black')}>
          {isIncome ? `+${mainAmountText(item)}` : mainAmountText(item)}
        </span>
      </Link>
      <p id={why} className="mt-1 text-[14.5px] leading-[1.4] text-ink-soft">
        {whySentence(item, series)}
      </p>
      {hint && (
        <p className="mt-1 text-[14.5px] leading-[1.4] text-ink-soft" data-testid="exchange-hint">
          {hint}
        </p>
      )}
      <p className={cn(NOTE, 'mt-1')}>
        <span title={item.account_label}>{metaText(item)}</span>
        {original && ` · ${t('review.card.original', { amount: original })}`}
      </p>
      <div className="mt-3.5 flex flex-wrap gap-2">
        <CardActions
          item={item}
          selection={selection}
          busy={busy}
          onReviewed={onReviewed}
          onOneOff={onOneOff}
          onDone={onDone}
          onExchange={onExchange}
        />
      </div>
    </li>
  )
}

type CardActionsProps = Omit<ReviewItemCardProps, 'series'>

function CardActions({ item, selection, busy, onReviewed, onOneOff, onDone, onExchange }: CardActionsProps) {
  const merchant = item.merchant
  if (hasSpecialActions(item)) {
    return <SpecialActions item={item} busy={busy} onReviewed={(i) => onReviewed(i)} onDone={onDone} />
  }
  if (item.kind === 'one_off') {
    return (
      <>
        <button
          type="button"
          className={BUTTON_PRIMARY}
          aria-label={t('review.card.oneOffLabel', { merchant })}
          disabled={busy}
          onClick={() => onOneOff(item)}
        >
          {t('review.card.oneOff')}
        </button>
        <button
          type="button"
          className={BUTTON_GHOST}
          aria-label={t('review.card.normalLabel', { merchant })}
          disabled={busy}
          onClick={() => onReviewed(item)}
        >
          {t('review.card.normal')}
        </button>
      </>
    )
  }
  if (item.kind === 'price_up') {
    return (
      <>
        <button
          type="button"
          className={BUTTON_QUIET}
          aria-label={t('review.card.gotItLabel', { merchant })}
          disabled={busy}
          onClick={() => onReviewed(item)}
        >
          {t('review.card.gotIt')}
        </button>
        <Link to="/recurring" className={BUTTON_GHOST}>
          {t('review.card.seeRecurring')}
        </Link>
      </>
    )
  }
  return (
    <>
      {item.kind === 'unusual_income' && (
        <button
          type="button"
          className={BUTTON_PRIMARY}
          aria-label={t('review.card.exchangeLabel', { merchant })}
          disabled={busy}
          onClick={() => onExchange(item)}
        >
          {t('review.card.exchange')}
        </button>
      )}
      <button
        type="button"
        className={BUTTON_QUIET}
        aria-label={t('review.card.fineLabel', { merchant })}
        disabled={busy}
        onClick={() => onReviewed(item)}
      >
        {t('review.card.fine')}
      </button>
      <Link
        to={itemHref(item, selection)}
        aria-label={t('review.card.seeTransactionLabel', { merchant })}
        className={BUTTON_GHOST}
      >
        {t('review.card.seeTransaction')}
      </Link>
    </>
  )
}
