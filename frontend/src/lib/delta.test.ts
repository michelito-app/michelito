import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { deltaText, rowAmounts, rowLabel, SAME_FLOOR_CENTS, SAME_SHARE, spendingDelta, toneOf } from './delta'

describe('spendingDelta', () => {
  it('says which way the amount moved, by how much and in percent', () => {
    expect(spendingDelta(800_000, 1_000_000)).toEqual({ direction: 'down', cents: -200_000, percent: 20 })
    expect(spendingDelta(1_500_000, 1_000_000)).toEqual({ direction: 'up', cents: 500_000, percent: 50 })
  })

  it('counts a small share of the reference as about the same', () => {
    const reference = 10_000_000
    const inside = reference * SAME_SHARE
    expect(spendingDelta(reference + inside, reference).direction).toBe('same')
    expect(spendingDelta(reference - inside, reference).direction).toBe('same')
    expect(spendingDelta(reference + inside + 100, reference).direction).toBe('up')
  })

  it('counts a small sum as about the same, whatever the percentage', () => {
    // RD$ 200 against RD$ 150 on the 1st: 33 % more, and still nothing.
    expect(spendingDelta(20_000, 15_000).direction).toBe('same')
    expect(spendingDelta(SAME_FLOOR_CENTS + 100, 0).direction).toBe('up')
  })

  it('has no percentage without a reference', () => {
    expect(spendingDelta(900_000, 0)).toEqual({ direction: 'up', cents: 900_000, percent: null })
  })

  it('can ignore the share and keep only the floor (category rows)', () => {
    expect(spendingDelta(10_400_000, 10_000_000, 0).direction).toBe('up')
    expect(spendingDelta(10_010_000, 10_000_000, 0).direction).toBe('same')
  })
})

describe('tone and text', () => {
  it('less spending is good; more is bad', () => {
    expect(toneOf('down')).toBe('good')
    expect(toneOf('up')).toBe('bad')
    expect(toneOf('same')).toBe('neutral')
  })

  it('more is good for what should grow (income)', () => {
    expect(toneOf('up', true)).toBe('good')
    expect(toneOf('down', true)).toBe('bad')
  })

  it('writes the absolute amount with a word, never a bare sign', () => {
    expect(deltaText({ direction: 'down', cents: -420_000, percent: 7 })).toBe(
      t('compare.delta.less', { amount: 'RD$ 4,200' }),
    )
    expect(deltaText({ direction: 'up', cents: 420_000, percent: 7 })).toBe(
      t('compare.delta.more', { amount: 'RD$ 4,200' }),
    )
    expect(deltaText({ direction: 'same', cents: 100, percent: 0 })).toBe(t('compare.delta.same'))
  })
})

describe('what a row is compared with', () => {
  const amounts = { current: 'RD$ 500', previous: 'RD$ 267' }
  const label = { label: 'Travel', delta: 'RD$ 233 more', ...amounts }

  it('says «before» for an earlier month, and by default', () => {
    expect(rowAmounts(amounts)).toBe(t('compare.row.amounts', amounts))
    expect(rowAmounts(amounts, { kind: 'before' })).toBe(t('compare.row.amounts', amounts))
    expect(rowLabel(label)).toBe(t('compare.row.label', label))
  })

  it('says «average» for the average of several months', () => {
    expect(rowAmounts(amounts, { kind: 'average' })).toBe(t('compare.row.amountsAverage', amounts))
    expect(rowLabel(label, { kind: 'average' })).toBe(t('compare.row.labelAverage', label))
    expect(rowAmounts(amounts, { kind: 'average' })).not.toBe(rowAmounts(amounts))
  })

  it('names the year for the same month a year earlier', () => {
    const year = { kind: 'year', year: '2025' } as const
    expect(rowAmounts(amounts, year)).toBe(t('compare.row.amountsYear', { ...amounts, year: '2025' }))
    expect(rowAmounts(amounts, year)).toContain('2025')
    expect(rowLabel(label, year)).toBe(t('compare.row.labelYear', { ...label, year: '2025' }))
  })
})
