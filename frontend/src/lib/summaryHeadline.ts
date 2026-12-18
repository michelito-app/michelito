// The calm Summary's lead (pure logic): the sentence, the line under it, the one-offs left out
// and the "left to spend" line. The comparison itself is `usual.ts`'s; this only words it.
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { formatDop, unbreakableDop } from './money'
import type { Room } from './today'
import { monthName } from './months'
import { usualDriver, usualToDate, usualVerdict } from './usual'
import { isEarly, monthSubject, oneOffsTotal, type Verdict } from './verdict'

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

/** The screen's sentence: what the month has spent ("RD$ 16,728 so far in February"), one-offs
 * and provisional ones included; the first month and one not started say so instead. */
export function headlineTitle(pace: Pace, found: Verdict = usualVerdict(pace)): string {
  if (found.kind === 'first') return t('home.calm.title.first', { month: monthSubject(pace.month) })
  if (found.kind === 'notStarted') return t('home.calm.title.notStarted', { month: monthSubject(pace.month) })
  const amount = unbreakableDop(formatDop(pace.total_to_date_cents))
  const month = monthName(pace.month)
  return pace.finished ? t('home.calm.title.spentWhole', { amount, month }) : t('home.calm.title.spent', { amount, month })
}

/** How far the month is from what is usual ("RD$ 2,843 above"), and the amount in it. */
function gapPhrase(cents: number, pace: Pace): { text: string; amount: string | null } {
  const amount = unbreakableDop(formatDop(Math.abs(cents)))
  const whole = pace.finished
  if (cents === 0) return { text: whole ? t('home.calm.gap.evenWhole') : t('home.calm.gap.even'), amount: null }
  const key = cents > 0 ? (whole ? 'home.calm.gap.aboveWhole' : 'home.calm.gap.above') : whole ? 'home.calm.gap.belowWhole' : 'home.calm.gap.below'
  return { text: t(key, { amount }), amount }
}

/** The line under the sentence: what is usual by today (the whole month once it is over), by how
 * much the month is off it (one-offs left out), mainly because of what and, in the first days,
 * that it is early. Amounts never break; the gap is the strong one. */
export function headlineSub(pace: Pace, found: Verdict = usualVerdict(pace)): Segment[] {
  if (found.kind === 'first') {
    const amount = formatDop(pace.total_to_date_cents)
    return emphasize(unbreakableDop(t('home.calm.sub.first', { amount })), unbreakableDop(amount))
  }
  if (found.kind === 'notStarted') {
    const amount = formatDop(found.previous)
    return emphasize(unbreakableDop(t('home.calm.sub.notStarted', { amount })), unbreakableDop(amount))
  }
  const usualAmount = formatDop(found.previous)
  const usual = pace.finished
    ? t('home.calm.sub.usualWhole', { usual: usualAmount })
    : t('home.calm.sub.usualToDate', { day: pace.through_day, usual: usualAmount })
  const gap = gapPhrase(found.delta.direction === 'same' ? 0 : found.delta.cents, pace)
  let line = t('home.calm.sub.gap', { usual, gap: gap.text })
  const category = usualDriver(found, pace.categories)
  if (category !== null) line = t('home.calm.sub.driver', { line, category })
  line = t('home.calm.sub.end', { line })
  if (isEarly(pace)) line = `${line} ${t('home.calm.sub.early')}`
  line = unbreakableDop(line)
  // The gap comes after the usual amount: cut around its own place, not the first match.
  if (gap.amount === null) return [{ text: line }]
  const at = line.indexOf(gap.text)
  return [{ text: line.slice(0, at) }, ...emphasize(line.slice(at), gap.amount)]
}

/** The one-offs inside the spent figure ("includes RD$ 22,000 of one one-off at …"), said
 * under the sentence; the comparison and the chart leave them out. Null without any. */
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

/** Projections round to RD$ 100: an estimate should not read as a count. */
const PROJECTION_STEP = 10_000

/** How the month would close: what it has spent plus what is usual from today to its end (never
 * less than nothing), against a usual whole month. Null once it is over or with nothing usual. */
export function projectionLine(pace: Pace): string | null {
  const curve = pace.average_cents
  if (pace.finished || pace.average_months === 0 || curve.length === 0) return null
  const whole = curve[curve.length - 1]
  const rest = Math.max(whole - usualToDate(pace), 0)
  const closing = Math.max(Math.round((pace.total_to_date_cents + rest) / PROJECTION_STEP) * PROJECTION_STEP, 0)
  return unbreakableDop(t('home.calm.projection', { amount: formatDop(closing), usual: formatDop(whole) }))
}

export interface RoomLine {
  /** "RD$ 1,845 left" or "RD$ 300 over what is usual", and the amount in it. */
  main: string
  amount: string
  /** "RD$ 230 a day · 8 days", "8 days" (over) or "last day of the month". */
  side: string
  over: boolean
}

/** The "left to spend" line under the bars (null: nothing to measure against). */
export function roomLine(room: Room | null): RoomLine | null {
  if (room === null) return null
  const over = room.left_cents < 0
  const amount = unbreakableDop(formatDop(Math.abs(room.left_cents)))
  const budget = room.basis === 'budget'
  const main = over
    ? budget
      ? t('home.calm.room.overBudget', { amount })
      : t('home.calm.room.over', { amount })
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
