import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { ApiError, type NearAlert } from './api'
import { alertAmountText, alertDifference, linkError, nearQuestion, signedExactMoney } from './near'

const ALERT: NearAlert = {
  fingerprint: 'alert-1',
  day: '2026-02-05',
  merchant: 'MADE-UP SHOP',
  amount_cents: 900_00,
  currency: 'DOP',
}

describe('signedExactMoney', () => {
  it('gives the difference to the cent with its sign and currency', () => {
    expect(signedExactMoney(250_00, 'DOP')).toBe('+RD$ 250.00')
    expect(signedExactMoney(-401_30, 'DOP')).toBe('−RD$ 401.30')
    expect(signedExactMoney(-4_30, 'USD')).toBe('−US$ 4.30')
    expect(signedExactMoney(1_250_03, 'DOP')).toBe('+RD$ 1,250.03')
  })

  it('has no sign for no difference', () => {
    expect(signedExactMoney(0, 'DOP')).toBe('RD$ 0.00')
  })
})

describe('alertAmountText', () => {
  it('is short in RD$ and to the cent in US$', () => {
    expect(alertAmountText(ALERT)).toBe('RD$ 900')
    expect(alertAmountText({ amount_cents: 11_99, currency: 'USD' })).toBe('US$ 11.99')
  })
})

describe('alertDifference', () => {
  it('is the row minus the alert, whatever the row sign', () => {
    expect(alertDifference({ amount_cents: 1150_00 }, ALERT)).toBe(250_00)
    expect(alertDifference({ amount_cents: -498_70 }, ALERT)).toBe(-401_30)
  })
})

describe('nearQuestion', () => {
  it('asks about the alert with its amount, or nothing', () => {
    expect(nearQuestion({ near_alert: ALERT })).toBe(t('transactions.question.nearAlert', { amount: 'RD$ 900' }))
    expect(nearQuestion({ near_alert: null })).toBeNull()
    expect(nearQuestion({})).toBeNull()
  })
})

describe('linkError', () => {
  it('says in words that the row is gone on a conflict', () => {
    const gone = linkError(new ApiError(409, 'not near'))
    expect(gone).toBeInstanceOf(Error)
    expect((gone as Error).message).toBe(t('review.near.gone'))
  })

  it('leaves any other error as it came', () => {
    const missing = new ApiError(404, 'unknown')
    expect(linkError(missing)).toBe(missing)
    const offline = new TypeError('Failed to fetch')
    expect(linkError(offline)).toBe(offline)
  })
})
