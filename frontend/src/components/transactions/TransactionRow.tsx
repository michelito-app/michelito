import { StickyNote } from 'lucide-react'
import { FOCUS } from '@/components/calm/styles'
import { type PillTone, StatusPill } from '@/components/calm/StatusPill'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { shortAccountLabel, splitLabel } from '@/lib/accounts'
import { displayName } from '@/lib/displayName'
import { installmentTag } from '@/lib/installments'
import { bankReversalBadge } from '@/lib/bankReversal'
import { type LinkBadge, linkBadges } from '@/lib/links'
import { loanTag } from '@/lib/loans'
import { shortDay } from '@/lib/months'
import { bankName, receiptTitle } from '@/lib/receipts'
import { voucherPerson } from '@/lib/vouchers'
import { type AmountTone, amountLines, amountTone, kindBadge } from '@/lib/transactions'
import { rowQuestions } from '@/lib/transactionsCalm'
import { useLongPress } from '@/lib/useLongPress'
import { cn } from '@/lib/utils'

// A single line from @xl: merchant (with its pills) | category | account | amount (with the
// original US$ next to it). Narrower, two lines: name and amount; below, the category dot, the
// category and the account. A pending question takes a line of its own under both.
const GRID =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 @xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(9.5rem,auto)] @xl:gap-x-3.5'

/** Rows inside a day's card: divided by a 1 px line, the last one without. */
const ROW_EDGE = 'border-b border-line last:border-b-0'

/** Money in (income, a refund) in the good ink; everything else in ink. */
const AMOUNT_TONE: Record<AmountTone, string | null> = {
  income: 'text-good-ink',
  credit: 'text-good-ink',
  plain: null,
}

interface RowProps {
  tx: Tx
  color: string
  selected: boolean
  /** Arrived since the last visit: the "new" pill beside the name. */
  fresh: boolean
  onSelect: (tx: Tx) => void
  onLongPress: ((tx: Tx) => void) | null
}

/** A row that opens the detail (holding it, on a phone, enters selection mode; not on a reversed
 * charge, which cannot be edited). */
export function Row({ tx, color, selected, fresh, onSelect, onLongPress }: RowProps) {
  const press = useLongPress(onLongPress && !tx.reversal ? () => onLongPress(tx) : null)
  return (
    <button
      type="button"
      aria-pressed={selected}
      data-fingerprint={tx.fingerprint}
      data-pair={tx.own_pair ? (tx.voucher?.pair ?? undefined) : undefined}
      onClick={() => onSelect(tx)}
      {...press}
      className={cn(
        press && 'select-none [-webkit-touch-callout:none]',
        GRID,
        ROW_EDGE,
        'relative min-h-11 w-full scroll-mt-16 cursor-pointer items-center px-4 py-2.5 text-left text-ink transition-colors @xl:py-1.5',
        selected ? 'bg-chip' : 'bg-card hover:bg-ground',
        FOCUS,
        'focus-visible:ring-inset',
      )}
    >
      {selected && <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-teal" />}
      <RowBody tx={tx} color={color} fresh={fresh} />
    </button>
  )
}

interface PickRowProps {
  tx: Tx
  color: string
  checked: boolean
  fresh: boolean
  onToggle: (tx: Tx) => void
}

/** A row in selection mode: the checkbox (44 px) and the same as the normal row; tapping
 * anywhere checks or unchecks it. A reversed charge cannot be edited: its checkbox is off. */
export function PickRow({ tx, color, checked, fresh, onToggle }: PickRowProps) {
  const locked = !!tx.reversal
  return (
    <label
      data-fingerprint={tx.fingerprint}
      data-pair={tx.own_pair ? (tx.voucher?.pair ?? undefined) : undefined}
      className={cn(
        ROW_EDGE,
        'relative flex min-h-11 w-full items-stretch text-ink transition-colors focus-within:ring-3 focus-within:ring-ring/50 focus-within:ring-inset',
        locked ? 'cursor-default bg-card' : cn('cursor-pointer', checked ? 'bg-chip' : 'bg-card hover:bg-ground'),
      )}
    >
      <span className="flex w-11 shrink-0 items-center justify-center">
        <input
          type="checkbox"
          checked={checked && !locked}
          disabled={locked}
          onChange={() => onToggle(tx)}
          aria-label={pickLabel(tx)}
          className="size-5 cursor-pointer accent-[var(--teal)] disabled:cursor-default disabled:opacity-40"
        />
      </span>
      <span className={cn(GRID, 'min-w-0 flex-1 items-center py-2.5 pr-4 @xl:py-1.5')}>
        <RowBody tx={tx} color={color} fresh={fresh} />
      </span>
    </label>
  )
}

/** "Select <day> <merchant> <amount>": the day tells two identical rows apart. The name is the
 * row's visible title (a receipt's, when it has one), so what is read out is what is seen. */
function pickLabel(tx: Tx): string {
  return t('transactions.list.pick', {
    day: shortDay(tx.day),
    merchant: rowName(tx),
    amount: amountLines(tx).main,
  })
}

/** The row's title: an own transfer's two accounts when it stands for its pair, a receipt's
 * when it has one, a confirmed voucher's person, else the merchant; capitals the bank printed read in title case (display
 * only: search and rules keep the stored text). */
function rowName(tx: Tx): string {
  if (tx.own_pair) return tx.own_pair
  return displayName(receiptTitle(tx) ?? voucherPerson(tx) ?? tx.merchant)
}

/** A reversed charge's name and amount: struck through and soft (it is listed, never counted). */
const STRUCK = 'text-ink-soft line-through decoration-1'

/** What a row shows (in the `GRID` of its container). */
function RowBody({ tx, color, fresh }: { tx: Tx; color: string; fresh: boolean }) {
  const amount = amountLines(tx)
  const questions = rowQuestions(tx)
  const reversed = !!tx.reversal
  return (
    <>
      <span className="col-start-1 row-start-1 flex min-w-0 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn('min-w-[9ch] truncate text-[15px] leading-[1.4] font-bold', reversed && STRUCK)}>
            {rowName(tx)}
          </span>
          {/* The pills give up space before the name: each one is cut with "…". */}
          <span className="flex min-w-0 shrink items-center gap-1.5 overflow-hidden">
            {fresh && <Pill tone="new">{t('transactions.badge.new')}</Pill>}
            <Badges tx={tx} />
          </span>
        </span>
        {/* A merchant receipt or a voucher's person took the title: what the statement printed
            goes under it. */}
        {(bankName(tx) ?? voucherPerson(tx)) && (
          <span data-testid="bank-name" className="truncate text-[13px] text-ink-soft">
            {tx.merchant}
          </span>
        )}
        {tx.installment && (
          <span data-testid="installment-tag" className="truncate text-[13px] font-bold text-teal">
            {installmentTag(tx)}
          </span>
        )}
        {tx.loan && (
          <span data-testid="loan-tag" className="truncate text-[13px] font-bold text-teal">
            {loanTag(tx)}
          </span>
        )}
      </span>
      <span
        className={cn(
          'col-start-1 row-start-2 flex min-w-0 items-center gap-1.5 text-[13px] text-ink-soft @xl:hidden',
          !amount.original && 'col-span-2',
        )}
      >
        <Dot color={color} />
        <span className="truncate">
          {tx.category}
          {' ·'}
        </span>
        {/* The account gives up space before the category. */}
        <span className="flex min-w-0 shrink-4">
          <AccountLabel label={tx.account_label} />
        </span>
      </span>
      <span className="hidden min-w-0 items-center gap-2 text-[13.5px] text-ink-soft @xl:col-start-2 @xl:row-start-1 @xl:flex">
        <Dot color={color} />
        <span className="truncate">{tx.category}</span>
      </span>
      <span className="hidden min-w-0 text-[13.5px] text-ink-soft @xl:col-start-3 @xl:row-start-1 @xl:flex">
        <AccountLabel label={tx.account_label} />
      </span>
      {amount.original && (
        // Narrow: below the amount, on the right. From @xl it goes on the same line (below).
        <span className="col-start-2 row-start-2 justify-self-end text-[13px] text-ink-soft tabular-nums whitespace-nowrap @xl:hidden">
          {amount.original}
        </span>
      )}
      {/* Before the amount in reading order (the row's name ends with its amount); shown below. */}
      {questions.length > 0 && (
        <span className="col-span-2 col-start-1 row-start-3 flex flex-wrap gap-1.5 pt-1.5 @xl:col-span-4 @xl:row-start-2">
          {questions.map((question) => (
            <Pill key={question} tone="watch">
              {question}
            </Pill>
          ))}
        </span>
      )}
      <span className="col-start-2 row-start-1 flex items-baseline justify-self-end gap-2 whitespace-nowrap tabular-nums @xl:col-start-4">
        {amount.original && <span className="hidden text-[13px] text-ink-soft @xl:inline">{amount.original}</span>}
        <span className={cn('text-[15px] font-extrabold', reversed ? STRUCK : AMOUNT_TONE[amountTone(tx)])}>
          {amount.main}
        </span>
      </span>
    </>
  )
}

/** States as small pills next to the name: pending statement, cash, kind, one-off, correction
 * and links. Suggestions are questions, on their own line (`rowQuestions`). */
function Badges({ tx }: { tx: Tx }) {
  const links = linkBadges(tx).filter((badge) => badge.tone !== 'suggested')
  // A link (reimbursement, exchange) says more than the kind: the kind is left out.
  const kind = links.length && tx.link !== 'shared' ? null : kindBadge(tx)
  const returned = bankReversalBadge(tx)
  return (
    <>
      {tx.reversal ? (
        <Pill tone="neutral" testId="reversed-badge">
          {t('transactions.badge.reversed')}
        </Pill>
      ) : (
        tx.provisional && <Pill tone="watch">{t('transactions.badge.provisional')}</Pill>
      )}
      {(tx.cash_state === 'pending' || tx.cash_state === 'unconfirmed') && (
        <Pill tone="neutral" testId="cash-state-badge">
          {tx.cash_state === 'pending' ? t('cashBox.lineDetail.pending') : t('cashBox.lineDetail.unconfirmed')}
        </Pill>
      )}
      {tx.approved && (
        <Pill tone="over" testId="approved-badge">
          {t('forwarding.badge.approved')}
        </Pill>
      )}
      {/* Narrow, the category and the sign of the amount already say it: the kind is left out. */}
      {kind && (
        <span className="hidden min-w-0 @xl:flex">
          <Pill tone="neutral">{kind}</Pill>
        </span>
      )}
      {returned && (
        <Pill tone="neutral" testId="bank-reversal-badge">
          {returned}
        </Pill>
      )}
      {tx.one_off && <Pill tone="neutral">{t('transactions.badge.oneOff')}</Pill>}
      {tx.corrected && <Pill tone="neutral">{t('transactions.badge.corrected')}</Pill>}
      {links.map((badge) => (
        <Pill key={badge.label} tone={LINK_TONE[badge.tone]}>
          {badge.label}
        </Pill>
      ))}
      {tx.note && (
        <span role="img" aria-label={t('transactions.list.hasNote')} title={tx.note} className="shrink-0 text-ink-soft">
          <StickyNote size={13} aria-hidden="true" />
        </span>
      )}
    </>
  )
}

const LINK_TONE: Record<LinkBadge['tone'], PillTone> = {
  shared: 'good',
  linked: 'neutral',
  suggested: 'watch',
}

interface PillProps {
  tone: PillTone
  testId?: string
  children: string
}

/** A small status pill that is cut with "…" when it does not fit (the full text in `title`). */
function Pill({ tone, testId, children }: PillProps) {
  return (
    <span title={children} data-testid={testId} className="flex min-w-[3ch] max-w-full">
      <StatusPill tone={tone} size="small" className="min-w-0">
        <span className="truncate">{children}</span>
      </StatusPill>
    </span>
  )
}

/** Account with its last digits always visible: only the name is truncated. A bank account uses
 * its short name; the full one goes in `title`. */
function AccountLabel({ label }: { label: string }) {
  const { name, tail } = splitLabel(shortAccountLabel(label))
  return (
    <span className="flex min-w-0 gap-1" title={label}>
      <span className="truncate">{name}</span>
      {tail && <span className="shrink-0">{tail}</span>}
    </span>
  )
}

/** A category's 10 px round dot. */
export function Dot({ color }: { color: string }) {
  return <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
}
