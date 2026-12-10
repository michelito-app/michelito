import { describe, expect, it } from 'vitest'
import type { Account, NetWorthPoint, StatementLine } from './api'
import {
  balanceLines,
  changePill,
  duePill,
  headlineSub,
  headlineTitle,
  missingPill,
  owesMe,
  rowCaption,
  worthPill,
} from './accountsOverview'
import { NBSP } from './money'
import type { CardDue } from './today'

function line(patch: Partial<StatementLine> = {}): StatementLine {
  return {
    period_start: '2025-12-27',
    period_end: '2026-01-26',
    currency: 'DOP',
    charges_cents: 0,
    payments_cents: 0,
    balance_cents: 250000,
    due_date: '2026-02-20',
    minimum_payment_cents: 12500,
    paid_full: null,
    left_over_cents: null,
    paid_late: false,
    next_interest_cents: 0,
    printout: false,
    ...patch,
  }
}

function account(patch: Partial<Account> = {}): Account {
  const latest = patch.latest ?? [line()]
  return {
    key: 'bhd:credit_card',
    kind: 'credit_card',
    label: 'MC BLACK ···9999',
    cut_day: 26,
    currencies: ['DOP'],
    latest,
    missing_statement: false,
    statements: latest,
    to_pay: { due_date: '2026-03-05', amounts: [], minimums: [], text: '' },
    ...patch,
  }
}

function card(days_left: number, due_date = '2026-02-22'): CardDue {
  return { key: 'bhd:credit_card', label: 'MC BLACK ···9999', due_date, days_left, amounts: [], minimums: [] }
}

function point(month: string, net_cents: number): NetWorthPoint {
  return { month, day: `${month}-28`, net_cents, assets_cents: 0, debts_cents: 0, estimated: false }
}

describe('headlineTitle', () => {
  it('says what the user has and owes, with amounts that never break', () => {
    // Act
    const title = headlineTitle({ assets_cents: 93596287, debts_cents: 9139164 })

    // Assert
    expect(title).toBe(`Tienes RD$${NBSP}935,963 y debes RD$${NBSP}91,392.`)
  })
})

describe('headlineSub', () => {
  it('counts the cards due this week and the one account behind', () => {
    // Arrange
    const cards = [card(0), card(2), card(13)]
    const accounts = [account(), account({ missing_statement: true })]

    // Act
    const sub = headlineSub(cards, accounts)

    // Assert
    expect(sub).toBe('2 tarjetas vencen esta semana. Todas tus cuentas están al día menos una.') // spanish-ui
  })

  it('names overdue cards first and says when every account is up to date', () => {
    expect(headlineSub([card(-3)], [account()])).toBe(
      'Una tarjeta ya venció. Todas tus cuentas están al día.', // spanish-ui
    )
  })
})

describe('duePill', () => {
  it('names the weekday when the due date is within the week', () => {
    expect(duePill(card(2, '2026-02-22'))).toEqual({ tone: 'watch', text: 'vence el domingo 22' })
  })

  it('says today and tomorrow in words', () => {
    expect(duePill(card(0)).text).toBe('vence hoy')
    expect(duePill(card(1)).text).toBe('vence mañana') // spanish-ui
  })

  it('gives the date further ahead', () => {
    expect(duePill(card(13, '2026-03-05'))).toEqual({ tone: 'watch', text: 'vence el 5 mar' })
  })

  it('turns over once the date has passed', () => {
    expect(duePill(card(-13, '2026-02-07'))).toEqual({ tone: 'over', text: 'venció el 7 feb' }) // spanish-ui
  })
})

describe('rowCaption', () => {
  it('gives only the cut-off when a due pill speaks for the card', () => {
    expect(rowCaption(account(), '2026-02-20', true)).toBe('corte del 26 ene') // spanish-ui
  })

  it('adds the due date to a card without a pill', () => {
    expect(rowCaption(account(), '2026-02-20', false)).toBe('corte del 26 ene · vence el 5 mar') // spanish-ui
  })

  it('says the due date passed', () => {
    expect(rowCaption(account(), '2026-03-10', false)).toBe('corte del 26 ene · venció el 5 mar') // spanish-ui
  })

  it('says a bank account is up to date or gives its last statement', () => {
    const bank = account({ kind: 'savings', to_pay: null, latest: [line({ period_end: '2026-02-15' })] })
    expect(rowCaption(bank, '2026-02-20', false)).toBe('al día · estado del 15 feb') // spanish-ui
    expect(rowCaption({ ...bank, missing_statement: true }, '2026-02-20', false)).toBe(
      'último estado del 15 feb', // spanish-ui
    )
  })

  it('says when there is no statement yet', () => {
    expect(rowCaption(account({ latest: [] }), '2026-02-20', false)).toBe('Sin estados todavía') // spanish-ui
  })
})

describe('missingPill', () => {
  it('names the missing month on an account that is behind', () => {
    const behind = account({ missing_statement: true, latest: [line({ period_end: '2026-01-31' })] })
    expect(missingPill(behind)).toEqual({ tone: 'neutral', text: 'falta el estado de febrero' }) // spanish-ui
    expect(missingPill(account())).toBeNull()
  })
})

describe('changePill', () => {
  it('is good when money came into an account and neutral when it left', () => {
    expect(changePill(6896075, 'asset')).toEqual({ tone: 'good', text: '+RD$ 68,961 este mes' }) // spanish-ui
    expect(changePill(-50000, 'asset')?.tone).toBe('neutral')
    expect(changePill(0, 'asset')).toBeNull()
    expect(changePill(null, 'asset')).toBeNull()
  })
})

describe('worthPill', () => {
  it('gives the change over three months', () => {
    // Arrange
    const history = [point('2025-11', 100_000), point('2025-12', 200_000), point('2026-02', 7_928_400)]

    // Act
    const pill = worthPill({ history })

    // Assert
    expect(pill).toEqual({ tone: 'good', text: '+RD$ 78,284 en 3 meses' }) // spanish-ui
  })

  it('is over when net worth fell and absent with one point', () => {
    expect(worthPill({ history: [point('2026-01', 500), point('2026-02', 100)] })?.tone).toBe('over')
    expect(worthPill({ history: [point('2026-02', 100)] })).toBeNull()
  })
})

describe('balances', () => {
  it('lists each currency as a positive amount and tells who owes whom', () => {
    const owed = [
      { currency: 'DOP', cents: 400000 },
      { currency: 'USD', cents: 0 },
    ]
    expect(balanceLines(owed)).toEqual(['RD$ 4,000'])
    expect(owesMe(owed)).toBe(true)
    expect(balanceLines([{ currency: 'USD', cents: -2000 }])).toEqual(['US$ 20.00'])
    expect(owesMe([{ currency: 'USD', cents: -2000 }])).toBe(false)
  })
})
