import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import {
  type ImportRow,
  type Proposal,
  type ProposalItem,
  type SharedItem,
  type VoucherItem,
  type VoucherPreview,
  afterLine,
  initialTicks,
  itemChanges,
  kindLine,
  openProposals,
  outcomeLine,
  paymentLine,
  proposalsLine,
  scopeLabel,
  selectableIds,
  sharedHeading,
  sharesLine,
  voucherHeading,
  withChosenFirst,
} from './proposals'
import { formatMoney } from './links'
import type { Entry, Member, Payment } from './sharedApi'

function item(id: number, status: ProposalItem['status']): ProposalItem {
  return {
    id,
    fingerprint: `f${id}`,
    scope: 'transaction',
    reason: '',
    day: '2026-01-15',
    merchant: 'COLMADO INVENTADO',
    description: 'COLMADO INVENTADO',
    amount_cents: 120050,
    currency: 'DOP',
    from_category: 'Supermercado',
    to_category_id: 3,
    to_category: 'Restaurantes',
    status,
    message: '',
    sets_category: true,
    note: null,
    old_note: '',
    one_off: null,
    review_kind: null,
  }
}

function proposal(id: number, status: Proposal['status'], items: ProposalItem[] = []): Proposal {
  return {
    id,
    created_at: '',
    source: 'Claude',
    title: `P${id}`,
    explanation: '',
    status,
    decided_at: null,
    kind: 'category',
    account_label: '',
    items,
    rows: [],
    statement: null,
    shared: [],
  }
}

describe('proposals', () => {
  it('keeps only the open ones', () => {
    expect(openProposals([proposal(1, 'open'), proposal(2, 'applied')]).map((p) => p.id)).toEqual([1])
  })

  it('puts the one the link named first', () => {
    const all = [proposal(1, 'open'), proposal(2, 'open'), proposal(3, 'open')]
    expect(withChosenFirst(all, 2).map((p) => p.id)).toEqual([2, 1, 3])
    expect(withChosenFirst(all, 9).map((p) => p.id)).toEqual([1, 2, 3])
    expect(withChosenFirst(all, null).map((p) => p.id)).toEqual([1, 2, 3])
  })

  it('says what happened to each change', () => {
    const done = proposal(1, 'applied', [item(1, 'applied'), item(2, 'applied'), item(3, 'skipped')])
    expect(outcomeLine(done)).toBe(
      `${t('connector.proposals.outcome.applied', { count: 2 })} · ${t('connector.proposals.outcome.skipped', { count: 1 })}`,
    )
    expect(outcomeLine(proposal(2, 'dismissed'))).toBe(t('connector.proposals.dismissed'))
  })

  it('leaves possible duplicates unticked in an import', () => {
    const row = (id: number, duplicate: string): ImportRow => ({
      id,
      day: '2026-01-15',
      description: 'MADE UP',
      amount_cents: 100,
      currency: 'DOP',
      direction: 'out',
      category: '',
      duplicate_of: duplicate,
      status: 'open',
      message: '',
    })
    const found: Proposal = { ...proposal(1, 'open'), kind: 'cash', rows: [row(1, ''), row(2, 'f9')] }
    expect(initialTicks(found)).toEqual([1])
    expect(selectableIds(found)).toEqual([1, 2])
    expect(kindLine(found)).toBe(t('connector.proposals.kind.cash'))
  })

  it('names the account of a statement import', () => {
    const found: Proposal = { ...proposal(1, 'open'), kind: 'statement', account_label: 'Ahorros ••1111' }
    const done: Proposal = {
      ...found,
      status: 'applied',
      statement: { period_start: null, period_end: '2026-03-31', currencies: ['DOP'], transactions: 1, document_status: 'duplicate', sections: [] },
    }
    expect(outcomeLine(done)).toBe(t('connector.proposals.statementAlready'))
    expect(kindLine(found)).toBe(t('connector.proposals.kind.statement', { account: 'Ahorros ••1111' }))
    expect(initialTicks(found)).toEqual([])
  })
})

describe('proposalsLine', () => {
  it('says nothing without open proposals', () => {
    expect(proposalsLine([])).toBeNull()
  })

  it('names the only one with its kind and leads to it', () => {
    const one = proposal(7, 'open', [item(1, 'open'), item(2, 'open')])
    expect(proposalsLine([one])).toEqual({
      title: 'P7',
      kind: t('connector.proposals.changes', { count: 2 }),
      href: '/review?proposal=7',
    })
  })

  it('counts several and leads to Review', () => {
    expect(proposalsLine([proposal(1, 'open'), proposal(2, 'open')])).toEqual({
      title: t('home.review.proposals', { count: 2 }),
      kind: null,
      href: '/review',
    })
  })
})

describe('itemChanges', () => {
  it('lists only the category for a category change', () => {
    expect(itemChanges(item(1, 'open'))).toEqual([
      { kind: 'category', text: t('connector.proposals.move', { from: 'Supermercado', to: 'Restaurantes' }) },
    ])
  })

  it('shows the note before and after, the one-off and the review with what it does', () => {
    const found: ProposalItem = {
      ...item(1, 'open'),
      sets_category: false,
      to_category_id: null,
      to_category: '',
      note: 'Dinner',
      old_note: 'Mine',
      one_off: true,
      review_kind: 'possible_rule',
    }
    expect(itemChanges(found)).toEqual([
      { kind: 'note', before: 'Mine', after: 'Dinner' },
      { kind: 'oneOff', text: t('connector.proposals.oneOffOn') },
      { kind: 'review', text: t('connector.proposals.review.possibleRule') },
    ])
  })

  it('still reads an old proposal whose review kind is no longer asked', () => {
    const old: ProposalItem = { ...item(1, 'open'), sets_category: false, review_kind: 'possible_reversal' }
    expect(itemChanges(old)).toEqual([{ kind: 'review', text: t('connector.proposals.review.twoPurchases') }])
  })

  it('names a plain review kind and the note that is cleared or unmarked', () => {
    const found: ProposalItem = {
      ...item(1, 'open'),
      sets_category: false,
      to_category_id: null,
      to_category: '',
      note: '',
      old_note: 'Old',
      one_off: false,
      review_kind: 'price_up',
    }
    expect(itemChanges(found)).toEqual([
      { kind: 'note', before: 'Old', after: '' },
      { kind: 'oneOff', text: t('connector.proposals.oneOffOff') },
      { kind: 'review', text: t('connector.proposals.reviewed', { kind: t('review.kind.priceUp') }) },
    ])
  })
})

function sharedItem(id: number, error: string | null = null, status: SharedItem['status'] = 'open'): SharedItem {
  return {
    id,
    reason: 'Rosa paid her half',
    status,
    message: '',
    preview: {
      error,
      group_id: null,
      group_name: 'Cena inventada',
      new_group: true,
      people: [{ contact_id: null, name: 'Rosa Ficticia', new: true, joins: false }],
      entries: [],
      payments: [],
      after: [],
    },
  }
}

function member(cents: number[]): Member {
  return {
    id: 2,
    name: 'Rosa Ficticia',
    is_me: false,
    written_off: false,
    balance: cents.map((c, i) => ({ currency: i === 0 ? 'DOP' : 'USD', cents: c })),
    leftover: [],
    leftover_settled: true,
    total: null,
  }
}

describe('shared proposals', () => {
  const shared: Proposal = { ...proposal(9, 'open'), kind: 'shared', shared: [sharedItem(1), sharedItem(2, 'already in another group')] }

  it('ticks every group that still applies and counts groups', () => {
    expect(selectableIds(shared)).toEqual([1, 2])
    expect(initialTicks(shared)).toEqual([1])
    expect(kindLine(shared)).toBe(t('connector.proposals.kind.shared', { count: 2 }))
  })

  it('counts the outcome of each group', () => {
    const done: Proposal = { ...shared, status: 'applied', shared: [sharedItem(1, null, 'applied'), sharedItem(2, null, 'failed')] }
    expect(outcomeLine(done)).toBe(
      [t('connector.proposals.outcome.applied', { count: 1 }), t('connector.proposals.outcome.failed', { count: 1 })].join(' · '),
    )
  })

  it('names a new group or the existing one', () => {
    const preview = sharedItem(1).preview!
    expect(sharedHeading(preview)).toBe(t('connector.proposals.shared.newGroup', { name: 'Cena inventada' }))
    expect(sharedHeading({ ...preview, new_group: false, group_id: 4 })).toBe(
      t('connector.proposals.shared.inGroup', { name: 'Cena inventada' }),
    )
  })

  it('says everyone’s share, who paid whom and the balance after', () => {
    const entry = {
      currency: 'DOP',
      splits: [
        { contact_id: 1, name: 'me', is_me: true, cents: 100000 },
        { contact_id: 2, name: 'Rosa Ficticia', is_me: false, cents: 100000 },
      ],
    } as Entry
    const share = formatMoney(100000, 'DOP')
    expect(sharesLine(entry)).toBe(`${t('shared.you')} ${share} · Rosa Ficticia ${share}`)
    const paid = { to_me: true, from_name: 'Rosa Ficticia', to_name: 'me', amount_cents: 100000, currency: 'DOP' } as Payment
    expect(paymentLine(paid)).toContain('Rosa Ficticia')
    expect(paymentLine({ ...paid, to_me: false, to_name: 'Ana' })).toContain('Ana')
    expect(afterLine(member([]))).toBe(t('connector.proposals.shared.even', { name: 'Rosa Ficticia' }))
    expect(afterLine(member([50000]))).toContain(t('connector.proposals.shared.owesYou', { name: 'Rosa Ficticia', amount: '' }).trim())
    expect(afterLine(member([-50000]))).not.toContain('-')
  })
})

describe('scopeLabel', () => {
  it('names each scope a category change can have', () => {
    expect(scopeLabel('transaction')).toBe(t('connector.proposals.onlyThis'))
    expect(scopeLabel('merchant')).toBe(t('connector.proposals.rule'))
    expect(scopeLabel('brand')).toBe(t('connector.proposals.brandRule'))
    expect(new Set(['transaction', 'merchant', 'brand'].map((s) => scopeLabel(s as ProposalItem['scope']))).size).toBe(3)
  })
})

describe('voucher proposals', () => {
  const preview = (extra: Partial<VoucherPreview> = {}): VoucherPreview => ({
    mode: 'in',
    account_label: 'Savings ··4821',
    to_account_label: null,
    day: '2026-02-19',
    amount_cents: 250_050,
    currency: 'DOP',
    counterparty: 'Fake Person',
    reference: 'TRF-1',
    group_name: null,
    error: null,
    ...extra,
  })
  const voucher = (id: number, extra: Partial<VoucherItem> = {}): VoucherItem => ({
    id,
    reason: '',
    status: 'open',
    message: '',
    fingerprint: '',
    preview: preview(),
    ...extra,
  })

  it('ticks the vouchers that still fit and counts them', () => {
    const stale = voucher(2, { preview: preview({ error: 'gone' }) })
    const found: Proposal = { ...proposal(1, 'open'), kind: 'voucher', vouchers: [voucher(1), stale] }
    expect(initialTicks(found)).toEqual([1])
    expect(selectableIds(found)).toEqual([1, 2])
    expect(kindLine(found)).toBe(t('vouchers.proposal.kindLine', { count: 2 }))
  })

  it('counts the recorded vouchers once answered', () => {
    const done: Proposal = {
      ...proposal(1, 'applied'),
      kind: 'voucher',
      vouchers: [voucher(1, { status: 'applied' }), voucher(2, { status: 'skipped' })],
    }
    expect(outcomeLine(done)).toBe(
      `${t('connector.proposals.outcome.applied', { count: 1 })} · ${t('connector.proposals.outcome.skipped', { count: 1 })}`,
    )
  })

  it('heads each voucher with its direction, exact amount and who', () => {
    const amount = 'RD$ 2,500.50'
    expect(voucherHeading(preview())).toBe(t('vouchers.proposal.in', { amount, name: 'Fake Person' }))
    expect(voucherHeading(preview({ mode: 'out' }))).toBe(
      t('vouchers.proposal.out', { amount, name: 'Fake Person' }),
    )
    expect(voucherHeading(preview({ mode: 'out', counterparty: ' ' }))).toBe(
      t('vouchers.proposal.outUnnamed', { amount }),
    )
    expect(
      voucherHeading(preview({ mode: 'own', counterparty: '', to_account_label: 'Checking ··0937' })),
    ).toBe(t('vouchers.proposal.own', { amount, from: 'Savings ··4821', to: 'Checking ··0937' }))
    expect(voucherHeading(preview({ mode: 'own', counterparty: '' }))).toBe(
      t('vouchers.proposal.ownUnnamed', { amount }),
    )
  })
})
