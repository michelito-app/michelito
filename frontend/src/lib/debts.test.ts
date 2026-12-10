import { describe, expect, it } from 'vitest'
import type { InstallmentPlan, Loan, PlanInstallment, RecurringItem } from './api'
import {
  activeLoans,
  activePlans,
  endsSoon,
  headlineSub,
  headlineTitle,
  installmentsLeft,
  isFewLeft,
  isLoanFinished,
  isPlanFinished,
  loanCaption,
  loanMonthly,
  missingText,
  owedParts,
  monthlyParts,
  planDays,
  planEnds,
  totalText,
  upcoming,
  upcomingLabel,
} from './debts'

/** The server's today in these tests. */
const TODAY = '2026-02-20'

function loan(over: Partial<Loan> = {}): Loan {
  return {
    id: 1,
    name: 'Car loan',
    number: '1234567890',
    currency: 'DOP',
    principal_cents: 60_000_000,
    term: 60,
    start_date: '2025-03-10',
    rate_bp: 1250,
    rates: [],
    installment_cents: 1_420_000,
    installments: [],
    balances: [],
    balance_cents: 35_600_000,
    paid_cents: 24_400_000,
    estimated_cents: 0,
    estimates: [],
    interest_statements_cents: 0,
    interest_estimated_cents: 0,
    installments_left: 25,
    next_due: '2026-02-26',
    next_payment_cents: 1_420_000,
    end_date: '2028-03-10',
    statement_months: 0,
    payments: [],
    differences: [],
    schedule: [],
    ...over,
  }
}

function months(first: string, count: number, paid: number): PlanInstallment[] {
  const year = Number(first.slice(0, 4))
  const month = Number(first.slice(5, 7)) - 1
  return Array.from({ length: count }, (_, index) => {
    const at = new Date(Date.UTC(year, month + index, 1))
    const text = `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`
    return {
      number: index + 1,
      month: text,
      state: index < paid ? 'paid' : 'pending',
      fingerprint: index < paid ? `fp-${index}` : null,
    }
  })
}

function plan(over: Partial<InstallmentPlan> = {}): InstallmentPlan {
  const count = over.count ?? 12
  const paid = over.paid ?? 4
  const first = over.first_month ?? '2025-11'
  const amount = over.amount_cents ?? 450_000
  return {
    id: 7,
    name: 'Made-up Laptop',
    account_label: 'VISA ···4242',
    amount_cents: amount,
    currency: 'DOP',
    count,
    paid,
    remaining_cents: amount * (count - paid),
    first_month: first,
    last_month: '2026-10',
    group_id: null,
    contact_id: null,
    group_name: null,
    contact_name: null,
    receipt_id: null,
    missing: [],
    installments: months(first, count, paid),
    ...over,
  }
}

function item(over: Partial<RecurringItem> = {}): RecurringItem {
  return {
    merchant: 'MADE-UP STORE',
    currency: 'DOP',
    category: 'Shopping',
    group: 'Installments',
    cadence: 'monthly',
    status: 'active',
    typical_cents: 450_000,
    variable: false,
    monthly_cents: 450_000,
    yearly_cents: 5_400_000,
    // A plan's own series is made of the charges it has not linked yet (Recurring leaves the
    // linked ones out): here March, after the four paid ones.
    first_day: '2026-03-03',
    last_day: '2026-03-03',
    charges: 1,
    price_change: null,
    installments_left: 8,
    mark: null,
    charged_after_cancel: false,
    name: 'MADE-UP STORE',
    members: ['MADE-UP STORE'],
    provider: false,
    extras_year_cents: 0,
    group_key: '',
    next_day: '2026-04-03',
    ...over,
  }
}

describe('finished loans and plans', () => {
  it('a plan is finished when every installment is paid', () => {
    expect(isPlanFinished(plan({ count: 6, paid: 6 }))).toBe(true)
    expect(isPlanFinished(plan({ count: 6, paid: 5 }))).toBe(false)
  })

  it('a loan is finished with no installment left or no end', () => {
    expect(isLoanFinished(loan({ installments_left: 0 }))).toBe(true)
    expect(isLoanFinished(loan({ end_date: null }))).toBe(true)
    expect(isLoanFinished(loan())).toBe(false)
  })

  it('splits the active ones off, in order', () => {
    const done = plan({ id: 2, count: 3, paid: 3 })
    const open = plan({ id: 3 })
    expect(activePlans([done, open])).toEqual([open])
    const closed = loan({ id: 9, installments_left: 0 })
    expect(activeLoans([closed, loan()])).toEqual([loan()])
  })

  it('counts the installments left and flags the last two', () => {
    expect(installmentsLeft(plan({ count: 6, paid: 4 }))).toBe(2)
    expect(installmentsLeft(plan({ count: 6, paid: 7 }))).toBe(0)
    expect(isFewLeft(plan({ count: 6, paid: 4 }))).toBe(true)
    expect(isFewLeft(plan({ count: 6, paid: 3 }))).toBe(false)
    expect(isFewLeft(plan({ count: 6, paid: 6 }))).toBe(false)
  })
})

describe('what is owed and paid a month', () => {
  it('adds the loans balance and the plans remaining, per currency', () => {
    const usd = plan({ id: 8, currency: 'USD', amount_cents: 15_000, count: 6, paid: 3 })
    expect(owedParts([loan()], [plan(), usd])).toEqual([
      { currency: 'DOP', cents: 35_600_000 + 3_600_000 },
      { currency: 'USD', cents: 45_000 },
    ])
  })

  it("a loan pays its next payment, else the bank's installment", () => {
    expect(loanMonthly(loan({ next_payment_cents: 1_500_000 }))).toBe(1_500_000)
    expect(loanMonthly(loan({ next_payment_cents: null }))).toBe(1_420_000)
    expect(loanMonthly(loan({ next_payment_cents: null, installment_cents: null }))).toBe(0)
  })

  it('pays each loan and active plan once a month', () => {
    expect(monthlyParts([loan()], [plan(), plan({ id: 9, amount_cents: 195_000 })])).toEqual([
      { currency: 'DOP', cents: 1_420_000 + 450_000 + 195_000 },
    ])
  })

  it('says RD$ alone, or converts US$ at the rate with ≈ in front', () => {
    expect(totalText([{ currency: 'DOP', cents: 41_230_000 }], null)).toBe('RD$ 412,300')
    const mixed = [
      { currency: 'DOP', cents: 100_000 },
      { currency: 'USD', cents: 15_000 },
    ]
    expect(totalText(mixed, '60.00')).toBe('≈\u00a0RD$ 10,000')
  })

  it('never shows an RD$ figure for US$ without a rate', () => {
    const mixed = [
      { currency: 'DOP', cents: 100_000 },
      { currency: 'USD', cents: 15_000 },
    ]
    expect(totalText(mixed, null)).toBe('RD$ 1,000 + US$ 150.00')
    expect(totalText(mixed, 'not a rate')).toBe('RD$ 1,000 + US$ 150.00')
  })
})

describe('the day of a plan comes only from a matching recurring item', () => {
  it('matches an active Installments item in the same currency and amount', () => {
    expect(planDays([plan()], [item()])).toEqual(new Map([[7, '2026-04-03']]))
  })

  it('leaves a plan out when nothing matches', () => {
    expect(planDays([plan()], [item({ typical_cents: 450_001 })]).size).toBe(0)
    expect(planDays([plan()], [item({ currency: 'USD' })]).size).toBe(0)
    expect(planDays([plan()], [item({ group_key: 'subscriptions' })]).size).toBe(0)
    expect(planDays([plan()], [item({ status: 'inactive' })]).size).toBe(0)
    expect(planDays([plan()], [item({ next_day: null })]).size).toBe(0)
  })

  it("needs the item's next day in a month the plan still has to pay", () => {
    expect(planDays([plan()], [item({ next_day: '2026-12-03' })]).size).toBe(0)
    expect(planDays([plan()], [item({ next_day: '2026-01-03' })]).size).toBe(0)
  })

  it("never takes another series' day, such as a loan payment of the same amount", () => {
    // The plan's paid charges are linked, and Recurring leaves linked charges out: a series with
    // a charge in a month the plan has paid, or from before the plan began, is someone else's
    // (a loan payment out of the Loans category with installments left lands in this group too).
    const loanPayment = item({ merchant: 'MADE-UP BANK LOAN', first_day: '2025-06-10', last_day: '2026-03-10' })
    expect(planDays([plan()], [loanPayment]).size).toBe(0)
    const inPaidMonth = item({ first_day: '2026-01-03', last_day: '2026-03-03' })
    expect(planDays([plan()], [inPaidMonth]).size).toBe(0)
    const before = item({ first_day: '2025-10-03', last_day: '2025-10-03' })
    expect(planDays([plan({ paid: 0 })], [before]).size).toBe(0)
  })

  it('leaves out a finished plan', () => {
    expect(planDays([plan({ count: 4, paid: 4 })], [item()]).size).toBe(0)
  })

  it('never guesses between two candidates either way', () => {
    const twin = item({ merchant: 'OTHER STORE', name: 'OTHER STORE', next_day: '2026-04-08' })
    expect(planDays([plan()], [item(), twin]).size).toBe(0)
    expect(planDays([plan(), plan({ id: 8, name: 'Made-up Fridge' })], [item()]).size).toBe(0)
  })
})

describe('coming up', () => {
  it("takes a loan's next due and a matched plan's day, nearest first", () => {
    const tiles = upcoming([loan()], [plan()], [item()], TODAY)
    expect(tiles).toEqual([
      { key: 'loan-1', day: '2026-02-26', name: 'Car loan', cents: 1_420_000, currency: 'DOP' },
      { key: 'plan-7', day: '2026-04-03', name: 'Made-up Laptop', cents: 450_000, currency: 'DOP' },
    ])
  })

  it('leaves out unmatched plans, finished loans and loans without a due day', () => {
    const tiles = upcoming(
      [loan({ id: 2, installments_left: 0 }), loan({ id: 3, next_due: null })],
      [plan()],
      [],
      TODAY,
    )
    expect(tiles).toEqual([])
  })

  it('keeps the three nearest', () => {
    const loans = ['2026-03-04', '2026-02-27', '2026-03-01', '2026-03-09'].map((day, index) =>
      loan({ id: index + 1, next_due: day }),
    )
    expect(upcoming(loans, [], [], TODAY).map((tile) => tile.day)).toEqual([
      '2026-02-27',
      '2026-03-01',
      '2026-03-04',
    ])
  })

  it("leaves out a day already past: it is not coming up", () => {
    const late = loan({ id: 2, name: 'Late loan', next_due: '2026-02-10' })
    expect(upcoming([late, loan()], [], [], TODAY).map((tile) => tile.key)).toEqual(['loan-1'])
    expect(upcoming([loan({ next_due: TODAY })], [], [], TODAY)).toHaveLength(1)
  })

  it("shows nothing until the server's today is known (never the browser's clock)", () => {
    expect(upcoming([loan()], [plan()], [item()], null)).toEqual([])
  })

  it('labels a tile by its weekday this month, else by its month, and by its year a year away', () => {
    expect(upcomingLabel('2026-02-26', TODAY)).toBe('JUE 26')
    expect(upcomingLabel('2026-03-03', TODAY)).toBe('3 MAR')
    expect(upcomingLabel('2027-01-05', '2026-12-20')).toBe('5 ENE')
    expect(upcomingLabel('2027-02-05', TODAY)).toBe('5 FEB 2027')
  })
})

describe('texts', () => {
  it('says what is owed and paid a month', () => {
    expect(headlineTitle([loan()], [plan()], null)).toBe(
      'Debes RD$ 392,000 y pagas RD$ 18,700 al mes.', // spanish-ui
    )
    expect(headlineTitle([], [], null)).toBe('No debes nada en préstamos ni en cuotas.') // spanish-ui
  })

  it('counts the loans and plans and names the next installment', () => {
    const plans = [plan(), plan({ id: 8 }), plan({ id: 9 })]
    expect(headlineSub([loan()], plans, '2026-02-26', TODAY)).toBe(
      'Un préstamo y 3 compras en cuotas. La próxima cuota es el jueves 26 de febrero.', // spanish-ui
    )
    expect(headlineSub([], [plan()], null, TODAY)).toBe('Una compra en cuotas.') // spanish-ui
    expect(headlineSub([loan(), loan({ id: 2 })], [], null, TODAY)).toBe('2 préstamos.') // spanish-ui
  })

  it('gives the next installment its year when it falls in another year', () => {
    expect(headlineSub([loan()], [], '2027-01-05', '2026-12-20')).toBe(
      'Un préstamo. La próxima cuota es el martes 5 de enero de 2027.', // spanish-ui
    )
  })

  it('says when a plan ends soon', () => {
    const last = plan({ id: 3, count: 6, paid: 4, last_month: '2026-04' })
    expect(endsSoon([plan(), last])).toEqual({ count: 1, month: '2026-04' })
    expect(headlineSub([], [plan(), last], '2026-03-03', TODAY)).toBe(
      '2 compras en cuotas. La próxima cuota es el martes 3 de marzo; un plan termina en abril.', // spanish-ui
    )
    expect(headlineSub([], [last, plan({ id: 4, count: 6, paid: 5 })], null, TODAY)).toBe(
      '2 compras en cuotas. 2 planes terminan pronto.', // spanish-ui
    )
  })

  it("describes a loan's rate, installment and end", () => {
    expect(loanCaption(loan())).toBe('12.5 % · cuota de RD$ 14,200 · termina en mar 2028') // spanish-ui
    expect(loanCaption(loan({ next_payment_cents: null, installment_cents: null, end_date: null }))).toBe(
      '12.5 %',
    )
  })

  it("says when a plan ends or ended, with the year", () => {
    expect(planEnds(plan())).toBe('termina en oct 2026') // spanish-ui
    expect(planEnds(plan({ count: 4, paid: 4, last_month: '2026-01' }))).toBe('terminó en ene 2026') // spanish-ui
  })
})

describe('the missing installments warning', () => {
  it('names the month of each installment without its charge', () => {
    expect(missingText(plan({ missing: [2] }))).toBe('Falta el cargo de la cuota de diciembre 2025.') // spanish-ui
    expect(missingText(plan({ missing: [2, 3] }))).toBe(
      'Faltan los cargos de las cuotas de diciembre 2025 y enero 2026.', // spanish-ui
    )
    expect(missingText(plan())).toBeNull()
  })
})
