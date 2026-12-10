import { type ReactNode, useCallback, useState } from 'react'
import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { StatusPill } from '@/components/calm/StatusPill'
import { UndoToast } from '@/components/calm/UndoToast'
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD_LINK, NOTE, ROW, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { displayName } from '@/lib/displayName'
import { reviewHref } from '@/lib/home'
import { formatMoney } from '@/lib/links'
import { unbreakableDop } from '@/lib/money'
import { openProposals, proposalsLine, useProposals } from '@/lib/proposals'
import { useCashBox, useChangeCashBox, useReview } from '@/lib/queries'
import { useSharedHome } from '@/lib/sharedQueries'
import {
  cardDueMeta,
  cardDueTitle,
  owedGroup,
  owedTitle,
  TURN_ROWS,
  type TurnItem,
  turnItems,
} from '@/lib/summaryTurn'
import type { CardDue } from '@/lib/today'
import { useCardPaid } from '@/lib/todayQueries'
import { occurrenceQuestion } from '@/lib/cashBox'
import { cn } from '@/lib/utils'
import { CalmError } from './CalmError'

interface TurnCardProps {
  month: string
  selection: Selection
  /** The cards due (`/api/today`). */
  cards: readonly CardDue[]
  className?: string
}

interface Toast {
  message: string
  /** Absent on a failure, which then stays as an alert until it is closed. */
  onUndo?: () => void
}

/** «Your turn»: one queue with one-tap actions, the most urgent first (cards due within three
 * days or overdue, the cash questions, what is to review, the AI's proposals, the people who owe
 * you); four rows, then «See N more». Hidden when nothing waits. */
export function TurnCard({ month, selection, cards, className }: TurnCardProps) {
  const review = useReview(month, selection)
  const cash = useCashBox()
  const proposals = useProposals()
  const shared = useSharedHome()
  const [all, setAll] = useState(false)
  const [toast, setToast] = useState<Toast | null>(null)
  const closeToast = useCallback(() => setToast(null), [])

  const reviewCount = review.data ? review.data.length + (cash.data?.reconcile_due ? 1 : 0) : null
  const items = turnItems({
    cards,
    occurrences: cash.data?.occurrences ?? [],
    reviewCount,
    proposals: proposals.data ? proposalsLine(openProposals(proposals.data)) : null,
    people: shared.data?.people ?? [],
  })
  const shown = all ? items : items.slice(0, TURN_ROWS)
  const hidden = items.length - shown.length
  const failed = review.isError
  const reviewLink = reviewHref(month, selection)

  return (
    <>
      {(items.length > 0 || failed) && (
        <div data-card="review" className={cn('flex min-w-0 flex-col', className)}>
          <SectionCard
            title={t('home.calm.turn.title')}
            className="flex-1"
            aside={
              items.length > 0 && (
                <span data-testid="turn-count" className="text-[13px] font-bold text-ink-soft">
                  {t('home.calm.turn.count', { count: items.length })}
                </span>
              )
            }
          >
            {failed && (
              <CalmError
                what={t('home.what.review')}
                error={review.error}
                onRetry={() => void review.refetch()}
                className="mt-2"
              />
            )}
            <ul className="mt-1 flex flex-col">
              {shown.map((item) => (
                <TurnRow key={item.key} item={item} reviewLink={reviewLink} onToast={setToast} />
              ))}
            </ul>
            {(hidden > 0 || all) && items.length > TURN_ROWS && (
              <button
                type="button"
                aria-expanded={all}
                onClick={() => setAll((value) => !value)}
                className={cn(CARD_LINK, 'mt-1 mr-0 self-start')}
              >
                {all ? t('home.calm.turn.less') : t('home.calm.turn.more', { count: hidden })}
              </button>
            )}
          </SectionCard>
        </div>
      )}
      {toast && (
        <UndoToast
          message={toast.message}
          isError={!toast.onUndo}
          onUndo={toast.onUndo && withClose(toast.onUndo, closeToast)}
          onClose={closeToast}
        />
      )}
    </>
  )
}

/** Undo, then let the note go: the undo's own failure, if any, brings a new one. */
function withClose(onUndo: () => void, close: () => void) {
  return () => {
    close()
    onUndo()
  }
}

interface TurnRowProps {
  item: TurnItem
  reviewLink: string
  onToast: (toast: Toast) => void
}

function TurnRow({ item, reviewLink, onToast }: TurnRowProps) {
  switch (item.kind) {
    case 'card':
      return <CardRow card={item.card} onToast={onToast} />
    case 'cash':
      return <CashRow item={item} />
    case 'review':
      return (
        <Row title={t('home.calm.turn.review', { count: item.count })} testId="turn-review">
          <Link to={reviewLink} className={BUTTON_PRIMARY} data-testid="review-count">
            {t('home.calm.turn.reviewAction')}
          </Link>
        </Row>
      )
    case 'proposals':
      return (
        <Row title={item.line.title} meta={item.line.kind} testId="review-proposals">
          <Link to={item.line.href} className={BUTTON_QUIET} aria-label={item.line.title}>
            {t('home.calm.turn.proposalsAction')}
          </Link>
        </Row>
      )
    case 'owed':
      return (
        <Row title={owedTitle(item.person, item.owed)} meta={owedGroup(item.person)} testId="turn-owed">
          <Link
            to={`/shared/people/${item.person.id}`}
            className={BUTTON_QUIET}
            aria-label={t('home.calm.turn.owedLabel', { name: item.person.name })}
          >
            {t('home.calm.turn.owedAction')}
          </Link>
        </Row>
      )
  }
}

interface RowProps {
  title: string
  meta?: string | null
  pill?: ReactNode
  testId?: string
  children: ReactNode
}

function Row({ title, meta, pill, testId, children }: RowProps) {
  return (
    <li className={ROW} data-testid={testId}>
      <p className={cn(ROW_NAME, 'min-w-0')}>
        {title}
        {pill && <> {pill}</>}
        {meta && <small className={cn(NOTE, 'block font-normal')}>{meta}</small>}
      </p>
      {children}
    </li>
  )
}

function CardRow({ card, onToast }: { card: CardDue; onToast: (toast: Toast) => void }) {
  const paid = useCardPaid()
  const name = displayName(card.label)
  const fail = (error: Error) => onToast({ message: t('home.calm.toast.failed', { message: error.message }) })
  function markPaid() {
    paid.mutate(
      { key: card.key, dueDate: card.due_date, paid: true },
      {
        onSuccess: () =>
          onToast({
            message: t('home.calm.toast.paid', { name }),
            onUndo: () =>
              paid.mutate({ key: card.key, dueDate: card.due_date, paid: false }, { onError: fail }),
          }),
        onError: fail,
      },
    )
  }
  return (
    <Row
      title={cardDueTitle(card)}
      meta={cardDueMeta(card)}
      pill={card.days_left < 0 ? <StatusPill tone="over" size="small">{t('home.calm.turn.overdue')}</StatusPill> : null}
      testId="turn-card"
    >
      <button
        type="button"
        onClick={markPaid}
        disabled={paid.isPending}
        aria-label={t('home.calm.turn.cardPaidLabel', { name })}
        className={BUTTON_QUIET}
      >
        {t('home.calm.turn.cardPaid')}
      </button>
    </Row>
  )
}

function CashRow({ item }: { item: Extract<TurnItem, { kind: 'cash' }> }) {
  const change = useChangeCashBox()
  const { occurrence } = item
  const amount = unbreakableDop(formatMoney(occurrence.amount_cents, occurrence.currency))
  return (
    <Row
      title={occurrenceQuestion(occurrence)}
      meta={t('home.calm.turn.cashMeta', { amount })}
      testId="turn-cash"
    >
      <button
        type="button"
        disabled={change.isPending}
        onClick={() => change.mutate({ action: 'answer', id: occurrence.entry_id, answer: 'confirm' })}
        className={BUTTON_QUIET}
      >
        {occurrence.kind === 'expense' ? t('home.calm.turn.cashPaid') : t('home.calm.turn.cashGot')}
      </button>
      {change.isError && (
        <span role="alert" className="text-[13px] text-over-ink">
          {t('home.calm.toast.failed', { message: change.error.message })}
        </span>
      )}
    </Row>
  )
}
