import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { deltaText } from './delta'
import {
  againstText,
  averageComparison,
  axisTop,
  bandHeadline,
  bandLine,
  EARLY_DAYS,
  isEarly,
  mainDriver,
  moverHref,
  movers,
  oneOffsTotal,
  routeDirection,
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
  average_cents: [],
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
    { category: 'Travel', current_cents: 4_500_000, previous_same_day_cents: 0, usual_same_day_cents: null },
    { category: 'Groceries', current_cents: 310_000, previous_same_day_cents: 400_000, usual_same_day_cents: null },
    { category: 'Dining', current_cents: 820_000, previous_same_day_cents: 215_000, usual_same_day_cents: null },
    { category: 'Cash', current_cents: 0, previous_same_day_cents: 500_000, usual_same_day_cents: null },
    { category: 'Streaming', current_cents: 76_000, previous_same_day_cents: 76_000, usual_same_day_cents: null },
    { category: 'Taxi', current_cents: 30_000, previous_same_day_cents: 10_000, usual_same_day_cents: null },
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

/** The verdict of `pace`, which the test expects to be a comparison. */
function compared(pace: Pace) {
  const found = verdict(pace)
  if (found.kind !== 'compared') throw new Error('expected a comparison')
  return found
}

describe('the destination band', () => {
  const lines = [
    { category: 'Groceries', current_cents: 900_000, previous_same_day_cents: 400_000, usual_same_day_cents: null },
    { category: 'Fuel', current_cents: 100_000, previous_same_day_cents: 900_000, usual_same_day_cents: null },
    { category: 'Dining', current_cents: 500_000, previous_same_day_cents: 300_000, usual_same_day_cents: null },
  ]
  // A January as long as the 20th, so the comparison is to the same day.
  const fullJanuary = Array.from({ length: 31 }, (_, index) => (index + 1) * 200_000)
  const withLines = { ...PACE, previous_cents: fullJanuary, categories: lines }

  it('states the direction and the amount against last month to the same day', () => {
    expect(bandHeadline(verdict(PACE), PACE)).toBe(
      t('home.band.above', { amount: 'RD$ 4,200' }),
    )
    const below = { ...PACE, current_cents: [4_000_000] }
    expect(bandHeadline(verdict(below), below)).toBe(t('home.band.below', { amount: 'RD$ 13,300' }))
    const same = { ...PACE, current_cents: [5_400_000] }
    expect(bandHeadline(verdict(same), same)).toBe(t('home.band.same'))
  })

  it('a finished month says how it closed', () => {
    const closed = { ...PACE, finished: true, through_day: 28 }
    expect(bandHeadline(verdict(closed), closed)).toBe(
      t('home.band.aboveWhole', { amount: 'RD$ 4,200' }),
    )
    const closedBelow = { ...closed, current_cents: [4_000_000] }
    expect(bandHeadline(verdict(closedBelow), closedBelow)).toBe(
      t('home.band.belowWhole', { amount: 'RD$ 13,300' }),
    )
    const closedSame = { ...closed, current_cents: [5_400_000] }
    expect(bandHeadline(verdict(closedSame), closedSame)).toBe(t('home.band.sameWhole'))
  })

  it('keeps the plain headline when there is nothing to compare', () => {
    const first = { ...PACE, average_months: 0, average_same_day_cents: null }
    expect(bandHeadline(verdict(first), first)).toBe(verdictHeadline(verdict(first), first))
  })

  it('names the category that pushed most in the verdict\'s direction', () => {
    expect(mainDriver(verdict(withLines), withLines.categories)).toBe('Groceries')
    const below = { ...withLines, current_cents: [4_000_000] }
    expect(mainDriver(verdict(below), below.categories)).toBe('Fuel')
  })

  it('about the same, names the category behind the small difference\'s sign', () => {
    // RD$ 700 above: about the same, still mostly because of Groceries.
    const same = { ...withLines, current_cents: [5_400_000] }
    expect(mainDriver(verdict(same), same.categories)).toBe('Groceries')
    const sameBelow = { ...withLines, current_cents: [5_300_000] }
    expect(mainDriver(verdict(sameBelow), sameBelow.categories)).toBe('Fuel')
  })

  it('has no driver when the month is exactly even, or nothing moved that way', () => {
    const even = { ...withLines, current_cents: [5_330_000] }
    expect(mainDriver(verdict(even), even.categories)).toBeNull()
    expect(mainDriver(verdict(PACE), [lines[1]])).toBeNull()
    const first = { ...PACE, average_months: 0, average_same_day_cents: null }
    expect(mainDriver(verdict(first), lines)).toBeNull()
  })

  it('says under the headline by how much, against what and mainly because of what', () => {
    const reference = t('home.band.reference', { previous: 'enero', day: 20 })
    const more = t('home.band.more', { amount: 'RD$ 4,200', reference })
    expect(bandLine(compared(withLines), withLines)).toBe(
      t('home.band.driver', { line: more, category: 'Groceries' }),
    )
    const alone = { ...withLines, categories: [] }
    expect(bandLine(compared(alone), alone)).toBe(more)
    const below = { ...withLines, current_cents: [4_000_000] }
    expect(bandLine(compared(below), below)).toBe(
      t('home.band.driver', {
        line: t('home.band.less', { amount: 'RD$ 13,300', reference }),
        category: 'Fuel',
      }),
    )
  })

  it('about the same, still shows the amount and says it is almost even', () => {
    const reference = t('home.band.reference', { previous: 'enero', day: 20 })
    const same = { ...withLines, current_cents: [5_400_000] }
    expect(bandLine(compared(same), same)).toBe(
      t('home.band.driver', {
        line: t('home.band.almost', {
          line: t('home.band.more', { amount: 'RD$ 700', reference }),
        }),
        category: 'Groceries',
      }),
    )
    const even = { ...withLines, current_cents: [5_330_000] }
    expect(bandLine(compared(even), even)).toBe(t('home.band.even', { reference }))
  })

  it('compares with all of last month once it is over or shorter than today', () => {
    const closed = { ...PACE, finished: true, through_day: 28 }
    expect(bandLine(compared(closed), closed)).toBe(
      t('home.band.more', {
        amount: 'RD$ 4,200',
        reference: t('home.band.referenceWhole', { previous: 'enero' }),
      }),
    )
    const shorter = { ...PACE, through_day: 30, previous_cents: PACE.previous_cents.slice(0, 2) }
    expect(bandLine(compared(shorter), shorter)).toBe(
      t('home.band.more', {
        amount: 'RD$ 4,200',
        reference: t('home.band.referenceShorter', { previous: 'enero', days: 2 }),
      }),
    )
  })

  it('gives the route the verdict\'s direction (about the same without a comparison)', () => {
    expect(routeDirection(PACE)).toBe('up')
    expect(routeDirection({ ...PACE, current_cents: [4_000_000] })).toBe('down')
    expect(routeDirection({ ...PACE, average_months: 0 })).toBe('same')
  })
})
