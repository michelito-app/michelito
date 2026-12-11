import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Pace } from './homeQueries'
import { emphasize, headlineSub, headlineTitle, oneOffLine, roomLine } from './summaryHeadline'
import type { Room } from './today'

const NBSP = ' '
// Month names are written by Intl (es-DO), not by the catalog.
const JANUARY = 'enero' // spanish-ui
const FEBRUARY = 'Febrero' // spanish-ui

// February in progress on the 20th, made-up figures. What is usual grows RD$ 694.25 a day:
// RD$ 13,885 by the 20th, RD$ 19,439 over the whole month.
const DAILY_USUAL = 69_425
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
    average_cents: Array.from({ length: 28 }, (_, index) => (index + 1) * DAILY_USUAL),
    categories: [{ category: 'Made-up food', current_cents: 820_000, previous_same_day_cents: 215_000 }],
    ...patch,
  }
}

const text = (parts: { text: string }[]) => parts.map((part) => part.text).join('')

describe('headlineTitle', () => {
  it('says the direction against what is usual', () => {
    expect(headlineTitle(pace())).toBe(t('home.calm.title.above'))
    expect(headlineTitle(pace())).toBe('Vas por encima de lo usual.') // spanish-ui
  })
  it('says a finished month against the whole usual month', () => {
    // RD$ 16,728 against the usual RD$ 19,439 for the whole month: below.
    expect(headlineTitle(pace({ finished: true }))).toBe('Gastaste menos de lo usual.') // spanish-ui
  })
  it('names the first month (nothing to average) and one not started', () => {
    expect(headlineTitle(pace({ average_months: 0, average_cents: [] }))).toBe(
      t('home.calm.title.first', { month: FEBRUARY }),
    )
    const empty = pace({ total_to_date_cents: 0, current_cents: [0] })
    expect(headlineTitle(empty)).toBe(t('home.calm.title.notStarted', { month: FEBRUARY }))
  })
  it('reads about the same within the noise', () => {
    expect(headlineTitle(pace({ current_cents: [1_400_000] }))).toBe(t('home.calm.title.same'))
  })
  it('compares with the usual to the same day, not with last month', () => {
    // Last month ran far higher; the average decides.
    const higher = pace({ previous_same_day_cents: 9_000_000, current_cents: [1_000_000] })
    expect(headlineTitle(higher)).toBe(t('home.calm.title.below'))
  })
})

describe('headlineSub', () => {
  it('says by how much against the average on that day, mainly because of what', () => {
    const parts = headlineSub(pace())
    expect(parts[0]).toEqual({ text: `RD$${NBSP}2,843`, strong: true })
    expect(text(parts)).toBe(
      `RD$${NBSP}2,843 más que tu promedio al día 20, sobre todo por Made-up food.`, // spanish-ui
    )
  })
  it('flags the first days as early', () => {
    const early = pace({ through_day: 2, current_cents: [10_000, 300_000] })
    expect(text(headlineSub(early))).toContain(t('home.calm.sub.early'))
  })
  it('speaks of the whole month once it is over', () => {
    expect(text(headlineSub(pace({ finished: true })))).toContain(
      t('home.calm.sub.belowWhole', { amount: `RD$${NBSP}2,711` }),
    )
  })
  it('without history says what there is; not started says what is usual by now', () => {
    expect(text(headlineSub(pace({ average_months: 0, average_cents: [] })))).toContain(`RD$${NBSP}16,728`)
    const empty = pace({ total_to_date_cents: 0, current_cents: [0] })
    expect(text(headlineSub(empty))).toBe(t('home.calm.sub.notStarted', { amount: `RD$${NBSP}13,885` }))
  })
})

describe('oneOffLine', () => {
  it('names a single one-off, counts several, and is absent without any', () => {
    const one = pace({
      one_offs: [{ fingerprint: 'a', day: '2026-02-03', merchant: 'Made-up trip', amount_cents: 2_200_000 }],
    })
    expect(text(oneOffLine(one)!)).toBe(`Sin contar 1 gasto único: RD$${NBSP}22,000 en Made-up trip.`) // spanish-ui
    const two = pace({
      one_offs: [
        { fingerprint: 'a', day: '2026-02-03', merchant: 'A', amount_cents: 100_000 },
        { fingerprint: 'b', day: '2026-02-04', merchant: 'B', amount_cents: 100_000 },
      ],
    })
    expect(text(oneOffLine(two)!)).toBe(t('home.calm.oneOffs', { count: 2, amount: `RD$${NBSP}2,000` }))
    expect(oneOffLine(pace())).toBeNull()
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
