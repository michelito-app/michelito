import { describe, expect, it } from 'vitest'
import type { Budget, BudgetLine, Reserve } from './budget'
import { t } from '@/i18n'
import { budgetStanding, capStatus, lineAhead, rankLines, reserveDueText, reserveProgress, splitLines } from './budgetCalm'
import { unbreakableDop } from './money'

function line(overrides: Partial<BudgetLine>): BudgetLine {
  return {
    category_id: 1,
    category: 'Uno', // spanish-data
    cap_cents: 1_000_000,
    manual: false,
    spent_cents: 0,
    one_offs_cents: 0,
    covered_cents: 0,
    without_rate: 0,
    over_cents: 0,
    passed: false,
    refunds_cents: 0,
    habitual_cents: null,
    warning: null,
    active: true,
    per_day_cents: null,
    charges_to_go: 0,
    ...overrides,
  }
}

function budget(overrides: Partial<Budget>): Budget {
  return {
    active: true,
    month: '2026-02',
    lines: [],
    cap_cents: 2_800_000,
    spent_cents: 1_670_000,
    over_count: 0,
    over_cents: 0,
    reference_months: [],
    filtered: false,
    missing: [],
    ...overrides,
  }
}

describe('budgetStanding', () => {
  it('counts the days left in the month in progress', () => {
    const standing = budgetStanding(budget({}), '2026-02-20')
    expect(standing).toEqual({
      kind: 'within',
      current: true,
      capCents: 2_800_000,
      spentCents: 1_670_000,
      leftCents: 1_130_000,
      overCents: 0,
      day: 20,
      days: 28,
      daysLeft: 8,
      overCount: 0,
    })
  })

  it('is over when the spending passes the caps, and says how much', () => {
    const standing = budgetStanding(budget({ spent_cents: 3_020_000, over_count: 2 }), '2026-02-20')
    expect(standing.kind).toBe('over')
    expect(standing.overCents).toBe(220_000)
    expect(standing.leftCents).toBe(0)
    expect(standing.overCount).toBe(2)
  })

  it('treats a closed month as closed (no days left)', () => {
    const standing = budgetStanding(budget({ month: '2026-01' }), '2026-02-20')
    expect(standing.current).toBe(false)
    expect(standing.daysLeft).toBe(0)
    expect(standing.day).toBe(31)
    expect(standing.days).toBe(31)
  })

  it('has no verdict without any cap', () => {
    expect(budgetStanding(budget({ cap_cents: 0, spent_cents: 0 }), '2026-02-20').kind).toBe('noCaps')
  })
})

describe('capStatus', () => {
  it('is good while a quarter or more of the cap is left', () => {
    expect(capStatus(line({ spent_cents: 510_000, cap_cents: 900_000 }))).toEqual({
      tone: 'good',
      kind: 'left',
      cents: 390_000,
    })
    expect(capStatus(line({ spent_cents: 750_000, cap_cents: 1_000_000 })).tone).toBe('good')
  })

  it('watches when under a quarter is left or when a little over without counting as passed', () => {
    expect(capStatus(line({ spent_cents: 265_000, cap_cents: 350_000 }))).toEqual({
      tone: 'watch',
      kind: 'left',
      cents: 85_000,
    })
    expect(
      capStatus(line({ spent_cents: 1_010_000, cap_cents: 1_000_000, over_cents: 10_000 })),
    ).toEqual({ tone: 'watch', kind: 'over', cents: 10_000 })
  })

  it('is over only when the category counts as passed', () => {
    expect(
      capStatus(line({ spent_cents: 820_000, cap_cents: 600_000, over_cents: 220_000, passed: true })),
    ).toEqual({ tone: 'over', kind: 'over', cents: 220_000 })
  })

  it('is neutral without a cap', () => {
    expect(capStatus(line({ cap_cents: null, spent_cents: 400_000 }))).toEqual({
      tone: 'neutral',
      kind: 'noCap',
      cents: 400_000,
    })
  })
})

describe('rankLines and splitLines', () => {
  const over = line({ category_id: 1, category: 'Over', spent_cents: 820_000, cap_cents: 600_000, passed: true, over_cents: 220_000 })
  const close = line({ category_id: 2, category: 'Close', spent_cents: 265_000, cap_cents: 350_000 })
  const half = line({ category_id: 3, category: 'Half', spent_cents: 500_000, cap_cents: 1_000_000 })
  const low = line({ category_id: 4, category: 'Low', spent_cents: 100_000, cap_cents: 1_000_000 })
  const free = line({ category_id: 5, category: 'Free', spent_cents: 900_000, cap_cents: null })
  const idle = line({ category_id: 6, category: 'Idle', spent_cents: 0, cap_cents: null, active: false })

  it('puts the passed ones first, then the closest to their cap, then those without one', () => {
    const names = rankLines([free, low, half, close, over]).map((l) => l.category)
    expect(names).toEqual(['Over', 'Close', 'Half', 'Low', 'Free'])
  })

  it('shows four and keeps the rest (and those with a warning stay in sight)', () => {
    const warned = line({
      category_id: 7,
      category: 'Warned',
      cap_cents: null,
      spent_cents: 0,
      warning: { habitual_cents: 500_000, basis_cents: 500_000, up: true },
    })
    const { shown, more } = splitLines([free, low, half, close, over, idle, warned])
    expect(shown.map((l) => l.category)).toEqual(['Over', 'Close', 'Half', 'Low', 'Warned'])
    expect(more.map((l) => l.category)).toEqual(['Free', 'Idle'])
  })
})

describe('reserveProgress', () => {
  const reserve: Pick<Reserve, 'amount_cents' | 'monthly_cents' | 'next_due' | 'paid'> = {
    amount_cents: 2_400_000,
    monthly_cents: 200_000,
    next_due: '2026-05',
    paid: false,
  }

  it('is what the plan has set aside by now: the amount less what is still to come', () => {
    expect(reserveProgress(reserve, '2026-02')).toEqual({ setAsideCents: 1_800_000, share: 75 })
  })

  it('is full in the due month, once paid and once a one-time one has passed', () => {
    expect(reserveProgress(reserve, '2026-05').share).toBe(100)
    expect(reserveProgress({ ...reserve, paid: true }, '2026-02').share).toBe(100)
    expect(reserveProgress({ ...reserve, next_due: null }, '2026-02').share).toBe(100)
  })

  it('never goes below zero', () => {
    expect(reserveProgress({ ...reserve, next_due: '2027-05' }, '2026-02')).toEqual({
      setAsideCents: 0,
      share: 0,
    })
  })
})

describe('reserveDueText', () => {
  it('names the due month, with the year only when it is a year or more away', () => {
    expect(reserveDueText({ next_due: '2026-05', paid: false }, '2026-02')).toBe(
      t('budget.reserve.dueIn', { month: 'mayo' }), // spanish-ui: month name built with Intl
    )
    expect(reserveDueText({ next_due: '2027-02', paid: false }, '2026-02')).toBe(
      t('budget.reserve.dueIn', { month: 'febrero 2027' }), // spanish-ui: month phrase built with Intl
    )
  })

  it('says when it is paid or already past', () => {
    expect(reserveDueText({ next_due: '2026-05', paid: true }, '2026-02')).toBe(t('budget.reserve.duePaid'))
    expect(reserveDueText({ next_due: null, paid: false }, '2026-02')).toBe(t('budget.reserve.duePast'))
  })
})

describe('lineAhead', () => {
  it('reads what is left a day and the charges still to come, joined', () => {
    expect(lineAhead(line({ per_day_cents: 49_000, charges_to_go: 0 }))).toBe(
      unbreakableDop(t('budget.line.perDay', { amount: 'RD$ 490' })),
    )
    expect(lineAhead(line({ per_day_cents: null, charges_to_go: 1 }))).toBe(
      t('budget.line.chargesToGo', { count: 1 }),
    )
    expect(lineAhead(line({ per_day_cents: 10_500, charges_to_go: 2 }))).toBe(
      `${unbreakableDop(t('budget.line.perDay', { amount: 'RD$ 105' }))} · ${t('budget.line.chargesToGo', { count: 2 })}`,
    )
  })

  it('says nothing when the server has neither', () => {
    expect(lineAhead(line({}))).toBeNull()
    expect(lineAhead(line({ per_day_cents: 0 }))).toBeNull()
  })
})
