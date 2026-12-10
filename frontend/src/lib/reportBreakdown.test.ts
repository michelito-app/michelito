import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { CategoryLine, Summary } from './api'
import { breakdownHeadline, categoryCaption, missingLine, missingStatements, outCents } from './reportBreakdown'

type HeadlineInput = Parameters<typeof breakdownHeadline>[0]

function summary(over: Partial<Summary> = {}): HeadlineInput {
  return {
    option: { month: '2026-02', label: 'Febrero 2026', partial: true }, // spanish-data: month label
    net_cents: 723_300,
    income_cents: 6_896_100,
    total_cents: 6_000_000,
    third_party_cents: 172_800,
    one_offs_cents: 0,
    categories: [],
    ...over,
  }
}

function line(over: Partial<CategoryLine> = {}): CategoryLine {
  return {
    category: 'Restaurants',
    amount_cents: 820_000,
    habitual_cents: 240_000,
    diff_cents: 580_000,
    same: false,
    share: 0.2,
    one_offs_cents: 0,
    purchases: 3,
    habitual_purchases: 2,
    ...over,
  }
}

describe("the breakdown's sentence", () => {
  it('says what was left, with what came in and what went out (spending and transfers)', () => {
    const headline = breakdownHeadline(summary())
    expect(headline.title).toBe(t('reports.breakdown.headline.left', { month: 'febrero', amount: 'RD$ 7,233' })) // spanish-ui: Intl
    expect(headline.sub).toBe(
      t('reports.breakdown.sub.flow', { income: 'RD$ 68,961', out: 'RD$ 61,728', tail: '' }),
    )
    expect(outCents(summary())).toBe(6_172_800)
  })

  it('says how much more went out, names the one-offs, and speaks of spending alone for cards', () => {
    expect(breakdownHeadline(summary({ net_cents: -210_000 })).title).toBe(
      t('reports.breakdown.headline.over', { month: 'febrero', amount: 'RD$ 2,100' }), // spanish-ui: Intl
    )
    const withTrip = breakdownHeadline(
      summary({ one_offs_cents: 4_500_000, categories: [line({ category: 'Travel', one_offs_cents: 4_500_000 })] }),
    )
    expect(withTrip.sub).toContain('Travel')
    expect(breakdownHeadline(summary({ net_cents: null })).sub).toBe(t('reports.breakdown.sub.cardsOnly'))
  })
})

describe('missing statements and category captions', () => {
  it('counts the statements still missing and says the figures can rise', () => {
    const coverage = [
      { key: 'a', label: 'A', through: '2026-02-10', complete: false },
      { key: 'b', label: 'B', through: null, complete: false },
      { key: 'c', label: 'C', through: '2026-02-28', complete: true },
    ]
    expect(missingStatements(coverage)).toBe(2)
    expect(missingLine('2026-02', coverage)).toBe(t('reports.breakdown.missing', { count: 2, month: 'febrero' })) // spanish-ui: Intl
    expect(missingLine('2026-02', coverage.slice(2))).toBeNull()
  })

  it('shows the usual under a category, or that it is a one-off', () => {
    expect(categoryCaption(line())).toBe(t('reports.breakdown.usual', { amount: 'RD$ 2,400' }))
    expect(categoryCaption(line({ one_offs_cents: 820_000 }))).toBe(t('reports.breakdown.oneOff'))
    expect(categoryCaption(line({ habitual_cents: null }))).toBeNull()
    expect(categoryCaption(line({ habitual_cents: 0 }))).toBe(t('reports.breakdown.fresh'))
  })
})
