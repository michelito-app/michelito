import { describe, expect, it } from 'vitest'
import { upcomingAmount } from './upcomingAmount'

describe('upcomingAmount', () => {
  it('a scheduled cash payment is spending: no sign', () => {
    expect(upcomingAmount({ key: 'cash|3', amount: '−RD$ 1,500' })).toEqual({ text: 'RD$ 1,500', income: false })
  })

  it('a scheduled cash collection is income: «+»', () => {
    expect(upcomingAmount({ key: 'cash|4', amount: '+RD$ 2,000' })).toEqual({ text: '+RD$ 2,000', income: true })
  })

  it('a recurring charge is spending; a recurring credit (negative) is income', () => {
    expect(upcomingAmount({ key: 'recurring|NETFLIX|USD', amount: 'US$ 11.99' })).toEqual({
      text: 'US$ 11.99',
      income: false,
    })
    expect(upcomingAmount({ key: 'recurring|SALARIO|DOP', amount: '−RD$ 50,000' })).toEqual({
      text: '+RD$ 50,000',
      income: true,
    })
  })

  it('an unknown source keeps its text, without a sign for spending', () => {
    expect(upcomingAmount({ key: 'other|1', amount: '−RD$ 10' })).toEqual({ text: 'RD$ 10', income: false })
    expect(upcomingAmount({ key: 'other|1', amount: 'RD$ 10' })).toEqual({ text: 'RD$ 10', income: false })
  })
})
