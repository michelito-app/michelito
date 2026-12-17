import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { shortAccountLabel } from './accounts'
import { shortDay } from './months'
import type { RecurringItem, ReviewItem } from './api'
import { formatDop } from './money'
import {
  amountText,
  asSentence,
  findPriceChange,
  hasSpecialActions,
  headlineSub,
  headlineText,
  KIND_TONES,
  whySentence,
  cardTitle,
  exchangeHint,
  itemHref,
  itemKey,
  markChangesTotals,
  itemTitle,
  KIND_LABELS,
  mainAmountText,
  metaText,
  openLabel,
  originalAmountText,
  REVIEW_KINDS,
  reviewedLabel,
  reviewPath,
} from './review'

const TRANSFER: ReviewItem = {
  kind: 'large_third_party',
  fingerprint: 'a/b c',
  day: '2026-02-13',
  month: '2026-02',
  merchant: 'TRANSFERENCIA A PERSONA',
  description: 'TRANSFERENCIA A PERSONA FICTICIA',
  account_label: 'FICTICIO Cuenta corriente 777-0', // spanish-data
  amount_cents: 100_000,
  currency: 'USD',
  amount_dop_cents: 6_370_000,
  reason: 'Third-party transfer of RD$ 63,700',
  reviewed: false,
}

describe('to review', () => {
  it('title and kinds', () => {
    expect(cardTitle(3)).toBe(t('review.cardTitle', { count: 3 }))
    expect(cardTitle(3)).toBe('Para revisar (3)') // spanish-ui
    expect(REVIEW_KINDS).toEqual([
      'one_off',
      'unusual_income',
      'large_third_party',
      'duplicate',
      'price_up',
      'possible_contribution',
      'possible_return',
      'possible_rule',
      'possible_reserve',
      'possible_payment',
      'possible_cover',
      'unconfirmed',
      'reversal',
      'possible_receipt',
      'installment_off_script',
      'loan_difference',
      'possible_reversal',
    ])
    expect(KIND_LABELS.duplicate).toBe(t('review.kind.duplicate'))
  })

  it('amount in RD$ and, if it was in dollars, the original too', () => {
    expect(amountText(TRANSFER)).toBe('RD$ 63,700 · US$ 1,000.00')
    expect(amountText({ ...TRANSFER, amount_dop_cents: null })).toBe('US$ 1,000.00')
    expect(amountText({ ...TRANSFER, currency: 'DOP', amount_cents: 500_000 })).toBe('RD$ 5,000')
  })

  it('in the short row: RD$ on top and the original US$ apart', () => {
    expect(mainAmountText(TRANSFER)).toBe('RD$ 63,700')
    expect(originalAmountText(TRANSFER)).toBe('US$ 1,000.00')
    expect(mainAmountText({ ...TRANSFER, amount_dop_cents: null })).toBe('US$ 1,000.00')
    expect(originalAmountText({ ...TRANSFER, amount_dop_cents: null })).toBeNull()
    const dop = { ...TRANSFER, currency: 'DOP', amount_cents: 500_000 }
    expect(mainAmountText(dop)).toBe('RD$ 5,000')
    expect(originalAmountText(dop)).toBeNull()
  })

  it('date and short account', () => {
    expect(metaText(TRANSFER)).toBe(
      `${shortDay('2026-02-13')} · ${shortAccountLabel(TRANSFER.account_label)}`,
    )
    expect(metaText(TRANSFER)).toBe('13 feb · Corriente ···7770') // spanish-ui
    expect(openLabel(TRANSFER)).toBe(
      t('review.openLabel', {
        merchant: 'TRANSFERENCIA A PERSONA',
        amount: 'RD$ 63,700 · US$ 1,000.00',
        day: shortDay('2026-02-13'),
        account: TRANSFER.account_label,
      }),
    )
  })

  it('links and paths', () => {
    expect(itemHref(TRANSFER, ['k'])).toBe('/transactions?month=2026-02&tx=a%2Fb+c&accounts=k')
    expect(reviewPath('duplicate', 'a/b c')).toBe('/api/review/duplicate/a%2Fb%20c')
    expect(itemKey(TRANSFER)).toBe('large_third_party:a/b c')
  })

  it('the button of a one-off expense is "Not one-off"', () => {
    const merchant = 'TRANSFERENCIA A PERSONA'
    expect(reviewedLabel(TRANSFER)).toBe(t('review.reviewedLabel', { merchant }))
    expect(reviewedLabel({ ...TRANSFER, kind: 'one_off' })).toBe(
      t('review.notOneOffLabel', { merchant }),
    )
    expect(reviewedLabel({ ...TRANSFER, kind: 'possible_rule' })).toBe(
      t('review.dismissRuleLabel', { merchant }),
    )
  })
})

describe('the currency exchange hint', () => {
  const INCOME: ReviewItem = {
    ...TRANSFER,
    kind: 'unusual_income',
    fingerprint: 'income',
    day: '2026-02-12',
    merchant: 'DEPOSITO CAMBIO',
    amount_cents: 6_370_000,
    currency: 'DOP',
    reason: 'new counterpart',
    exchange_with: {
      fingerprint: 'a/b c',
      day: '2026-02-13',
      merchant: 'TRANSFERENCIA A PERSONA',
      account_label: 'FICTICIO Cuenta corriente 777-0', // spanish-data
      amount_cents: 100_000,
      currency: 'USD',
    },
    exchange_rate: '63.7000',
  }

  it('names the outgoing leg, its day, its account and the rate', () => {
    expect(exchangeHint(INCOME)).toBe(
      t('review.why.exchangeHint', {
        day: shortDay('2026-02-13'),
        amount: 'US$ 1,000.00',
        account: shortAccountLabel('FICTICIO Cuenta corriente 777-0'), // spanish-data
        rate: '63.70',
      }),
    )
  })

  it('says nothing without a pair, without a rate or on another kind', () => {
    expect(exchangeHint({ ...INCOME, exchange_with: null })).toBeNull()
    expect(exchangeHint({ ...INCOME, exchange_with: undefined, exchange_rate: undefined })).toBeNull()
    expect(exchangeHint({ ...INCOME, exchange_rate: null })).toBeNull()
    expect(exchangeHint({ ...INCOME, kind: 'large_third_party' })).toBeNull()
  })
})

describe('the calm review screen', () => {
  const PRICE_UP: ReviewItem = {
    ...TRANSFER,
    kind: 'price_up',
    day: '2026-02-05',
    merchant: 'STREAMING',
    amount_cents: 1199,
    amount_dop_cents: 76_376,
    reason: 'went up',
  }
  const SERIES = {
    merchant: 'STREAMING',
    members: ['STREAMING'],
    cadence: 'monthly',
    currency: 'USD',
    price_change: { before_cents: 999, after_cents: 1199, day: '2026-02-05' },
  } as unknown as RecurringItem

  it('turns the server reason into a whole sentence', () => {
    expect(asSentence('categoría poco usada · comercio nuevo')).toBe('Categoría poco usada, comercio nuevo.') // spanish-data
    expect(asSentence('¿Es otro aporte?')).toBe('¿Es otro aporte?') // spanish-data
    expect(asSentence('  ')).toBe('')
  })

  it('a one-off says what saying yes does', () => {
    const item = { ...TRANSFER, kind: 'one_off' as const, reason: 'comercio nuevo' } // spanish-data
    expect(whySentence(item)).toBe(`Comercio nuevo. ${t('review.why.oneOffTail')}`) // spanish-data
  })

  it('a price rise says what it costs a year at the month rate', () => {
    expect(findPriceChange(PRICE_UP, [SERIES])).toBe(SERIES)
    expect(findPriceChange({ ...PRICE_UP, day: '2026-02-06' }, [SERIES])).toBeNull()
    expect(findPriceChange(TRANSFER, [SERIES])).toBeNull()
    // 2.00 × 12 × (763.76 / 11.99) = RD$ 1,529
    expect(whySentence(PRICE_UP, SERIES)).toBe(
      t('review.why.priceUpMonthly', { before: 'US$ 9.99', after: 'US$ 11.99', yearly: formatDop(152_880) }),
    )
  })

  it('a yearly price rise, or one without a rate, keeps to what is known', () => {
    const yearly = { ...SERIES, cadence: 'yearly', currency: 'DOP' } as RecurringItem
    const dop = { ...PRICE_UP, currency: 'DOP', amount_cents: 1199, amount_dop_cents: 1199 }
    expect(whySentence(dop, yearly)).toBe(
      t('review.why.priceUpYearly', { before: formatDop(999), after: formatDop(1199), yearly: formatDop(200) }),
    )
    const noRate = { ...PRICE_UP, amount_dop_cents: null }
    expect(whySentence(noRate, SERIES)).toContain('US$ 24.00')
    expect(whySentence(PRICE_UP, null)).toBe('Went up.')
  })

  it('headline and its sub-line, with and without items', () => {
    expect(headlineText(4, '2026-02')).toBe('4 cosas esperan tu visto bueno.') // spanish-ui
    expect(headlineText(1, '2026-02')).toBe('Una cosa espera tu visto bueno.') // spanish-ui
    expect(headlineText(0, '2026-02')).toBe('Nada que revisar en febrero.') // spanish-ui
    expect(headlineSub(2, '2026-02')).toContain('febrero') // spanish-ui
    expect(headlineSub(0, '2026-02')).toBe(t('review.headline.emptySub'))
  })

  it('tones and special answers', () => {
    expect(KIND_TONES.one_off).toBe('watch')
    expect(KIND_TONES.large_third_party).toBe('watch')
    expect(KIND_TONES.unusual_income).toBe('new')
    expect(KIND_TONES.price_up).toBe('neutral')
    expect(hasSpecialActions(TRANSFER)).toBe(false)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'unconfirmed' })).toBe(true)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'reversal' })).toBe(false)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'reversal', provisional: true })).toBe(true)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'possible_rule', category_id: 3 })).toBe(true)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'possible_contribution' })).toBe(false)
    expect(hasSpecialActions({ ...TRANSFER, kind: 'possible_reversal', provisional: true })).toBe(true)
  })
})

describe('an unconfirmed voucher', () => {
  const unconfirmed: ReviewItem = {
    ...TRANSFER,
    kind: 'unconfirmed',
    merchant: 'FAKE PERSON',
    currency: 'DOP',
    voucher_mode: 'out',
  }

  it('is headed by its direction and who', () => {
    expect(itemTitle(unconfirmed)).toBe(t('vouchers.review.out', { name: 'Fake Person' }))
    expect(itemTitle({ ...unconfirmed, voucher_mode: 'in' })).toBe(
      t('vouchers.review.in', { name: 'Fake Person' }),
    )
    expect(itemTitle({ ...unconfirmed, voucher_mode: 'own' })).toBe(t('vouchers.review.own'))
  })

  it('names its buttons with the same title', () => {
    const title = t('vouchers.review.out', { name: 'Fake Person' })
    expect(reviewedLabel(unconfirmed)).toBe(t('review.reviewedLabel', { merchant: title }))
  })

  it('a card provisional keeps the merchant', () => {
    expect(itemTitle({ ...unconfirmed, voucher_mode: null })).toBe('Fake Person')
    expect(itemTitle(TRANSFER)).toBe('Transferencia a Persona') // spanish-data
  })
})

describe('what a review mark changes', () => {
  it('changes the totals for a provisional kept or un-kept (it may count again)', () => {
    expect(markChangesTotals('unconfirmed')).toBe(true)
    expect(markChangesTotals('reversal')).toBe(true)
  })

  it('changes only the review lists and the marks for the other kinds', () => {
    // "No, two purchases" on a possible reversal changes no figure ("Yes" is a provisional decision).
    for (const kind of ['one_off', 'duplicate', 'price_up', 'possible_rule', 'unusual_income', 'possible_reversal'] as const) {
      expect(markChangesTotals(kind)).toBe(false)
    }
  })
})
