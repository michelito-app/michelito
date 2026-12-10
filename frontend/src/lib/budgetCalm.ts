// The calm Budget screen's view logic: the whole budget's standing, each category's pill, which
// rows show first and how far each reserve's plan has got. Pure; the rules stay on the server.
import type { PillTone } from '@/components/calm/StatusPill'
import { t } from '@/i18n'
import type { Budget, BudgetLine, Reserve } from './budget'
import { formatDop, unbreakableDop } from './money'
import { lastDay, monthName, monthPhrase } from './months'

/** Rows the categories card shows before "See all N categories". */
export const SHOWN_LINES = 4
/** Under this share of the cap left, a category's pill turns to watch. */
export const WATCH_SHARE_LEFT = 0.25
const FULL = 100
const YEAR = 12

export interface BudgetStanding {
  /** within: spending at or under the caps · over: past them · noCaps: no cap set yet. */
  kind: 'within' | 'over' | 'noCaps'
  /** The month in progress (it has days left). */
  current: boolean
  capCents: number
  spentCents: number
  leftCents: number
  overCents: number
  /** "Day 20 of 28": today in the month in progress, the last day in a closed one. */
  day: number
  days: number
  daysLeft: number
  /** Categories past their cap (the server's tolerance applied). */
  overCount: number
}

/** How the whole budget stands: `cap_cents` and `spent_cents` of `/api/budget`, against
 * `today` (YYYY-MM-DD). */
export function budgetStanding(
  budget: Pick<Budget, 'month' | 'cap_cents' | 'spent_cents' | 'over_count'>,
  today: string,
): BudgetStanding {
  const days = lastDay(budget.month)
  const current = today.slice(0, 7) === budget.month
  const day = current ? Number(today.slice(8, 10)) : days
  const capCents = budget.cap_cents
  const spentCents = budget.spent_cents
  const kind = capCents <= 0 ? 'noCaps' : spentCents > capCents ? 'over' : 'within'
  return {
    kind,
    current,
    capCents,
    spentCents,
    leftCents: Math.max(0, capCents - spentCents),
    overCents: Math.max(0, spentCents - capCents),
    day,
    days,
    daysLeft: days - day,
    overCount: budget.over_count,
  }
}

export interface CapStatus {
  tone: PillTone
  /** left: "RD$ 3,900 left" · over: "+RD$ 2,200" · noCap: no cap, `cents` is what was spent. */
  kind: 'left' | 'over' | 'noCap'
  cents: number
}

/** A category's pill: good while a quarter of the cap is left, watch under that (or a little
 * over without counting as passed), over only once it counts as passed. */
export function capStatus(
  line: Pick<BudgetLine, 'cap_cents' | 'spent_cents' | 'over_cents' | 'passed'>,
): CapStatus {
  if (line.cap_cents === null) return { tone: 'neutral', kind: 'noCap', cents: line.spent_cents }
  if (line.passed) return { tone: 'over', kind: 'over', cents: line.over_cents }
  if (line.over_cents > 0) return { tone: 'watch', kind: 'over', cents: line.over_cents }
  const left = Math.max(0, line.cap_cents - line.spent_cents)
  const tone = left < line.cap_cents * WATCH_SHARE_LEFT ? 'watch' : 'good'
  return { tone, kind: 'left', cents: left }
}

/** What the row says at the right of "RD$ 5,100 of RD$ 9,000": what is left for each day to come
 * ("RD$ 490 a day") and the recurring charges still expected this month ("1 charge to go"),
 * joined; null when the server has neither (no cap, over, the last day, a closed month). */
export function lineAhead(line: Pick<BudgetLine, 'per_day_cents' | 'charges_to_go'>): string | null {
  const parts = [
    line.per_day_cents !== null && line.per_day_cents > 0
      ? unbreakableDop(t('budget.line.perDay', { amount: formatDop(line.per_day_cents) }))
      : null,
    line.charges_to_go > 0 ? t('budget.line.chargesToGo', { count: line.charges_to_go }) : null,
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}

function ratio(line: Pick<BudgetLine, 'cap_cents' | 'spent_cents'>): number {
  if (line.cap_cents === null) return -1
  if (line.cap_cents <= 0) return line.spent_cents > 0 ? Number.POSITIVE_INFINITY : 0
  return line.spent_cents / line.cap_cents
}

/** The passed ones first, then the closest to their cap, then those without a cap (the most
 * spent first). A new array. */
export function rankLines(lines: readonly BudgetLine[]): BudgetLine[] {
  return [...lines].sort((a, b) => {
    if (a.passed !== b.passed) return a.passed ? -1 : 1
    const byRatio = ratio(b) - ratio(a)
    if (byRatio !== 0) return byRatio
    return b.spent_cents - a.spent_cents
  })
}

/** What the card shows (the first four of the month's lines, plus any with a "the usual
 * changed" warning) and what waits behind "See all N categories". */
export function splitLines(lines: readonly BudgetLine[]): {
  shown: BudgetLine[]
  more: BudgetLine[]
} {
  const ranked = rankLines(lines.filter((l) => l.active))
  const top = ranked.slice(0, SHOWN_LINES)
  const warned = lines.filter((l) => l.warning !== null && !top.includes(l))
  const shown = [...top, ...warned]
  const more = [...ranked, ...lines.filter((l) => !l.active)].filter((l) => !shown.includes(l))
  return { shown, more }
}

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
}

/** How far a reserve's plan has got by `month` (YYYY-MM): the amount less the contributions
 * still to come before its next due month (that month included as set aside). A plan, not money
 * moved; full once its due date is paid or a one-time one has passed. */
export function reserveProgress(
  reserve: Pick<Reserve, 'amount_cents' | 'monthly_cents' | 'next_due' | 'paid'>,
  month: string,
): { setAsideCents: number; share: number } {
  const amount = reserve.amount_cents
  if (reserve.paid || reserve.next_due === null || amount <= 0) {
    return { setAsideCents: Math.max(0, amount), share: FULL }
  }
  const toCome = Math.max(0, monthIndex(reserve.next_due) - monthIndex(month))
  const setAside = Math.min(amount, Math.max(0, amount - reserve.monthly_cents * toCome))
  return { setAsideCents: setAside, share: Math.round((setAside / amount) * FULL) }
}

/** "due in May" (with the year when it is a year or more away), "already has its expense" once
 * the next due date is paid, "already past" for a one-time one whose date has gone by. */
export function reserveDueText(reserve: Pick<Reserve, 'next_due' | 'paid'>, month: string): string {
  if (reserve.next_due === null) return t('budget.reserve.duePast')
  if (reserve.paid) return t('budget.reserve.duePaid')
  const far = monthIndex(reserve.next_due) - monthIndex(month) >= YEAR
  return t('budget.reserve.dueIn', {
    month: far ? monthPhrase(reserve.next_due) : monthName(reserve.next_due),
  })
}
