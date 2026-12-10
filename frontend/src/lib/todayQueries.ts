// Queries of `/api/today` (types in `today.ts`).
import { keepPreviousData, queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type Selection, selectionParam, withAccounts } from './accountFilter'
import { request } from './api'
import { FRESH_MS, queryKeys } from './queries'
import { seenBody, type Since, type Today } from './today'

/** Under the Summary's key, like the pace: whatever refreshes the Summary refreshes this too.
 * An empty `month` asks for the server's own month (for a screen that only needs its today). */
export function todayOptions(month: string, selection: Selection) {
  const path = month === '' ? '/api/today' : `/api/today?month=${encodeURIComponent(month)}`
  return queryOptions({
    queryKey: ['summary', 'today', month, selectionParam(selection) ?? 'all'] as const,
    queryFn: () => request<Today>(withAccounts(path, selection)),
    staleTime: FRESH_MS,
  })
}

/** `/api/today` for the month; `enabled` false keeps it from asking (a screen that will not use it). */
export function useToday(month: string, selection: Selection, enabled = true) {
  return useQuery({ ...todayOptions(month, selection), enabled, placeholderData: keepPreviousData })
}

/** `POST /api/today/seen`: what the Summary (or the "New" chip) showed stops counting as new. */
export function postSeen(since: Since): Promise<{ marked: number }> {
  return request<{ marked: number }>('/api/today/seen', {
    method: 'POST',
    body: JSON.stringify(seenBody(since)),
  })
}

export interface PaidInput {
  key: string
  dueDate: string
  paid: boolean
}

/** `PUT /api/today/cards/{key}/paid`: "Already paid" (and its undo). */
export function putCardPaid({ key, dueDate, paid }: PaidInput) {
  return request<{ key: string; due_date: string; paid: boolean }>(
    `/api/today/cards/${encodeURIComponent(key)}/paid`,
    { method: 'PUT', body: JSON.stringify({ due_date: dueDate, paid }) },
  )
}

/** Marks a card paid (or undoes it) and refreshes the Summary and Accounts. */
export function useCardPaid() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: putCardPaid,
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['summary'] }),
        client.invalidateQueries({ queryKey: queryKeys.accounts }),
      ]),
  })
}

/** Sends what was shown as seen; the Summary's "since" refreshes afterwards. */
export function useMarkSeen() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: postSeen,
    onSettled: () => client.invalidateQueries({ queryKey: ['summary', 'today'] }),
  })
}
