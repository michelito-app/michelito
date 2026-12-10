// The calm Accounts overview (pure logic): the headline's sentences, a card's due pill and the
// captions under each row. Which cards are due comes from `/api/today` `cards_due`.
import type { PillTone } from '@/components/calm/StatusPill'
import { LOCALE, t } from '@/i18n'
import { amountText, isCreditCard, missingMonth } from './accounts'
import type { Account, CurrencyCents, NetWorth } from './api'
import { formatSignedDop, unbreakableDop } from './money'
import { shortDay } from './months'
import { changeOf, isGood, periodPhrase, pointsFor, type Period, type Side } from './netWorth'
import type { CardDue } from './today'

/** A card due within this many days (today included) is "due this week". */
export const WEEK_DAYS = 7
/** Days ahead in which the due pill names the weekday ("due Sunday 22"). */
const WEEKDAY_DAYS = 6
/** The net worth card's change covers this period. */
export const WORTH_PERIOD: Period = '3M'

const WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' })

export interface Pill {
  tone: PillTone
  text: string
}

/** "You have RD$ X and owe RD$ Y." */
export function headlineTitle(worth: Pick<NetWorth, 'assets_cents' | 'debts_cents'>): string {
  return unbreakableDop(
    t('accounts.calm.headline', {
      have: amountText(worth.assets_cents, 'DOP'),
      owe: amountText(worth.debts_cents, 'DOP'),
    }),
  )
}

/** The line under the headline: cards due this week or overdue, and how many accounts are
 * behind (waiting for a statement). */
export function headlineSub(cards: readonly CardDue[], accounts: readonly Account[]): string {
  const overdue = cards.filter((card) => card.days_left < 0).length
  const thisWeek = cards.filter((card) => card.days_left >= 0 && card.days_left < WEEK_DAYS).length
  const behind = accounts.filter((account) => account.missing_statement).length
  return [
    overdue > 0 ? t('accounts.calm.overdue', { count: overdue }) : null,
    thisWeek > 0 ? t('accounts.calm.dueThisWeek', { count: thisWeek }) : null,
    t('accounts.calm.behind', { count: behind }),
  ]
    .filter((part) => part !== null)
    .join(' ')
}

function weekday(iso: string): string {
  return WEEKDAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
}

/** A due card's pill: watch "due Sunday 22" while it is ahead, over "was due 7 Feb" once passed. */
export function duePill(card: Pick<CardDue, 'due_date' | 'days_left'>): Pill {
  const day = shortDay(card.due_date)
  if (card.days_left < 0) return { tone: 'over', text: t('accounts.calm.due.past', { day }) }
  if (card.days_left === 0) return { tone: 'watch', text: t('accounts.calm.due.today') }
  if (card.days_left === 1) return { tone: 'watch', text: t('accounts.calm.due.tomorrow') }
  if (card.days_left <= WEEKDAY_DAYS) {
    return {
      tone: 'watch',
      text: t('accounts.calm.due.weekday', {
        weekday: weekday(card.due_date),
        day: Number(card.due_date.slice(8, 10)),
      }),
    }
  }
  return { tone: 'watch', text: t('accounts.calm.due.day', { day }) }
}

function lastCut(account: Account): string | null {
  return account.latest[0]?.period_end ?? null
}

/** The caption under an account's name. A card: its cut-off and, when no due pill speaks for it,
 * its due date. Any other account: up to date with its statement day, or its last statement. */
export function rowCaption(account: Account, today: string, hasDuePill: boolean): string {
  const cut = lastCut(account)
  if (cut === null) return t('accounts.noStatementsYet')
  if (isCreditCard(account)) {
    const cutText = t('accounts.calm.caption.cut', { day: shortDay(cut) })
    const due = account.to_pay?.due_date ?? null
    if (hasDuePill || due === null) return cutText
    const dueText =
      due < today
        ? t('accounts.calm.caption.duePast', { day: shortDay(due) })
        : t('accounts.calm.caption.due', { day: shortDay(due) })
    return `${cutText} · ${dueText}`
  }
  return account.missing_statement
    ? t('accounts.calm.caption.lastStatement', { day: shortDay(cut) })
    : t('accounts.calm.caption.upToDate', { day: shortDay(cut) })
}

/** The neutral pill of an account that is behind ("the February statement is missing"). */
export function missingPill(account: Account): Pill | null {
  const month = missingMonth(account)
  return month === null ? null : { tone: 'neutral', text: t('accounts.calm.missing', { month }) }
}

/** The month's change as a pill: good when it helps net worth, neutral otherwise (nothing turns
 * red for money that left an account); nothing without a change. */
export function changePill(cents: number | null, side: Side): Pill | null {
  if (cents === null || cents === 0) return null
  return {
    tone: isGood(cents, side) ? 'good' : 'neutral',
    text: t('accounts.calm.changeMonth', { amount: formatSignedDop(cents) }),
  }
}

/** Net worth's change over `WORTH_PERIOD` as a pill ("+RD$ 79,284 in 3 months"). */
export function worthPill(worth: Pick<NetWorth, 'history'>): Pill | null {
  const change = changeOf(pointsFor(worth.history, WORTH_PERIOD))
  if (change === null) return null
  return {
    tone: change > 0 ? 'good' : change < 0 ? 'over' : 'neutral',
    text: t('accounts.netWorth.change', { amount: formatSignedDop(change), period: periodPhrase(WORTH_PERIOD) }),
  }
}

/** The amounts in each currency, the first one first ("RD$ 4,000", "US$ 20.00"), as positives. */
export function balanceLines(balance: readonly CurrencyCents[]): string[] {
  return balance.filter((b) => b.cents !== 0).map((b) => amountText(Math.abs(b.cents), b.currency))
}

/** Does this person owe the user (on balance, in the first currency)? */
export function owesMe(balance: readonly CurrencyCents[]): boolean {
  return (balance.find((b) => b.cents !== 0)?.cents ?? 0) > 0
}
