// What the Summary opens with (`GET /api/today`): the room left in the month, the cards about to
// fall due and the expenses not shown yet. Types and pure helpers; the queries are in
// `todayQueries.ts`.
import type { CurrencyCents } from './api'

/** What the month is measured against: the active budget's caps, or what is usual for the whole
 * month (where the Summary's dashed line ends). */
export type RoomBasis = 'budget' | 'usual'

export interface Room {
  basis: RoomBasis
  reference_cents: number
  spent_cents: number
  left_cents: number // negative: already past the reference
  days_left: number // days of the month after today
  per_day_cents: number | null // null: nothing left, or today is the last day
  set_aside_cents: number // this month's one-offs, left out of the figures
}

export interface CardDue {
  key: string
  label: string
  due_date: string // ISO
  days_left: number // negative: the due date passed
  amounts: CurrencyCents[]
  minimums: CurrencyCents[]
}

export interface Arrival {
  fingerprint: string
  day: string
  merchant: string
  amount_cents: number // RD$
}

export interface Since {
  visited_at: string | null // null: first visit, nothing is new yet
  count: number
  total_cents: number
  largest: Arrival | null
  fingerprints: string[] // the newest day first, at most MAX_SEEN_FINGERPRINTS
}

/** The next pay, detected from the deposits in «Salario» (every account, whatever the filter). */
export interface Payday {
  next_day: string // ISO
  days_until: number // 0: today is the day; negative: the pay is late (a few days at most)
  last_day: string | null // ISO: the latest pay received, where the current stretch starts
  days: number[] // the usual day(s) of the month
  amount_cents: number // the usual pay, RD$
  in_month: boolean // it falls in the month in progress, which is the one on screen
  per_day_cents: number | null // room left over the days until the pay; null: not in_month,
  // nothing left, or the pay is today
}

export interface Today {
  month: string
  today: string // ISO, the server's today
  room: Room | null // null: not the month in progress, or nothing to measure against
  cards_due: CardDue[]
  since: Since
  payday: Payday | null // null: no salary series detected
}

/** The server takes at most this many fingerprints per `POST /api/today/seen`. */
export const MAX_SEEN_FINGERPRINTS = 500

/** A card due within this many days (or already overdue) goes to "Your turn". */
export const URGENT_CARD_DAYS = 3

/** The body of `POST /api/today/seen`: the fingerprints shown, or every expense there is now
 * (`null`: the first visit, or a list the server cut short). */
export function seenBody(since: Since): { fingerprints: string[] | null } {
  if (since.visited_at === null || since.count > since.fingerprints.length) return { fingerprints: null }
  return { fingerprints: since.fingerprints.slice(0, MAX_SEEN_FINGERPRINTS) }
}

/** Whether there is anything to tell under "Since <last visit>". */
export function hasNews(since: Since): boolean {
  return since.visited_at !== null && since.count > 0
}

/** The cards that need the person now: due within `URGENT_CARD_DAYS` days or overdue. */
export function urgentCards(cards: readonly CardDue[]): CardDue[] {
  return cards.filter((card) => card.days_left <= URGENT_CARD_DAYS)
}

/** Whether the room is past its reference ("RD$ 300 over"). */
export function isOver(room: Room): boolean {
  return room.left_cents < 0
}
