// The calm Summary's other parts: what is coming, your turn, since the last visit, where it goes
// and the frame's words.
import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { CashOccurrence, Loan, MonthOption } from './api'
import { displayName } from './displayName'
import type { UpcomingItem } from './home'
import type { Person } from './sharedApi'
import { cardAmount, comingItems, comingTiles, monthEnd } from './summaryComing'
import { chipLabel, latestThrough } from './summaryLabels'
import { cardDueMeta, cardDueTitle, owedBy, owedGroup, sinceText, sinceTitle, turnItems } from './summaryTurn'
import { whereCaption, whereRows, whereTone } from './summaryWhere'
import type { CardDue, Since } from './today'

const NBSP = ' '
const TODAY = '2026-02-20'

function card(patch: Partial<CardDue> = {}): CardDue {
  return {
    key: 'made-up:credit_card',
    label: 'VISA MADE-UP ···4242',
    due_date: '2026-02-22',
    days_left: 2,
    amounts: [{ currency: 'DOP', cents: 1_240_000 }],
    minimums: [],
    ...patch,
  }
}

function person(id: number, name: string, cents: number): Person {
  return {
    id,
    name,
    aliases: [],
    balance: [{ currency: 'DOP', cents }],
    group_count: 1,
    groups: [
      {
        group_id: id,
        group_name: `Group ${name}`,
        archived: false,
        balance: [{ currency: 'DOP', cents }],
        written_off: false,
        leftover: [],
      },
    ],
    total: null,
    debt_since: null,
    debt_group_id: null,
    debt_group: null,
  }
}

const OCCURRENCE = {
  entry_id: 7,
  fingerprint: 'cash-7',
  schedule_id: 1,
  kind: 'expense',
  concept: 'Made-up cleaning',
  day: '2026-02-19',
  amount_cents: 250_000,
  currency: 'DOP',
  category: 'Hogar', // spanish-data
  category_id: null,
  state: 'pending',
} as CashOccurrence

describe('what is coming', () => {
  const recurring: UpcomingItem = {
    key: 'recurring|GYM|DOP',
    name: 'MADE-UP GYM',
    day: '2026-02-25',
    amount: 'RD$ 1,900',
    href: '/recurring',
  }
  const loan = { id: 3, name: 'Made-up loan', next_due: '2026-03-01', next_payment_cents: 500_000, currency: 'DOP' } as Loan

  it('merges cards, recurring charges and loans by date, without overdue cards or far dates', () => {
    const items = comingItems({
      today: TODAY,
      cards: [card(), card({ key: 'late', days_left: -1, due_date: '2026-02-19' })],
      upcoming: [recurring],
      loans: [loan, { ...loan, id: 4, next_due: '2026-04-01' }],
    })
    expect(items.map((item) => item.kind)).toEqual(['card', 'recurring', 'loan'])
    expect(items[0]).toMatchObject({ day: '2026-02-22', due: true, href: '/accounts?account=made-up%3Acredit_card' })
    expect(items[1].name).toBe(displayName('MADE-UP GYM'))
    expect(items[2].href).toBe('/accounts?account=loan-3')
  })

  it('fills the tiles with the month end when there are fewer than three', () => {
    const items = comingItems({ today: TODAY, cards: [card()], upcoming: [], loans: [] })
    const tiles = comingTiles(items, TODAY)
    expect(tiles.map((tile) => tile.kind)).toEqual(['card', 'monthEnd'])
    expect(tiles[1]).toMatchObject({ day: '2026-02-28', name: t('home.calm.coming.monthEnd') })
    expect(comingTiles([], '2026-02-28')).toEqual([])
  })

  it('shows the next pay as a «Salario» tile with its usual amount, also when it falls next month', () => {
    // Arrange: the pay on 5 March (not in February), a card due on the 22nd
    const payday = {
      next_day: '2026-03-05',
      days_until: 13,
      last_day: '2026-02-05',
      days: [5],
      amount_cents: 7_800_000,
      in_month: false,
      per_day_cents: null,
    }

    // Act
    const items = comingItems({ today: TODAY, cards: [card()], upcoming: [], loans: [], payday })

    // Assert
    expect(items.map((item) => item.kind)).toEqual(['card', 'salary'])
    expect(items[1]).toMatchObject({ day: '2026-03-05', name: 'Salario', due: false, href: null })
    expect(items[1].caption?.replaceAll(NBSP, ' ')).toBe('~RD$ 78,000')
  })

  it('leaves out a pay that is late or beyond the two weeks', () => {
    const late = {
      next_day: '2026-02-15',
      days_until: -5,
      last_day: null,
      days: [15],
      amount_cents: 1,
      in_month: true,
      per_day_cents: null,
    }
    const far = { ...late, next_day: '2026-03-15', days_until: 23, in_month: false }
    expect(comingItems({ today: TODAY, cards: [], upcoming: [], loans: [], payday: late })).toEqual([])
    expect(comingItems({ today: TODAY, cards: [], upcoming: [], loans: [], payday: far })).toEqual([])
  })

  it('a card reads in RD$ when it has them', () => {
    expect(cardAmount([{ currency: 'USD', cents: 3_000 }, { currency: 'DOP', cents: 250_000 }])).toBe('RD$ 2,500')
    expect(cardAmount([{ currency: 'USD', cents: 3_000 }])).toBe('US$ 30.00')
    expect(cardAmount([])).toBeNull()
    expect(monthEnd('2024-02-10')).toBe('2024-02-29')
  })
})

describe('your turn', () => {
  it('the most urgent first: cards, cash, review, proposals, then who owes most', () => {
    const items = turnItems({
      cards: [card(), card({ key: 'late', days_left: -2 }), card({ key: 'far', days_left: 9 })],
      occurrences: [OCCURRENCE],
      reviewCount: 4,
      proposals: { title: 'Made-up proposal', kind: null, href: '/review' },
      people: [person(1, 'Ana', 100_000), person(2, 'Luis', 400_000), person(3, 'Even', 0)],
    })
    expect(items.map((item) => item.key)).toEqual([
      'card|late|2026-02-22',
      'card|made-up:credit_card|2026-02-22',
      'cash|7',
      'review',
      'proposals',
      'owed|2',
      'owed|1',
    ])
  })

  it('leaves out what does not wait', () => {
    expect(turnItems({ cards: [], occurrences: [], reviewCount: 0, proposals: null, people: [] })).toEqual([])
    expect(turnItems({ cards: [], occurrences: [], reviewCount: null, proposals: null, people: [] })).toEqual([])
  })

  it('words a card due', () => {
    expect(cardDueTitle(card({ days_left: 0 }))).toBe(t('home.calm.turn.cardToday', { name: displayName('VISA MADE-UP ···4242') }))
    expect(cardDueTitle(card())).toBe(
      t('home.calm.turn.cardSoon', { name: displayName('VISA MADE-UP ···4242'), weekday: 'domingo' }), // spanish-ui
    )
    expect(cardDueTitle(card({ days_left: -3 }))).toBe(
      t('home.calm.turn.cardPast', { name: displayName('VISA MADE-UP ···4242'), count: 3 }),
    )
    expect(cardDueMeta(card())).toBe(`RD$${NBSP}12,400 · ${t('home.upcoming.inDays', { count: 2 })}`)
    expect(cardDueMeta(card({ amounts: [] }))).toBeNull()
  })

  it('who owes you, and where', () => {
    expect(owedBy(person(1, 'Ana', 100_000))).toEqual({ currency: 'DOP', cents: 100_000 })
    expect(owedBy(person(1, 'Ana', -100_000))).toBeNull()
    expect(owedGroup(person(1, 'Ana', 100_000))).toBe('Group Ana')
  })
})

describe('since the last visit', () => {
  const since: Since = {
    visited_at: '2026-02-19T13:05:00+00:00',
    count: 3,
    total_cents: 245_000,
    largest: { fingerprint: 'a', day: '2026-02-19', merchant: 'MADE-UP GRILL', amount_cents: 180_000 },
    fingerprints: ['a', 'b', 'c'],
  }
  it('titles by how long ago', () => {
    expect(sinceTitle('2026-02-20T08:00:00Z', TODAY)).toBe(t('home.calm.since.last'))
    expect(sinceTitle(since.visited_at!, TODAY)).toBe(t('home.calm.since.yesterday'))
    expect(sinceTitle('2026-02-17T08:00:00Z', TODAY)).toBe(
      t('home.calm.since.weekday', { weekday: 'martes' }), // spanish-ui
    )
    expect(sinceTitle('2026-02-01T08:00:00Z', TODAY)).toBe(
      t('home.calm.since.date', { day: '1 de febrero' }), // spanish-ui
    )
  })
  it('counts, totals and names the largest', () => {
    const text = sinceText(since)
    expect(text.lead).toBe(t('home.calm.since.count', { count: 3, amount: `RD$${NBSP}2,450` }))
    expect(text.largest).toBe(t('home.calm.since.largest', { merchant: displayName('MADE-UP GRILL'), amount: `RD$${NBSP}1,800` }))
    expect(sinceText({ ...since, count: 1 }).largest).toBeNull()
  })
})

describe('where it goes', () => {
  it('tones a rise by its size, a drop as good and the noise as neutral', () => {
    const rows = whereRows({
      categories: [
        { category: 'Big', current_cents: 820_000, previous_same_day_cents: 215_000, usual_same_day_cents: null },
        { category: 'Some', current_cents: 776_400, previous_same_day_cents: 600_000, usual_same_day_cents: null },
        { category: 'Down', current_cents: 0, previous_same_day_cents: 500_000, usual_same_day_cents: null },
        { category: 'Flat', current_cents: 76_400, previous_same_day_cents: 63_300, usual_same_day_cents: null },
      ],
    })
    expect(rows.map((row) => row.tone)).toEqual(['over', 'watch', 'good', 'neutral'])
    expect(rows[0].pill).toBe(`+RD$${NBSP}6,050`)
    expect(rows[3].pill).toBe(t('home.calm.where.same'))
  })
  it('compares with what is usual when there is one, not with last month', () => {
    const [line] = whereRows({
      categories: [
        { category: 'Food', current_cents: 500_000, previous_same_day_cents: 100_000, usual_same_day_cents: 400_000 },
      ],
    })
    expect(line.against).toBe('usual')
    expect(line.reference).toBe(400_000)
    expect(line.pill).toBe(`+RD$${NBSP}1,000`)
    expect(line.tone).toBe('watch')
  })
  it('a rise from nothing is large', () => {
    expect(whereTone({ direction: 'up', cents: 100_000, percent: null }, 0)).toBe('over')
  })
  it('captions with what is usual, to the date or for a whole month', () => {
    const row = { reference: 215_000, against: 'usual' as const }
    expect(whereCaption(row, { finished: false, previous_month: '2026-01' })).toBe(
      t('home.calm.where.usualToDate', { amount: `RD$${NBSP}2,150` }),
    )
    expect(whereCaption(row, { finished: true, previous_month: '2026-01' })).toBe(
      t('home.calm.where.usualWhole', { amount: `RD$${NBSP}2,150` }),
    )
  })
  it('captions with last month when there is no month to average', () => {
    const row = { reference: 215_000, against: 'previous' as const }
    expect(whereCaption(row, { finished: false, previous_month: '2026-01' })).toBe(
      t('home.calm.where.before', { previous: 'enero', amount: `RD$${NBSP}2,150` }), // spanish-ui
    )
    expect(whereCaption(row, { finished: true, previous_month: '2026-01' })).toBe(
      t('home.calm.where.beforeWhole', { previous: 'Enero', amount: `RD$${NBSP}2,150` }), // spanish-ui
    )
  })
})

describe('the frame', () => {
  const option = { month: '2025-12', label: 'Diciembre 2025' } as MonthOption // spanish-ui
  it('the chip drops the year inside this year', () => {
    expect(chipLabel(option, '2025-12-05')).toBe('Diciembre') // spanish-ui
    expect(chipLabel(option, TODAY)).toBe(option.label)
  })
  it('the latest day of data', () => {
    expect(
      latestThrough([
        { key: 'a', label: 'A', through: '2026-02-10', complete: false },
        { key: 'b', label: 'B', through: null, complete: false },
        { key: 'c', label: 'C', through: '2026-02-03', complete: false },
      ]),
    ).toBe('2026-02-10')
    expect(latestThrough([])).toBeNull()
  })
})
