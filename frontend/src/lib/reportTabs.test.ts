import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { MonthOption } from './api'
import {
  barLabels,
  changeRows,
  changesHeadline,
  changesState,
  changesSub,
  changeTone,
  type Changes,
  parseReference,
  parseTab,
  referenceChoices,
  referenceName,
  reportsHref,
  rowAgainst,
  rowBarLabels,
  rowHref,
} from './reportTabs'

const MONTHS: MonthOption[] = [
  { month: '2026-02', label: 'February 2026', partial: true },
  { month: '2026-01', label: 'January 2026', partial: false },
  { month: '2025-12', label: 'December 2025', partial: false },
]

function changes(over: Partial<Changes> = {}): Changes {
  return {
    month: '2026-02',
    reference: 'previous',
    reference_months: ['2026-01'],
    through_day: 20,
    days_in_month: 28,
    finished: false,
    today: '2026-02-20',
    current_cents: 6_000_000,
    reference_cents: 5_000_000,
    total_cents: 6_500_000,
    categories: [
      { category: 'Travel', current_cents: 4_500_000, reference_cents: 0 },
      { category: 'Cash', current_cents: 0, reference_cents: 500_000 },
      { category: 'Groceries', current_cents: 1_010_000, reference_cents: 1_000_000 },
    ],
    ...over,
  }
}

const params = (text: string) => new URLSearchParams(text)

describe('the tab and the reference in the URL', () => {
  it('opens on Compare, and on a known tab when the URL names one', () => {
    expect(parseTab(params(''))).toBe('compare')
    expect(parseTab(params('tab=trends'))).toBe('trends')
    expect(parseTab(params('tab=nope'))).toBe('compare')
  })

  it('compares with the previous month unless the URL names a word or another month with data', () => {
    expect(parseReference(params(''), '2026-02', MONTHS)).toBe('previous')
    expect(parseReference(params('vs=average'), '2026-02', MONTHS)).toBe('average')
    expect(parseReference(params('vs=last_year'), '2026-02', MONTHS)).toBe('last_year')
    expect(parseReference(params('vs=2025-12'), '2026-02', MONTHS)).toBe('2025-12')
    // The month itself, a month without data and noise fall back.
    expect(parseReference(params('vs=2026-02'), '2026-02', MONTHS)).toBe('previous')
    expect(parseReference(params('vs=2024-01'), '2026-02', MONTHS)).toBe('previous')
    expect(parseReference(params('vs=x'), '2026-02', MONTHS)).toBe('previous')
  })

  it('offers the three shortcuts and every other month with data', () => {
    const found = referenceChoices('2026-02', MONTHS)
    expect(found.shortcuts.map((c) => c.value)).toEqual(['previous', 'average', 'last_year'])
    expect(found.shortcuts[0].label).toBe(t('reports.changes.ref.previous', { month: 'enero' })) // spanish-ui: month name from Intl
    expect(found.months.map((c) => c.value)).toEqual(['2026-01', '2025-12'])
  })

  it('links a tab with its month and accounts; Compare is the bare address', () => {
    expect(reportsHref('compare', '2026-02', null)).toBe('/reports?month=2026-02')
    expect(reportsHref('breakdown', '2026-02', ['a:b'])).toBe(
      '/reports?tab=breakdown&month=2026-02&accounts=a%3Ab',
    )
  })
})

describe('what changed', () => {
  it('splits the categories into what moved (largest change first) and what did not', () => {
    const found = changeRows(changes())
    expect(found.moved.map((row) => [row.category, row.delta.direction, row.delta.cents])).toEqual([
      ['Travel', 'up', 4_500_000],
      ['Cash', 'down', -500_000],
    ])
    expect(found.steady.map((row) => row.category)).toEqual(['Groceries'])
  })

  it('opens the month expenses of a category with the accounts', () => {
    expect(rowHref('Travel', '2026-02', ['a:b'])).toBe(
      '/transactions?month=2026-02&category=Travel&kind=expense&accounts=a%3Ab',
    )
  })

  it('tells a comparison from a first month and from a month without spending', () => {
    expect(changesState(changes())).toBe('compared')
    expect(changesState(changes({ reference_months: [] }))).toBe('noReference')
    expect(changesState(changes({ current_cents: 0, total_cents: 0 }))).toBe('notStarted')
    // A finished month that spent nothing is still a comparison.
    expect(changesState(changes({ current_cents: 0, total_cents: 0, finished: true }))).toBe('compared')
  })

  it('names the reference: a month (with its year when it is another one), or the average', () => {
    expect(referenceName(changes())).toBe('enero') // spanish-ui: month name from Intl
    expect(referenceName(changes({ reference: 'last_year', reference_months: ['2025-02'] }))).toBe(
      'febrero 2025', // spanish-ui: month name from Intl
    )
    expect(
      referenceName(changes({ reference: 'average', reference_months: ['2026-01', '2025-12'] })),
    ).toBe(t('reports.changes.name.average', { count: 2 }))
  })

  it('says above, below or about the same, running or closed', () => {
    const names = { month: 'Febrero', reference: 'enero' } // spanish-ui: month names from Intl
    expect(changesHeadline(changes())).toBe(t('reports.changes.above', names))
    expect(changesHeadline(changes({ finished: true }))).toBe(t('reports.changes.aboveWhole', names))
    expect(changesHeadline(changes({ current_cents: 4_000_000 }))).toBe(t('reports.changes.below', names))
    expect(changesHeadline(changes({ current_cents: 5_010_000 }))).toBe(t('reports.changes.same', names))
  })

  it('says what the rows are compared with: before, the average or the year', () => {
    expect(rowAgainst(changes())).toEqual({ kind: 'before' })
    expect(rowAgainst(changes({ reference: '2025-12', reference_months: ['2025-12'] }))).toEqual({
      kind: 'before',
    })
    expect(
      rowAgainst(changes({ reference: 'average', reference_months: ['2026-01', '2025-12'] })),
    ).toEqual({ kind: 'average' })
    expect(rowAgainst(changes({ reference: 'last_year', reference_months: ['2025-02'] }))).toEqual({
      kind: 'year',
      year: '2025',
    })
  })

  it('says by how much, how far both sides count and which category explains it', () => {
    const data = changes()
    // +RD$ 10,000 by day 20; Travel (+RD$ 45,000) moved the same way and explains it.
    expect(changesSub(data, changeRows(data).moved)).toBe(
      `${t('reports.changes.subMore', { amount: 'RD$\u00a010,000', when: t('reports.changes.when.day', { day: 20 }) })} ${t('reports.changes.driver', { category: 'Travel' })}`,
    )
    const whole = changes({ finished: true, current_cents: 4_000_000, categories: [] })
    expect(changesSub(whole, [])).toBe(
      t('reports.changes.subLess', { amount: 'RD$\u00a010,000', when: t('reports.changes.when.whole') }),
    )
    const same = changes({ current_cents: 5_010_000, categories: [] })
    expect(changesSub(same, [])).toBe(t('reports.changes.subSame', { when: t('reports.changes.when.day', { day: 20 }) }))
  })

  it('gives each change a pill tone: a large rise is over, a moderate one watch, a drop good', () => {
    expect(changeTone({ direction: 'up', cents: 600_000, percent: 60 })).toBe('over')
    expect(changeTone({ direction: 'up', cents: 600_000, percent: null })).toBe('over')
    expect(changeTone({ direction: 'up', cents: 100_000, percent: 20 })).toBe('watch')
    expect(changeTone({ direction: 'down', cents: -100_000, percent: 20 })).toBe('good')
    expect(changeTone({ direction: 'same', cents: 0, percent: 0 })).toBe('neutral')
  })

  it('labels the bars with the months, the average or another year', () => {
    expect(barLabels(changes())).toEqual({ current: 'Febrero', reference: 'Enero' }) // spanish-ui: Intl
    expect(barLabels(changes({ reference: 'last_year', reference_months: ['2025-02'] })).reference).toBe(
      'Febrero 2025', // spanish-ui: Intl
    )
    expect(barLabels(changes({ reference: 'average', reference_months: ['2026-01'] })).reference).toBe(
      t('reports.changes.averageLabel'),
    )
    expect(rowBarLabels(changes())).toEqual({ current: 'feb', reference: 'ene' }) // spanish-ui: Intl
    expect(rowBarLabels(changes({ reference: 'last_year', reference_months: ['2025-02'] })).reference).toBe(
      'feb 25', // spanish-ui: Intl
    )
  })
})
