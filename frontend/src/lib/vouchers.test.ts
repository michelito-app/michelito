import { describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import type { Tx, VoucherAccount } from './api'
import {
  canReverse,
  bodyOf,
  currenciesOf,
  draftOfTx,
  emptyDraft,
  foldOwnPairs,
  footerLine,
  noteDetail,
  ownLabel,
  patchOf,
  targetsFor,
  voucherPerson,
} from './vouchers'

const CHECKING = 'bank:checking-0937'
const SAVINGS = 'bank:savings-4821'
const DOLLARS = 'bank:savings-7710'

const ACCOUNTS: VoucherAccount[] = [
  { key: CHECKING, label: 'Checking ··0937', kind: 'checking', currencies: ['DOP', 'USD'] },
  { key: SAVINGS, label: 'Savings ··4821', kind: 'savings', currencies: ['DOP'] },
  { key: DOLLARS, label: 'Savings ··7710', kind: 'savings', currencies: ['USD'] },
]

describe('bodyOf', () => {
  it('builds an in-voucher body with the group', () => {
    expect(
      bodyOf({
        ...emptyDraft('in', '2026-02-20', ACCOUNTS),
        amount: '2,500.00',
        account: CHECKING,
        contactId: 3,
        groupId: 9,
        reference: ' trf-5821 ',
      }),
    ).toEqual({
      body: {
        mode: 'in',
        account: CHECKING,
        day: '2026-02-20',
        amount_cents: 250000,
        currency: 'DOP',
        contact_id: 3,
        group_id: 9,
        reference: 'trf-5821',
      },
    })
  })

  it('names the picked person as the counterparty', () => {
    const draft = {
      ...emptyDraft('out', '2026-02-20', ACCOUNTS),
      amount: '600',
      contactId: 3,
      counterparty: ' Fake Person ',
    }
    expect(bodyOf(draft)).toMatchObject({ body: { contact_id: 3, counterparty: 'Fake Person' } })
  })

  it('sends no counterparty for an own transfer', () => {
    const draft = {
      ...emptyDraft('own', '2026-02-20', ACCOUNTS),
      amount: '600',
      counterparty: 'Fake Person',
    }
    const result = bodyOf(draft)
    expect('body' in result && 'counterparty' in result.body).toBe(false)
  })

  it('refuses an own transfer to the same account', () => {
    const draft = { ...emptyDraft('own', '2026-02-20', ACCOUNTS), amount: '100', toAccount: CHECKING }
    expect(bodyOf(draft)).toEqual({ error: 'vouchers.form.sameAccount' })
  })

  it('builds an own transfer with both accounts and no person or category', () => {
    const draft = {
      ...emptyDraft('own', '2026-02-20', ACCOUNTS),
      amount: '15,000',
      toAccount: SAVINGS,
      contactId: 3,
      categoryId: 4,
      note: ' moving ',
    }
    expect(bodyOf(draft)).toEqual({
      body: {
        mode: 'own',
        account: CHECKING,
        to_account: SAVINGS,
        day: '2026-02-20',
        amount_cents: 1_500_000,
        currency: 'DOP',
        note: 'moving',
      },
    })
  })

  it('refuses an own transfer whose target lacks the currency', () => {
    const draft = {
      ...emptyDraft('own', '2026-02-20', ACCOUNTS),
      amount: '100',
      currency: 'USD' as const,
      toAccount: SAVINGS,
    }
    expect(bodyOf(draft, ACCOUNTS)).toEqual({ error: 'vouchers.form.sameCurrency' })
  })

  it('drops category when a group is chosen', () => {
    const draft = {
      ...emptyDraft('out', '2026-02-20', ACCOUNTS),
      amount: '600',
      contactId: 3,
      groupId: 9,
      categoryId: 12,
    }
    const result = bodyOf(draft)
    expect(result).toMatchObject({ body: { group_id: 9, contact_id: 3 } })
    expect('body' in result && 'category_id' in result.body).toBe(false)
  })

  it('keeps the category without a group', () => {
    const draft = { ...emptyDraft('out', '2026-02-20', ACCOUNTS), amount: '600', categoryId: 12 }
    expect(bodyOf(draft)).toMatchObject({ body: { category_id: 12 } })
  })

  it('needs an amount', () => {
    expect(bodyOf(emptyDraft('out', '2026-02-20', ACCOUNTS))).toEqual({
      error: 'vouchers.form.amountNeeded',
    })
    expect(bodyOf({ ...emptyDraft('out', '2026-02-20', ACCOUNTS), amount: '0' })).toEqual({
      error: 'vouchers.form.amountNeeded',
    })
  })

  it('needs an account', () => {
    expect(bodyOf({ ...emptyDraft('out', '2026-02-20', []), amount: '10' })).toEqual({
      error: 'vouchers.form.accountNeeded',
    })
  })
})

describe('accounts', () => {
  it('offers only targets with the currency', () => {
    expect(targetsFor(ACCOUNTS, CHECKING, 'USD').map((a) => a.key)).toEqual([DOLLARS])
    expect(targetsFor(ACCOUNTS, CHECKING, 'DOP').map((a) => a.key)).toEqual([SAVINGS])
  })

  it('reads the currencies of an account', () => {
    expect(currenciesOf(ACCOUNTS.find((a) => a.key === CHECKING))).toEqual(['DOP', 'USD'])
    expect(currenciesOf(undefined)).toEqual(['DOP'])
  })

  it('starts an own transfer from the first account to the first target', () => {
    const draft = emptyDraft('own', '2026-02-20', ACCOUNTS)
    expect(draft).toMatchObject({ account: CHECKING, toAccount: SAVINGS, currency: 'DOP' })
  })
})

describe('footerLine', () => {
  it('names the account whose statement confirms it', () => {
    const draft = { ...emptyDraft('in', '2026-02-20', ACCOUNTS), account: SAVINGS }
    expect(footerLine(draft, ACCOUNTS)).toBe(t('vouchers.form.footer', { account: 'Savings ··4821' }))
  })

  it('names both legs of an own transfer', () => {
    const draft = emptyDraft('own', '2026-02-20', ACCOUNTS)
    expect(footerLine(draft, ACCOUNTS)).toContain('Checking ··0937')
    expect(footerLine(draft, ACCOUNTS)).toContain('Savings ··4821')
  })

  it('says nothing without an account', () => {
    expect(footerLine(emptyDraft('out', '2026-02-20', []), [])).toBeNull()
  })
})

describe('editing', () => {
  const base = {
    fingerprint: 'alert-7',
    day: '2026-02-14',
    account: SAVINGS,
    account_label: 'Savings ··4821',
    amount_cents: -1_500_000,
    currency: 'DOP',
    note: '',
  }

  it('reads the out and in accounts of an own leg, whichever leg it is', () => {
    const inLeg = {
      ...base,
      voucher: {
        mode: 'own',
        state: 'open',
        pair: 'alert-6',
        reference: 'TRF-1',
        counterparty: '',
        account_label: 'Savings ··4821',
        other_account_label: 'Checking ··0937',
      },
    } as unknown as Tx
    expect(draftOfTx(inLeg, ACCOUNTS)).toMatchObject({
      mode: 'own',
      account: CHECKING,
      toAccount: SAVINGS,
      amount: '15000.00',
      day: '2026-02-14',
      reference: 'TRF-1',
    })
  })

  it('patches a received voucher through its own account, clearing the reference', () => {
    const received = {
      ...base,
      amount_cents: -250_000,
      voucher: {
        mode: 'in',
        state: 'open',
        pair: null,
        reference: 'TRF-2',
        counterparty: 'Fake Person',
        account_label: 'Savings ··4821',
        other_account_label: null,
      },
    } as unknown as Tx
    const draft = { ...draftOfTx(received, ACCOUNTS), reference: ' ' }
    expect(patchOf(draft)).toEqual({
      patch: {
        account: SAVINGS,
        day: '2026-02-14',
        amount_cents: 250_000,
        currency: 'DOP',
        reference: '',
      },
    })
  })
})

describe('own pairs in the list', () => {
  const tag = (pair: string | null, account: string, other: string) => ({
    mode: 'own' as const,
    state: 'open' as const,
    pair,
    reference: null,
    counterparty: '',
    account_label: account,
    other_account_label: other,
  })
  const row = (fingerprint: string, amount: number, extra: Partial<Tx>) =>
    ({
      fingerprint,
      day: '2026-02-14',
      merchant: 'TRANSFER',
      amount_cents: amount,
      currency: 'DOP',
      provisional: true,
      voucher: null,
      ...extra,
    }) as unknown as Tx
  const out = row('alert-6', 1_500_000, {
    account_label: 'Checking ··0937',
    voucher: tag('alert-7', 'Checking ··0937', 'Savings ··4821'),
  })
  const into = row('alert-7', -1_500_000, {
    account_label: 'Savings ··4821',
    voucher: tag('alert-6', 'Savings ··4821', 'Checking ··0937'),
  })
  const card = row('alert-9', 84_000, { account_label: 'Visa ··1102' })
  const confirmed = (tx: Tx): Tx => ({
    ...tx,
    provisional: false,
    voucher: tx.voucher && { ...tx.voucher, state: 'confirmed' },
  })

  it('keeps the out leg, named after both accounts, when both legs are listed', () => {
    const folded = foldOwnPairs([into, card, out])
    expect(folded.map((tx) => tx.fingerprint)).toEqual(['alert-9', 'alert-6'])
    expect(folded[1].own_pair).toBe('Checking ··0937 → Savings ··4821')
  })

  it('shows a leg alone as it is (the list filtered by one account)', () => {
    expect(foldOwnPairs([into])).toEqual([into])
    expect(foldOwnPairs([out])).toEqual([out])
  })

  it('keeps both legs apart while only one of them is confirmed, so the pending one shows', () => {
    expect(foldOwnPairs([into, confirmed(out)])).toEqual([into, confirmed(out)])
    expect(foldOwnPairs([confirmed(into), out])).toEqual([confirmed(into), out])
  })

  it('folds a pair both of whose statements confirmed it', () => {
    const folded = foldOwnPairs([confirmed(into), confirmed(out)])
    expect(folded.map((tx) => [tx.fingerprint, tx.own_pair])).toEqual([
      ['alert-6', 'Checking ··0937 → Savings ··4821'],
    ])
  })

  it('never folds a card provisional', () => {
    expect(foldOwnPairs([card])).toEqual([card])
  })

  it('the detail note names both accounts of an own leg, from the out one', () => {
    const both = t('vouchers.note.ownDetail', { from: 'Checking ··0937', to: 'Savings ··4821' })
    expect(noteDetail(out)).toBe(both)
    expect(noteDetail(into)).toBe(both)
    const received = row('alert-3', -50_000, {
      account_label: 'Savings ··4821',
      voucher: { ...tag(null, 'Savings ··4821', ''), mode: 'in' },
    })
    expect(noteDetail(received)).toBe(t('vouchers.note.detail', { account: 'Savings ··4821' }))
  })

  it('names the pair from the out account to the in account', () => {
    expect(ownLabel(out, into)).toBe('Checking ··0937 → Savings ··4821')
  })
})

describe('voucherPerson', () => {
  const sent = (state: 'open' | 'confirmed', counterparty: string, mode: 'out' | 'own' = 'out') =>
    ({
      fingerprint: 'alert-4',
      merchant: state === 'open' ? counterparty || 'Transferencia' : 'TRANSF A 809 FICTICIO',
      provisional: state === 'open',
      voucher: {
        mode,
        state,
        pair: null,
        reference: null,
        counterparty,
        account_label: 'Checking ··0937',
        other_account_label: null,
      },
    }) as unknown as Tx

  it('names a confirmed voucher after the person the user picked', () => {
    expect(voucherPerson(sent('confirmed', 'Pedro Ficticio'))).toBe('Pedro Ficticio')
  })

  it('leaves the rest to their merchant', () => {
    expect(voucherPerson(sent('open', 'Pedro Ficticio'))).toBeNull()
    expect(voucherPerson(sent('confirmed', ''))).toBeNull()
    expect(voucherPerson(sent('confirmed', '', 'own'))).toBeNull()
    expect(voucherPerson({ ...sent('open', ''), voucher: null } as Tx)).toBeNull()
  })
})

describe('canReverse', () => {
  it('is not offered on a folded own transfer', () => {
    expect(canReverse({ fingerprint: 'alert-5', own_pair: 'A → B' } as unknown as Tx)).toBe(false)
    expect(canReverse({ fingerprint: 'alert-6' } as unknown as Tx)).toBe(true)
  })
})
