// Feature discovery's hooks for screens: a section's intro state and whether setting up is out of
// the way (the Summary's Discover card and intro wait for it).
import { useState } from 'react'
import { useLocation } from 'react-router'
import type { IntroSection } from './api'
import { isHosted, useMode } from './demo'
import { introId, introMode, type IntroMode } from './discovery'
import { useDiscovery } from './discoveryQueries'
import { useOnboarding } from './onboarding'

// The visit on screen: its path, and whether discovery was already loaded when it began. A visit
// lasts while the path stays: a change of query or a replace on the same path (a filter, the
// month, a highlight taken off) is the same visit, its screen already drawn. Per visit, not per
// component: a section draws parts of itself as their data arrives, and its title may come
// after cards below it.
const visit: { pathname: string | null; isReady: boolean } = { pathname: null, isReady: false }

/** Starts a new visit when the path changed. Idempotent, so safe to call while rendering: the
 * sections below read the visit in the same render, before any effect would run. */
function noteVisit(pathname: string, isReady: boolean): void {
  if (visit.pathname === pathname) return
  visit.pathname = pathname
  visit.isReady = isReady
}

/** Asks for discovery from the app's start and notes whether it was already there when the
 * visit on screen began (AppShell, on every screen). */
export function useDiscoveryVisits(): void {
  const discovery = useDiscovery()
  const { pathname } = useLocation()
  noteVisit(pathname, discovery.data !== undefined)
}

export interface SectionIntroState {
  section: IntroSection | null
  mode: IntroMode
  /** Never shown before: showing it records it as seen. */
  isUnseen: boolean
  /** No «?» to show yet, but its place is kept so the title does not rewrap: discovery is still
   * loading, or it came after the section was drawn. */
  keepsPlace: boolean
  /** The «?» opened it again. */
  isOpen: boolean
  setOpen: (open: boolean) => void
}

/** A section's intro: the panel on the first visit (when discovery was already loaded as the
 * section was drawn; AppShell asks for it at start), the «?» afterwards (none for a null
 * section). `isHidden`: the section shows its empty state, which already says what fills it, or
 * something more pressing, so the intro waits. */
export function useSectionIntro(section: IntroSection | null, isHidden = false): SectionIntroState {
  const discovery = useDiscovery(section !== null)
  const [isOpen, setOpen] = useState(false)
  // The first-visit panel never lands on top of a section already drawn (it would push what is
  // being read down): when discovery came after the visit began, the panel waits for the next.
  const { pathname } = useLocation()
  const wasReady = visit.pathname === pathname && visit.isReady
  const found = section === null ? 'none' : introMode(discovery.data, section, isHidden)
  const isLate = found === 'first' && !wasReady
  return {
    section,
    mode: isLate ? 'none' : found,
    keepsPlace: section !== null && !isHidden && (discovery.isPending || isLate),
    isUnseen:
      section !== null && discovery.data !== undefined && discovery.data.states[introId(section)] === undefined,
    // Closed again when the «?» goes away (the section emptied, for one).
    isOpen: isOpen && section !== null && introMode(discovery.data, section, isHidden) === 'known',
    setOpen,
  }
}

/** Whether setting up is out of the way: always outside hosted mode, and in it once the first
 * review is closed. Until then the Summary shows neither the Discover card nor its intro. */
export function useIsSetUp(): boolean {
  const hosted = isHosted(useMode())
  const onboarding = useOnboarding(hosted)
  return !hosted || onboarding.data?.first_review === false
}

