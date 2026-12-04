// How an amount moved against a reference (this month against last month, a category against
// itself…): pure logic shared by the Summary's verdict and any comparison row.
import { t } from '@/i18n'
import { formatDop } from './money'

/** Amounts within this share of the reference are «about the same». */
export const SAME_SHARE = 0.05
/** …and so are amounts less than this apart (RD$ 500): small sums are noise, not a trend. */
export const SAME_FLOOR_CENTS = 50_000

export type Direction = 'down' | 'same' | 'up'
/** What the direction means to the reader; never shown by colour alone. */
export type Tone = 'good' | 'neutral' | 'bad'

export interface Delta {
  direction: Direction
  /** Signed: the amount minus its reference. */
  cents: number
  /** Whole percent of the reference, unsigned; null without a reference to divide by. */
  percent: number | null
}

/** `current` against `reference`. `share` is the part of the reference that still counts as
 * «about the same» (0: only the floor in RD$ decides). */
export function spendingDelta(current: number, reference: number, share = SAME_SHARE): Delta {
  const cents = current - reference
  const apart = Math.abs(cents)
  const same = apart <= Math.max(SAME_FLOOR_CENTS, Math.abs(reference) * share)
  return {
    direction: same ? 'same' : cents < 0 ? 'down' : 'up',
    cents,
    percent: reference > 0 ? Math.round((apart / reference) * 100) : null,
  }
}

/** Spending going down is good; pass `higherIsBetter` for what should grow (income). */
export function toneOf(direction: Direction, higherIsBetter = false): Tone {
  if (direction === 'same') return 'neutral'
  return (direction === 'up') === higherIsBetter ? 'good' : 'bad'
}

/** "RD$ 4,200 less", "RD$ 4,200 more" or "About the same". */
export function deltaText(delta: Delta): string {
  if (delta.direction === 'same') return t('compare.delta.same')
  const amount = formatDop(Math.abs(delta.cents))
  return delta.direction === 'down'
    ? t('compare.delta.less', { amount })
    : t('compare.delta.more', { amount })
}

/** What a row's second amount is: an earlier period («before»), the average of several months,
 * or the same month of another year. */
export type Against = { kind: 'before' } | { kind: 'average' } | { kind: 'year'; year: string }

const BEFORE: Against = { kind: 'before' }

/** A row's caption: the amount now and the one it is compared with, named for what it is. */
export function rowAmounts(
  amounts: { current: string; previous: string },
  against: Against = BEFORE,
): string {
  if (against.kind === 'average') return t('compare.row.amountsAverage', amounts)
  if (against.kind === 'year') return t('compare.row.amountsYear', { ...amounts, year: against.year })
  return t('compare.row.amounts', amounts)
}

/** The same, spoken: the row's accessible name. */
export function rowLabel(
  parts: { label: string; delta: string; current: string; previous: string },
  against: Against = BEFORE,
): string {
  if (against.kind === 'average') return t('compare.row.labelAverage', parts)
  if (against.kind === 'year') return t('compare.row.labelYear', { ...parts, year: against.year })
  return t('compare.row.label', parts)
}
