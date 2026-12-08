// Changing the month with a sideways swipe on any screen with a month header (Summary,
// Transactions, Budget, Reports…). The header says which months are next to the one shown
// (`useMonthSwipeTarget`); the app's content area listens to the finger (`useMonthSwipeArea`):
// the page follows it with some resistance and, past the threshold, the month changes.
import { type RefObject, useEffect } from 'react'
import type { Neighbors } from './months'

/** A swipe longer than this (and clearly sideways) changes the month. */
export const SWIPE_PX = 60
/** Touches that start this close to a side are the system's "back" gesture, not ours. */
export const EDGE_PX = 24
/** Movement before deciding whether the finger goes sideways or up and down. */
const DECIDE_PX = 10
/** How much of the finger's movement the page follows (toward a month that exists). */
const FOLLOW = 0.5
/** At an end (no month there): the page gives only this much, then springs back. */
const END_FOLLOW = 0.15
const END_MAX_PX = 40
const SETTLE_MS = 220
/** Where the new month comes in from (toward the side the finger went). */
const ENTER_PX = 48

export interface Target {
  neighbors: Neighbors
  onNavigate: (month: string) => void
}

let target: Target | null = null

/** The month header on screen offers its neighbours to the swipe (none while it is not shown). */
export function useMonthSwipeTarget(neighbors: Neighbors, onNavigate: (month: string) => void): void {
  const { older, newer } = neighbors
  useEffect(() => {
    const mine: Target = { neighbors: { older, newer }, onNavigate }
    target = mine
    return () => {
      if (target === mine) target = null
    }
  }, [older, newer, onNavigate])
}

/** The month a finished swipe goes to: to the left the next (newer) one, to the right the
 * previous one, like turning pages; null when it was too short, not sideways or at an end. */
export function swipeMonth(dx: number, dy: number, around: Neighbors): string | null {
  if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 2 * Math.abs(dy)) return null
  return dx < 0 ? around.newer : around.older
}

/** Whether a touch starting at `x` begins at a screen edge (left to the system). */
export function atEdge(x: number, width: number): boolean {
  return x < EDGE_PX || x > width - EDGE_PX
}

/** How far the page moves for a finger `dx` away: half of it toward a month that exists, a little
 * (and at most `END_MAX_PX`) toward an end. */
export function follow(dx: number, around: Neighbors): number {
  const toward = dx < 0 ? around.newer : around.older
  if (toward) return dx * FOLLOW
  return Math.sign(dx) * Math.min(Math.abs(dx) * END_FOLLOW, END_MAX_PX)
}

/** Movement so far: undecided, sideways (the swipe's) or up and down (a scroll: left alone). */
export function direction(dx: number, dy: number): 'undecided' | 'sideways' | 'vertical' {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < DECIDE_PX) return 'undecided'
  return Math.abs(dx) >= 2 * Math.abs(dy) ? 'sideways' : 'vertical'
}

const OWN_GESTURE =
  'input, textarea, select, [contenteditable="true"], [role="slider"], [role="dialog"], [aria-modal="true"], [data-no-swipe]'

type StyleOf = (el: Element) => Pick<CSSStyleDeclaration, 'overflowX' | 'position'>

/** Whether the finger starts on something with a gesture of its own or that is not the page: a
 * text field, a slider, a dialog, anything marked `data-no-swipe` (charts, carousels), anything
 * that scrolls sideways, and anything fixed on the screen (sheets, the month grid, floating
 * buttons, the selection bar), which the page must not drag along. */
export function ownsGesture(start: Element | null, area: Element, style: StyleOf = getComputedStyle): boolean {
  if (!start || start.closest(OWN_GESTURE)) return true
  for (let el: Element | null = start; el && el !== area; el = el.parentElement) {
    const found = style(el)
    if (found.position === 'fixed') return true
    const scrolls = found.overflowX === 'auto' || found.overflowX === 'scroll'
    if (scrolls && el.scrollWidth > el.clientWidth + 1) return true
  }
  return false
}

function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function place(el: HTMLElement, x: number, animate: boolean): void {
  el.style.transition = animate ? `transform ${SETTLE_MS}ms ease-out, opacity ${SETTLE_MS}ms ease-out` : 'none'
  el.style.transform = x === 0 ? '' : `translateX(${x}px)`
}

/** Listens to the finger on `area` and moves `content` (the page inside it) while it follows. */
export function useMonthSwipeArea(area: RefObject<HTMLElement | null>, content: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = area.current
    if (!root) return
    let start: { x: number; y: number } | null = null
    let state: ReturnType<typeof direction> = 'undecided'
    let moved = 0

    function reset() {
      start = null
      state = 'undecided'
      moved = 0
    }

    /** Ends a gesture that will not change the month: the page goes back to its place. */
    function abandon() {
      const el = content.current
      if (el && moved !== 0) place(el, 0, true)
      reset()
    }

    function onStart(event: TouchEvent) {
      abandon() // a second finger, or a gesture the browser never ended
      const touch = event.touches[0]
      if (!target || event.touches.length !== 1 || !touch) return
      if (atEdge(touch.clientX, window.innerWidth)) return
      if (ownsGesture(event.target instanceof Element ? event.target : null, root!)) return
      start = { x: touch.clientX, y: touch.clientY }
    }

    function onMove(event: TouchEvent) {
      const touch = event.touches[0]
      if (!start) return
      if (!target || !touch || event.touches.length !== 1) {
        abandon()
        return
      }
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      if (state === 'undecided') state = direction(dx, dy)
      if (state !== 'sideways') {
        if (state === 'vertical') start = null
        return
      }
      const el = content.current
      if (!el || reducedMotion()) return
      moved = follow(dx, target.neighbors)
      place(el, moved, false)
    }

    function onEnd(event: TouchEvent) {
      const from = start
      const touch = event.changedTouches[0]
      const el = content.current
      const next = from && touch && target ? swipeMonth(touch.clientX - from.x, touch.clientY - from.y, target.neighbors) : null
      if (!from || !touch || !target || next === null) {
        abandon()
        return
      }
      reset()
      target.onNavigate(next)
      if (!el || reducedMotion()) return
      // The new month comes in from the side the finger went to.
      place(el, touch.clientX - from.x < 0 ? ENTER_PX : -ENTER_PX, false)
      el.style.opacity = '0.4'
      void el.offsetWidth // the starting point is laid out before it moves to its place
      place(el, 0, true)
      el.style.opacity = ''
    }

    root.addEventListener('touchstart', onStart, { passive: true })
    root.addEventListener('touchmove', onMove, { passive: true })
    root.addEventListener('touchend', onEnd, { passive: true })
    root.addEventListener('touchcancel', abandon, { passive: true })
    return () => {
      root.removeEventListener('touchstart', onStart)
      root.removeEventListener('touchmove', onMove)
      root.removeEventListener('touchend', onEnd)
      root.removeEventListener('touchcancel', abandon)
    }
  }, [area, content])
}
