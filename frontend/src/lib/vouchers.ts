// Transfer vouchers in the interface (pure logic): the form's draft, the request bodies it
// becomes and the lines it shows. The server checks every rule again (web/voucher_routes.py).
import { type MessageKey, t } from '@/i18n'
import type {
  Tx,
  VoucherAccount,
  VoucherBody,
  VoucherCurrency,
  VoucherMode,
  VoucherPatch,
} from './api'
import { parseCents } from './links'

/** What the transfer form holds while it is typed. `account` is always the out leg's account
 * (an own transfer's source) and `toAccount` the in leg's (its target, own transfers only). */
export interface VoucherDraft {
  mode: VoucherMode
  amount: string
  account: string
  toAccount: string
  currency: VoucherCurrency
  day: string
  contactId: number | null
  groupId: number | null
  categoryId: number | null
  reference: string
  note: string
  /** The name the bank shows for the other side (the picked person's); "" leaves the server's. */
  counterparty?: string
}

type Checked<K extends string, T> = { [key in K]: T } | { error: MessageKey }

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DEFAULT_CURRENCY: VoucherCurrency = 'DOP'

/** The currencies a voucher can be recorded in on that account (RD$ when it is unknown). */
export function currenciesOf(account: VoucherAccount | undefined): VoucherCurrency[] {
  return account && account.currencies.length ? account.currencies : [DEFAULT_CURRENCY]
}

/** Where an own transfer from `from` in `currency` can go: the other accounts with it. */
export function targetsFor(
  accounts: readonly VoucherAccount[],
  from: string,
  currency: VoucherCurrency,
): VoucherAccount[] {
  return accounts.filter((a) => a.key !== from && a.currencies.includes(currency))
}

/** A new draft: the first account, its first currency, today, and (own) the first target. */
export function emptyDraft(
  mode: VoucherMode,
  today: string,
  accounts: readonly VoucherAccount[],
): VoucherDraft {
  const first = accounts[0]
  const currency = currenciesOf(first)[0]
  const account = first?.key ?? ''
  return {
    mode,
    amount: '',
    account,
    toAccount: mode === 'own' ? (targetsFor(accounts, account, currency)[0]?.key ?? '') : '',
    currency,
    day: today,
    contactId: null,
    groupId: null,
    categoryId: null,
    reference: '',
    note: '',
    counterparty: '',
  }
}

/** The draft a voucher row is edited from. An own transfer's leg finds the other leg's account
 * by its label; the out leg is the debit (a positive amount). */
export function draftOfTx(tx: Tx, accounts: readonly VoucherAccount[] = []): VoucherDraft {
  const voucher = tx.voucher
  const mode = voucher?.mode ?? (tx.amount_cents < 0 ? 'in' : 'out')
  const other = accounts.find((a) => a.label === voucher?.other_account_label)?.key ?? ''
  const isOutLeg = tx.amount_cents > 0
  return {
    mode,
    amount: (Math.abs(tx.amount_cents) / 100).toFixed(2),
    account: mode === 'own' && !isOutLeg ? other : tx.account,
    toAccount: mode === 'own' ? (isOutLeg ? other : tx.account) : '',
    currency: tx.currency === 'USD' ? 'USD' : 'DOP',
    day: tx.day,
    contactId: null,
    groupId: null,
    categoryId: null,
    reference: voucher?.reference ?? '',
    note: tx.note,
  }
}

/** The fields every write needs, checked: amount, account(s) and day. */
function checkCommon(
  draft: VoucherDraft,
  accounts?: readonly VoucherAccount[],
): Checked<'cents', number> {
  const cents = parseCents(draft.amount)
  if (cents === null) return { error: 'vouchers.form.amountNeeded' }
  if (!draft.account) return { error: 'vouchers.form.accountNeeded' }
  if (draft.mode === 'own') {
    if (!draft.toAccount) return { error: 'vouchers.form.toNeeded' }
    if (draft.toAccount === draft.account) return { error: 'vouchers.form.sameAccount' }
    const target = accounts?.find((a) => a.key === draft.toAccount)
    if (target && !target.currencies.includes(draft.currency)) {
      return { error: 'vouchers.form.sameCurrency' }
    }
  }
  if (!DAY_PATTERN.test(draft.day)) return { error: 'vouchers.form.dayNeeded' }
  return { cents }
}

/** The new voucher's body, or the first rule the draft breaks. An own transfer carries no person,
 * group nor category; a group payment carries no category of its own. With `accounts`, an own
 * transfer's target must have the currency. */
export function bodyOf(
  draft: VoucherDraft,
  accounts?: readonly VoucherAccount[],
): Checked<'body', VoucherBody> {
  const checked = checkCommon(draft, accounts)
  if ('error' in checked) return checked
  const body: VoucherBody = {
    mode: draft.mode,
    account: draft.account,
    day: draft.day,
    amount_cents: checked.cents,
    currency: draft.currency,
  }
  if (draft.mode === 'own') {
    body.to_account = draft.toAccount
  } else {
    const counterparty = draft.counterparty?.trim() ?? ''
    if (counterparty) body.counterparty = counterparty
    if (draft.contactId !== null) body.contact_id = draft.contactId
    if (draft.contactId !== null && draft.groupId !== null) body.group_id = draft.groupId
    else if (draft.categoryId !== null) body.category_id = draft.categoryId
  }
  const reference = draft.reference.trim()
  if (reference) body.reference = reference
  const note = draft.note.trim()
  if (note) body.note = note
  return { body }
}

/** An edit's patch: the accounts, day, amount, currency and reference ("" clears it). */
export function patchOf(
  draft: VoucherDraft,
  accounts?: readonly VoucherAccount[],
): Checked<'patch', VoucherPatch> {
  const checked = checkCommon(draft, accounts)
  if ('error' in checked) return checked
  const patch: VoucherPatch = {
    account: draft.account,
    day: draft.day,
    amount_cents: checked.cents,
    currency: draft.currency,
    reference: draft.reference.trim(),
  }
  if (draft.mode === 'own') patch.to_account = draft.toAccount
  return { patch }
}

/** The line under the form: whose statement confirms it (both legs for an own transfer). */
export function footerLine(draft: VoucherDraft, accounts: readonly VoucherAccount[]): string | null {
  const label = (key: string) => accounts.find((a) => a.key === key)?.label
  const from = label(draft.account)
  if (!from) return null
  if (draft.mode !== 'own') return t('vouchers.form.footer', { account: from })
  const to = label(draft.toAccount)
  return to ? t('vouchers.form.ownFooter', { from, to }) : null
}

/** An own transfer's name as one row: «Checking ··0937 → Savings ··4821». */
export function ownLabel(out: Tx, into: Tx): string {
  return t('vouchers.row.own', { from: out.account_label, to: into.account_label })
}

/** The list with each own transfer as one row: when both legs are listed in the same state, the
 * out leg (the debit) stays, named after both accounts (`own_pair`), and the in leg goes. A leg
 * listed alone (the list filtered by one account), or one whose statement confirmed it while
 * the other still waits for its own, is shown as it is, so the pending leg keeps its mark. */
export function foldOwnPairs(rows: readonly Tx[]): Tx[] {
  const byFingerprint = new Map(rows.map((tx) => [tx.fingerprint, tx]))
  const inLegOf = (tx: Tx): Tx | null => {
    if (tx.voucher?.mode !== 'own' || tx.amount_cents <= 0 || !tx.voucher.pair) return null
    const other = byFingerprint.get(tx.voucher.pair)
    return other && other.voucher?.mode === 'own' && other.provisional === tx.provisional ? other : null
  }
  const dropped = new Set<string>()
  const named = new Map<string, Tx>()
  for (const tx of rows) {
    const into = inLegOf(tx)
    if (!into) continue
    dropped.add(into.fingerprint)
    named.set(tx.fingerprint, { ...tx, own_pair: ownLabel(tx, into) })
  }
  if (dropped.size === 0) return [...rows]
  return rows.filter((tx) => !dropped.has(tx.fingerprint)).map((tx) => named.get(tx.fingerprint) ?? tx)
}

/** The person a confirmed transfer voucher was sent to or came from (the one the user picked or
 * typed): the row keeps that name once its statement confirmed it, as it did while it waited,
 * with the statement's text under it. Null for anything else (an open voucher already goes by
 * that name; an own transfer has no person). */
export function voucherPerson(tx: Tx): string | null {
  const voucher = tx.voucher
  if (!voucher || voucher.state !== 'confirmed' || voucher.mode === 'own') return null
  return voucher.counterparty || null
}

/** The detail's pending line for a voucher: the account whose statement confirms it, or
 * both accounts of an own transfer (from the out one, whichever leg is open). */
export function noteDetail(tx: Tx): string {
  const voucher = tx.voucher
  const other = voucher?.other_account_label
  if (voucher?.mode !== 'own' || !other) {
    return t('vouchers.note.detail', { account: tx.account_label })
  }
  const isOutLeg = tx.amount_cents > 0
  return t('vouchers.note.ownDetail', {
    from: isOutLeg ? tx.account_label : other,
    to: isOutLeg ? other : tx.account_label,
  })
}

/** "Reversed" is offered on a single provisional charge: a folded own transfer shows two legs as
 * one row, and reversing it would only reverse the out leg. */
export function canReverse(tx: Tx): boolean {
  return !tx.own_pair
}
