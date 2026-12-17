import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Transactions, Tx } from './api'
import { formatDop, formatUsd } from './money'
import { parseFilters, toParams } from './transactions'
import { foldOwnPairs } from './vouchers'
import {
  calmDayLabel,
  chipLabel,
  dayTotal,
  dayTotals,
  headlineTitle,
  inSet,
  quickRows,
  rowQuestions,
  sentenceParts,
} from './transactionsCalm'

/** A row with only what these helpers read (the rest of `Tx` does not matter here). */
function tx(overrides: Partial<Tx> = {}): Tx {
  return {
    fingerprint: 'f1',
    day: '2026-02-19',
    kind: 'expense',
    amount_cents: 100_00,
    amount_dop_cents: 100_00,
    currency: 'DOP',
    one_off: false,
    one_off_dismissed: false,
    suggested_one_off: false,
    suggested_exchange_with: null,
    suggested_investment: null,
    ...overrides,
  } as Tx
}

function list(items: Tx[], totals: Partial<Transactions> = {}): Transactions {
  return { items, count: items.length, total_cents: 0, income_cents: 0, unconverted_usd_cents: 0, ...totals }
}

describe('calmDayLabel', () => {
  it('says today and yesterday with the weekday, also across a month boundary', () => {
    const today = t('transactions.day.today')
    const yesterday = t('transactions.day.yesterday')
    expect(calmDayLabel('2026-03-01', '2026-03-01')).toMatch(new RegExp(`^${today} · \\S+ 1$`))
    expect(calmDayLabel('2026-02-28', '2026-03-01')).toMatch(new RegExp(`^${yesterday} · \\S+ 28$`))
  })

  it('otherwise the short weekday and the day, without a dot', () => {
    // 2024-11-12 was a Tuesday.
    expect(calmDayLabel('2024-11-12', '2026-03-01')).toBe(
      t('transactions.day.weekday', { weekday: 'mar', day: 12 }), // spanish-ui
    )
    expect(calmDayLabel('2024-11-12', '2026-03-01')).not.toContain('.')
  })

  it('in the whole history adds the month and the year, never "today"', () => {
    expect(calmDayLabel('2025-12-09', '2025-12-09', true)).toMatch(/ dic 2025$/) // spanish-ui
  })
})

describe('dayTotal', () => {
  it('adds what went out, refunds subtracting', () => {
    expect(dayTotal([tx({ amount_dop_cents: 500_00 }), tx({ amount_dop_cents: -100_00 })])).toEqual({
      cents: 400_00,
      income: false,
    })
  })

  it('counts transfers as going out and leaves income out of a mixed day', () => {
    const day = [tx({ kind: 'transfer', amount_dop_cents: 3_928_00 }), tx({ kind: 'income', amount_dop_cents: -50_00 })]
    expect(dayTotal(day)).toEqual({ cents: 3_928_00, income: false })
  })

  it('on a day of income only, what came in', () => {
    expect(dayTotal([tx({ kind: 'income', amount_dop_cents: -63_700_00 })])).toEqual({
      cents: 63_700_00,
      income: true,
    })
  })

  it('is null when nothing has an amount in RD$', () => {
    expect(dayTotal([tx({ amount_dop_cents: null, currency: 'USD' })])).toBeNull()
    expect(dayTotal([])).toBeNull()
  })

  it('leaves a reversed charge out: listed, never added', () => {
    const reversed = tx({ amount_dop_cents: 1_900_00, provisional: true, reversal: 'pending' })
    expect(dayTotal([tx({ amount_dop_cents: 1_520_00 }), reversed])).toEqual({ cents: 1_520_00, income: false })
    expect(dayTotal([reversed])).toBeNull()
    expect(dayTotal([reversed, tx({ kind: 'income', amount_dop_cents: -50_00 })])).toEqual({
      cents: 50_00,
      income: true,
    })
  })
})

describe('headlineTitle / chipLabel', () => {
  it('the month in progress reads "so far"', () => {
    expect(headlineTitle('2026-02', '2026-02-20')).toBe(
      t('transactions.headline.inProgress', { month: 'Febrero' }), // spanish-ui
    )
  })

  it('another month: its name, with the year only outside this year', () => {
    expect(headlineTitle('2026-01', '2026-02-20')).toBe('Enero') // spanish-ui
    expect(headlineTitle('2025-12', '2026-02-20')).toBe('Diciembre 2025') // spanish-ui
    expect(chipLabel('2026-02', '2026-02-20')).toBe('Febrero') // spanish-ui
    expect(chipLabel('2025-12', '2026-02-20')).toBe('Diciembre 2025') // spanish-ui
  })
})

describe('sentenceParts', () => {
  it('both amounts when money went out and came in', () => {
    const parts = sentenceParts(
      list([tx(), tx({ kind: 'income' })], { total_cents: 61_728_00, income_cents: 68_961_00 }),
    )
    expect(parts.count).toBe(t('transactions.sentence.count', { count: 2 }))
    expect(parts.money).toEqual({ key: 'both', spent: formatDop(61_728_00), income: formatDop(68_961_00) })
    expect(parts.unconverted).toBeNull()
  })

  it('only what came in for a list without expenses, and the US$ without a rate', () => {
    const parts = sentenceParts(list([tx({ kind: 'income' })], { income_cents: 500_00, unconverted_usd_cents: 30_00 }))
    expect(parts.money?.key).toBe('income')
    expect(parts.unconverted).toBe(formatUsd(30_00))
  })

  it('only the spending without income, nothing for an empty list', () => {
    expect(sentenceParts(list([tx()], { total_cents: 100_00 })).money?.key).toBe('spent')
    expect(sentenceParts(list([])).money).toBeNull()
  })

  it('a month of only reversed charges says so instead of a count of nothing', () => {
    const reversed = [
      tx({ fingerprint: 'a', provisional: true, reversal: 'pending' }),
      tx({ fingerprint: 'b', provisional: true, reversal: 'confirmed' }),
    ]
    const parts = sentenceParts(list(reversed, { count: 0 }))
    expect(parts.count).toBe(t('transactions.sentence.onlyReversed', { count: 2 }))
    expect(parts.money).toBeNull()
  })

  it('reversed charges next to counted ones change nothing in the sentence', () => {
    const items = [tx(), tx({ fingerprint: 'r', provisional: true, reversal: 'pending' })]
    const parts = sentenceParts(list(items, { count: 1, total_cents: 100_00 }))
    expect(parts.count).toBe(t('transactions.sentence.count', { count: 1 }))
    expect(parts.money?.spent).toBe(formatDop(100_00))
  })
})

describe('rowQuestions', () => {
  it('asks about a suggested one-off, exchange and investment', () => {
    const asked = tx({
      suggested_one_off: true,
      suggested_exchange_with: { fingerprint: 'x' } as Tx['suggested_exchange_with'],
      suggested_investment: { id: 1 } as unknown as Tx['suggested_investment'],
    })
    expect(rowQuestions(asked)).toEqual([
      t('transactions.question.oneOff'),
      t('transactions.question.exchange'),
      t('transactions.question.investment'),
    ])
  })

  it('asks whether a near statement row is the alert it stands in for', () => {
    const near_alert = { fingerprint: 'alert-1', day: '2026-02-05', merchant: 'X', amount_cents: 900_00, currency: 'DOP' }
    expect(rowQuestions(tx({ near_alert }))).toEqual([
      t('transactions.question.nearAlert', { amount: formatDop(900_00) }),
    ])
    expect(rowQuestions(tx({ near_alert: null }))).toEqual([])
  })

  it('a reversed charge asks nothing', () => {
    expect(rowQuestions(tx({ suggested_one_off: true, reversal: 'pending' }))).toEqual([])
  })

  it('asks nothing once it is answered', () => {
    expect(rowQuestions(tx({ suggested_one_off: true, one_off: true }))).toEqual([])
    expect(rowQuestions(tx({ suggested_one_off: true, one_off_dismissed: true }))).toEqual([])
    expect(rowQuestions(tx())).toEqual([])
  })
})

describe('quick chips', () => {
  const rows = [tx({ fingerprint: 'a' }), tx({ fingerprint: 'b' }), tx({ fingerprint: 'c' })]
  const sets = { new: new Set(['a', 'z']), review: new Set(['b', 'c']) }

  it('keep only the rows of their set, in order', () => {
    expect(inSet(rows, sets.new).map((r) => r.fingerprint)).toEqual(['a'])
    expect(quickRows(rows, 'review', sets).map((r) => r.fingerprint)).toEqual(['b', 'c'])
    expect(quickRows(rows, null, sets)).toHaveLength(3)
  })

  it('live in the URL as `view` and are cleared with the other filters', () => {
    const filters = parseFilters(new URLSearchParams('month=2026-02&view=new'))
    expect(filters.view).toBe('new')
    expect(toParams(filters).toString()).toBe('month=2026-02&view=new')
    expect(parseFilters(new URLSearchParams('view=other')).view).toBeNull()
  })
})

describe('dayTotals', () => {
  it('a day with an own pair folded into one row keeps the total of both legs', () => {
    const own = (fingerprint: string, pair: string, cents: number) =>
      tx({
        fingerprint,
        kind: 'transfer',
        amount_cents: cents,
        amount_dop_cents: cents,
        account_label: fingerprint,
        voucher: {
          mode: 'own',
          state: 'open',
          pair,
          reference: null,
          counterparty: '',
          account_label: fingerprint,
          other_account_label: pair,
        },
      })
    const listed = [tx({ fingerprint: 'e1', amount_dop_cents: 250_00 }), own('out', 'in', 15_000_00), own('in', 'out', -15_000_00)]
    expect(foldOwnPairs(listed)).toHaveLength(2)
    expect(dayTotals(listed).get('2026-02-19')).toEqual({ cents: 250_00, income: false })
    expect(dayTotals(listed).get('2026-02-19')).toEqual(dayTotal(listed))
  })
})
