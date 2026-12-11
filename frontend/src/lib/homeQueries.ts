// Queries of the Summary's cards that no other screen uses.
import { keepPreviousData, queryOptions, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { type Selection, selectionParam, withAccounts } from './accountFilter'
import { request } from './api'
import { DISMISSED_KEY, type Invitation, parseDismissed } from './home'
import { FRESH_MS } from './queries'

/** A category's spending without one-offs: this month against last month to the same day. */
export interface CategoryPace {
  category: string
  current_cents: number
  previous_same_day_cents: number
  // The averaged months' mean to the same day; null when there is no month to average.
  usual_same_day_cents: number | null
}

/** GET /api/summary/pace: cumulative spending per day against last month, up to today. */
export interface Pace {
  month: string
  previous_month: string
  through_day: number
  days_in_month: number
  current_cents: number[]
  previous_cents: number[]
  total_to_date_cents: number
  previous_same_day_cents: number
  previous_same_day_total_cents: number
  finished: boolean // the month is over: compared with the whole of last month
  one_offs: { fingerprint: string; day: string; merchant: string; amount_cents: number }[]
  today: string // the server's today
  // Mean of the months before (at most six, without one-offs) to the same day; null when
  // there is no earlier month on record (then `average_months` is 0).
  average_same_day_cents: number | null
  average_months: number
  // Those months' mean cumulative spending without one-offs, every day of the month; empty
  // when there is no earlier month on record.
  average_cents: number[]
  categories: CategoryPace[] // both months per category, the largest change first
}

/** Under the Summary's key: whatever invalidates the Summary also refreshes the pace. Shared by
 * the card and what is fetched ahead (`summaryPrefetch`). */
export function paceOptions(month: string, selection: Selection) {
  return queryOptions({
    queryKey: ['summary', 'pace', month, selectionParam(selection) ?? 'all'] as const,
    queryFn: () =>
      request<Pace>(withAccounts(`/api/summary/pace?month=${encodeURIComponent(month)}`, selection)),
    staleTime: FRESH_MS,
  })
}

export function usePace(month: string, selection: Selection) {
  return useQuery({ ...paceOptions(month, selection), placeholderData: keepPreviousData })
}

function readDismissed(): Invitation[] {
  try {
    return parseDismissed(window.localStorage.getItem(DISMISSED_KEY))
  } catch {
    return []
  }
}

/** The invitations dismissed with «×», remembered in this browser (without storage, for the
 * session only). */
export function useDismissedInvitations(): [readonly Invitation[], (kind: Invitation) => void] {
  const [dismissed, setDismissed] = useState<readonly Invitation[]>(readDismissed)
  function dismiss(kind: Invitation) {
    const next = [...new Set([...readDismissed(), ...dismissed, kind])]
    try {
      window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: it stays dismissed until the page reloads.
    }
    setDismissed(next)
  }
  return [dismissed, dismiss]
}
