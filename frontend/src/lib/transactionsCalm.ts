// The calm Transactions screen (pure logic): the headline, the day labels and totals over each
// day's card, the questions a row asks and the quick chips over the list.
import { LOCALE, t } from '@/i18n'
import type { Transactions, Tx } from './api'
import { formatDop, formatUsd } from './money'
import { monthName } from './months'
import { nearQuestion } from './near'
import { counted, type QuickView } from './transactions'

const SHORT_WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'short', timeZone: 'UTC' })

function capitalized(text: string): string {
  return text.charAt(0).toLocaleUpperCase(LOCALE) + text.slice(1)
}

/** The day before an ISO date. */
function previousDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10)
}

/** "2026-02-19" → "jue 19" (the short weekday without its dot and the day). */
function weekdayDay(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number)
  const weekday = SHORT_WEEKDAY.format(new Date(Date.UTC(year, month - 1, day))).replace('.', '')
  return t('transactions.day.weekday', { weekday, day })
}

/** The label over a day's card ("Yesterday · Thu 19", "Sat 14"); `withYear` (the whole history) adds
 * the short month and the year ("lun 9 dic 2025"). Shown in capitals by CSS. */
export function calmDayLabel(iso: string, today: string, withYear = false): string {
  const day = weekdayDay(iso)
  if (withYear) {
    return t('transactions.day.withYear', {
      day,
      month: monthName(iso.slice(0, 7)).slice(0, 3),
      year: iso.slice(0, 4),
    })
  }
  if (iso === today) return t('transactions.day.relative', { when: t('transactions.day.today'), day })
  if (iso === previousDay(today)) {
    return t('transactions.day.relative', { when: t('transactions.day.yesterday'), day })
  }
  return day
}

export interface DayTotal {
  cents: number
  /** Only money in that day: shown with a plus, in the good ink. */
  income: boolean
}

/** What a day's card adds up to: what went out (expenses and transfers, refunds subtract), or,
 * on a day when only money came in, what came in. Null when there is nothing in RD$ to add. A
 * reversed charge is listed but never added. */
export function dayTotal(items: readonly Tx[]): DayTotal | null {
  const counting = counted(items)
  const out = counting.filter((tx) => tx.kind !== 'income')
  const sum = (rows: readonly Tx[]) => rows.reduce((total, tx) => total + (tx.amount_dop_cents ?? 0), 0)
  if (out.length > 0) {
    const cents = sum(out)
    return cents === 0 && out.every((tx) => tx.amount_dop_cents === null) ? null : { cents, income: false }
  }
  const incoming = -sum(counting)
  return incoming > 0 ? { cents: incoming, income: true } : null
}

/** Each day's total, from the rows as listed (before an own transfer's two legs are folded
 * into one row: the pair still nets to nothing on its day). */
export function dayTotals(rows: readonly Tx[]): Map<string, DayTotal | null> {
  const byDay = new Map<string, Tx[]>()
  for (const tx of rows) byDay.set(tx.day, [...(byDay.get(tx.day) ?? []), tx])
  return new Map([...byDay].map(([day, items]) => [day, dayTotal(items)]))
}

/** The headline: "February, so far" for the month in progress, otherwise the month's name
 * (with the year when it is not `today`'s). */
export function headlineTitle(month: string, today: string): string {
  const name = capitalized(monthName(month))
  if (month === today.slice(0, 7)) return t('transactions.headline.inProgress', { month: name })
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`
}

/** The month chip's text: the name, with the year outside `today`'s year. */
export function chipLabel(month: string, today: string): string {
  const name = capitalized(monthName(month))
  return month.slice(0, 4) === today.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`
}

export interface SentenceParts {
  /** "15 transactions." (a month of only reversed charges: "2 reversed, which do not count.") */
  count: string
  /** Which sentence says the money, and its amounts (null: no sentence). */
  money: { key: 'both' | 'spent' | 'income'; spent: string; income: string } | null
  /** US$ that could not be converted ("US$ 30.00"), or null. */
  unconverted: string | null
}

/** The sentence under the headline: how many, what went out and what came in. `count` and the
 * totals leave reversed charges out (the server's); a month with only those says how many
 * there are instead of "0 transactions" over a list that shows them. */
export function sentenceParts(data: Transactions): SentenceParts {
  const spent = counted(data.items).some((tx) => tx.kind === 'expense') && data.total_cents > 0
  const income = data.income_cents > 0
  const key = spent && income ? 'both' : spent ? 'spent' : income ? 'income' : null
  const reversed = data.items.length - counted(data.items).length
  const onlyReversed = data.count === 0 && reversed > 0
  return {
    count: onlyReversed
      ? t('transactions.sentence.onlyReversed', { count: reversed })
      : t('transactions.sentence.count', { count: data.count }),
    money: key && { key, spent: formatDop(data.total_cents), income: formatDop(data.income_cents) },
    unconverted: data.unconverted_usd_cents > 0 ? formatUsd(data.unconverted_usd_cents) : null,
  }
}

/** The questions a row asks, each on its own line under it ("A currency exchange?"); a
 * reversed charge asks none (it only offers its undo, in the detail). */
export function rowQuestions(tx: Tx): string[] {
  const questions: string[] = []
  if (tx.reversal) return questions
  if (tx.suggested_one_off && !tx.one_off && !tx.one_off_dismissed) questions.push(t('transactions.question.oneOff'))
  if (tx.suggested_exchange_with) questions.push(t('transactions.question.exchange'))
  if (tx.suggested_investment) questions.push(t('transactions.question.investment'))
  const near = nearQuestion(tx)
  if (near) questions.push(near)
  return questions
}

/** The rows of `items` in `chosen` (a quick chip's set). */
export function inSet(items: readonly Tx[], chosen: ReadonlySet<string>): Tx[] {
  return items.filter((tx) => chosen.has(tx.fingerprint))
}

/** The rows a quick chip leaves (all of them without one). */
export function quickRows(
  items: readonly Tx[],
  view: QuickView | null,
  sets: Readonly<Record<QuickView, ReadonlySet<string>>>,
): readonly Tx[] {
  // Without a view the same list (same reference: the list's effects do not run again).
  return view === null ? items : inSet(items, sets[view])
}
