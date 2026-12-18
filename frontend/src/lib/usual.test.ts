import { describe, expect, it } from 'vitest'
import type { Pace } from './homeQueries'
import { AXIS_ROOM, chartLabels, LABEL_LINE, pathOf, type Point, usualChart, usualDriver, usualToDate, usualVerdict } from './usual'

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

describe('usualDriver', () => {
  const line = (category: string, current: number, previous: number, usual: number | null) => ({
    category,
    current_cents: current,
    previous_same_day_cents: previous,
    usual_same_day_cents: usual,
  })
  const above = { kind: 'compared', current: 2_000, previous: 1_000, delta: { cents: 1_000, direction: 'up', percent: 100 } } as const
  const below = { kind: 'compared', current: 1_000, previous: 2_000, delta: { cents: -1_000, direction: 'down', percent: 50 } } as const
  it('names the category furthest above what is usual, not above last month', () => {
    const lines = [line('Dining', 900, 100, 850), line('Groceries', 700, 700, 200)]
    expect(usualDriver(above, lines)).toBe('Groceries')
  })
  it('below what is usual, the category that dropped most', () => {
    const lines = [line('Dining', 100, 100, 600), line('Fuel', 0, 900, 300)]
    expect(usualDriver(below, lines)).toBe('Dining')
  })
  it('nothing when no category moved the way of the verdict, or without a usual to compare', () => {
    expect(usualDriver(above, [line('Dining', 100, 0, 600)])).toBeNull()
    expect(usualDriver(above, [line('Dining', 900, 0, null)])).toBeNull()
    const even = { kind: 'compared', current: 1_000, previous: 1_000, delta: { cents: 0, direction: 'same', percent: 0 } } as const
    expect(usualDriver(even, [line('Dining', 900, 0, 100)])).toBeNull()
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
  it('has a scale of round amounts, the top above every point', () => {
    const chart = usualChart(pace(), WIDTH, HEIGHT)!
    const [top, half] = chart.ticks
    expect(half.cents * 2).toBe(top.cents)
    expect(String(top.cents)).toMatch(/^[1-9]0*$|^[1-9][05]0*$/)
    for (const point of [...chart.usual, ...chart.month]) expect(point.y).toBeGreaterThanOrEqual(top.y)
    expect(half.y).toBeGreaterThan(top.y)
    expect(half.y).toBeLessThan(chart.zero)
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

describe('chartLabels', () => {
  const end = (month: Point, usual: Point) => ({ end: { month, usual }, usual: [{ x: 0, y: 100 }, { x: 300, y: 10 }], zero: 140 })
  it('writes the higher value above and to the left of its dot, the lower one under and to the right', () => {
    const labels = chartLabels(end({ x: 130, y: 80 }, { x: 130, y: 40 }), 300, false)
    expect(labels.month).toEqual({ x: 138, y: 93, anchor: 'start' })
    expect(labels.usual).toEqual({ x: 122, y: 29, anchor: 'end' })
  })
  it('the higher value goes right when the month has just begun', () => {
    expect(chartLabels(end({ x: 20, y: 80 }, { x: 20, y: 40 }), 300, false).usual.anchor).toBe('start')
  })
  it('puts the month above its line when it runs over what is usual, never past the top', () => {
    const labels = chartLabels(end({ x: 100, y: 12 }, { x: 100, y: 60 }), 300, false)
    expect(labels.month.y).toBe(7)
    expect(labels.usual.y).toBe(73)
  })
  it('turns them to the left near the end of the month', () => {
    const labels = chartLabels(end({ x: 280, y: 80 }, { x: 280, y: 40 }), 300, false)
    expect(labels.month.anchor).toBe('end')
    expect(labels.month.x).toBe(272)
  })
  it('keeps two close values apart, in their order', () => {
    const labels = chartLabels(end({ x: 100, y: 62 }, { x: 100, y: 58 }), 300, false)
    expect(labels.month.y - labels.usual.y).toBeGreaterThanOrEqual(LABEL_LINE)
  })
  it('names the usual whole month at the end of the dashed line, unless today\'s values sit there', () => {
    expect(chartLabels(end({ x: 40, y: 80 }, { x: 40, y: 40 }), 300, false).whole).toEqual({
      x: 300,
      y: 10 + LABEL_LINE,
      anchor: 'end',
    })
    expect(chartLabels(end({ x: 250, y: 25 }, { x: 250, y: 30 }), 300, false).whole).toBeNull()
  })
  it('has no whole-month label once the month is over: the usual dot already is the whole month', () => {
    expect(chartLabels(end({ x: 300, y: 80 }, { x: 300, y: 10 }), 300, true).whole).toBeNull()
  })
})

describe('chartLabels at the edges', () => {
  const at = (month: Point, usual: Point) => ({
    end: { month, usual },
    usual: [{ x: 0, y: 100 }, { x: 300, y: 10 }],
    zero: 140,
  })
  it('never writes the lower value under the zero line (where «HOY» and the days are)', () => {
    const labels = chartLabels(at({ x: 40, y: 138 }, { x: 40, y: 130 }), 300, false)
    expect(labels.month.y).toBeLessThanOrEqual(140 - LABEL_LINE / 2)
    expect(labels.month.y - labels.usual.y).toBeGreaterThanOrEqual(LABEL_LINE)
  })
  it('on the last day of a month in progress the usual dot already is the whole month: no second label', () => {
    expect(chartLabels(at({ x: 300, y: 60 }, { x: 300, y: 10 }), 300, false).whole).toBeNull()
  })
})
