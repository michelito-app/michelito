// The «Flow» card's honest reading of the month: what came in, went out and stayed, without
// alarming about a month whose income has not arrived yet (critique F3).
import type { MonthTotal } from './api'

/** Share of the usual income that counts as "the month's income is in". */
export const INCOME_ARRIVED_SHARE = 0.8
/** Complete months the fallback median looks back over. */
const FALLBACK_MONTHS = 3

/** The month's income is in (or the month is closed): what stayed can be told. */
export interface SettledFlow {
  kind: 'settled'
  inCents: number
  outCents: number
  keptCents: number
  /** More went out than came in, with the income complete: the only case that gets the dot. */
  overspent: boolean
  /** Each row's bar (0..1) against the larger of income, spending and (while open) the usual
   * income: the same scale for both rows, so they compare at a glance. */
  inShare: number
  outShare: number
}

/** A month in progress before its income: no leftover line, the income still expected. */
export interface WaitingFlow {
  kind: 'waiting'
  inCents: number
  outCents: number
  /** The usual income of a month; null when there is no history to tell. */
  expectedCents: number | null
  /** Each row's bar against the usual income (or the larger figure when it passes it). */
  inShare: number
  outShare: number
}

export type FlowView = SettledFlow | WaitingFlow

export interface FlowInput {
  partial: boolean
  incomeCents: number
  netCents: number
  /** A bank account whose statement ends before the month does. */
  incomeThrough: string | null
  usualCents: number | null
}

/** A month's usual income: the server's (median of the reference months) or, without it, the
 * median of the last complete months with income before `month`; null without history. */
export function usualIncome(trend: readonly MonthTotal[], month: string): number | null {
  const own = trend.find((point) => point.month === month)?.income_habitual_cents
  if (own != null && own > 0) return own
  const before = trend
    .filter((point) => point.month < month && !point.partial && point.income_cents > 0)
    .slice(-FALLBACK_MONTHS)
    .map((point) => point.income_cents)
  return before.length === 0 ? null : median(before)
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

function share(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.min(1, Math.max(0, part) / whole)
}

/** How the card reads the month. While it is open (in progress, or an account ends early) and
 * less than most of the usual income is in, a negative leftover is not news: it waits. */
export function flowView({ partial, incomeCents, netCents, incomeThrough, usualCents }: FlowInput): FlowView {
  const outCents = incomeCents - netCents
  const open = partial || incomeThrough !== null
  const arrived = usualCents !== null && incomeCents >= usualCents * INCOME_ARRIVED_SHARE
  const scale = Math.max(incomeCents, outCents, open && usualCents !== null ? usualCents : 0, 0)
  if (!open || arrived || netCents >= 0) {
    return {
      kind: 'settled',
      inCents: incomeCents,
      outCents,
      keptCents: netCents,
      overspent: netCents < 0 && incomeThrough === null,
      inShare: share(incomeCents, scale),
      outShare: share(outCents, scale),
    }
  }
  return {
    kind: 'waiting',
    inCents: incomeCents,
    outCents,
    expectedCents: usualCents,
    inShare: share(incomeCents, scale),
    outShare: share(outCents, scale),
  }
}
