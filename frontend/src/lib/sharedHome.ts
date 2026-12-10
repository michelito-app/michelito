// The Shared home's words: the headline sentence, how old each open balance is and who has owed
// the longest. Only the Shared screen uses them.
import { t } from '@/i18n'
import { balanceTone, type Tone } from './ledger'
import { formatMoney } from './links'
import type { Person, Total } from './sharedApi'

const DAY_MS = 86_400_000
/** From this many days on, an age reads in months ("3 months", not "94 days"). */
const DAYS_AS_MONTHS = 60
const DAYS_PER_MONTH = 30

/** RD$ first, then the other currencies by code. */
function byCurrency(a: Total, b: Total): number {
  const order = (currency: string) => (currency === 'DOP' ? 0 : 1)
  return order(a.currency) - order(b.currency) || a.currency.localeCompare(b.currency)
}

function amounts(totals: readonly Total[], pick: (total: Total) => number): string {
  return totals
    .filter((total) => pick(total) !== 0)
    .map((total) => formatMoney(pick(total), total.currency))
    .join(' + ')
}

/** "You are owed RD$ 4,000 and owe RD$ 1,200.", one side or "Nobody owes you and you owe
 * nothing." when settled; several currencies join with "+". */
export function headlineText(totals: readonly Total[]): string {
  const sorted = [...totals].sort(byCurrency)
  const owed = amounts(sorted, (total) => total.owed_to_me_cents)
  const owe = amounts(sorted, (total) => total.i_owe_cents)
  if (owed && owe) return t('shared.headline.both', { owed, owe })
  if (owed) return t('shared.headline.owedOnly', { owed })
  if (owe) return t('shared.headline.oweOnly', { owe })
  return t('shared.headline.none')
}

/** Whole days from `from` to `today` (both "YYYY-MM-DD"), never negative. */
export function daysSince(from: string, today: string): number {
  const days = Math.round((Date.parse(today) - Date.parse(from)) / DAY_MS)
  return Number.isFinite(days) ? Math.max(0, days) : 0
}

/** "today", "12 days", "3 months". */
export function ageText(days: number): string {
  if (days <= 0) return t('shared.age.today')
  if (days < DAYS_AS_MONTHS) return t('shared.age.days', { count: days })
  return t('shared.age.months', { count: Math.floor(days / DAYS_PER_MONTH) })
}

/** What a person's row and the headline need: the groups where the balance is open and the day
 * the oldest unsettled part of it started (`debt_since` of `/api/shared`: payments settle the
 * oldest claims first). */
export interface Debt {
  tone: Tone
  groups: string[]
  since: string | null
}

export function debtOf(person: Person): Debt {
  const open = person.groups.filter((g) => !g.archived && balanceTone(g.balance) !== 'settled')
  const tone = balanceTone(person.balance)
  return { tone, groups: open.map((g) => g.group_name), since: tone === 'settled' ? null : person.debt_since }
}

/** A person's caption: the group (or "in 2 groups") and how old the balance is. */
export function personCaption(person: Person, debt: Debt, today: string): string {
  const where =
    debt.groups.length === 1 ? debt.groups[0] : t('shared.people.inGroups', { count: person.group_count })
  return debt.since ? `${where} · ${ageText(daysSince(debt.since, today))}` : where
}

/** The headline's sub-line: who has had an open balance the longest, or null (nobody, or it
 * started today). */
export function oldestText(people: readonly Person[], today: string): string | null {
  const open = people
    .map((person) => ({ person, debt: debtOf(person) }))
    .filter(({ debt }) => debt.tone !== 'settled' && debt.since !== null)
    .sort((a, b) => (a.debt.since ?? '').localeCompare(b.debt.since ?? ''))
  const first = open[0]
  if (!first?.debt.since) return null
  const days = daysSince(first.debt.since, today)
  if (days <= 0) return null
  const params = { name: first.person.name, age: ageText(days) }
  return first.debt.tone === 'owed' ? t('shared.headline.oldestOwed', params) : t('shared.headline.oldestOwe', params)
}
