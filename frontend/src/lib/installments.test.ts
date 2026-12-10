import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { InstallmentPlan, Tx } from './api'
import {
  canBeInstallment,
  eachLine,
  installmentTag,
  linkedLine,
  ownerLine,
  planOf,
  sharedGroupOf,
  planSummary,
} from './installments'

const TAG = { plan_id: 7, name: 'Phone (Store)', number: 3, count: 6 }

function plan(over: Partial<InstallmentPlan> = {}): InstallmentPlan {
  return {
    id: 7,
    name: 'Phone (Store)',
    account_label: 'VISA ···4242',
    amount_cents: 15_000,
    currency: 'USD',
    count: 6,
    paid: 3,
    remaining_cents: 45_000,
    first_month: '2025-12',
    last_month: '2026-05',
    group_id: null,
    contact_id: null,
    group_name: null,
    contact_name: null,
    receipt_id: null,
    missing: [],
    installments: [],
    next_day: null,
    ...over,
  }
}

describe('row and detail lines', () => {
  it('tags a row of a plan and nothing else', () => {
    expect(installmentTag({ installment: TAG })).toBe('cuota 3/6 · Phone (Store)')
    expect(installmentTag({ installment: null })).toBeNull()
    expect(installmentTag({})).toBeNull()
  })

  it('says which installment it is in the detail', () => {
    expect(linkedLine(TAG)).toBe('Cuota 3 de 6 · Phone (Store)') // spanish-ui
  })
})

describe('planSummary', () => {
  it('counts what is paid, what is left and when it ends', () => {
    expect(planSummary(plan())).toBe('3 de 6 · faltan US$ 450.00 · termina en mayo 2026') // spanish-ui
  })

  it('a plan fully paid says it ended', () => {
    const done = plan({ paid: 6, remaining_cents: 0 })
    expect(planSummary(done)).toBe(t('installments.plan.done', { count: 6, month: 'mayo 2026' })) // spanish-ui
  })

  it('names the installment amount and the card', () => {
    expect(eachLine(plan())).toBe(
      t('installments.plan.each', { amount: 'US$ 150.00', account: 'VISA ···4242' }),
    )
  })

  it("names the person a plan is for, and nobody for the user's own", () => {
    expect(ownerLine(plan())).toBeNull()
    const member = plan({ group_id: 2, contact_id: 5, group_name: 'Home', contact_name: 'Ana' })
    expect(ownerLine(member)).toBe(t('installments.plan.paidBy', { contact: 'Ana' }))
  })

  it('finds the plan of a row among the loaded ones', () => {
    expect(planOf([plan()], 7)?.name).toBe('Phone (Store)')
    expect(planOf([plan()], 8)).toBeNull()
    expect(planOf(undefined, 7)).toBeNull()
    expect(planOf([plan()], undefined)).toBeNull()
  })
})

describe('canBeInstallment', () => {
  const cards = new Set(['visa'])
  const charge = {
    kind: 'expense',
    amount_cents: 15_000,
    account: 'visa',
    installment: null,
    provisional: false,
    link: '',
  } as Tx

  it('offers it on a card charge not in a plan', () => {
    expect(canBeInstallment(charge, cards)).toBe(true)
  })

  it('offers it on a charge already shared, whose own part is zero', () => {
    const shared = { ...charge, amount_cents: 0, gross_cents: 15_000, link: 'shared' } as Tx
    expect(canBeInstallment(shared, cards)).toBe(true)
  })

  it('not on a refund, another account, a non-expense, a provisional, a leg or a planned row', () => {
    expect(canBeInstallment({ ...charge, amount_cents: -15_000 }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, account: 'checking' }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, kind: 'transfer' }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, installment: TAG }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, provisional: true }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, link: 'exchange' }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, link: 'investment' }, cards)).toBe(false)
    expect(canBeInstallment({ ...charge, link: 'shared' }, cards)).toBe(true)
  })
})

describe('sharedGroupOf', () => {
  it('is the group of an expense the user shared, and nothing else', () => {
    const ledger = { group_id: 3, role: 'entry' } as Tx['ledger']
    expect(sharedGroupOf({ ledger })).toBe(3)
    expect(sharedGroupOf({ ledger: { ...ledger!, role: 'payment' } })).toBeNull()
    expect(sharedGroupOf({ ledger: null })).toBeNull()
  })
})
