// The charge a Discover card was about (`/recurring?highlight=<merchant>`): read once as the
// screen opens, then taken off the address, so a later render or remount (another month, a
// filter) does not scroll to it again.
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { HIGHLIGHT_PARAM } from '@/lib/discovery'

/** The merchant to tint, or null. */
export const HighlightContext = createContext<string | null>(null)

/** Whether this merchant's row is the highlighted one. */
export function useIsHighlighted(merchant: string): boolean {
  return useContext(HighlightContext) === merchant
}

/** The merchant the address names, kept for the screen's life while the address drops it; and,
 * once the rows are drawn (`isReady`), the first tinted row brought into view, once. */
export function useHighlight(isReady: boolean): string | null {
  const [params, setParams] = useSearchParams()
  const [merchant] = useState(() => params.get(HIGHLIGHT_PARAM))
  useEffect(() => {
    if (!params.has(HIGHLIGHT_PARAM)) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete(HIGHLIGHT_PARAM)
        return next
      },
      { replace: true },
    )
  }, [params, setParams])
  const hasScrolled = useRef(false)
  useEffect(() => {
    if (!isReady || merchant === null || hasScrolled.current) return
    const row = document.querySelector('[data-highlighted]')
    if (!row) return
    hasScrolled.current = true
    row.scrollIntoView({ block: 'center' })
  }, [isReady, merchant])
  return merchant
}
