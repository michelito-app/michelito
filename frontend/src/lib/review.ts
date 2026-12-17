// "To review" (pure logic of the Summary card and of the history in Reports).
// The rules live on the server (src/michelito/analysis/review.py).
import type { PillTone } from '@/components/calm/StatusPill'
import { t } from '@/i18n'
import type { RecurringItem, ReviewItem, ReviewKind } from './api'
import { type Selection, transactionsHref } from './accountFilter'
import { shortAccountLabel } from './accounts'
import { formatMoney, rateLabel } from './links'
import { displayName } from './displayName'
import { formatDop, formatUsd } from './money'
import { monthName, shortDay } from './months'

/** Label of each kind, in the order of the filters. */
export const KIND_LABELS: Record<ReviewKind, string> = {
  one_off: t('review.kind.oneOff'),
  unusual_income: t('review.kind.unusualIncome'),
  large_third_party: t('review.kind.largeThirdParty'),
  duplicate: t('review.kind.duplicate'),
  price_up: t('review.kind.priceUp'),
  possible_contribution: t('review.kind.possibleContribution'),
  possible_return: t('review.kind.possibleReturn'),
  possible_rule: t('review.kind.possibleRule'),
  possible_reserve: t('review.kind.possibleReserve'),
  possible_payment: t('review.kind.possiblePayment'),
  possible_cover: t('review.kind.possibleCover'),
  unconfirmed: t('review.kind.unconfirmed'),
  reversal: t('review.kind.reversal'),
  possible_receipt: t('review.kind.possibleReceipt'),
  installment_off_script: t('installments.review.kind'),
  loan_difference: t('loans.review.kind'),
  possible_reversal: t('review.kind.possibleReversal'),
}

export const REVIEW_KINDS = Object.keys(KIND_LABELS) as ReviewKind[]

/** "To review (3)". */
export function cardTitle(count: number): string {
  return t('review.cardTitle', { count })
}

/** Amount in RD$; if it was in dollars, the original too (or only the US$ without a rate). */
export function amountText(item: ReviewItem): string {
  if (item.currency === 'DOP') return formatDop(item.amount_cents)
  const usd = formatUsd(item.amount_cents)
  return item.amount_dop_cents === null ? usd : `${formatDop(item.amount_dop_cents)} · ${usd}`
}

/** Short amount for the Summary row: in RD$ (or only the US$ without a rate). */
export function mainAmountText(item: ReviewItem): string {
  if (item.currency === 'DOP') return formatDop(item.amount_cents)
  return item.amount_dop_cents === null ? formatUsd(item.amount_cents) : formatDop(item.amount_dop_cents)
}

/** The original US$ when the row shows them converted; null if not needed. */
export function originalAmountText(item: ReviewItem): string | null {
  if (item.currency === 'DOP' || item.amount_dop_cents === null) return null
  return formatUsd(item.amount_cents)
}

/** "6 Feb · VISA DEMO ···4242"; a bank account goes short (see `shortAccountLabel`). */
export function metaText(item: ReviewItem): string {
  if (!item.account_label) return shortDay(item.day)
  return `${shortDay(item.day)} · ${shortAccountLabel(item.account_label)}`
}

/** Transactions of the movement's month, with its detail open and the chosen accounts; a
 * "paid for others?" item opens its group with that payment's "Also paid for…". */
export function itemHref(item: ReviewItem, selection: Selection = null): string {
  if (item.kind === 'possible_cover' && item.group_id != null && item.payment_id != null) {
    return coverHref(item.group_id, item.payment_id)
  }
  return transactionsHref({ month: item.month, tx: item.fingerprint }, selection)
}

/** The group's page with a payment's "Also paid for…" open (the suggestion's "Yes"). */
export function coverHref(groupId: number, paymentId: number): string {
  return `/shared/${groupId}?cover=${paymentId}`
}

/** Accessible name of the link that opens the movement. */
export function openLabel(item: ReviewItem): string {
  return t('review.openLabel', {
    merchant: item.voucher_mode ? itemTitle(item) : item.merchant,
    amount: amountText(item),
    day: shortDay(item.day),
    account: item.account_label,
  })
}

/** A card's name: an unconfirmed transfer voucher says which way it went (sent to someone,
 * received from someone, between the user's accounts); everything else, the merchant (in title
 * case). */
export function itemTitle(item: ReviewItem): string {
  const name = displayName(item.merchant)
  switch (item.voucher_mode) {
    case 'out':
      return t('vouchers.review.out', { name })
    case 'in':
      return t('vouchers.review.in', { name })
    case 'own':
      return t('vouchers.review.own')
    default:
      return name
  }
}

/** Accessible name of "Already reviewed" (or of "Not one-off" for a one-off expense). */
export function reviewedLabel(item: ReviewItem): string {
  const merchant = item.voucher_mode ? itemTitle(item) : item.merchant
  if (item.kind === 'possible_rule') return t('review.dismissRuleLabel', { merchant })
  return item.kind === 'one_off'
    ? t('review.notOneOffLabel', { merchant })
    : t('review.reviewedLabel', { merchant })
}

/** Path of the PUT that marks (or unmarks) a movement as reviewed. */
export function reviewPath(kind: ReviewKind, fingerprint: string): string {
  return `/api/review/${kind}/${encodeURIComponent(fingerprint)}`
}

/** Whether marking an item of `kind` reviewed (or undoing it) can change the totals: on a
 * provisional missing from its statement it is "Keep", which can make an alert a near statement
 * row stood in for count again (and undoing it, stop counting). */
export function markChangesTotals(kind: ReviewKind): boolean {
  return kind === 'unconfirmed' || kind === 'reversal'
}

/** Stable key of an item: the same fingerprint can show up with two kinds. */
export function itemKey(item: Pick<ReviewItem, 'kind' | 'fingerprint'>): string {
  return `${item.kind}:${item.fingerprint}`
}

/** The pill's tone of each kind: watch for what may weigh on the month (a possible one-off, a
 * large transfer, a duplicate, a charge that may not stand), new for money or links that may be
 * something new (unusual income, the "is it…?" suggestions), neutral for a price rise. */
export const KIND_TONES: Record<ReviewKind, PillTone> = {
  one_off: 'watch',
  unusual_income: 'new',
  large_third_party: 'watch',
  duplicate: 'watch',
  price_up: 'neutral',
  possible_contribution: 'new',
  possible_return: 'new',
  possible_rule: 'new',
  possible_reserve: 'new',
  possible_payment: 'new',
  possible_cover: 'new',
  unconfirmed: 'watch',
  reversal: 'watch',
  possible_receipt: 'new',
  installment_off_script: 'watch',
  loan_difference: 'watch',
  possible_reversal: 'watch',
}

const MONTHS_A_YEAR = 12

/** The server's reason as a whole sentence: its " · " fragments joined with commas, a capital
 * letter at the start and a full stop at the end (unless it already ends in one). */
export function asSentence(reason: string): string {
  const text = reason.trim().split(' · ').join(', ')
  if (text === '') return ''
  const capital = text.charAt(0).toUpperCase() + text.slice(1)
  return /[.?!]$/.test(capital) ? capital : `${capital}.`
}

/** The recurring series whose price went up on this charge (same day, same merchant), if any. */
export function findPriceChange(
  item: ReviewItem,
  series: readonly RecurringItem[],
): RecurringItem | null {
  if (item.kind !== 'price_up') return null
  return (
    series.find(
      (s) =>
        s.price_change?.day === item.day &&
        (s.merchant === item.merchant || s.members.includes(item.merchant)),
    ) ?? null
  )
}

/** Money in the series' currency. */
function seriesMoney(cents: number, currency: string): string {
  return currency === 'USD' ? formatUsd(cents) : formatDop(cents)
}

/** "From US$ 9.99 to US$ 11.99 a month: RD$ 1,530 more a year." The yearly cost goes to RD$ at
 * the month's rate (the one the item was converted with); without a rate it stays in US$. */
export function priceRiseText(item: ReviewItem, series: RecurringItem): string | null {
  const change = series.price_change
  if (change === null) return null
  const perYear = series.cadence === 'monthly' ? MONTHS_A_YEAR : 1
  const extra = (change.after_cents - change.before_cents) * perYear
  const rate =
    series.currency === 'DOP'
      ? 1
      : item.currency === series.currency && item.amount_dop_cents !== null && item.amount_cents > 0
        ? item.amount_dop_cents / item.amount_cents
        : null
  const yearly = rate === null ? seriesMoney(extra, series.currency) : formatDop(Math.round(extra * rate))
  return t(series.cadence === 'monthly' ? 'review.why.priceUpMonthly' : 'review.why.priceUpYearly', {
    before: seriesMoney(change.before_cents, series.currency),
    after: seriesMoney(change.after_cents, series.currency),
    yearly,
  })
}

/** Why the item is here, in one or two whole sentences. A possible one-off adds what saying yes
 * does; a price rise says what it costs a year when its series is known. */
export function whySentence(item: ReviewItem, series: RecurringItem | null = null): string {
  if (series !== null) {
    const rise = priceRiseText(item, series)
    if (rise !== null) return rise
  }
  const reason = asSentence(item.reason)
  if (item.kind === 'one_off') return `${reason} ${t('review.why.oneOffTail')}`.trim()
  return reason
}

/** Unusual income with a pair: "It looks like a currency exchange: on 13 Feb US$ 1,000.00 went
 * out of Checking 777-0, at RD$ 63.70 per dollar." Null without one (or without its rate). */
export function exchangeHint(item: ReviewItem): string | null {
  const pair = item.exchange_with
  const rate = Number(item.exchange_rate)
  if (item.kind !== 'unusual_income' || !pair || !(rate > 0)) return null
  return t('review.why.exchangeHint', {
    amount: formatMoney(Math.abs(pair.amount_cents), pair.currency),
    account: shortAccountLabel(pair.account_label),
    day: shortDay(pair.day),
    rate: rateLabel(String(item.exchange_rate)),
  })
}

/** The screen's sentence: "4 things are waiting for your OK." or "Nothing to review in February." */
export function headlineText(count: number, month: string): string {
  if (count === 0) return t('review.headline.empty', { month: monthName(month) })
  return t('review.headline.waiting', { count })
}

/** The line under it. */
export function headlineSub(count: number, month: string): string {
  return count === 0
    ? t('review.headline.emptySub')
    : t('review.headline.sub', { month: monthName(month) })
}

/** The kinds that have their own answer (link to an investment, a payment, a receipt…). */
export function hasSpecialActions(item: ReviewItem): boolean {
  switch (item.kind) {
    case 'possible_contribution':
    case 'possible_return':
      return item.investment_id != null
    case 'possible_payment':
      return item.group_id != null
    case 'possible_cover':
      return item.group_id != null && item.payment_id != null
    case 'unconfirmed':
      return true
    case 'reversal':
    case 'possible_reversal':
      return item.provisional === true
    case 'installment_off_script':
      return item.plan_id != null
    case 'loan_difference':
      return item.loan_id != null
    case 'possible_receipt':
      return item.receipt_id != null
    case 'possible_reserve':
      return item.reserve_id != null
    case 'possible_rule':
      return item.category_id != null
    default:
      return false
  }
}
