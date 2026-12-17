import { useNavigate } from 'react-router'
import { BUTTON_GHOST, BUTTON_PRIMARY } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { InvestmentRole, ReviewItem } from '@/lib/api'
import { useLinkToReserve } from '@/lib/budgetQueries'
import { itemPayments } from '@/lib/coverPlan'
import { useChangeInstallmentLink } from '@/lib/installmentQueries'
import { loanAccountKey } from '@/lib/loans'
import { formatExactMoney } from '@/lib/money'
import {
  useChangeInvestment,
  useDecideProvisional,
  useDecideReceipt,
  useEditTransaction,
  useLinkProvisional,
} from '@/lib/queries'
import { coverHref, hasSpecialActions, reviewedLabel } from '@/lib/review'
import { confirmPossiblePayment, ledger, useLedgerWrite } from '@/lib/sharedQueries'
import { NearLine } from './NearLine'

/** A save error under the buttons, on its own line. */
const ERROR = 'basis-full text-[13px] text-over-ink'

export interface SpecialActionsProps {
  item: ReviewItem
  busy: boolean
  /** Marks or unmarks the movement as reviewed. */
  onReviewed: (item: ReviewItem, reviewed: boolean) => void
  /** Called once a decision was saved (the list hides the item at once). */
  onDone?: (item: ReviewItem) => void
}

/** The buttons of a kind with its own answer (see `hasSpecialActions`); null for the others. */
export function SpecialActions(props: SpecialActionsProps) {
  if (!hasSpecialActions(props.item)) return null
  switch (props.item.kind) {
    case 'possible_contribution':
    case 'possible_return':
      return <InvestmentActions {...props} />
    case 'possible_payment':
      return <PaymentActions {...props} />
    case 'possible_cover':
      return <CoverActions {...props} />
    case 'unconfirmed':
    case 'reversal':
      return <UnconfirmedActions {...props} />
    case 'possible_reversal':
      return <PossibleReversalActions {...props} />
    case 'installment_off_script':
      return <InstallmentActions {...props} />
    case 'loan_difference':
      return <LoanActions {...props} />
    case 'possible_receipt':
      return <ReceiptActions {...props} />
    case 'possible_reserve':
      return <ReserveActions {...props} />
    case 'possible_rule':
      return <RuleActions {...props} />
    default:
      return null
  }
}

function SaveError({ error }: { error: Error | null }) {
  if (error === null) return null
  return (
    <p role="alert" className={ERROR}>
      {t('review.row.saveError', { message: error.message })}
    </p>
  )
}

interface ChoiceProps {
  className: string
  label: string
  disabled: boolean
  onClick: () => void
  children: string
}

function Choice({ className, label, disabled, onClick, children }: ChoiceProps) {
  return (
    <button type="button" className={className} aria-label={label} disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}

/** A possible contribution or return: confirming it is one tap (it links it to the proposed
 * investment); "It is not" marks it reviewed. A mixed return is set from its screen. */
function InvestmentActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const change = useChangeInvestment()
  const merchant = item.merchant
  const link = (role: InvestmentRole) => {
    if (item.investment_id == null) return
    change.mutate(
      { action: 'add', id: item.investment_id, fingerprint: item.fingerprint, role },
      { onSuccess: () => onDone?.(item) },
    )
  }
  const pending = busy || change.isPending
  return (
    <>
      {item.kind === 'possible_contribution' ? (
        <Choice
          className={BUTTON_PRIMARY}
          label={t('review.row.contributionLabel', { merchant })}
          disabled={pending}
          onClick={() => link('contribution')}
        >
          {t('review.row.contribution')}
        </Choice>
      ) : (
        <>
          <Choice
            className={BUTTON_PRIMARY}
            label={t('review.row.returnLabel', { merchant })}
            disabled={pending}
            onClick={() => link('return')}
          >
            {t('review.row.return')}
          </Choice>
          <Choice
            className={BUTTON_GHOST}
            label={t('review.row.capitalLabel', { merchant })}
            disabled={pending}
            onClick={() => link('capital')}
          >
            {t('review.row.capital')}
          </Choice>
        </>
      )}
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.notInvestmentLabel', { merchant })}
        disabled={pending}
        onClick={() => onReviewed(item, true)}
      >
        {t('review.row.notInvestment')}
      </Choice>
      <SaveError error={change.error} />
    </>
  )
}

/** A possible rule: "Always" creates the merchant rule with the proposed category (it is
 * recorded in the log); "Dismiss" does not propose it again. */
function RuleActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const edit = useEditTransaction()
  const pending = busy || edit.isPending
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('review.row.ruleLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => {
          if (item.category_id == null) return
          edit.mutate(
            { fingerprint: item.fingerprint, body: { category_id: item.category_id, scope: 'merchant' } },
            { onSuccess: () => onDone?.(item) },
          )
        }}
      >
        {t('review.row.rule')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={reviewedLabel(item)}
        disabled={pending}
        onClick={() => onReviewed(item, true)}
      >
        {t('review.row.dismiss')}
      </Choice>
      <SaveError error={edit.error} />
    </>
  )
}

/** A provisional (from a bank alert) missing from its statement: "Reversed" takes it out of every
 * total (it was reversed or never charged; undoable from the log and from its detail); "Keep"
 * leaves it counted and reviewed. When the statement has rows like it with another amount
 * (`near`), each one is listed with "It is this one" (it links the alert to that row) as the
 * primary choice, and Reversed and Keep step back. */
function UnconfirmedActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const decide = useDecideProvisional()
  const link = useLinkProvisional()
  const pending = busy || decide.isPending || link.isPending
  const near = item.near ?? []
  const merchant = item.merchant
  return (
    <>
      {near.length > 0 && (
        <ul className="flex basis-full flex-col gap-2" aria-label={t('review.near.listLabel', { merchant })}>
          {near.map((row) => (
            <li key={row.fingerprint}>
              <NearLine
                day={row.day}
                description={row.description}
                amount_cents={row.amount_cents}
                currency={row.currency}
                difference_cents={row.difference_cents}
                testId="near-row"
              >
                <Choice
                  className={BUTTON_PRIMARY}
                  label={t('review.near.thisLabel', {
                    description: row.description,
                    amount: formatExactMoney(row.amount_cents, row.currency),
                  })}
                  disabled={pending}
                  onClick={() => {
                    decide.reset()
                    link.mutate(
                      { fingerprint: item.fingerprint, row: row.fingerprint },
                      { onSuccess: () => onDone?.(item) },
                    )
                  }}
                >
                  {t('review.near.this')}
                </Choice>
              </NearLine>
            </li>
          ))}
        </ul>
      )}
      <Choice
        className={near.length > 0 ? BUTTON_GHOST : BUTTON_PRIMARY}
        label={t('review.row.reverseLabel', { merchant })}
        disabled={pending}
        onClick={() => {
          link.reset()
          decide.mutate(
            { fingerprint: item.fingerprint, decision: 'reverse' },
            { onSuccess: () => onDone?.(item) },
          )
        }}
      >
        {t('review.row.reverse')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.keepLabel', { merchant })}
        disabled={pending}
        onClick={() => {
          link.reset()
          decide.reset()
          onReviewed(item, true)
        }}
      >
        {t('review.row.keep')}
      </Choice>
      <SaveError error={decide.error ?? link.error} />
    </>
  )
}

/** The same merchant charged again, with another amount, right after this provisional: "Yes, it
 * was reversed" reverses it (it stops counting; undoable from its detail and the log); "No, they
 * are two purchases" marks the question reviewed (both keep counting). */
function PossibleReversalActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const decide = useDecideProvisional()
  const pending = busy || decide.isPending
  const merchant = item.merchant
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('review.row.reversedLabel', { merchant })}
        disabled={pending}
        onClick={() =>
          decide.mutate(
            { fingerprint: item.fingerprint, decision: 'reverse' },
            { onSuccess: () => onDone?.(item) },
          )
        }
      >
        {t('review.row.reversed')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.twoPurchasesLabel', { merchant })}
        disabled={pending}
        onClick={() => {
          decide.reset()
          onReviewed(item, true)
        }}
      >
        {t('review.row.twoPurchases')}
      </Choice>
      <SaveError error={decide.error} />
    </>
  )
}

/** A merchant receipt that may be about this transaction: "Yes, it is this one" links it; "No"
 * refuses it for this transaction (if one candidate is left, it is linked on its own). */
function ReceiptActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const decide = useDecideReceipt()
  const pending = busy || decide.isPending
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('receipts.review.yesLabel', { merchant: item.merchant })}
        disabled={pending || item.receipt_id == null}
        onClick={() => {
          if (item.receipt_id == null) return
          decide.mutate(
            { receipt_id: item.receipt_id, fingerprint: item.fingerprint, linked: true },
            { onSuccess: () => onDone?.(item) },
          )
        }}
      >
        {t('receipts.review.yes')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('receipts.review.noLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => onReviewed(item, true)}
      >
        {t('receipts.review.no')}
      </Choice>
      <SaveError error={decide.error} />
    </>
  )
}

/** A loan whose statement disagrees: open the loan's card, or "Done". */
function LoanActions({ item, busy, onReviewed }: SpecialActionsProps) {
  const navigate = useNavigate()
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('loans.review.openLabel', { merchant: item.merchant })}
        disabled={busy || item.loan_id == null}
        onClick={() => navigate(`/accounts?account=${loanAccountKey(item.loan_id ?? 0)}`)}
      >
        {t('loans.review.open')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={reviewedLabel(item)}
        disabled={busy}
        onClick={() => onReviewed(item, true)}
      >
        {t('review.row.done')}
      </Choice>
    </>
  )
}

/** A charge off its installment plan's script: "It is installment n" (when the server names
 * one) links it; "It is not part of the plan" refuses it for good (what marking it reviewed
 * means for this kind, so there is no separate "Already reviewed"). */
function InstallmentActions({ item, busy, onDone }: SpecialActionsProps) {
  const change = useChangeInstallmentLink()
  const pending = busy || change.isPending
  const number = item.installment_number ?? null
  const link = (target: number | null) => {
    if (item.plan_id == null) return
    change.mutate(
      { planId: item.plan_id, fingerprint: item.fingerprint, number: target },
      { onSuccess: () => onDone?.(item) },
    )
  }
  return (
    <>
      {number !== null && (
        <Choice
          className={BUTTON_PRIMARY}
          label={t('installments.review.numberLabel', { merchant: item.merchant, number })}
          disabled={pending}
          onClick={() => link(number)}
        >
          {t('installments.review.number', { number })}
        </Choice>
      )}
      <Choice
        className={BUTTON_GHOST}
        label={t('installments.review.notPlanLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => link(null)}
      >
        {t('installments.review.notPlan')}
      </Choice>
      <SaveError error={change.error} />
    </>
  )
}

/** An expense that looks like it belongs to a reserve: "Yes, it is from the reserve" links it
 * (it leaves its category's cap); "No" marks it reviewed and it does not come back. */
function ReserveActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const link = useLinkToReserve()
  const pending = busy || link.isPending
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('review.row.reserveLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => {
          if (item.reserve_id == null) return
          link.mutate(
            { id: item.reserve_id, fingerprints: [item.fingerprint] },
            { onSuccess: () => onDone?.(item) },
          )
        }}
      >
        {t('review.row.reserve')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.notReserveLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => onReviewed(item, true)}
      >
        {t('review.row.notReserve')}
      </Choice>
      <SaveError error={link.error} />
    </>
  )
}

/** "Was that payment for B too?": "Yes" opens the group with that payment's "Also paid for…";
 * "No" is kept in the ledger for that payment (undoable in the log). */
function CoverActions({ item, busy, onDone }: SpecialActionsProps) {
  const write = useLedgerWrite()
  const navigate = useNavigate()
  const pending = busy || write.isPending
  const group = item.group_id
  const payment = item.payment_id
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('review.row.coverLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => {
          if (group != null && payment != null) navigate(coverHref(group, payment))
        }}
      >
        {t('review.row.cover')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.notCoverLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => {
          if (group == null) return
          write.mutate(() => ledger.dismissCovers(group, itemPayments(item)), {
            onSuccess: () => onDone?.(item),
          })
        }}
      >
        {t('review.row.notPayment')}
      </Choice>
      <SaveError error={write.error} />
    </>
  )
}

/** "Did Ana pay you?": yes records the payment with this credit and links it (one tap); "No"
 * marks it reviewed. */
function PaymentActions({ item, busy, onReviewed, onDone }: SpecialActionsProps) {
  const pay = useLedgerWrite()
  const pending = busy || pay.isPending
  return (
    <>
      <Choice
        className={BUTTON_PRIMARY}
        label={t('review.row.paymentLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => pay.mutate(() => confirmPossiblePayment(item), { onSuccess: () => onDone?.(item) })}
      >
        {t('review.row.payment')}
      </Choice>
      <Choice
        className={BUTTON_GHOST}
        label={t('review.row.notPaymentLabel', { merchant: item.merchant })}
        disabled={pending}
        onClick={() => onReviewed(item, true)}
      >
        {t('review.row.notPayment')}
      </Choice>
      <SaveError error={pay.error} />
    </>
  )
}
