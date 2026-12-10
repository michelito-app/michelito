// A bottom sheet and the browser's Back: an open sheet owns one history entry (the same URL, its
// id in the entry's state), so Back closes it instead of leaving the page. Closing it any other
// way takes that entry back out, so a later Back goes to the previous page and never lands on a
// dead entry of a sheet that is gone.
import { useEffect, useEffectEvent, useId } from 'react'

type EntryState = Record<string, unknown>

function sheetsOf(state: unknown): readonly string[] {
  const sheets = (state as EntryState | null)?.sheets
  return Array.isArray(sheets) ? sheets : []
}

/** The entry's state (the router's own fields kept) with `id` stacked on its open sheets. */
export function withSheet(state: unknown, id: string): EntryState {
  const base = state !== null && typeof state === 'object' ? (state as EntryState) : {}
  return { ...base, sheets: [...sheetsOf(state), id] }
}

/** Whether the entry belongs to the sheet `id` (or to one opened from inside it). */
export function holdsSheet(state: unknown, id: string): boolean {
  return sheetsOf(state).includes(id)
}

/** Whether the entry is the sheet `id`'s own (no sheet opened on top of it). */
export function isTopSheet(state: unknown, id: string): boolean {
  return sheetsOf(state).at(-1) === id
}

/** Sets this page load's ids apart from those an entry kept from before a reload. */
const LOAD = Math.random().toString(36).slice(2, 8)

/** The sheets mounted right now, by id. A StrictMode remount is back in it before the
 * unmount's check runs, so its entry stays. */
const mountedSheets = new Set<string>()

/** While the calling sheet is mounted, Back calls `onClose`; when it unmounts for any other
 * reason (its close button, Escape, a save), its entry is popped. */
export function useBackCloses(onClose: () => void): void {
  const id = `${LOAD}${useId()}`
  const close = useEffectEvent(onClose)

  useEffect(() => {
    mountedSheets.add(id)
    if (!holdsSheet(window.history.state, id)) window.history.pushState(withSheet(window.history.state, id), '')
    const onPop = () => {
      if (!holdsSheet(window.history.state, id)) close()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      mountedSheets.delete(id)
      window.removeEventListener('popstate', onPop)
      queueMicrotask(() => {
        // Closed by Back, or a link already moved on: there is no entry of its own to pop.
        if (!mountedSheets.has(id) && isTopSheet(window.history.state, id)) window.history.back()
      })
    }
  }, [id])
}
