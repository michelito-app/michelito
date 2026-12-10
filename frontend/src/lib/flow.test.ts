import { describe, expect, it } from 'vitest'
import type { MonthTotal } from './api'
import { flowView, usualIncome } from './flow'

function total(month: string, over: Partial<MonthTotal> = {}): MonthTotal {
  return {
    month,
    label: month,
    total_cents: 0,
    income_cents: 0,
    partial: false,
    spent_flag: null,
    spent_habitual_cents: null,
    income_flag: null,
    income_habitual_cents: null,
    top_one_off: null,
    ...over,
  }
}

describe('usualIncome', () => {
  it("takes the month's usual income from the trend", () => {
    const trend = [total('2026-11', { income_cents: 90_000_00 }), total('2026-12', { income_habitual_cents: 100_000_00 })]
    expect(usualIncome(trend, '2026-12')).toBe(100_000_00)
  })

  it('without it, the median of the last three complete months with income before', () => {
    const trend = [
      total('2026-07', { income_cents: 10_00 }),
      total('2026-08', { income_cents: 80_000_00 }),
      total('2026-09', { income_cents: 0 }),
      total('2026-10', { income_cents: 100_000_00 }),
      total('2026-11', { income_cents: 90_000_00 }),
      total('2026-12', { partial: true }),
    ]
    expect(usualIncome(trend, '2026-12')).toBe(90_000_00)
  })

  it('skips months in progress and later months; null without history', () => {
    const trend = [total('2026-11', { partial: true, income_cents: 5_00 }), total('2027-01', { income_cents: 9_00 })]
    expect(usualIncome(trend, '2026-12')).toBeNull()
    expect(usualIncome([], '2026-12')).toBeNull()
  })
})

const BASE = { incomeThrough: null, usualCents: 100_000_00 }

describe('flowView', () => {
  it('a closed month shows what was kept, overspent when negative', () => {
    const view = flowView({ ...BASE, partial: false, incomeCents: 50_000_00, netCents: -10_000_00 })
    expect(view.kind).toBe('settled')
    if (view.kind !== 'settled') return
    expect(view.keptCents).toBe(-10_000_00)
    expect(view.outCents).toBe(60_000_00)
    expect(view.overspent).toBe(true)
  })

  it('a month in progress before the income arrives waits: no leftover, the expected income', () => {
    const view = flowView({ ...BASE, partial: true, incomeCents: 0, netCents: -55_000_00 })
    expect(view).toEqual({
      kind: 'waiting',
      inCents: 0,
      outCents: 55_000_00,
      expectedCents: 100_000_00,
      inShare: 0,
      outShare: 0.55,
    })
  })

  it('bars measure against the usual income, or the larger figure when it is passed', () => {
    const view = flowView({ ...BASE, partial: true, incomeCents: 20_000_00, netCents: -180_000_00 })
    expect(view.kind).toBe('waiting')
    if (view.kind !== 'waiting') return
    expect(view.outShare).toBe(1)
    expect(view.inShare).toBe(0.1)
  })

  it('once most of the usual income is in, the leftover shows even mid-month', () => {
    const view = flowView({ ...BASE, partial: true, incomeCents: 85_000_00, netCents: -5_000_00 })
    expect(view.kind).toBe('settled')
    if (view.kind !== 'settled') return
    expect(view.overspent).toBe(true)
  })

  it('a month in progress that is ahead shows the leftover, without alarm', () => {
    const view = flowView({ ...BASE, usualCents: null, partial: true, incomeCents: 30_000_00, netCents: 10_000_00 })
    expect(view.kind).toBe('settled')
    if (view.kind !== 'settled') return
    expect(view.overspent).toBe(false)
  })

  it('without a usual income, a negative month in progress waits without an expected figure', () => {
    const view = flowView({ ...BASE, usualCents: null, partial: true, incomeCents: 10_00, netCents: -10_00 })
    expect(view).toMatchObject({ kind: 'waiting', expectedCents: null, inShare: 0.5, outShare: 1 })
  })

  it('an account that ends early keeps the month open, and never marks it overspent', () => {
    const open = flowView({ ...BASE, usualCents: null, partial: false, incomeThrough: '2026-12-15', incomeCents: 10_00, netCents: -20_00 })
    expect(open.kind).toBe('waiting')
    const arrived = flowView({ ...BASE, partial: false, incomeThrough: '2026-12-15', incomeCents: 100_000_00, netCents: -20_00 })
    expect(arrived).toMatchObject({ kind: 'settled', overspent: false })
  })

  it("a settled month's rows measure in and out against the larger of the two", () => {
    const closed = flowView({ ...BASE, partial: false, incomeCents: 80_000_00, netCents: 20_000_00 })
    expect(closed).toMatchObject({ kind: 'settled', inShare: 1, outShare: 0.75 })
    const over = flowView({ ...BASE, partial: false, incomeCents: 50_000_00, netCents: -50_000_00 })
    expect(over).toMatchObject({ kind: 'settled', inShare: 0.5, outShare: 1 })
  })

  it('a settled month still open measures against the usual income while it is larger', () => {
    const view = flowView({ ...BASE, partial: true, incomeCents: 40_000_00, netCents: 10_000_00 })
    expect(view).toMatchObject({ kind: 'settled', inShare: 0.4, outShare: 0.3 })
  })
})
