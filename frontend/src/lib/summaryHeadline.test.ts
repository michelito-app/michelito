import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { emphasize, headlineBars, headlineSub, headlineTitle, roomLine } from './summaryHeadline'
import type { Room } from './today'

const NBSP = ' '
// Month names are written by Intl (es-DO), not by the catalog.
const JANUARY = 'enero' // spanish-ui
const FEBRUARY = 'Febrero' // spanish-ui

// February in progress on the 20th, made-up figures.
function pace(patch: Partial<Pace> = {}): Pace {
  return {
    month: '2026-02',
    previous_month: '2026-01',
    through_day: 20,
    days_in_month: 28,
    current_cents: Array.from({ length: 20 }, () => 1_672_800),
    previous_cents: Array.from({ length: 31 }, () => 1_388_500),
    total_to_date_cents: 1_672_800,
    previous_same_day_cents: 1_388_500,
    previous_same_day_total_cents: 1_388_500,
    finished: false,
    one_offs: [],
    today: '2026-02-20',
    average_same_day_cents: 1_388_500,
    average_months: 1,
    average_cents: [],
    categories: [{ category: 'Made-up food', current_cents: 820_000, previous_same_day_cents: 215_000 }],
    ...patch,
  }
}

const text = (parts: { text: string }[]) => parts.map((part) => part.text).join('')

describe('headlineTitle', () => {
  it('says the direction against last month', () => {
    expect(headlineTitle(pace())).toBe(t('home.calm.title.above', { previous: JANUARY }))
  })
  it('says a finished month closed', () => {
    const closed = pace({ finished: true, previous_same_day_cents: 3_000_000 })
    expect(headlineTitle(closed)).toBe(t('home.calm.title.belowWhole', { month: FEBRUARY, previous: JANUARY }))
  })
  it('names the first month and one not started', () => {
    expect(headlineTitle(pace({ average_months: 0 }))).toBe(t('home.calm.title.first', { month: FEBRUARY }))
    const empty = pace({ total_to_date_cents: 0, current_cents: [0] })
    expect(headlineTitle(empty)).toBe(t('home.calm.title.notStarted', { month: FEBRUARY }))
  })
  it('reads about the same within the noise', () => {
    expect(headlineTitle(pace({ previous_same_day_cents: 1_650_000 }))).toBe(
      t('home.calm.title.same', { previous: JANUARY }),
    )
  })
})

describe('headlineSub', () => {
  it('says by how much, mainly because of what, with the amount strong and unbroken', () => {
    const parts = headlineSub(pace())
    expect(parts[0]).toEqual({ text: `RD$${NBSP}2,843`, strong: true })
    expect(text(parts)).toContain('Made-up food')
    expect(text(parts).endsWith('.')).toBe(true)
  })
  it('names a single one-off and counts several', () => {
    const one = pace({
      one_offs: [{ fingerprint: 'a', day: '2026-02-03', merchant: 'Made-up trip', amount_cents: 4_500_000 }],
    })
    expect(text(headlineSub(one))).toContain(`Made-up trip de RD$${NBSP}45,000`) // spanish-ui
    const two = pace({
      one_offs: [
        { fingerprint: 'a', day: '2026-02-03', merchant: 'A', amount_cents: 100_000 },
        { fingerprint: 'b', day: '2026-02-04', merchant: 'B', amount_cents: 100_000 },
      ],
    })
    expect(text(headlineSub(two))).toContain(
      t('home.calm.sub.oneOffs', { line: '', count: 2, amount: `RD$${NBSP}2,000` }).slice(2),
    )
  })
  it('flags the first days as early', () => {
    const early = pace({ through_day: 2, current_cents: [10_000, 20_000], previous_same_day_cents: 15_000 })
    expect(text(headlineSub(early))).toContain(t('home.calm.sub.early'))
  })
  it('compares with all of a shorter last month', () => {
    const shorter = pace({ through_day: 30, previous_cents: Array.from({ length: 28 }, () => 1) })
    expect(text(headlineSub(shorter))).toContain(
      t('home.calm.sub.aboveShorter', { amount: `RD$${NBSP}2,843`, previous: JANUARY, days: 28 }),
    )
  })
  it('compares with the whole month once it is over', () => {
    expect(text(headlineSub(pace({ finished: true })))).toContain(
      t('home.calm.sub.aboveWhole', { amount: `RD$${NBSP}2,843` }),
    )
  })
  it('without a comparison says what there is', () => {
    expect(text(headlineSub(pace({ average_months: 0 })))).toContain(`RD$${NBSP}16,728`)
  })
})

describe('headlineBars', () => {
  it('this month and the reference, or nothing without a comparison', () => {
    expect(headlineBars(pace())).toEqual({
      current: { label: FEBRUARY, cents: 1_672_800 },
      reference: { label: 'Enero', cents: 1_388_500 }, // spanish-ui
    })
    expect(headlineBars(pace({ average_months: 0 }))).toBeNull()
  })
})

describe('emphasize', () => {
  it('cuts around the amount, or leaves the text whole', () => {
    expect(emphasize('a X b', 'X')).toEqual([{ text: 'a ' }, { text: 'X', strong: true }, { text: ' b' }])
    expect(emphasize('a b', 'X')).toEqual([{ text: 'a b' }])
    expect(emphasize('a b', null)).toEqual([{ text: 'a b' }])
  })
})

describe('roomLine', () => {
  const room: Room = {
    basis: 'last_month',
    reference_cents: 1_857_300,
    spent_cents: 1_672_800,
    left_cents: 184_500,
    days_left: 8,
    per_day_cents: 23_063,
    set_aside_cents: 0,
  }
  it('what is left, per day and for how many days', () => {
    const line = roomLine(room, '2026-01')!
    expect(line.main).toBe(t('home.calm.room.left', { amount: `RD$${NBSP}1,845` }))
    expect(line.side).toBe(
      `${t('home.calm.room.perDay', { amount: `RD$${NBSP}231` })} · ${t('home.calm.room.days', { count: 8 })}`,
    )
    expect(line.over).toBe(false)
  })
  it('over: the amount past the reference and no per-day figure', () => {
    const line = roomLine({ ...room, left_cents: -30_000, per_day_cents: null }, '2026-01')!
    expect(line.main).toBe(t('home.calm.room.over', { amount: `RD$${NBSP}300`, previous: JANUARY }))
    expect(line.side).toBe(t('home.calm.room.days', { count: 8 }))
    expect(line.over).toBe(true)
  })
  it('names the budget and the last day', () => {
    const line = roomLine({ ...room, basis: 'budget', days_left: 0, per_day_cents: null }, '2026-01')!
    expect(line.main).toBe(t('home.calm.room.leftBudget', { amount: `RD$${NBSP}1,845` }))
    expect(line.side).toBe(t('home.calm.room.lastDay'))
  })
  it('nothing without a room', () => {
    expect(roomLine(null, '2026-01')).toBeNull()
  })
})
