// Texts of the calm Investments screen (pure logic): the headline, the segments, the groups and
// each investment's card. The figures come from `GET /api/investments`; nothing is computed
// here that the server does not already send, and no RD$ is shown that it did not convert.
import { t } from '@/i18n'
import type { Investment, InvestmentList, Rate } from './api'
import { CHIPS, type Chip, isOwed, isWrittenOff, rateText } from './investments'
import { formatMoney } from './links'
import { formatDop, formatUsd, NBSP } from './money'
import { dayWithYear, monthName, monthPhrase, monthShortName, shortDay } from './months'
import { daysSince } from './sharedHome'

/** `text` with every "RD$ 1,200" and "US$ 5.00" kept on one line. */
export function keepTogether(text: string): string {
  return text.replace(/(RD|US)\$ /g, `$1$${NBSP}`)
}

/** "RD$ 650,000", "US$ 1,500.00" or both; null when both are zero. */
function dopAndUsd(dopCents: number, usdCents: number): string | null {
  const dop = keepTogether(formatDop(dopCents))
  const usd = keepTogether(formatUsd(usdCents))
  if (dopCents > 0 && usdCents > 0) return t('investments.calm.both', { dop, usd })
  if (dopCents > 0) return dop
  if (usdCents > 0) return usd
  return null
}

/** "You have RD$ 650,000 invested.": the capital still to come back (≈ RD$), and the US$ that
 * have no rate apart, never converted. */
export function investedHeadline(list: InvestmentList): string {
  const amount = dopAndUsd(list.pending_dop_cents, list.unconverted.pending_usd_cents)
  return amount === null ? t('investments.calm.headlineNone') : t('investments.calm.headline', { amount })
}

/** What the investments returned this year (≈ RD$, US$ without a rate apart); null if nothing. */
export function yearReturns(list: InvestmentList): string | null {
  return dopAndUsd(list.returns_year_dop_cents, list.unconverted.returns_usd_cents)
}

/** The newest payment among the active ones ("YYYY-MM-DD"); null when none has had one. */
export function lastPaymentDay(investments: readonly Investment[]): string | null {
  const days = investments
    .filter((i) => i.status === 'active' && i.last_credit !== null)
    .map((i) => i.last_credit as string)
  return days.length === 0 ? null : days.reduce((newest, day) => (day > newest ? day : newest))
}

/** "The last payment came in 9 days ago.", counted to the server's today. */
export function lastPaymentText(day: string, today: string): string {
  const days = daysSince(day, today)
  return days === 0 ? t('investments.calm.lastToday') : t('investments.calm.lastDays', { count: days })
}

/** "Active · 3", "Closed · 1", "All". */
export function segmentLabel(chip: Chip, counts: Record<Chip, number>): string {
  const label = CHIPS.find((c) => c.chip === chip)?.label ?? chip
  return chip === 'all' ? label : t('investments.calm.segment', { label, count: counts[chip] })
}

export type GroupKey = 'active' | 'closed'

export interface InvestmentGroup {
  key: GroupKey
  title: string
  investments: Investment[]
}

const GROUPS: readonly { key: GroupKey; chip: Chip }[] = [
  { key: 'active', chip: 'active' },
  { key: 'closed', chip: 'closed' },
]

/** What is shown, split into the active ones and the closed ones (the written-off ones with
 * them: nothing more is expected), in the server's order; empty groups are left out. */
export function investmentGroups(shown: readonly Investment[]): InvestmentGroup[] {
  return GROUPS.map(({ key, chip }) => ({
    key,
    title: CHIPS.find((c) => c.chip === chip)?.label ?? key,
    investments: shown.filter((i) => (key === 'active') === isOwed(i)),
  })).filter((group) => group.investments.length > 0)
}

/** Capital still to come back ≈ RD$ (an RD$ one as it is), and the US$ with no rate apart. */
function pendingTotals(investments: readonly Investment[]): { dop: number; usd: number } {
  return investments.filter(isOwed).reduce(
    (sum, i) => {
      if (i.pending_dop_cents !== null) return { ...sum, dop: sum.dop + i.pending_dop_cents }
      if (i.currency === 'USD') return { ...sum, usd: sum.usd + i.pending_cents }
      return { ...sum, dop: sum.dop + i.pending_cents }
    },
    { dop: 0, usd: 0 },
  )
}

/** "≈ RD$ 650,000 to come back" for the active card's title; the US$ without a rate apart.
 * `all`: every investment of the list. When `shown` leaves some owed one out (a search), the
 * text says it is the total of the ones shown, so it never reads as the headline's figure. */
export function toComeBackText(shown: readonly Investment[], all: readonly Investment[] = shown): string | null {
  const { dop, usd } = pendingTotals(shown)
  const amount = dopAndUsd(dop, usd)
  if (amount === null) return null
  const partial = shown.filter(isOwed).length < all.filter(isOwed).length
  // Only US$ without a rate: nothing was converted, so nothing is approximate.
  const exact = dop === 0
  const key = partial
    ? exact ? 'investments.calm.toComeBackShownExact' : 'investments.calm.toComeBackShown'
    : exact ? 'investments.calm.toComeBackExact' : 'investments.calm.toComeBack'
  return t(key, { amount })
}

/** "with Made-up Bank", unless it is already the title (or unknown). */
export function withWhomText(investment: Investment): string | null {
  const who = investment.with_whom.trim()
  if (who === '' || who === investment.title) return null
  return t('investments.calm.withWhom', { name: who })
}

/** The capital still to come back, in the investment's currency; for a written-off one, what
 * was lost, in words (never an amount that reads as owed); null when nothing is left. */
export function remainingText(investment: Investment): string | null {
  if (investment.pending_cents <= 0) return null
  const amount = formatMoney(investment.pending_cents, investment.currency)
  if (isWrittenOff(investment)) return t('investments.calm.lost', { amount: keepTogether(amount) })
  return isOwed(investment) ? amount : null
}

export interface CardFigure {
  key: 'contributed' | 'returns' | 'rate'
  label: string
  value: string
}

/** You put in · It has returned · A year, in the investment's currency. */
export function cardFigures(investment: Investment): CardFigure[] {
  const money = (cents: number) => formatMoney(cents, investment.currency)
  return [
    { key: 'contributed', label: t('investments.calm.figure.contributed'), value: money(investment.contributed_cents) },
    { key: 'returns', label: t('investments.calm.figure.returns'), value: money(investment.returns_cents) },
    { key: 'rate', label: t('investments.calm.figure.rate'), value: rateText(investment.annual_rate) },
  ]
}

export interface CaptionContext {
  /** The list's rate: the one the US$ capital still to come back was converted with. */
  rate: Rate | null
  /** The server's year: a day or a month in another one carries its year. */
  year: number
}

/** "December", or "November 2025" when the rate is from another year. */
function rateMonth(rate: Rate, year: number): string {
  const sameYear = Number(rate.month_used.slice(0, 4)) === year
  return sameYear ? monthName(rate.month_used) : monthPhrase(rate.month_used)
}

/** A US$ one still waiting for capital: ≈ RD$ at the rate's month, or in words that there is
 * no rate (never an RD$ amount that was not converted). Null when it does not apply. */
function conversionCaption(investment: Investment, { rate, year }: CaptionContext): string | null {
  if (investment.currency === 'DOP' || investment.pending_cents <= 0 || !isOwed(investment)) return null
  if (investment.pending_dop_cents === null || rate === null) return t('investments.calm.caption.noRate')
  const amount = keepTogether(formatDop(investment.pending_dop_cents))
  return t('investments.calm.caption.atRate', { amount, month: rateMonth(rate, year) })
}

/** The most useful fact under the figures: the conversion of a US$ one, the capital that came
 * back, or the last payment and since when. */
export function cardCaption(investment: Investment, context: CaptionContext): string {
  const conversion = conversionCaption(investment, context)
  if (conversion !== null) return conversion
  if (investment.capital_returned_cents !== 0) {
    const amount = keepTogether(formatMoney(investment.capital_returned_cents, investment.currency))
    return t('investments.calm.caption.capitalBack', { amount })
  }
  const first = investment.first_day.slice(0, 7)
  const since = `${monthShortName(first)} ${first.slice(0, 4)}`
  const last = investment.last_credit
  if (last === null) return t('investments.calm.caption.noPayments', { since })
  const day = Number(last.slice(0, 4)) === context.year ? shortDay(last) : dayWithYear(last)
  return t('investments.calm.caption.lastPayment', { day, since })
}
