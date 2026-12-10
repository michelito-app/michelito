import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { MonthTotal } from './api'
import { unbreakableDop } from './money'
import { leftText, leftTone, parseSpan, tightReason, trendHeadline, trendWindow } from './reportTrends'

function point(month: string, income: number, spent: number, partial = false): MonthTotal {
  return {
    month,
    label: month,
    total_cents: spent,
    income_cents: income,
    partial,
    spent_flag: null,
    spent_habitual_cents: null,
    income_flag: null,
    income_habitual_cents: null,
    top_one_off: null,
  }
}

const TREND = [
  point('2025-09', 7_000_000, 5_000_000),
  point('2025-10', 7_000_000, 6_000_000),
  point('2025-11', 7_000_000, 4_000_000),
  point('2025-12', 7_000_000, 6_800_000),
  point('2026-01', 7_000_000, 4_000_000),
  point('2026-02', 7_000_000, 1_000_000, true),
]

describe('the trend window and span', () => {
  it('shows six months by default and twelve when the URL asks for them', () => {
    expect(parseSpan(null)).toBe(6)
    expect(parseSpan('12')).toBe(12)
    expect(parseSpan('7')).toBe(6)
  })

  it('takes the last months up to the month in view', () => {
    expect(trendWindow(TREND, '2025-12', 6).map((p) => p.month)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
    ])
    expect(trendWindow(TREND, '2026-02', 6)).toHaveLength(6)
  })
})

describe('what was left each month', () => {
  it('is good, watch when little was left, over when more went out, neutral while in progress', () => {
    expect(leftTone(point('2026-01', 7_000_000, 4_000_000))).toBe('good')
    expect(leftTone(point('2026-01', 7_000_000, 6_800_000))).toBe('watch')
    expect(leftTone(point('2026-01', 7_000_000, 7_100_000))).toBe('over')
    expect(leftTone(point('2026-02', 7_000_000, 7_100_000, true))).toBe('neutral')
    expect(leftText(point('2026-01', 7_000_000, 7_100_000))).toBe('−RD$ 1,000')
  })
})

describe('the sentence over the chart', () => {
  it('counts the streak of complete months spending less than came in, with the average and the tightest', () => {
    const headline = trendHeadline(TREND)
    expect(headline.title).toBe(t('reports.trends.headline.streak', { count: 5 }))
    expect(headline.sub).toContain('RD$ 18,400')
    expect(headline.sub).toContain(t('reports.trends.sub.tightest', { month: 'Diciembre' })) // spanish-ui: Intl
  })

  it('says it plainly when the newest complete month went the other way', () => {
    const headline = trendHeadline([...TREND.slice(0, 4), point('2026-01', 5_000_000, 6_000_000)])
    expect(headline.title).toBe(t('reports.trends.headline.over', { month: 'Enero' })) // spanish-ui: Intl
    expect(headline.sub).toContain(t('reports.trends.sub.overBy', { amount: 'RD$ 10,000' }))
  })

  it('says why the tightest month was tight when one one-off covers half of what it lacked', () => {
    // December: RD$ 70,000 in, RD$ 68,000 out; tight below RD$ 7,000 left, so it lacked RD$ 5,000.
    const why = { merchant: 'PASAJES FICTICIOS', amount_cents: 300_000, fingerprint: 'f1' }
    const trend = TREND.map((p) => (p.month === '2025-12' ? { ...p, top_one_off: why } : p))
    expect(trendHeadline(trend).sub).toContain(
      unbreakableDop(
        t('reports.trends.sub.tightestWhy', { month: 'Diciembre', merchant: 'Pasajes Ficticios', amount: 'RD$ 3,000' }), // spanish-ui: Intl
      ),
    )
  })

  it('gives no reason when the one-off covers less than half, or the month was not tight', () => {
    const small = { merchant: 'TIENDA', amount_cents: 200_000, fingerprint: 'f2' }
    const trend = TREND.map((p) => (p.month === '2025-12' ? { ...p, top_one_off: small } : p))
    expect(trendHeadline(trend).sub).toContain(t('reports.trends.sub.tightest', { month: 'Diciembre' })) // spanish-ui: Intl
    const easy = [
      point('2025-09', 7_000_000, 1_000_000),
      { ...point('2025-10', 7_000_000, 5_000_000), top_one_off: { ...small, amount_cents: 4_000_000 } },
      point('2025-11', 7_000_000, 1_000_000),
    ]
    expect(trendHeadline(easy).sub).toContain(t('reports.trends.sub.tightest', { month: 'Octubre' })) // spanish-ui: Intl
  })

  it('names the reason for the newest month too, counts exactly half, and never blames a month without income', () => {
    const half = { merchant: 'TALLER', amount_cents: 250_000, fingerprint: 'f3' }
    // RD$ 70,000 in, RD$ 68,000 out: it lacked RD$ 5,000 to keep 10 %; RD$ 2,500 is exactly half.
    const newest = { ...point('2026-01', 7_000_000, 6_800_000), top_one_off: half }
    expect(tightReason(newest)).toEqual({ merchant: 'Taller', amount: 'RD$ 2,500' })
    expect(trendHeadline([...TREND.slice(0, 3), newest]).sub).toContain(
      unbreakableDop(t('reports.trends.sub.tightestNowWhy', { merchant: 'Taller', amount: 'RD$ 2,500' })),
    )
    expect(tightReason({ ...newest, top_one_off: { ...half, amount_cents: 249_999 } })).toBeNull()
    expect(tightReason({ ...point('2026-01', 0, 500_000), top_one_off: half })).toBeNull()
  })

  it('has no trend without a complete month, and speaks of spending alone without income', () => {
    expect(trendHeadline([point('2026-02', 0, 100, true)]).title).toBe(t('reports.trends.headline.none'))
    expect(trendHeadline([point('2026-01', 0, 200_000), point('2025-12', 0, 400_000)]).title).toBe(
      t('reports.trends.headline.spentOnly', { count: 2 }),
    )
  })
})
