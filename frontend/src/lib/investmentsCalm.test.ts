import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Investment, InvestmentList, Rate } from './api'
import {
  cardCaption,
  cardFigures,
  investedHeadline,
  investmentGroups,
  keepTogether,
  lastPaymentDay,
  lastPaymentText,
  remainingText,
  segmentLabel,
  toComeBackText,
  withWhomText,
  yearReturns,
} from './investmentsCalm'
import { isWrittenOff } from './investments'
import { NBSP } from './money'

// Made-up investments: a certificate in RD$, a fund in US$ and a loan already paid back.
function investment(overrides: Partial<Investment> = {}): Investment {
  return {
    id: 1,
    title: 'Made-up certificate',
    name: 'Made-up certificate',
    with_whom: 'Made-up Bank',
    status: 'active',
    currency: 'DOP',
    first_fingerprint: 'c1',
    pending_cents: 40_000_000,
    written_off: false,
    first_day: '2026-03-04',
    last_activity: '2026-12-01',
    last_credit: '2026-12-01',
    contributed_cents: 40_000_000,
    capital_returned_cents: 0,
    returns_cents: 2_850_000,
    excess_cents: 0,
    annual_rate: 0.095,
    pending_dop_cents: 40_000_000,
    unconverted_count: 0,
    entries: [],
    ...overrides,
  }
}

const fund = investment({
  id: 2,
  title: 'Dollar fund',
  name: 'Dollar fund',
  with_whom: 'Made-up Broker',
  currency: 'USD',
  pending_cents: 150_000,
  contributed_cents: 150_000,
  returns_cents: 9_500,
  annual_rate: 0.063,
  pending_dop_cents: 9_000_000,
  last_credit: '2026-11-20',
})
const paidBack = investment({
  id: 3,
  title: 'Loan to Zoë',
  name: 'Loan to Zoë',
  with_whom: 'Zoë',
  status: 'closed',
  pending_cents: 0,
  pending_dop_cents: 0,
  capital_returned_cents: 5_000_000,
  last_credit: '2026-12-08',
})
const lost = investment({
  id: 4,
  title: 'Crypto',
  name: 'Crypto',
  with_whom: '',
  status: 'written_off',
  written_off: true,
  last_credit: null,
  returns_cents: 0,
  annual_rate: null,
})

const DECEMBER_RATE: Rate = { value: '60.00', month_used: '2026-12', source: 'made-up' }

function list(overrides: Partial<InvestmentList> = {}): InvestmentList {
  return {
    pending_dop_cents: 65_000_000,
    returns_year_dop_cents: 4_860_000,
    year: 2026,
    active_count: 2,
    unconverted: { pending_usd_cents: 0, returns_usd_cents: 0 },
    rate: DECEMBER_RATE,
    investments: [investment(), fund, paidBack, lost],
    ...overrides,
  }
}

const together = (text: string) => keepTogether(text)

describe('the headline', () => {
  it('says what is invested, in RD$ and the US$ that have no rate apart', () => {
    expect(investedHeadline(list())).toBe(
      t('investments.calm.headline', { amount: together('RD$ 650,000') }),
    )
    expect(
      investedHeadline(list({ unconverted: { pending_usd_cents: 150_000, returns_usd_cents: 0 } })),
    ).toBe(
      t('investments.calm.headline', {
        amount: t('investments.calm.both', { dop: together('RD$ 650,000'), usd: together('US$ 1,500.00') }),
      }),
    )
    expect(
      investedHeadline(
        list({ pending_dop_cents: 0, unconverted: { pending_usd_cents: 150_000, returns_usd_cents: 0 } }),
      ),
    ).toBe(t('investments.calm.headline', { amount: together('US$ 1,500.00') }))
    expect(investedHeadline(list({ pending_dop_cents: 0, active_count: 0 }))).toBe(
      t('investments.calm.headlineNone'),
    )
  })

  it('keeps every amount on one line', () => {
    expect(keepTogether('RD$ 1,200 y US$ 5.00')).toBe(`RD$${NBSP}1,200 y US$${NBSP}5.00`)
  })

  it('the year’s returns, with the US$ without a rate apart; null when nothing came', () => {
    expect(yearReturns(list())).toBe(together('RD$ 48,600'))
    expect(yearReturns(list({ unconverted: { pending_usd_cents: 0, returns_usd_cents: 9_500 } }))).toBe(
      t('investments.calm.both', { dop: together('RD$ 48,600'), usd: together('US$ 95.00') }),
    )
    expect(
      yearReturns(
        list({ returns_year_dop_cents: 0, unconverted: { pending_usd_cents: 0, returns_usd_cents: 9_500 } }),
      ),
    ).toBe(together('US$ 95.00'))
    expect(yearReturns(list({ returns_year_dop_cents: 0 }))).toBeNull()
  })

  it('the last payment is the newest among the active ones only', () => {
    // The closed loan's payment on 8 Dec is newer, but nothing more comes from it.
    expect(lastPaymentDay(list().investments)).toBe('2026-12-01')
    expect(lastPaymentDay([paidBack, lost])).toBeNull()
    expect(lastPaymentDay([investment({ last_credit: null })])).toBeNull()
  })

  it('counts the days to the server’s today', () => {
    expect(lastPaymentText('2026-12-01', '2026-12-10')).toBe(t('investments.calm.lastDays', { count: 9 }))
    expect(lastPaymentText('2026-12-09', '2026-12-10')).toBe(t('investments.calm.lastDays', { count: 1 }))
    expect(lastPaymentText('2026-12-10', '2026-12-10')).toBe(t('investments.calm.lastToday'))
    // A payment dated after today (a clock behind) reads as today, never "in -2 days".
    expect(lastPaymentText('2026-12-12', '2026-12-10')).toBe(t('investments.calm.lastToday'))
  })
})

describe('the segments and the groups', () => {
  it('Active and Closed carry their count; All does not', () => {
    const counts = { active: 3, closed: 1, all: 4 }
    expect(segmentLabel('active', counts)).toBe(
      t('investments.calm.segment', { label: t('investments.chip.active'), count: 3 }),
    )
    expect(segmentLabel('closed', counts)).toBe(
      t('investments.calm.segment', { label: t('investments.chip.closed'), count: 1 }),
    )
    expect(segmentLabel('all', counts)).toBe(t('investments.chip.all'))
  })

  it('splits what is shown into active and closed (written off with the closed), dropping empty ones', () => {
    const groups = investmentGroups([investment(), paidBack, fund, lost])
    expect(groups.map((g) => [g.key, g.investments.map((i) => i.id)])).toEqual([
      ['active', [1, 2]],
      ['closed', [3, 4]],
    ])
    expect(groups.map((g) => g.title)).toEqual([t('investments.chip.active'), t('investments.chip.closed')])
    expect(investmentGroups([paidBack]).map((g) => g.key)).toEqual(['closed'])
    expect(investmentGroups([])).toEqual([])
    // Marked written off: with the closed ones whatever its status says.
    const marked = investment({ id: 7, written_off: true })
    expect(investmentGroups([marked]).map((g) => g.key)).toEqual(['closed'])
  })

  it('the active total to come back, ≈ RD$, with the US$ without a rate apart', () => {
    expect(toComeBackText([investment(), fund])).toBe(
      t('investments.calm.toComeBack', { amount: together('RD$ 490,000') }),
    )
    const noRate = { ...fund, pending_dop_cents: null }
    expect(toComeBackText([investment(), noRate])).toBe(
      t('investments.calm.toComeBack', {
        amount: t('investments.calm.both', { dop: together('RD$ 400,000'), usd: together('US$ 1,500.00') }),
      }),
    )
    expect(toComeBackText([noRate])).toBe(
      t('investments.calm.toComeBackExact', { amount: together('US$ 1,500.00') }),
    )
    expect(toComeBackText([])).toBeNull()
  })

  it('never counts a written-off one as capital to come back', () => {
    expect(toComeBackText([investment(), lost])).toBe(
      t('investments.calm.toComeBack', { amount: together('RD$ 400,000') }),
    )
    // Marked written off even if its status says otherwise: nothing is expected from it.
    const marked = investment({ id: 7, written_off: true })
    expect(toComeBackText([investment(), marked])).toBe(
      t('investments.calm.toComeBack', { amount: together('RD$ 400,000') }),
    )
    expect(toComeBackText([lost])).toBeNull()
  })

  it('reads the currency: an RD$ one with no converted figure is still RD$, never US$', () => {
    const unconvertedDop = investment({ pending_dop_cents: null })
    expect(toComeBackText([unconvertedDop])).toBe(
      t('investments.calm.toComeBack', { amount: together('RD$ 400,000') }),
    )
  })

  it('says when the total is only of the ones shown (a search), not of every active one', () => {
    const all = [investment(), fund, paidBack, lost]
    expect(toComeBackText([investment(), fund], all)).toBe(
      t('investments.calm.toComeBack', { amount: together('RD$ 490,000') }),
    )
    expect(toComeBackText([fund], all)).toBe(
      t('investments.calm.toComeBackShown', { amount: together('RD$ 90,000') }),
    )
    const noRate = { ...fund, pending_dop_cents: null }
    expect(toComeBackText([noRate], [investment(), noRate])).toBe(
      t('investments.calm.toComeBackShownExact', { amount: together('US$ 1,500.00') }),
    )
  })
})

describe('an investment’s card', () => {
  it('names with whom only when it is not the title', () => {
    expect(withWhomText(investment())).toBe(t('investments.calm.withWhom', { name: 'Made-up Bank' }))
    expect(withWhomText(investment({ with_whom: 'Made-up certificate' }))).toBeNull()
    expect(withWhomText(lost)).toBeNull()
  })

  it('the capital still to come back, in its currency; none for a closed one', () => {
    expect(remainingText(investment())).toBe('RD$ 400,000')
    expect(remainingText(fund)).toBe('US$ 1,500.00')
    expect(remainingText(paidBack)).toBeNull()
  })

  it('a written-off one says what was lost, never an amount as if it were owed', () => {
    expect(remainingText(lost)).toBe(t('investments.calm.lost', { amount: together('RD$ 400,000') }))
    // Marked written off with nothing left (its capital came back after all): no amount.
    expect(remainingText(investment({ status: 'closed', written_off: true, pending_cents: 0 }))).toBeNull()
  })

  it('knows a written-off one by its mark as well as by its status', () => {
    expect(isWrittenOff(lost)).toBe(true)
    expect(isWrittenOff(investment({ status: 'closed', written_off: true, pending_cents: 0 }))).toBe(true)
    expect(isWrittenOff(investment())).toBe(false)
    expect(isWrittenOff(paidBack)).toBe(false)
  })

  it('three figures in its currency, the rate with one decimal or a dash', () => {
    expect(cardFigures(fund).map((f) => [f.label, f.value])).toEqual([
      [t('investments.calm.figure.contributed'), 'US$ 1,500.00'],
      [t('investments.calm.figure.returns'), 'US$ 95.00'],
      [t('investments.calm.figure.rate'), '6.3 %'],
    ])
    expect(cardFigures(lost)[2]?.value).toBe('—')
  })

  it('the caption: the last payment and since when', () => {
    const context = { rate: DECEMBER_RATE, year: 2026 }
    expect(cardCaption(investment(), context)).toBe(
      t('investments.calm.caption.lastPayment', { day: '1 dic', since: 'mar 2026' }), // spanish-ui
    )
    // A payment from another year carries it.
    expect(cardCaption(investment({ last_credit: '2025-12-29', first_day: '2025-12-02' }), context)).toBe(
      t('investments.calm.caption.lastPayment', { day: '29 dic 2025', since: 'dic 2025' }), // spanish-ui
    )
    expect(cardCaption(lost, context)).toBe(t('investments.calm.caption.noPayments', { since: 'mar 2026' })) // spanish-ui
  })

  it('the caption: the capital that came back, when some did', () => {
    expect(cardCaption(paidBack, { rate: DECEMBER_RATE, year: 2026 })).toBe(
      t('investments.calm.caption.capitalBack', { amount: together('RD$ 50,000') }),
    )
  })

  it('a US$ one: ≈ RD$ at the rate’s month, or says in words that there is no rate', () => {
    expect(cardCaption(fund, { rate: DECEMBER_RATE, year: 2026 })).toBe(
      t('investments.calm.caption.atRate', { amount: together('RD$ 90,000'), month: 'diciembre' }), // spanish-ui
    )
    const older: Rate = { ...DECEMBER_RATE, month_used: '2025-11' }
    expect(cardCaption(fund, { rate: older, year: 2026 })).toBe(
      t('investments.calm.caption.atRate', { amount: together('RD$ 90,000'), month: 'noviembre 2025' }), // spanish-ui
    )
    const unconverted = { ...fund, pending_dop_cents: null }
    const caption = cardCaption(unconverted, { rate: null, year: 2026 })
    expect(caption).toBe(t('investments.calm.caption.noRate'))
    expect(caption).not.toContain('RD$')
  })

  it('a written-off US$ one has no conversion caption: nothing is coming back', () => {
    const lostFund = { ...lost, currency: 'USD', pending_cents: 150_000, pending_dop_cents: 9_000_000 }
    expect(cardCaption(lostFund, { rate: DECEMBER_RATE, year: 2026 })).toBe(
      t('investments.calm.caption.noPayments', { since: 'mar 2026' }), // spanish-ui
    )
    expect(cardCaption({ ...lostFund, pending_dop_cents: null }, { rate: null, year: 2026 })).toBe(
      t('investments.calm.caption.noPayments', { since: 'mar 2026' }), // spanish-ui
    )
  })

  it('a US$ one with nothing left to come back falls back to its payments', () => {
    const done = { ...fund, status: 'closed' as const, pending_cents: 0, pending_dop_cents: 0 }
    expect(cardCaption(done, { rate: DECEMBER_RATE, year: 2026 })).toBe(
      t('investments.calm.caption.lastPayment', { day: '20 nov', since: 'mar 2026' }), // spanish-ui
    )
  })
})
