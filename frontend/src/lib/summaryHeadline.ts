// The calm Summary's lead (pure logic): the sentence, the line under it, the two bars and the
// "left to spend" line. The comparison itself is `verdict.ts`'s; this only words it.
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { formatDop, unbreakableDop } from './money'
import { monthName } from './months'
import type { Room } from './today'
import { isEarly, mainDriver, monthSubject, oneOffsTotal, type Verdict, verdict } from './verdict'

/** A piece of a sentence; `strong` pieces are amounts the sentence leans on. */
export interface Segment {
  text: string
  strong?: boolean
}

/** `text` cut around the first `amount` in it, that amount marked strong. */
export function emphasize(text: string, amount: string | null): Segment[] {
  const at = amount === null ? -1 : text.indexOf(amount)
  if (amount === null || at < 0) return [{ text }]
  return [
    ...(at > 0 ? [{ text: text.slice(0, at) }] : []),
    { text: amount, strong: true },
    ...(at + amount.length < text.length ? [{ text: text.slice(at + amount.length) }] : []),
  ]
}

/** The screen's sentence ("You are about the same as in January."). */
export function headlineTitle(pace: Pace, found: Verdict = verdict(pace)): string {
  const month = monthSubject(pace.month)
  if (found.kind === 'first') return t('home.calm.title.first', { month })
  if (found.kind === 'notStarted') return t('home.calm.title.notStarted', { month })
  const names = { month, previous: monthName(pace.previous_month) }
  const whole = pace.finished
  switch (found.delta.direction) {
    case 'up':
      return whole ? t('home.calm.title.aboveWhole', names) : t('home.calm.title.above', names)
    case 'down':
      return whole ? t('home.calm.title.belowWhole', names) : t('home.calm.title.below', names)
    default:
      return whole ? t('home.calm.title.sameWhole', names) : t('home.calm.title.same', names)
  }
}

type Span = 'day' | 'whole' | 'shorter'

function spanOf(pace: Pace): Span {
  if (pace.finished) return 'whole'
  return pace.through_day > pace.previous_cents.length ? 'shorter' : 'day'
}

/** How far apart the months are, against what ("RD$ 2,842 above on day 20"). */
function gapLine(cents: number, pace: Pace): string {
  const amount = formatDop(Math.abs(cents))
  const previous = monthName(pace.previous_month)
  const day = pace.through_day
  const days = pace.previous_cents.length
  const span = spanOf(pace)
  if (cents === 0) {
    if (span === 'whole') return t('home.calm.sub.evenWhole', { previous })
    if (span === 'shorter') return t('home.calm.sub.evenShorter', { previous, days })
    return t('home.calm.sub.even', { previous, day })
  }
  const up = cents > 0
  if (span === 'whole') {
    return up ? t('home.calm.sub.aboveWhole', { amount }) : t('home.calm.sub.belowWhole', { amount })
  }
  if (span === 'shorter') {
    return up
      ? t('home.calm.sub.aboveShorter', { amount, previous, days })
      : t('home.calm.sub.belowShorter', { amount, previous, days })
  }
  return up ? t('home.calm.sub.above', { amount, day }) : t('home.calm.sub.below', { amount, day })
}

/** What the one-offs add to a line ("…, not counting the RD$ 45,000 trip"). */
function withOneOffs(line: string, pace: Pace): string {
  const { count, cents } = oneOffsTotal(pace)
  if (count === 0) return line
  const amount = formatDop(cents)
  if (count === 1) {
    return t('home.calm.sub.oneOff', { line, merchant: pace.one_offs[0].merchant, amount })
  }
  return t('home.calm.sub.oneOffs', { line, count, amount })
}

/** The line under the sentence: what was compared, mainly because of what, what was left out
 * (one-offs) and, in the first days, that it is early. Amounts never break. */
export function headlineSub(pace: Pace, found: Verdict = verdict(pace)): Segment[] {
  if (found.kind === 'first') {
    const amount = formatDop(pace.total_to_date_cents)
    return emphasize(unbreakableDop(t('home.calm.sub.first', { amount })), unbreakableDop(amount))
  }
  if (found.kind === 'notStarted') {
    const amount = formatDop(found.previous)
    const text = t('home.verdict.notStartedNote', { previous: monthSubject(pace.previous_month), amount })
    return emphasize(unbreakableDop(text), unbreakableDop(amount))
  }
  let line = gapLine(found.delta.cents, pace)
  const category = found.delta.direction === 'same' ? null : mainDriver(found, pace.categories)
  if (category !== null) line = t('home.calm.sub.driver', { line, category })
  line = t('home.calm.sub.end', { line: withOneOffs(line, pace) })
  if (isEarly(pace)) line = `${line} ${t('home.calm.sub.early')}`
  const lead = found.delta.cents === 0 ? null : unbreakableDop(formatDop(Math.abs(found.delta.cents)))
  return emphasize(unbreakableDop(line), lead)
}

export interface Bars {
  current: { label: string; cents: number }
  reference: { label: string; cents: number }
}

/** This month against the reference, as the two bars draw them; null without a comparison. */
export function headlineBars(pace: Pace, found: Verdict = verdict(pace)): Bars | null {
  if (found.kind !== 'compared') return null
  return {
    current: { label: monthSubject(pace.month), cents: found.current },
    reference: { label: monthSubject(pace.previous_month), cents: found.previous },
  }
}

export interface RoomLine {
  /** "RD$ 1,845 left" or "RD$ 300 over January", and the amount in it. */
  main: string
  amount: string
  /** "RD$ 230 a day · 8 days", "8 days" (over) or "last day of the month". */
  side: string
  over: boolean
}

/** The "left to spend" line under the bars (null: nothing to measure against). */
export function roomLine(room: Room | null, previousMonth: string): RoomLine | null {
  if (room === null) return null
  const over = room.left_cents < 0
  const amount = unbreakableDop(formatDop(Math.abs(room.left_cents)))
  const budget = room.basis === 'budget'
  const previous = monthName(previousMonth)
  const main = over
    ? budget
      ? t('home.calm.room.overBudget', { amount })
      : t('home.calm.room.over', { amount, previous })
    : budget
      ? t('home.calm.room.leftBudget', { amount })
      : t('home.calm.room.left', { amount })
  const days =
    room.days_left > 0 ? t('home.calm.room.days', { count: room.days_left }) : t('home.calm.room.lastDay')
  const side =
    !over && room.per_day_cents !== null && room.days_left > 0
      ? `${unbreakableDop(t('home.calm.room.perDay', { amount: formatDop(room.per_day_cents) }))} · ${days}`
      : days
  return { main, amount, side, over }
}
