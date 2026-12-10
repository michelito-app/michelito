import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Selection } from '@/lib/accountFilter'
import { useReview } from '@/lib/queries'
import { hasNews } from '@/lib/today'
import { useMarkSeen, useToday } from '@/lib/todayQueries'
import { isoToday, type QuickView } from '@/lib/transactions'

const NONE: ReadonlySet<string> = new Set()

export interface QuickSets {
  /** The server's today (ISO; the browser's until it answers). */
  today: string
  /** Rows not shown yet: the "new" pill and the "New" chip. */
  fresh: ReadonlySet<string>
  /** The month's rows waiting in "To review". */
  review: ReadonlySet<string>
}

/** The sets behind the quick chips: what arrived since the last visit (`/api/today`'s `since`)
 * and what the month has to review. Opening "New" counts as showing them: they are sent as seen
 * once, and stay marked as new on this screen until it is left. */
export function useQuickSets(month: string | null, selection: Selection, view: QuickView | null): QuickSets {
  const today = useToday(month ?? '', selection, month !== null)
  const review = useReview(month ?? '', selection, month !== null)
  const since = today.data?.since
  // What was new when "New" was opened: it stays new here after the server has it as seen.
  const [shown, setShown] = useState<ReadonlySet<string>>(NONE)
  const { mutate: sendSeen } = useMarkSeen()
  const marked = useRef(false)
  const markShown = useCallback(() => {
    if (marked.current || !since || !hasNews(since)) return
    marked.current = true
    setShown(new Set(since.fingerprints))
    sendSeen(since, {
      // Not saved: it is offered again next time "New" opens.
      onError: () => {
        marked.current = false
      },
    })
  }, [since, sendSeen])
  useEffect(() => {
    if (view === 'new') markShown()
  }, [view, markShown])

  const current = since && hasNews(since) ? since.fingerprints : null
  const fresh = useMemo(() => (current ? new Set([...shown, ...current]) : shown), [shown, current])
  const pending = review.data
  const toReview = useMemo(
    () => (pending ? new Set(pending.filter((item) => !item.reviewed).map((item) => item.fingerprint)) : NONE),
    [pending],
  )
  return { today: today.data?.today ?? isoToday(), fresh, review: toReview }
}
