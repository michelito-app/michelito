import { describe, expect, it } from 'vitest'
import type { Pace } from './homeQueries'
import { AXIS_ROOM, pathOf, usualChart, usualToDate, usualVerdict } from './usual'

// A made-up month of 30 days, in progress on the 10th.
function pace(patch: Partial<Pace> = {}): Pace {
  return {
    month: '2026-04',
    previous_month: '2026-03',
    through_day: 10,
    days_in_month: 30,
    current_cents: Array.from({ length: 10 }, (_, index) => (index + 1) * 80_000),
    previous_cents: [],
    total_to_date_cents: 800_000,
    previous_same_day_cents: 0,
    previous_same_day_total_cents: 0,
    finished: false,
    one_offs: [],
    today: '2026-04-10',
    average_same_day_cents: 1_000_000,
    average_months: 6,
    average_cents: Array.from({ length: 30 }, (_, index) => (index + 1) * 100_000),
    categories: [],
    ...patch,
  }
}

describe('usualVerdict', () => {
  it('compares the month so far with the usual on the same day', () => {
    expect(usualVerdict(pace())).toEqual({
      kind: 'compared',
      current: 800_000,
      previous: 1_000_000,
      delta: { direction: 'down', cents: -200_000, percent: 20 },
    })
  })
  it('compares a finished month with the whole usual month', () => {
    const done = pace({ finished: true, through_day: 30, current_cents: [3_100_000] })
    expect(usualToDate(done)).toBe(3_000_000)
    expect(usualVerdict(done).kind).toBe('compared')
  })
  it('has nothing to compare with when no month came before', () => {
    expect(usualVerdict(pace({ average_months: 0, average_cents: [], average_same_day_cents: null }))).toEqual({
      kind: 'first',
    })
  })
  it('a month with nothing spent yet has not started', () => {
    expect(usualVerdict(pace({ total_to_date_cents: 0, current_cents: [0] }))).toEqual({
      kind: 'notStarted',
      previous: 1_000_000,
    })
  })
})

describe('usualChart', () => {
  const WIDTH = 350
  const HEIGHT = 128
  it('draws the usual over every day and the month up to today, with today marked', () => {
    const chart = usualChart(pace(), WIDTH, HEIGHT)!
    expect(chart.usual).toHaveLength(30)
    expect(chart.month).toHaveLength(10)
    expect(chart.gap).toHaveLength(20)
    expect(chart.today).toBe(chart.month[9].x)
    expect(chart.end.usual.x).toBe(chart.end.month.x)
    // Everything stays inside the plot, above the day labels.
    for (const point of [...chart.usual, ...chart.month]) {
      expect(point.x).toBeGreaterThanOrEqual(0)
      expect(point.x).toBeLessThanOrEqual(WIDTH)
      expect(point.y).toBeGreaterThanOrEqual(0)
      expect(point.y).toBeLessThanOrEqual(HEIGHT - AXIS_ROOM)
    }
  })
  it('a month below zero (refunds) stays inside the plot, over a zero baseline', () => {
    const chart = usualChart(pace({ current_cents: [-500, -800, -200] }), WIDTH, HEIGHT)!
    for (const point of [...chart.usual, ...chart.month]) {
      expect(point.y).toBeGreaterThanOrEqual(0)
      expect(point.y).toBeLessThanOrEqual(HEIGHT - AXIS_ROOM)
    }
    expect(chart.zero).toBeLessThan(chart.month[1].y)
    expect(chart.zero).toBeGreaterThan(chart.usual[29].y)
  })
  it('a finished month has no today', () => {
    const done = pace({ finished: true, current_cents: Array.from({ length: 30 }, () => 1) })
    expect(usualChart(done, WIDTH, HEIGHT)!.today).toBeNull()
  })
  it('nothing to draw without history or before measuring', () => {
    expect(usualChart(pace({ average_cents: [] }), WIDTH, HEIGHT)).toBeNull()
    expect(usualChart(pace(), 0, HEIGHT)).toBeNull()
  })
  it('writes SVG paths', () => {
    expect(pathOf([{ x: 1, y: 2 }, { x: 3.04, y: 4 }])).toBe('M1.0,2.0 L3.0,4.0')
    expect(pathOf([{ x: 1, y: 2 }], true)).toBe('M1.0,2.0Z')
  })
})
