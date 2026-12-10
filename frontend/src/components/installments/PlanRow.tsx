import { Pencil, UsersRound } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { StatusPill } from '@/components/calm/StatusPill'
import { BUTTON_GHOST, FOCUS, NOTE, ROW_AMOUNT } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { InstallmentPlan } from '@/lib/api'
import { installmentsLeft, isFewLeft, missingText, planEnds } from '@/lib/debts'
import { eachLine, ownerLine } from '@/lib/installments'
import { formatMoney, groupPath } from '@/lib/links'
import { cn } from '@/lib/utils'
import { EditPlanSheet } from './EditPlanSheet'

/** A plan in «Cuotas»: its name and what remains, whom it is for, the installment and the card,
 * a pill when one or two installments are left, the months whose charge is missing, a bar of the paid
 * installments and when it ends; "Edit" opens `EditPlanSheet`. */
export function PlanRow({ plan }: { plan: InstallmentPlan }) {
  const titleId = useId()
  const owner = ownerLine(plan)
  const missing = missingText(plan)
  return (
    <article
      data-testid="installment-plan"
      aria-labelledby={titleId}
      className="flex flex-col py-3.5 last:pb-0 [&+&]:border-t [&+&]:border-line"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={titleId} className="min-w-0 text-[15.5px] font-extrabold break-words text-ink">
          {plan.name}
        </h3>
        <b data-testid="installment-remaining" className={ROW_AMOUNT}>
          {formatMoney(plan.remaining_cents, plan.currency)}
        </b>
      </div>
      <p className={cn(NOTE, 'mt-0.5 tabular-nums')}>{eachLine(plan)}</p>
      {owner && plan.group_id !== null && (
        <Link
          to={groupPath(plan.group_id)}
          data-testid="installment-owner"
          className={cn(
            '-mx-1 inline-flex min-h-11 items-center gap-1.5 self-start rounded-full px-1 text-[13px] font-bold text-teal no-underline hover:bg-chip',
            FOCUS,
          )}
        >
          <UsersRound size={15} aria-hidden="true" />
          {owner}
        </Link>
      )}
      {isFewLeft(plan) && (
        <StatusPill tone="good" className="mt-[7px] self-start">
          {t('installments.plan.fewLeft', { count: installmentsLeft(plan) })}
        </StatusPill>
      )}
      {missing !== null && (
        <p data-testid="installment-missing" className="mt-1.5 text-[13px] font-bold text-over-ink">
          {missing}
        </p>
      )}
      <ProgressBar
        value={plan.paid}
        max={plan.count}
        label={t('installments.plan.progress', { paid: plan.paid, count: plan.count })}
        className="mt-2.5"
      />
      <div className={cn(NOTE, 'mt-[7px] flex items-center justify-between gap-3 tabular-nums')}>
        <span data-testid="installment-progress">
          <b className="font-bold text-ink">
            {t('installments.plan.paidOf', { paid: plan.paid, count: plan.count })}
          </b>{' '}
          {t('installments.plan.paidWord')}
        </span>
        <span data-testid="installment-ends" className="text-right">
          {planEnds(plan)}
        </span>
      </div>
      <EditPlan plan={plan} />
    </article>
  )
}

function EditPlan({ plan }: { plan: InstallmentPlan }) {
  const [isOpen, setOpen] = useState(false)
  return (
    <div className="-mr-2 -mb-2 flex justify-end">
      <button
        type="button"
        aria-label={t('installments.plan.editLabel', { name: plan.name })}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={BUTTON_GHOST}
      >
        <Pencil size={15} aria-hidden="true" />
        {t('installments.plan.edit')}
      </button>
      {isOpen && <EditPlanSheet plan={plan} onClose={() => setOpen(false)} />}
    </div>
  )
}
