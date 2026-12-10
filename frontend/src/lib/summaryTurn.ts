// "Since your last visit" and "Your turn" on the calm Summary (pure logic).
import { LOCALE, t } from '@/i18n'
import type { CashOccurrence, CurrencyCents } from './api'
import { displayName } from './displayName'
import { daysBetween } from './home'
import { formatMoney, shortDay } from './links'
import { formatDop, unbreakableDop } from './money'
import type { ProposalsLine } from './proposals'
import type { Person } from './sharedApi'
import { type CardDue, type Since, URGENT_CARD_DAYS } from './today'
import { cardAmount } from './summaryComing'

/** "Your turn" shows this many rows before "See N more". */
export const TURN_ROWS = 4
/** Within a week a date reads as its weekday ("on Sunday"). */
const WEEK = 7

const WEEKDAY = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', timeZone: 'UTC' })

/** "domingo" for "2026-02-22". */
export function weekday(iso: string): string {
  return WEEKDAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`))
}

// ---- Since the last visit ----

/** The card's title: "Since yesterday", "Since Tuesday", "Since 12 February". */
export function sinceTitle(visitedAt: string, today: string): string {
  const day = visitedAt.slice(0, 10)
  const days = daysBetween(day, today)
  if (days <= 0) return t('home.calm.since.last')
  if (days === 1) return t('home.calm.since.yesterday')
  if (days < WEEK) return t('home.calm.since.weekday', { weekday: weekday(day) })
  return t('home.calm.since.date', { day: shortDay(day) })
}

/** "3 new transactions for RD$ 2,450." and, with more than one, the largest. */
export function sinceText(since: Since): { lead: string; amount: string; largest: string | null } {
  const amount = unbreakableDop(formatDop(since.total_cents))
  const lead = t('home.calm.since.count', { count: since.count, amount })
  const largest =
    since.count > 1 && since.largest
      ? unbreakableDop(
          t('home.calm.since.largest', {
            merchant: displayName(since.largest.merchant),
            amount: formatDop(since.largest.amount_cents),
          }),
        )
      : null
  return { lead, amount, largest }
}

// ---- Your turn ----

export type TurnItem =
  | { kind: 'card'; key: string; card: CardDue }
  | { kind: 'cash'; key: string; occurrence: CashOccurrence }
  | { kind: 'review'; key: string; count: number }
  | { kind: 'proposals'; key: string; line: ProposalsLine }
  | { kind: 'owed'; key: string; person: Person; owed: CurrencyCents }

interface TurnSources {
  cards: readonly CardDue[]
  occurrences: readonly CashOccurrence[]
  /** What waits in To review (the month's items and the cash reconcile), null while unknown. */
  reviewCount: number | null
  proposals: ProposalsLine | null
  people: readonly Person[]
}

/** What a person owes you, the RD$ part first; null when they owe nothing. */
export function owedBy(person: Person): CurrencyCents | null {
  const positive = person.balance.filter((b) => b.cents > 0)
  return positive.find((b) => b.currency === 'DOP') ?? positive[0] ?? null
}

/** One queue, the most urgent first: cards overdue or due within three days, the cash
 * questions, what is to review, the AI's proposals, then the people who owe you (most first). */
export function turnItems({ cards, occurrences, reviewCount, proposals, people }: TurnSources): TurnItem[] {
  const due: TurnItem[] = cards
    .filter((card) => card.days_left <= URGENT_CARD_DAYS)
    .toSorted((a, b) => a.days_left - b.days_left || a.label.localeCompare(b.label))
    .map((card) => ({ kind: 'card', key: `card|${card.key}|${card.due_date}`, card }))
  const cash: TurnItem[] = occurrences
    .toSorted((a, b) => Number(b.state === 'lapsed') - Number(a.state === 'lapsed') || a.day.localeCompare(b.day))
    .map((occurrence) => ({ kind: 'cash', key: `cash|${occurrence.entry_id}`, occurrence }))
  const review: TurnItem[] =
    reviewCount !== null && reviewCount > 0 ? [{ kind: 'review', key: 'review', count: reviewCount }] : []
  const ai: TurnItem[] = proposals ? [{ kind: 'proposals', key: 'proposals', line: proposals }] : []
  const owed: TurnItem[] = people
    .flatMap((person) => {
      const amount = owedBy(person)
      return amount ? [{ person, owed: amount }] : []
    })
    .toSorted((a, b) => b.owed.cents - a.owed.cents || a.person.name.localeCompare(b.person.name))
    .map(({ person, owed: amount }) => ({ kind: 'owed', key: `owed|${person.id}`, person, owed: amount }))
  return [...due, ...cash, ...review, ...ai, ...owed]
}

/** "VISA is due on Sunday", "VISA was due 2 days ago". */
export function cardDueTitle(card: CardDue): string {
  const name = displayName(card.label)
  if (card.days_left < 0) return t('home.calm.turn.cardPast', { name, count: -card.days_left })
  if (card.days_left === 0) return t('home.calm.turn.cardToday', { name })
  if (card.days_left === 1) return t('home.calm.turn.cardTomorrow', { name })
  return t('home.calm.turn.cardSoon', { name, weekday: weekday(card.due_date) })
}

/** "RD$ 12,400 · in 2 days" (or "· overdue"). */
export function cardDueMeta(card: CardDue): string | null {
  const amount = cardAmount(card.amounts)
  if (amount === null) return null
  const when =
    card.days_left < 0
      ? t('home.calm.turn.overdue')
      : card.days_left === 0
        ? t('home.upcoming.today')
        : card.days_left === 1
          ? t('home.upcoming.tomorrow')
          : t('home.upcoming.inDays', { count: card.days_left })
  return unbreakableDop(t('home.calm.turn.cardMeta', { amount, when }))
}

/** "Rosa owes you RD$ 4,000". */
export function owedTitle(person: Person, owed: CurrencyCents): string {
  return unbreakableDop(
    t('home.calm.turn.owed', { name: person.name, amount: formatMoney(owed.cents, owed.currency) }),
  )
}

/** The group where the person owes you (the first one), as the row's caption. */
export function owedGroup(person: Person): string | null {
  return person.groups.find((group) => group.balance.some((b) => b.cents > 0))?.group_name ?? null
}
