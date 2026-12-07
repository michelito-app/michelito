import { describe, expect, it } from 'vitest'
import { sharedApplies, upcomingApplies } from './slotReadiness'

const pending = { isPending: true, isError: false }
const done = { isPending: false, isError: false }
const failed = { isPending: false, isError: true }

describe('upcomingApplies', () => {
  it('holds (undefined) until both the recurring charges and the cash box answer', () => {
    // Cash schedules alone used to show the card early, then it grew when recurring arrived.
    expect(upcomingApplies({ recurring: pending, cash: done, recurringCount: 0, scheduleCount: 2 })).toBeUndefined()
    expect(upcomingApplies({ recurring: done, cash: pending, recurringCount: 3, scheduleCount: 0 })).toBeUndefined()
  })

  it('applies with something from either source once both answered', () => {
    expect(upcomingApplies({ recurring: done, cash: done, recurringCount: 3, scheduleCount: 0 })).toBe(true)
    expect(upcomingApplies({ recurring: done, cash: done, recurringCount: 0, scheduleCount: 1 })).toBe(true)
  })

  it('does not apply when both answered with nothing', () => {
    expect(upcomingApplies({ recurring: done, cash: done, recurringCount: 0, scheduleCount: 0 })).toBe(false)
  })

  it('a recurring failure shows the card (it says why); a cash failure counts as no schedules', () => {
    expect(upcomingApplies({ recurring: failed, cash: done, recurringCount: 0, scheduleCount: 0 })).toBe(true)
    expect(upcomingApplies({ recurring: failed, cash: pending, recurringCount: 0, scheduleCount: 0 })).toBeUndefined()
    expect(upcomingApplies({ recurring: done, cash: failed, recurringCount: 0, scheduleCount: 0 })).toBe(false)
  })
})

describe('sharedApplies', () => {
  it('holds until the shared groups and the pending totals both answer', () => {
    expect(sharedApplies({ shared: done, pending, hasShared: true })).toBeUndefined()
    expect(sharedApplies({ shared: pending, pending: done, hasShared: false })).toBeUndefined()
  })

  it('applies with groups or people, or when they failed (the card says why)', () => {
    expect(sharedApplies({ shared: done, pending: done, hasShared: true })).toBe(true)
    expect(sharedApplies({ shared: failed, pending: done, hasShared: false })).toBe(true)
    expect(sharedApplies({ shared: done, pending: failed, hasShared: true })).toBe(true)
  })

  it('does not apply without groups or people', () => {
    expect(sharedApplies({ shared: done, pending: done, hasShared: false })).toBe(false)
  })
})
