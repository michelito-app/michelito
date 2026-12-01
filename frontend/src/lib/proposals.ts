// AI proposals in Review (src/michelito/web/proposal_routes.py): batches of category changes an
// AI connector sent, which the person applies (all or some) or dismisses. Their texts come from
// the AI: shown as plain text, never as markup. Pure helpers apart from the calls.
import { useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { type ReviewKind, request } from '@/lib/api'
import { KIND_LABELS } from '@/lib/review'

export const proposalsKey = ['proposals'] as const

export type ItemStatus = 'open' | 'applied' | 'skipped' | 'failed'

export interface ProposalItem {
  id: number
  fingerprint: string
  scope: 'transaction' | 'merchant'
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
  review_kind: ReviewKind | null // the review kind it marks as reviewed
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

export type ProposalKind = 'category' | 'statement' | 'provisional' | 'cash'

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

/** What can be ticked: the changes or the loose rows (a statement goes whole: none). */
export function selectableIds(proposal: Proposal): number[] {
  if (proposal.kind === 'category') return proposal.items.map((i) => i.id)
  return proposal.rows.map((r) => r.id)
}

/** Ticked at first: every change, and every loose row except possible duplicates. */
export function initialTicks(proposal: Proposal): number[] {
  if (proposal.kind === 'category') return proposal.items.map((i) => i.id)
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
  const all = [...proposal.items, ...proposal.rows]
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
const LASTING_REVIEWS: Partial<Record<ReviewKind, string>> = {
  possible_rule: t('connector.proposals.review.possibleRule'),
  possible_receipt: t('connector.proposals.review.possibleReceipt'),
  installment_off_script: t('connector.proposals.review.installmentOffScript'),
}

/** The lines of an item: its category (from → to), note (before → after), one-off flag and
 * review mark, in that order, only the ones it changes. */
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
    const lasting = LASTING_REVIEWS[item.review_kind]
    const text = lasting ?? t('connector.proposals.reviewed', { kind: KIND_LABELS[item.review_kind] })
    lines.push({ kind: 'review', text })
  }
  return lines
}
