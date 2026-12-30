// AI proposals in Review (src/michelito/web/proposal_routes.py): batches of category changes an
// AI connector sent, which the person applies (all or some) or dismisses. Their texts come from
// the AI: shown as plain text, never as markup. Pure helpers apart from the calls.
import { type Dispatch, type SetStateAction, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { type ReviewKind, request } from '@/lib/api'
import type { LogEntry } from '@/lib/log'
import { formatMoney } from '@/lib/links'
import { formatExactMoney } from '@/lib/money'
import { KIND_LABELS } from '@/lib/review'
import type { Entry, Member, Payment } from '@/lib/sharedApi'

export const proposalsKey = ['proposals'] as const

export type ItemStatus = 'open' | 'applied' | 'skipped' | 'failed'

export interface ProposalItem {
  id: number
  fingerprint: string
  scope: 'transaction' | 'merchant' | 'brand'
  reason: string
  day: string
  merchant: string
  description: string
  amount_cents: number
  currency: string
  from_category: string
  to_category_id: number | null // null: the item leaves the category alone
  to_category: string
  status: ItemStatus
  message: string
  sets_category: boolean
  note: string | null // the note it sets ('' clears it; null leaves it)
  old_note: string // the transaction's note when it was proposed
  one_off: boolean | null
  // The review kind it marks as reviewed; old proposals may carry one that is no longer asked.
  review_kind: ReviewKind | RetiredReviewKind | null
}

/** A loose row of an import (provisional charges or cash). */
export interface ImportRow {
  id: number
  day: string
  description: string
  amount_cents: number
  currency: string
  direction: 'out' | 'in'
  category: string // the suggested category's name ('' if none)
  duplicate_of: string // the stored transaction it seems to repeat ('' if none)
  status: ItemStatus
  message: string
}

/** One currency of a statement import: its printed totals, and whether its previous balance
 * continues the last stored statement (null: nothing to compare). */
export interface StatementSection {
  currency: string
  transactions: number
  debits_cents: number | null
  credits_cents: number | null
  closing_cents: number | null
  continues: boolean | null
}

/** The statement of a statement import, without its rows. */
export interface StatementInfo {
  period_start: string | null
  period_end: string
  currencies: string[]
  transactions: number
  document_status: string // 'parsed' once stored, 'duplicate' if it already was
  sections: StatementSection[]
}

/** Someone a shared item names: an existing person, or a new one (created when applied). */
export interface SharedPerson {
  contact_id: number | null // null: new
  name: string
  new: boolean
  joins: boolean // not yet a member of the existing group
}

/** What a shared item would do, from a dry run on the server (`error`: it no longer applies). */
export interface SharedPreview {
  error: string | null
  group_id: number | null // the existing group (null for a new one)
  group_name: string
  new_group: boolean
  people: SharedPerson[]
  entries: Entry[]
  payments: Payment[]
  after: Member[] // each person's balance in the group once applied
}

/** One group of a shared proposal: its expenses and payments, applied whole. */
export interface SharedItem {
  id: number
  reason: string
  status: ItemStatus
  message: string
  preview: SharedPreview | null // only while the proposal is open
}

/** What a voucher item would record, from a dry run on the server (`error`: it no longer
 * fits). Its names come from the AI's reading of an image: text. */
export interface VoucherPreview {
  mode: 'out' | 'in' | 'own'
  account_label: string
  to_account_label: string | null // the account an own transfer goes into
  day: string
  amount_cents: number
  currency: string
  counterparty: string
  reference: string | null
  group_name: string | null // the group it would be a payment in
  error: string | null
}

/** One transfer voucher of a `voucher` proposal, recorded on its own when ticked. */
export interface VoucherItem {
  id: number
  reason: string
  status: ItemStatus
  message: string
  fingerprint: string // the voucher it became once applied ("" before)
  preview: VoucherPreview | null // only while the proposal is open
}

export type ProposalKind = 'category' | 'statement' | 'provisional' | 'cash' | 'shared' | 'voucher' | 'record'

/** One action of a `record` proposal: what it does, as the log would say it (from trying it on a
 * copy when it was proposed). */
export interface RecordItem {
  id: number
  reason: string
  status: ItemStatus
  message: string
  changes: LogEntry[]
}

export interface Proposal {
  id: number
  created_at: string
  source: string
  title: string
  explanation: string
  status: 'open' | 'applying' | 'applied' | 'dismissed'
  decided_at: string | null
  kind: ProposalKind
  account_label: string
  items: ProposalItem[]
  rows: ImportRow[]
  statement: StatementInfo | null
  shared: SharedItem[]
  vouchers?: VoucherItem[]
  records?: RecordItem[]
}

export function useProposals() {
  return useQuery({ queryKey: proposalsKey, queryFn: () => request<Proposal[]>('/api/proposals') })
}

export function applyProposal(id: number, itemIds: number[]): Promise<Proposal> {
  return request<Proposal>(`/api/proposals/${id}/apply`, {
    method: 'POST',
    body: JSON.stringify({ item_ids: itemIds }),
  })
}

export function dismissProposal(id: number): Promise<Proposal> {
  return request<Proposal>(`/api/proposals/${id}/dismiss`, { method: 'POST' })
}

export function openProposals(all: readonly Proposal[]): Proposal[] {
  return all.filter((p) => p.status === 'open')
}

/** What can be ticked: the changes, the groups or the loose rows (a statement goes whole:
 * none). */
export function selectableIds(proposal: Proposal): number[] {
  if (proposal.kind === 'category') return proposal.items.map((i) => i.id)
  if (proposal.kind === 'shared') return proposal.shared.map((i) => i.id)
  if (proposal.kind === 'voucher') return (proposal.vouchers ?? []).map((i) => i.id)
  if (proposal.kind === 'record') return (proposal.records ?? []).map((i) => i.id)
  return proposal.rows.map((r) => r.id)
}

/** Ticked at first: every change, every group that still applies, and every loose row except
 * possible duplicates. */
export function initialTicks(proposal: Proposal): number[] {
  if (proposal.kind === 'category') return proposal.items.map((i) => i.id)
  if (proposal.kind === 'shared') return proposal.shared.filter((i) => !i.preview?.error).map((i) => i.id)
  if (proposal.kind === 'voucher') {
    return (proposal.vouchers ?? []).filter((i) => !i.preview?.error).map((i) => i.id)
  }
  if (proposal.kind === 'record') return (proposal.records ?? []).map((i) => i.id)
  return proposal.rows.filter((r) => !r.duplicate_of).map((r) => r.id)
}

/** The kind and account of an import (a statement, pending charges, cash) or the count of
 * category changes, under the title. */
export function kindLine(proposal: Proposal): string {
  switch (proposal.kind) {
    case 'statement':
      return t('connector.proposals.kind.statement', { account: proposal.account_label })
    case 'provisional':
      return t('connector.proposals.kind.provisional', { account: proposal.account_label })
    case 'cash':
      return t('connector.proposals.kind.cash')
    case 'shared':
      return t('connector.proposals.kind.shared', { count: proposal.shared.length })
    case 'voucher':
      return t('vouchers.proposal.kindLine', { count: proposal.vouchers?.length ?? 0 })
    case 'record':
      return t('connector.proposals.changes', { count: proposal.records?.length ?? 0 })
    default:
      return t('connector.proposals.changes', { count: proposal.items.length })
  }
}

/** The Summary's «To review» line for the open proposals (they have no month or account): the
 * only one by its title and kind, leading to it; several by their count, leading to Review. */
export interface ProposalsLine {
  title: string
  kind: string | null
  href: string
}

export function proposalsLine(open: readonly Proposal[]): ProposalsLine | null {
  if (open.length === 0) return null
  if (open.length === 1) {
    const [only] = open
    return { title: only.title, kind: kindLine(only), href: `/review?proposal=${only.id}` }
  }
  return { title: t('home.review.proposals', { count: open.length }), kind: null, href: '/review' }
}

/** "3 aplicados · 1 omitido" for an answered proposal. */
export function outcomeLine(proposal: Proposal): string {
  if (proposal.status === 'dismissed') return t('connector.proposals.dismissed')
  if (proposal.kind === 'statement') {
    return proposal.statement?.document_status === 'duplicate'
      ? t('connector.proposals.statementAlready')
      : t('connector.proposals.statementSaved')
  }
  const all = [...proposal.items, ...proposal.rows, ...(proposal.shared ?? []), ...(proposal.vouchers ?? []), ...(proposal.records ?? [])]
  const count = (status: ItemStatus) => all.filter((i) => i.status === status).length
  return [
    t('connector.proposals.outcome.applied', { count: count('applied') }),
    count('skipped') ? t('connector.proposals.outcome.skipped', { count: count('skipped') }) : null,
    count('failed') ? t('connector.proposals.outcome.failed', { count: count('failed') }) : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The proposal the link opened (`?proposal=12`) first, then the rest as they come. */
export function withChosenFirst(all: readonly Proposal[], chosen: number | null): Proposal[] {
  const found = all.find((p) => p.id === chosen)
  return found ? [found, ...all.filter((p) => p !== found)] : [...all]
}

/** One line of what an item changes (Review shows each on its own line). */
export type ItemChange =
  | { kind: 'category'; text: string }
  | { kind: 'note'; before: string; after: string }
  | { kind: 'oneOff'; text: string }
  | { kind: 'review'; text: string }

/** What marking a review kind as reviewed does, when it is more than "I saw it". */
type RetiredReviewKind = 'possible_reversal'

const LASTING_REVIEWS: Partial<Record<ReviewKind, string>> & Record<RetiredReviewKind, string> = {
  possible_reversal: t('connector.proposals.review.twoPurchases'),
  possible_rule: t('connector.proposals.review.possibleRule'),
  possible_receipt: t('connector.proposals.review.possibleReceipt'),
  installment_off_script: t('connector.proposals.review.installmentOffScript'),
}

/** The lines of an item: its category (from → to), note (before → after), one-off flag and
 * review mark, in that order, only the ones it changes. */
/** What a category change reaches: only this transaction, the merchant's rule, or every branch of
 * the brand (a keyword of the category). */
export function scopeLabel(scope: ProposalItem['scope']): string {
  if (scope === 'merchant') return t('connector.proposals.rule')
  if (scope === 'brand') return t('connector.proposals.brandRule')
  return t('connector.proposals.onlyThis')
}

export function itemChanges(item: ProposalItem): ItemChange[] {
  const lines: ItemChange[] = []
  if (item.sets_category) {
    const to = item.to_category || t('connector.proposals.missingCategory')
    lines.push({ kind: 'category', text: t('connector.proposals.move', { from: item.from_category, to }) })
  }
  if (item.note !== null) lines.push({ kind: 'note', before: item.old_note, after: item.note })
  if (item.one_off !== null) {
    const text = item.one_off ? t('connector.proposals.oneOffOn') : t('connector.proposals.oneOffOff')
    lines.push({ kind: 'oneOff', text })
  }
  if (item.review_kind !== null) {
    const kind = item.review_kind
    const text =
      kind === 'possible_reversal'
        ? LASTING_REVIEWS[kind]
        : (LASTING_REVIEWS[kind] ?? t('connector.proposals.reviewed', { kind: KIND_LABELS[kind] }))
    lines.push({ kind: 'review', text })
  }
  return lines
}

/** A voucher item's heading: «Recibiste RD$ 2,500.00 de Ana», «Enviaste … a …» or «Moviste …
 * de … a …» (without a name, or an own transfer without its target, only the amount). */
export function voucherHeading(preview: VoucherPreview): string {
  const amount = formatExactMoney(preview.amount_cents, preview.currency)
  const name = preview.counterparty.trim()
  if (preview.mode === 'own') {
    const to = preview.to_account_label
    return to
      ? t('vouchers.proposal.own', { amount, from: preview.account_label, to })
      : t('vouchers.proposal.ownUnnamed', { amount })
  }
  if (preview.mode === 'in') {
    return name ? t('vouchers.proposal.in', { amount, name }) : t('vouchers.proposal.inUnnamed', { amount })
  }
  return name ? t('vouchers.proposal.out', { amount, name }) : t('vouchers.proposal.outUnnamed', { amount })
}

/** A shared item's heading: a new group or the existing one it adds to. */
export function sharedHeading(preview: SharedPreview): string {
  return preview.new_group
    ? t('connector.proposals.shared.newGroup', { name: preview.group_name })
    : t('connector.proposals.shared.inGroup', { name: preview.group_name })
}

function who(name: string, isMe: boolean): string {
  return isMe ? t('shared.you') : name
}

/** "You RD$ 1,000 · Rosa RD$ 1,000" (in the catalog's words): everyone's share of an expense. */
export function sharesLine(entry: Entry): string {
  return entry.splits.map((s) => `${who(s.name, s.is_me)} ${formatMoney(s.cents, entry.currency)}`).join(' · ')
}

/** "Rosa paid you RD$ 1,000" or "You paid Ana RD$ 300". */
export function paymentLine(payment: Payment): string {
  const amount = formatMoney(payment.amount_cents, payment.currency)
  return payment.to_me
    ? t('connector.proposals.shared.paidYou', { name: payment.from_name, amount })
    : t('connector.proposals.shared.youPaid', { name: payment.to_name, amount })
}

/** "Rosa owes you RD$ 500", "You owe Ana RD$ 200" or "Rosa is even", per currency. */
export function afterLine(member: Member): string {
  const owed = member.balance.filter((b) => b.cents !== 0)
  if (owed.length === 0) return t('connector.proposals.shared.even', { name: member.name })
  return owed
    .map((b) =>
      b.cents > 0
        ? t('connector.proposals.shared.owesYou', { name: member.name, amount: formatMoney(b.cents, b.currency) })
        : t('connector.proposals.shared.youOwe', { name: member.name, amount: formatMoney(-b.cents, b.currency) }),
    )
    .join(' · ')
}

/** What was answered in this visit, with its setter. A screen that remounts the panel (Review
 * changes month when an import adds one) keeps it a level up, so the outcome line survives. */
export type AnsweredProposals = [Proposal[], Dispatch<SetStateAction<Proposal[]>>]

export function useAnsweredProposals(): AnsweredProposals {
  return useState<Proposal[]>([])
}
