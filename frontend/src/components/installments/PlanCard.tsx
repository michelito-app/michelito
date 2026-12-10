import { Check, Clock, Pencil, TriangleAlert, UsersRound } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { Action } from '@/components/transactions/linkParts'
import { t } from '@/i18n'
import type { InstallmentPlan, InstallmentState } from '@/lib/api'
import {
  eachLine,
  installmentLabel,
  ownerLine,
  planSummary,
  progress,
} from '@/lib/installments'
import { groupPath } from '@/lib/links'
import { monthName } from '@/lib/months'
import { cn } from '@/lib/utils'
import { EditPlanSheet } from './EditPlanSheet'
import { PlanTagging } from '@/components/tags/PlanTagging'

const STATE_CLASS: Record<InstallmentState, string> = {
  paid: 'bg-good-soft text-good-ink',
  pending: 'bg-chip text-chip-ink',
  missing: 'bg-over-soft text-over-ink',
}

const STATE_ICON: Record<InstallmentState, ReactNode> = {
  paid: <Check size={12} aria-hidden="true" />,
  pending: <Clock size={12} aria-hidden="true" />,
  missing: <TriangleAlert size={12} aria-hidden="true" />,
}

/** A plan's card: how many are paid and what is left, each installment's state, whom it is for
 * (a person's links to the group they share) and "Edit", which opens `EditPlanSheet`. */
export function PlanCard({ plan }: { plan: InstallmentPlan }) {
  const titleId = useId()
  const owner = ownerLine(plan)
  const share = progress(plan)
  return (
    <article
      data-testid="installment-plan"
      aria-labelledby={titleId}
      className={cn(PANEL, 'flex flex-col gap-3 p-4')}
    >
      <header className="flex flex-col gap-0.5">
        <h3 id={titleId} className="text-[16px] font-extrabold break-words text-ink">
          {plan.name}
        </h3>
        <span className="text-[13px] text-ink-soft tabular-nums">{eachLine(plan)}</span>
      </header>
      <div className="flex flex-col gap-1.5">
        <p data-testid="installment-summary" className="text-[15px] font-bold text-ink tabular-nums">
          {planSummary(plan)}
        </p>
        <div
          aria-hidden="true"
          className="h-2 w-full overflow-hidden rounded-full bg-track"
        >
          <div
            className="h-full origin-left rounded-full bg-teal transition-transform duration-300"
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
      </div>
      <ol aria-label={t('installments.plan.list')} className="flex flex-wrap gap-1.5">
        {plan.installments.map((item) => (
          <li
            key={item.number}
            aria-label={installmentLabel(item.number, item.month, item.state)}
            data-state={item.state}
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[12.5px] font-bold tabular-nums',
              STATE_CLASS[item.state],
            )}
          >
            {STATE_ICON[item.state]}
            <span aria-hidden="true">
              {item.number} · {monthName(item.month).slice(0, 3)}
            </span>
          </li>
        ))}
      </ol>
      {plan.missing.length > 0 && (
        <p className="text-[13px] font-bold text-over-ink">
          {t('installments.plan.missing', { count: plan.missing.length })}
        </p>
      )}
      <footer className="flex flex-wrap items-center justify-between gap-2">
        {owner && plan.group_id !== null ? (
          <Link
            to={groupPath(plan.group_id)}
            data-testid="installment-owner"
            className={cn(
              '-mx-1 inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-[13px] font-bold text-teal no-underline hover:bg-chip',
              FOCUS,
            )}
          >
            <UsersRound size={15} aria-hidden="true" />
            {owner}
          </Link>
        ) : (
          <span className="text-[13px] text-ink-soft">{t('installments.plan.mine')}</span>
        )}
        <EditPlan plan={plan} />
      </footer>
      <PlanTagging planId={plan.id} />
    </article>
  )
}

function EditPlan({ plan }: { plan: InstallmentPlan }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <Action
        label={t('installments.plan.editLabel', { name: plan.name })}
        onClick={() => setOpen(true)}
      >
        <Pencil size={15} aria-hidden="true" />
        {t('installments.plan.edit')}
      </Action>
      {open && <EditPlanSheet plan={plan} onClose={() => setOpen(false)} />}
    </div>
  )
}
