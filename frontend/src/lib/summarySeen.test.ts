import { describe, expect, it } from 'vitest'
import { seenTracker } from './summarySeen'
import type { Since } from './today'

// Made-up arrivals since the last visit.
function since(fingerprints: string[]): Since {
  return { visited_at: '2026-02-19', count: fingerprints.length, total_cents: 100_00, largest: null, fingerprints }
}

describe('seenTracker', () => {
  it('sends on leaving what the card showed, once', () => {
    const tracker = seenTracker()
    tracker.shown(since(['a', 'b']))
    expect(tracker.leave()).toEqual(since(['a', 'b']))
    expect(tracker.leave()).toBeNull()
  })
  it('sends nothing on leaving when the card was never on screen', () => {
    expect(seenTracker().leave()).toBeNull()
  })
  it('after «See all» sent it, the card coming on screen as the page scrolls to the link does not send it again', () => {
    const tracker = seenTracker()
    expect(tracker.sendNow(since(['a', 'b']))).toEqual(since(['a', 'b']))
    tracker.shown(since(['a', 'b']))
    expect(tracker.leave()).toBeNull()
  })
  it('expenses that arrive after «See all» are new: shown again, they are sent on leaving', () => {
    const tracker = seenTracker()
    tracker.sendNow(since(['a']))
    tracker.shown(since(['c', 'a']))
    expect(tracker.leave()).toEqual(since(['c', 'a']))
  })
})
