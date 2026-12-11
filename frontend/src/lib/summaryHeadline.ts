// The calm Summary's lead (pure logic): the sentence, the line under it, the one-offs left out
// and the "left to spend" line. The comparison itself is `usual.ts`'s; this only words it.
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { formatDop, unbreakableDop } from './money'
import { monthName } from './months'
import type { Room } from './today'
import { usualVerdict } from './usual'
import { isEarly, mainDriver, monthSubject, oneOffsTotal, type Verdict } from './verdict'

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

/** The screen's sentence ("You are below what is usual."). */
export function headlineTitle(pace: Pace, found: Verdict = usualVerdict(pace)): string {
  const month = monthSubject(pace.month)
  if (found.kind === 'first') return t('home.calm.title.first', { month })
  if (found.kind === 'notStarted') return t('home.calm.title.notStarted', { month })
  const whole = pace.finished
  switch (found.delta.direction) {
    case 'up':
      return whole ? t('home.calm.title.aboveWhole') : t('home.calm.title.above')
    case 'down':
      return whole ? t('home.calm.title.belowWhole') : t('home.calm.title.below')
    default:
      return whole ? t('home.calm.title.sameWhole') : t('home.calm.title.same')
  }
}

/** How far the month is from what is usual ("RD$ 2,842 more than your average on day 20"). */
function gapLine(cents: number, pace: Pace): string {
  const amount = formatDop(Math.abs(cents))
  const day = pace.through_day
  if (pace.finished) {
    if (cents === 0) return t('home.calm.sub.evenWhole')
    return cents > 0 ? t('home.calm.sub.aboveWhole', { amount }) : t('home.calm.sub.belowWhole', { amount })
  }
  if (cents === 0) return t('home.calm.sub.even', { day })
  return cents > 0 ? t('home.calm.sub.above', { amount, day }) : t('home.calm.sub.below', { amount, day })
}

/** The line under the sentence: by how much against what is usual, mainly because of what and,
 * in the first days, that it is early. Amounts never break. */
export function headlineSub(pace: Pace, found: Verdict = usualVerdict(pace)): Segment[] {
  if (found.kind === 'first') {
    const amount = formatDop(pace.total_to_date_cents)
    return emphasize(unbreakableDop(t('home.calm.sub.first', { amount })), unbreakableDop(amount))
  }
  if (found.kind === 'notStarted') {
    const amount = formatDop(found.previous)
    return emphasize(unbreakableDop(t('home.calm.sub.notStarted', { amount })), unbreakableDop(amount))
  }
  let line = gapLine(found.delta.cents, pace)
  const category = found.delta.direction === 'same' ? null : mainDriver(found, pace.categories)
  if (category !== null) line = t('home.calm.sub.driver', { line, category })
  line = t('home.calm.sub.end', { line })
  if (isEarly(pace)) line = `${line} ${t('home.calm.sub.early')}`
  const lead = found.delta.cents === 0 ? null : unbreakableDop(formatDop(Math.abs(found.delta.cents)))
  return emphasize(unbreakableDop(line), lead)
}

/** The one-offs left out of the comparison, said apart under the chart; null without any. */
export function oneOffLine(pace: Pick<Pace, 'one_offs'>): Segment[] | null {
  const { count, cents } = oneOffsTotal(pace)
  if (count === 0) return null
  const amount = unbreakableDop(formatDop(cents))
  const text =
    count === 1
      ? t('home.calm.oneOff', { amount, merchant: pace.one_offs[0].merchant })
      : t('home.calm.oneOffs', { count, amount })
  return emphasize(text, amount)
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
