import { describe, expect, it } from 'vitest'
import type { BankReversal, Tx } from './api'
import { bankReversalBadge, bankReversalView } from './bankReversal'

function tx(bank_reversal: BankReversal | null): Tx {
  return { fingerprint: 'self', day: '2026-11-12', bank_reversal } as Tx
}

const BACK: BankReversal = {
  role: 'returned',
  fingerprint: 'back fp',
  day: '2026-11-12',
  merchant: 'DEV LBTR',
  account_label: 'Savings',
  amount_cents: -60_000,
  currency: 'USD',
}

const SENT: BankReversal = {
  ...BACK,
  role: 'return_of',
  fingerprint: 'sent',
  day: '2026-10-31',
  merchant: 'LBTR MADE UP',
  amount_cents: 60_000,
}

describe('bankReversalView', () => {
  it('is null for a row that is not half of a pair', () => {
    expect(bankReversalView(tx(null))).toBeNull()
    expect(bankReversalBadge(tx(null))).toBeNull()
  })

  it('on the debit: what came back, when, and the way to the credit', () => {
    const view = bankReversalView(tx(BACK))
    expect(view?.body).toMatch(/US\$\s600\.00/)
    expect(view?.body).toContain('12 de noviembre')
    expect(view?.href).toBe('/transactions?month=2026-11&tx=back+fp')
    expect(bankReversalBadge(tx(BACK))).toBe('Devuelto')
  })

  it('on the credit: the debit it gives back, in that debit’s month', () => {
    const view = bankReversalView(tx(SENT))
    expect(view?.body).toContain('LBTR MADE UP')
    expect(view?.body).toContain('31 de octubre')
    expect(view?.href).toBe('/transactions?month=2026-10&tx=sent')
    expect(view?.title).not.toBe(bankReversalView(tx(BACK))?.title)
    expect(bankReversalBadge(tx(SENT))).toBe('Devolución') // spanish-ui
  })
})
