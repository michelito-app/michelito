// One sign convention for the Summary (critique F13): spending without a sign, income with «+».
import type { UpcomingItem } from './home'

const MINUS = /^[−-]/
const PLUS = /^\+/

export interface UpcomingAmount {
  text: string
  income: boolean
}

/** An upcoming item's amount in the Summary's convention. The sources write it differently:
 * a scheduled cash item carries «−» for a payment and «+» for a collection, while a recurring
 * charge is positive and a recurring credit (money in) negative. */
export function upcomingAmount(item: Pick<UpcomingItem, 'key' | 'amount'>): UpcomingAmount {
  const bare = item.amount.replace(MINUS, '').replace(PLUS, '')
  const income = item.key.startsWith('recurring|')
    ? MINUS.test(item.amount)
    : PLUS.test(item.amount)
  return { text: income ? `+${bare}` : bare, income }
}
