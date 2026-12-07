// The Summary's verdict (pure logic): how the month is going against last month up to the same
// day, without one-off expenses; the secondary comparisons and the categories that moved most.
import { t } from '@/i18n'
import { type Selection, transactionsHref } from './accountFilter'
import { type Delta, type Direction, spendingDelta } from './delta'
import type { CategoryPace, Pace } from './homeQueries'
import { formatDop } from './money'
import { monthName } from './months'

/** Through this day of a month in progress the comparison is flagged as early. */
export const EARLY_DAYS = 3
/** How many categories «What changed most» lists. */
export const MOVERS = 3

export type Verdict =
  /** Both months have something to compare (amounts without one-offs). */
  | { kind: 'compared'; current: number; previous: number; delta: Delta }
  /** The first month on record: nothing before it. */
  | { kind: 'first' }
  /** A month in progress (or yet to come) with nothing spent. */
  | { kind: 'notStarted'; previous: number }

export function verdict(pace: Pace): Verdict {
  if (pace.average_months === 0) return { kind: 'first' }
  const previous = pace.previous_same_day_cents
  if (!pace.finished && pace.total_to_date_cents === 0) return { kind: 'notStarted', previous }
  const current = pace.current_cents[pace.current_cents.length - 1] ?? 0
  return { kind: 'compared', current, previous, delta: spendingDelta(current, previous) }
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The month's name as a sentence starts with it. */
export function monthSubject(month: string): string {
  return capitalized(monthName(month))
}

/** "February is running above January": the card's headline. */
export function verdictHeadline(found: Verdict, pace: Pace): string {
  const month = monthSubject(pace.month)
  if (found.kind === 'first') return t('home.verdict.first', { month })
  if (found.kind === 'notStarted') return t('home.verdict.notStarted', { month })
  const names = { month, previous: monthName(pace.previous_month) }
  switch (found.delta.direction) {
    case 'down':
      return pace.finished ? t('home.verdict.belowWhole', names) : t('home.verdict.below', names)
    case 'up':
      return pace.finished ? t('home.verdict.aboveWhole', names) : t('home.verdict.above', names)
    default:
      return pace.finished ? t('home.verdict.sameWhole', names) : t('home.verdict.same', names)
  }
}

/** The destination band's headline: the direction and the amount against last month to the
 * same day («Vas RD$ 4,200 arriba»); the plain headline when there is nothing to compare. */
export function bandHeadline(found: Verdict, pace: Pace): string {
  if (found.kind !== 'compared') return verdictHeadline(found, pace)
  const amount = formatDop(Math.abs(found.delta.cents))
  switch (found.delta.direction) {
    case 'down':
      return pace.finished ? t('home.band.belowWhole', { amount }) : t('home.band.below', { amount })
    case 'up':
      return pace.finished ? t('home.band.aboveWhole', { amount }) : t('home.band.above', { amount })
    default:
      return pace.finished ? t('home.band.sameWhole') : t('home.band.same')
  }
}

/** The category that pushed the month most in the direction of its difference (up: the largest
 * rise; down: the largest drop), also when that difference is small enough to be «about the
 * same»; null when the month is exactly even or none moved that way. */
export function mainDriver(found: Verdict, lines: readonly CategoryPace[]): string | null {
  if (found.kind !== 'compared' || found.delta.cents === 0) return null
  const direction: Direction = found.delta.cents > 0 ? 'up' : 'down'
  return movers(lines, lines.length).find((mover) => mover.delta.direction === direction)?.category ?? null
}

/** The plain line under the band's headline: by how much against last month to the same day
 * («RD$ 2,344 more than November to the 4th»), «almost even» when that is about the same, and the
 * category behind it when known. Only for a comparison. */
export function bandLine(found: Extract<Verdict, { kind: 'compared' }>, pace: Pace): string {
  const reference = referenceText(pace)
  const cents = found.delta.cents
  const amount = formatDop(Math.abs(cents))
  let line =
    cents > 0
      ? t('home.band.more', { amount, reference })
      : cents < 0
        ? t('home.band.less', { amount, reference })
        : t('home.band.even', { reference })
  if (found.delta.direction === 'same' && cents !== 0) line = t('home.band.almost', { line })
  const category = mainDriver(found, pace.categories)
  return capitalized(category === null ? line : t('home.band.driver', { line, category }))
}

/** The direction the month's route is drawn in: the verdict's, «about the same» without one. */
export function routeDirection(pace: Pace): Direction {
  const found = verdict(pace)
  return found.kind === 'compared' ? found.delta.direction : 'same'
}

type AgainstPace = Pick<Pace, 'finished' | 'through_day' | 'previous_month' | 'previous_cents'>

/** Which part of last month the comparison covers: up to today's day number; the whole of it
 * once the month is over, and also when last month is shorter than that day number (the 30th
 * of March against a February of 28 days). */
function againstSpan(pace: AgainstPace): 'day' | 'whole' | 'shorter' {
  if (pace.finished) return 'whole'
  return pace.through_day > pace.previous_cents.length ? 'shorter' : 'day'
}

/** What the headline compares with, said as such («against January to the 20th»). */
export function againstText(pace: AgainstPace): string {
  const previous = monthName(pace.previous_month)
  switch (againstSpan(pace)) {
    case 'whole':
      return t('home.verdict.againstWhole', { previous })
    case 'shorter':
      return t('home.verdict.againstShorter', { previous, days: pace.previous_cents.length })
    default:
      return t('home.verdict.against', { previous, day: pace.through_day })
  }
}

/** The same reference as a noun phrase for the band's line («January to the 20th»). */
function referenceText(pace: AgainstPace): string {
  const previous = monthName(pace.previous_month)
  switch (againstSpan(pace)) {
    case 'whole':
      return t('home.band.referenceWhole', { previous })
    case 'shorter':
      return t('home.band.referenceShorter', { previous, days: pace.previous_cents.length })
    default:
      return t('home.band.reference', { previous, day: pace.through_day })
  }
}

/** The first days of a month in progress: too little spent for the comparison to mean much. */
export function isEarly(pace: Pick<Pace, 'finished' | 'through_day'>): boolean {
  return !pace.finished && pace.through_day <= EARLY_DAYS
}

export interface AverageComparison {
  average: number
  months: number
  delta: Delta
}

/** The month against the average of the months before, to the same day; null when that
 * average is last month alone (already the headline) or there is none. */
export function averageComparison(pace: Pace): AverageComparison | null {
  const average = pace.average_same_day_cents
  if (average === null || pace.average_months < 2) return null
  const current = pace.current_cents[pace.current_cents.length - 1] ?? 0
  return { average, months: pace.average_months, delta: spendingDelta(current, average) }
}

/** The one-off expenses of the month so far: left out of every comparison, shown apart. */
export function oneOffsTotal(pace: Pick<Pace, 'one_offs'>): { count: number; cents: number } {
  return {
    count: pace.one_offs.length,
    cents: pace.one_offs.reduce((sum, item) => sum + item.amount_cents, 0),
  }
}

export interface Mover {
  category: string
  current: number
  previous: number
  delta: Delta
}

/** The categories whose spending changed most against last month to the same day (up or
 * down), the largest change first; what barely moved is left out. */
export function movers(lines: readonly CategoryPace[], count = MOVERS): Mover[] {
  return lines
    .map((line) => ({
      category: line.category,
      current: line.current_cents,
      previous: line.previous_same_day_cents,
      // Only the floor in RD$: 4 % of a big category is still a real change.
      delta: spendingDelta(line.current_cents, line.previous_same_day_cents, 0),
    }))
    .filter((mover) => mover.delta.direction !== 'same')
    .sort(
      (a, b) =>
        Math.abs(b.delta.cents) - Math.abs(a.delta.cents) || a.category.localeCompare(b.category),
    )
    .slice(0, count)
}

/** A mover's list: the month's expenses of that category. */
export function moverHref(category: string, month: string, selection: Selection): string {
  return transactionsHref({ month, category, kind: 'expense' }, selection)
}

const ROUND_STEPS = [1, 2, 4, 5, 8, 10] as const

/** The chart's top value: `cents` rounded up to a round amount whose half is round too. */
export function axisTop(cents: number): number {
  if (cents <= 0) return 100
  const magnitude = 10 ** Math.floor(Math.log10(cents))
  const step = ROUND_STEPS.find((candidate) => candidate * magnitude >= cents) ?? 10
  return step * magnitude
}
