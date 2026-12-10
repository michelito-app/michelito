// "What is coming" on the calm Summary (pure logic): the cards about to fall due, the recurring
// charges, the scheduled cash and the loans' next payments, merged by date.
import { t } from '@/i18n'
import type { CurrencyCents, Loan } from './api'
import { displayName } from './displayName'
import { addDays, type UpcomingItem } from './home'
import { formatMoney } from './links'
import { loanAccountKey } from './loans'
import { monthName } from './months'
import { formatDop } from './money'
import type { CardDue, Payday } from './today'
import { upcomingAmount } from './upcomingAmount'

/** How far ahead "What is coming" looks (the cards due already come 14 days ahead). */
export const COMING_DAYS = 14
/** How many date tiles the card shows. */
export const COMING_TILES = 3

export type ComingKind = 'card' | 'recurring' | 'cash' | 'loan' | 'salary' | 'monthEnd'

export interface ComingItem {
  key: string
  kind: ComingKind
  day: string // ISO
  name: string
  /** The amount, or a short caption ("of February"). */
  caption: string | null
  href: string | null
  /** A payment due (a card): its date reads in the watch ink. */
  due: boolean
}

export function accountHref(key: string): string {
  return `/accounts?account=${encodeURIComponent(key)}`
}

/** A card's balance as one figure: the RD$ part when there is one, else the first currency. */
export function cardAmount(amounts: readonly CurrencyCents[]): string | null {
  const main = amounts.find((a) => a.currency === 'DOP') ?? amounts[0]
  return main ? formatMoney(main.cents, main.currency) : null
}

function fromCards(cards: readonly CardDue[]): ComingItem[] {
  return cards
    .filter((card) => card.days_left >= 0)
    .map((card) => ({
      key: `card|${card.key}|${card.due_date}`,
      kind: 'card',
      day: card.due_date,
      name: displayName(card.label),
      caption: cardAmount(card.amounts),
      href: accountHref(card.key),
      due: true,
    }))
}

function fromUpcoming(items: readonly UpcomingItem[]): ComingItem[] {
  return items.map((item) => ({
    key: item.key,
    kind: item.key.startsWith('recurring|') ? 'recurring' : 'cash',
    day: item.day,
    name: displayName(item.name),
    caption: upcomingAmount(item).text,
    href: item.href,
    due: false,
  }))
}

function fromLoans(loans: readonly Loan[], today: string, last: string): ComingItem[] {
  return loans
    .filter((loan) => loan.next_due !== null && loan.next_due >= today && loan.next_due <= last)
    .map((loan) => ({
      key: `loan|${loan.id}`,
      kind: 'loan',
      day: loan.next_due!,
      name: displayName(loan.name),
      caption: loan.next_payment_cents === null ? null : formatMoney(loan.next_payment_cents, loan.currency),
      href: accountHref(loanAccountKey(loan.id)),
      due: false,
    }))
}

/** The next pay as a tile («MIÉ 25 · Salario · ~RD$ 78,000»), whether or not it falls this
 * month; a late one has passed and stays out. */
function fromPayday(payday: Payday | null): ComingItem[] {
  if (payday === null) return []
  return [
    {
      key: `salary|${payday.next_day}`,
      kind: 'salary',
      day: payday.next_day,
      name: t('home.calm.coming.salary'),
      caption: t('home.calm.coming.salaryAmount', { amount: formatDop(payday.amount_cents) }),
      href: null,
      due: false,
    },
  ]
}

/** The last day of `today`'s month ("2026-02-28"). */
export function monthEnd(today: string): string {
  const [year, month] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

interface ComingSources {
  today: string
  cards: readonly CardDue[]
  /** The recurring charges and the scheduled cash due in the window (`home.upcoming`). */
  upcoming: readonly UpcomingItem[]
  loans: readonly Loan[]
  /** The next pay (`/api/today`); null without a salary series. */
  payday?: Payday | null
}

/** Everything due from today to `COMING_DAYS` ahead, nearest first. */
export function comingItems({ today, cards, upcoming, loans, payday = null }: ComingSources): ComingItem[] {
  const last = addDays(today, COMING_DAYS)
  return [...fromCards(cards), ...fromUpcoming(upcoming), ...fromLoans(loans, today, last), ...fromPayday(payday)]
    .filter((item) => item.day >= today && item.day <= last)
    .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name))
}

/** The tiles: the first three items; when there are fewer, the month's end fills a place (it
 * is the day the comparison closes). */
export function comingTiles(items: readonly ComingItem[], today: string): ComingItem[] {
  const tiles = items.slice(0, COMING_TILES)
  const end = monthEnd(today)
  if (tiles.length >= COMING_TILES || end <= today) return tiles
  const close: ComingItem = {
    key: 'month-end',
    kind: 'monthEnd',
    day: end,
    name: t('home.calm.coming.monthEnd'),
    caption: t('home.calm.coming.monthEndOf', { month: monthName(end.slice(0, 7)) }),
    href: null,
    due: false,
  }
  return [...tiles, close].sort((a, b) => a.day.localeCompare(b.day))
}
