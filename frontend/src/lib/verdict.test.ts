import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { deltaText } from './delta'
import {
  againstText,
  averageComparison,
  axisTop,
  EARLY_DAYS,
  isEarly,
  moverHref,
  movers,
  oneOffsTotal,
  verdict,
  verdictHeadline,
} from './verdict'

// February in progress on the 20th: RD$ 57,500 so far against January's RD$ 53,300.
const PACE: Pace = {
  month: '2026-02',
  previous_month: '2026-01',
  through_day: 20,
  days_in_month: 28,
  current_cents: [100_000, 5_750_000],
  previous_cents: [200_000, 5_330_000, 6_000_000],
  total_to_date_cents: 6_170_000,
  previous_same_day_cents: 5_330_000,
  previous_same_day_total_cents: 5_330_000,
  finished: false,
  one_offs: [
    { fingerprint: 'a', day: '2026-02-03', merchant: 'M', amount_cents: 400_000 },
    { fingerprint: 'b', day: '2026-02-09', merchant: 'N', amount_cents: 20_000 },
  ],
  today: '2026-02-20',
  average_same_day_cents: 5_000_000,
  average_months: 3,
  categories: [],
}

const NAMES = { month: 'Febrero', previous: 'enero' }

describe('verdict', () => {
  it('compares the spending without one-offs with last month to the same day', () => {
    const found = verdict(PACE)
    expect(found).toEqual({
      kind: 'compared',
      current: 5_750_000,
      previous: 5_330_000,
      delta: { direction: 'up', cents: 420_000, percent: 8 },
    })
    expect(verdictHeadline(found, PACE)).toBe(t('home.verdict.above', NAMES))
  })

  it('goes below, about the same or above', () => {
    const below = { ...PACE, current_cents: [4_000_000] }
    expect(verdictHeadline(verdict(below), below)).toBe(t('home.verdict.below', NAMES))
    const same = { ...PACE, current_cents: [5_400_000] }
    expect(verdictHeadline(verdict(same), same)).toBe(t('home.verdict.same', NAMES))
  })

  it('a finished month «closed» against the whole of last month', () => {
    const closed = { ...PACE, finished: true, through_day: 28 }
    expect(verdictHeadline(verdict(closed), closed)).toBe(t('home.verdict.aboveWhole', NAMES))
  })

  it('has nothing to compare with in the first month on record', () => {
    const first = { ...PACE, average_months: 0, average_same_day_cents: null, previous_cents: [0] }
    expect(verdict(first)).toEqual({ kind: 'first' })
    expect(verdictHeadline(verdict(first), first)).toBe(t('home.verdict.first', { month: 'Febrero' }))
  })

  it('says the month has not started while nothing was spent', () => {
    const empty = { ...PACE, through_day: 1, current_cents: [0], total_to_date_cents: 0, one_offs: [] }
    expect(verdict(empty)).toEqual({ kind: 'notStarted', previous: 5_330_000 })
    expect(verdictHeadline(verdict(empty), empty)).toBe(
      t('home.verdict.notStarted', { month: 'Febrero' }),
    )
    // A finished month without spending is a real result, not «not started».
    expect(verdict({ ...empty, finished: true }).kind).toBe('compared')
  })

  it('last month with nothing by this day: above, in RD$ only (no percentage of zero)', () => {
    const empty = { ...PACE, previous_same_day_cents: 0, previous_cents: [0, 0, 0] }
    const found = verdict(empty)
    expect(found).toEqual({
      kind: 'compared',
      current: 5_750_000,
      previous: 0,
      delta: { direction: 'up', cents: 5_750_000, percent: null },
    })
    expect(verdictHeadline(found, empty)).toBe(t('home.verdict.above', NAMES))
    if (found.kind !== 'compared') throw new Error('expected a comparison')
    expect(deltaText(found.delta)).toBe(t('compare.delta.more', { amount: 'RD$ 57,500' }))
    // …and a small sum against nothing is still «about the same».
    const little = { ...empty, current_cents: [30_000], total_to_date_cents: 30_000 }
    expect(verdictHeadline(verdict(little), little)).toBe(t('home.verdict.same', NAMES))
  })

  it('says what the comparison is against', () => {
    const january = { ...PACE, previous_cents: Array.from({ length: 31 }, () => 100) }
    expect(againstText(january)).toBe(t('home.verdict.against', { previous: 'enero', day: 20 }))
    expect(againstText({ ...january, finished: true, through_day: 28 })).toBe(
      t('home.verdict.againstWhole', { previous: 'enero' }),
    )
  })

  it('admits it when last month is shorter than the day of today: all of it is compared', () => {
    // The 30th of March against a February of 28 days.
    const march = {
      ...PACE,
      month: '2026-03',
      previous_month: '2026-02',
      through_day: 30,
      days_in_month: 31,
      previous_cents: Array.from({ length: 28 }, () => 100),
    }
    expect(againstText(march)).toBe(
      t('home.verdict.againstShorter', { previous: 'febrero', days: 28 }),
    )
    expect(againstText({ ...march, through_day: 28 })).toBe(
      t('home.verdict.against', { previous: 'febrero', day: 28 }),
    )
  })

  it('warns that the first days say little', () => {
    expect(isEarly({ ...PACE, through_day: EARLY_DAYS })).toBe(true)
    expect(isEarly({ ...PACE, through_day: EARLY_DAYS + 1 })).toBe(false)
    expect(isEarly({ ...PACE, through_day: 2, finished: true })).toBe(false)
  })
})

describe('the secondary comparisons', () => {
  it('compares with the average of the months before', () => {
    expect(averageComparison(PACE)).toEqual({
      average: 5_000_000,
      months: 3,
      delta: { direction: 'up', cents: 750_000, percent: 15 },
    })
  })

  it('leaves the average out when it is just last month again, or there is none', () => {
    expect(averageComparison({ ...PACE, average_months: 1 })).toBeNull()
    expect(averageComparison({ ...PACE, average_months: 0, average_same_day_cents: null })).toBeNull()
  })

  it('adds up the one-off expenses kept apart', () => {
    expect(oneOffsTotal(PACE)).toEqual({ count: 2, cents: 420_000 })
  })
})

describe('movers', () => {
  const lines = [
    { category: 'Travel', current_cents: 4_500_000, previous_same_day_cents: 0 },
    { category: 'Groceries', current_cents: 310_000, previous_same_day_cents: 400_000 },
    { category: 'Dining', current_cents: 820_000, previous_same_day_cents: 215_000 },
    { category: 'Cash', current_cents: 0, previous_same_day_cents: 500_000 },
    { category: 'Streaming', current_cents: 76_000, previous_same_day_cents: 76_000 },
    { category: 'Taxi', current_cents: 30_000, previous_same_day_cents: 10_000 },
  ]

  it('keeps the three categories that changed the most, up or down', () => {
    expect(movers(lines).map((m) => [m.category, m.delta.direction, m.delta.cents])).toEqual([
      ['Travel', 'up', 4_500_000],
      ['Dining', 'up', 605_000],
      ['Cash', 'down', -500_000],
    ])
  })

  it('leaves out what barely moved', () => {
    expect(movers(lines.slice(4))).toEqual([])
  })

  it('opens the category\'s expenses of the month', () => {
    expect(moverHref('Dining', '2026-02', null)).toBe(
      '/transactions?month=2026-02&category=Dining&kind=expense',
    )
  })
})

describe('axisTop', () => {
  it('rounds the chart\'s top up to a round amount', () => {
    expect(axisTop(6_170_000)).toBe(8_000_000)
    expect(axisTop(1_950_000)).toBe(2_000_000)
    expect(axisTop(2_000_000)).toBe(2_000_000)
    expect(axisTop(41_000)).toBe(50_000)
    expect(axisTop(0)).toBe(100)
  })
})
