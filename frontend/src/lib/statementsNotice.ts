// The Summary's one-line statements notice (pure logic apart from storage): how many statements
// are late or due by hand, and whether «Entendido» hid it on this device. Hidden until a statement
// not in the dismissed set appears, or for `HIDE_DAYS` at most.
import type { Forwarding } from './forwarding'

export const NOTICE_KEY = 'michelito.statementsNotice'
/** «Entendido» hides the notice for this many days at most. */
export const HIDE_DAYS = 7
const DAY_MS = 86_400_000

export type Notice =
  /** Late statements (and maybe some due by hand): "N late statements". */
  | { kind: 'late'; count: number; entries: string[] }
  /** Only statements due by hand: "N statements to upload". */
  | { kind: 'byHand'; count: number; entries: string[] }

/** One entry per statement the notice counts: which account and which closing. */
function entriesOf(data: Pick<Forwarding, 'overdue' | 'by_hand'>): string[] {
  return [
    ...data.overdue.map((item) => `late|${item.bank}|${item.identifier}|${item.expected}`),
    ...data.by_hand.map((item) => `hand|${item.bank}|${item.identifier}|${item.closes}`),
  ].sort()
}

/** What the notice says; null when nothing is late or due by hand. */
export function noticeOf(data: Pick<Forwarding, 'overdue' | 'by_hand'>): Notice | null {
  const count = data.overdue.length + data.by_hand.length
  if (count === 0) return null
  const entries = entriesOf(data)
  return data.overdue.length > 0 ? { kind: 'late', count, entries } : { kind: 'byHand', count, entries }
}

/** What «Entendido» stored: the statements it saw and the day it was pressed. */
export interface Dismissal {
  entries: string[]
  on: string // ISO day
}

export function parseDismissal(raw: string | null): Dismissal | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { entries, on } = value as Record<string, unknown>
    if (!Array.isArray(entries) || !entries.every((entry) => typeof entry === 'string')) return null
    if (typeof on !== 'string' || Number.isNaN(Date.parse(on))) return null
    return { entries, on }
  } catch {
    return null
  }
}

/** Hidden while every statement it counts was already there when «Entendido» was pressed, and
 * for less than `HIDE_DAYS` days. */
export function isHidden(notice: Notice, dismissal: Dismissal | null, today: string): boolean {
  if (dismissal === null) return false
  const age = (Date.parse(today) - Date.parse(dismissal.on)) / DAY_MS
  if (age < 0 || age >= HIDE_DAYS) return false
  const seen = new Set(dismissal.entries)
  return notice.entries.every((entry) => seen.has(entry))
}

export function readDismissal(): Dismissal | null {
  try {
    return parseDismissal(window.localStorage.getItem(NOTICE_KEY))
  } catch {
    return null
  }
}

/** Remembers «Entendido» on this device; without storage it lasts until the page reloads. */
export function storeDismissal(dismissal: Dismissal): void {
  try {
    window.localStorage.setItem(NOTICE_KEY, JSON.stringify(dismissal))
  } catch {
    // Storage blocked: the notice comes back on the next load.
  }
}
