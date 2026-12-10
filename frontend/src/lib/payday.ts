// The next pay on the calm Summary and «Es mi salario» in a transaction's sheet (pure logic).
import { t } from '@/i18n'
import type { SalaryState } from './api'
import { fillShare } from './calm'
import { daysBetween, dueText } from './home'
import { formatDop, unbreakableDop } from './money'
import { monthName } from './months'
import type { Segment } from './summaryHeadline'
import { weekday } from './summaryTurn'
import type { Payday, Room } from './today'

export interface PaydayLine {
  /** When the pay comes («on Wednesday the 25th», «today») or that it is late. */
  title: string
  /** How far it is («in 15 days», «tomorrow», «2 days ago»); null on the day itself. */
  side: string | null
  /** The share of the stretch from the last pay to the next already gone (0–100); null when no
   * pay has arrived yet to start it. */
  progress: number | null
  /** The per-day amount until the pay and what is left, amounts in bold; null with no room. */
  detail: Segment[] | null
  late: boolean
}

function dayOf(iso: string): number {
  return Number(iso.slice(8, 10))
}

/** The days gone from the last pay to the next, as a share; a late pay fills it. */
function progressOf(payday: Payday, today: string): number | null {
  if (payday.last_day === null) return null
  if (payday.days_until <= 0) return 100
  return fillShare(daysBetween(payday.last_day, today), daysBetween(payday.last_day, payday.next_day))
}

/** Joins the parts with « · » and marks each amount bold. */
function segments(parts: ReadonlyArray<{ text: string; amount: string }>): Segment[] {
  return parts.flatMap(({ text, amount }, index) => {
    const at = text.indexOf(amount)
    const own: Segment[] = [
      ...(at > 0 ? [{ text: text.slice(0, at) }] : []),
      { text: amount, strong: true },
      ...(at + amount.length < text.length ? [{ text: text.slice(at + amount.length) }] : []),
    ]
    return index === 0 ? own : [{ text: ' · ' }, ...own]
  })
}

/** Past the reference: «RD$ 300 over January» (or over the budget), as the month-end line says
 * it. */
function overText(room: Room, amount: string, previousMonth: string): string {
  return room.basis === 'budget'
    ? t('home.calm.room.overBudget', { amount })
    : t('home.calm.room.over', { amount, previous: monthName(previousMonth) })
}

function detailOf(payday: Payday, room: Room | null, late: boolean, previousMonth: string): Segment[] | null {
  if (room === null) return null
  const left = unbreakableDop(formatDop(Math.abs(room.left_cents)))
  if (room.left_cents < 0) return segments([{ text: overText(room, left, previousMonth), amount: left }])
  const remaining = { text: t('home.calm.payday.left', { amount: left }), amount: left }
  if (late || payday.per_day_cents === null) return segments([remaining])
  const perDay = unbreakableDop(formatDop(payday.per_day_cents))
  return segments([{ text: t('home.calm.payday.perDay', { amount: perDay }), amount: perDay }, remaining])
}

/** The line under the bars when the next pay falls in the month on screen; null otherwise (the
 * month-end line stays, and the pay is only a tile in «What is coming»). */
export function paydayLine(
  payday: Payday | null,
  room: Room | null,
  today: string,
  previousMonth: string,
): PaydayLine | null {
  if (payday === null || !payday.in_month) return null
  const late = payday.days_until < 0
  const title = late
    ? t('home.calm.payday.late', { day: dayOf(payday.next_day) })
    : payday.days_until === 0
      ? t('home.calm.payday.today')
      : t('home.calm.payday.on', { weekday: weekday(payday.next_day), day: dayOf(payday.next_day) })
  const side = late
    ? t('home.calm.payday.lateBy', { count: -payday.days_until })
    : payday.days_until === 0
      ? null
      : dueText(today, payday.next_day)
  return { title, side, progress: progressOf(payday, today), detail: detailOf(payday, room, late, previousMonth), late }
}

/** «del 25» or «del 15 y del 30». */
function daysText(days: readonly number[]): string {
  const [first, second] = [...days].sort((a, b) => a - b)
  return second === undefined
    ? t('transactions.salary.day', { day: first })
    : t('transactions.salary.days', { first, second })
}

/** The sentence under «Es mi salario», from what the switch shows and why. */
export function salaryText(state: SalaryState): string {
  if (!state.is_salary) return state.mark === false ? t('transactions.salary.turnedOff') : t('transactions.salary.off')
  if (!state.counted || state.days.length === 0 || state.amount_cents === null) return t('transactions.salary.alone')
  const names = { days: daysText(state.days), amount: unbreakableDop(formatDop(state.amount_cents)) }
  return state.mark === true ? t('transactions.salary.marked', names) : t('transactions.salary.detected', names)
}
