import { describe, expect, it } from 'vitest'
import type { Pending } from './api'
import { pendingAddsMore } from './sharedLine'

function pending(owed: number, owe: number): Pending {
  return {
    owed_to_me_dop_cents: owed,
    i_owe_dop_cents: owe,
    net_dop_cents: owed - owe,
    unconverted_usd_cents: { owed_to_me: 0, i_owe: 0 },
    rate_month: null,
    rate: null,
    owed_to_me: [],
    i_owe: [],
  }
}

const TOTALS = [{ currency: 'DOP', owed_to_me_cents: 5_400_00, i_owe_cents: 0 }]

describe('pendingAddsMore', () => {
  it('is false when Pending repeats the card\'s own figures', () => {
    expect(pendingAddsMore(TOTALS, pending(5_400_00, 0))).toBe(false)
  })

  it('is true when Pending carries more (exchanges, US$ converted)', () => {
    expect(pendingAddsMore(TOTALS, pending(6_000_00, 0))).toBe(true)
    expect(pendingAddsMore(TOTALS, pending(5_400_00, 1_00))).toBe(true)
    expect(pendingAddsMore([], pending(1_00, 0))).toBe(true)
  })

  it('is false without anything pending or without the figures', () => {
    expect(pendingAddsMore(TOTALS, pending(0, 0))).toBe(false)
    expect(pendingAddsMore(TOTALS, undefined)).toBe(false)
  })
})
