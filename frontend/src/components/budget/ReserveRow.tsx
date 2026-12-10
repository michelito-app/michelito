import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
import { BUTTON_PRIMARY, BUTTON_QUIET, FOCUS, NOTE, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import type { Category } from '@/lib/api'
import { type Reserve, type ReserveBody, scheduleText, yearText } from '@/lib/budget'
import { reserveDueText, reserveProgress } from '@/lib/budgetCalm'
import { useChangeReserve } from '@/lib/budgetQueries'
import { formatDop, formatUsd, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { cn } from '@/lib/utils'
import { ReserveForm } from './ReserveForm'
import { ReserveRing } from './ReserveRing'

interface ReserveRowProps {
  reserve: Reserve
  categories: readonly Category[]
  /** This month (YYYY-MM). */
  today: string
  selection: Selection
}

/** The ring with the percentage, the name and "RD$ 18,000 of RD$ 24,000 · due in May"; a tap
 * opens this year, the linked expenses, edit and delete. */
export function ReserveRow({ reserve, categories, today, selection }: ReserveRowProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const progress = reserveProgress(reserve, today)
  const plan = [
    t('budget.reserve.perMonth', { amount: formatDop(reserve.monthly_cents) }),
    scheduleText(reserve),
  ].join(' · ')
  return (
    <li aria-label={reserve.name} className="flex flex-col py-1.5 [&+&]:border-t [&+&]:border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={t('budget.reserve.details', { name: reserve.name })}
        onClick={() => setOpen((value) => !value)}
        className={cn('-mx-1 flex min-h-11 items-center gap-3 rounded-tile px-1 py-1.5 text-left', FOCUS)}
      >
        <ReserveRing share={progress.share} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn(ROW_NAME, 'truncate')}>{reserve.name}</span>
          <span className={NOTE}>
            {unbreakableDop(
              t('budget.reserve.progress', {
                saved: formatDop(progress.setAsideCents),
                amount: formatDop(reserve.amount_cents),
                due: reserveDueText(reserve, today),
              }),
            )}
          </span>
          <span className={NOTE}>
            {unbreakableDop(plan)}
            {reserve.multiple && t('budget.reserve.multiple')}
          </span>
        </span>
        <ChevronDown
          size={18}
          strokeWidth={2.2}
          aria-hidden="true"
          className={cn('shrink-0 text-ink-soft transition-transform', open && 'rotate-180')}
        />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <ReserveDetails reserve={reserve} categories={categories} today={today} selection={selection} />
        )}
      </div>
    </li>
  )
}

function ReserveDetails({ reserve, categories, today, selection }: ReserveRowProps) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const change = useChangeReserve()
  const update = (body: ReserveBody) =>
    change.mutate(
      { action: 'update', id: reserve.id, body: { ...body, once: body.every_months === null } },
      { onSuccess: () => setEditing(false) },
    )
  return (
    <div className="flex flex-col gap-2.5 pt-1 pb-2 pl-[56px]">
      <p className={NOTE}>
        {reserve.category} · {unbreakableDop(yearText(reserve))}
        {reserve.year_without_rate > 0 &&
          t('budget.reserve.yearWithoutRate', { count: reserve.year_without_rate })}
      </p>
      {reserve.members.length > 0 && (
        <ul aria-label={t('budget.reserve.membersLabel', { name: reserve.name })} className="flex flex-col">
          {reserve.members.map((member) => (
            <li key={member.fingerprint} className="flex flex-wrap items-center gap-x-2 text-[13px]">
              <Link
                to={transactionsHref({ month: member.month, tx: member.fingerprint }, selection)}
                className={cn('rounded-sm font-bold text-teal', FOCUS)}
              >
                {member.merchant}
              </Link>
              <span className="text-ink-soft">
                {unbreakableDop(
                  t('budget.reserve.memberLine', {
                    day: shortDay(member.day),
                    amount:
                      member.currency === 'USD' ? formatUsd(member.amount_cents) : formatDop(member.amount_cents),
                  }),
                )}
              </span>
              <button
                type="button"
                className={cn(BUTTON_QUIET, 'bg-transparent')}
                aria-label={t('budget.reserve.unlinkLabel', { merchant: member.merchant })}
                disabled={change.isPending}
                onClick={() => change.mutate({ action: 'unlink', id: reserve.id, fingerprint: member.fingerprint })}
              >
                {t('budget.reserve.unlink')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <ReserveForm
          categories={categories}
          current={reserve}
          today={today}
          busy={change.isPending}
          error={change.isError ? change.error.message : null}
          onSave={update}
          onCancel={() => setEditing(false)}
        />
      ) : confirming ? (
        <div
          role="alertdialog"
          aria-label={t('budget.reserve.deleteLabel', { name: reserve.name })}
          className="flex flex-wrap items-center gap-2"
        >
          <span className={NOTE}>{t('budget.reserve.deleteConfirm')}</span>
          <button
            type="button"
            className={BUTTON_PRIMARY}
            disabled={change.isPending}
            onClick={() => change.mutate({ action: 'delete', id: reserve.id })}
          >
            {t('budget.reserve.deleteYes')}
          </button>
          <button type="button" className={BUTTON_QUIET} onClick={() => setConfirming(false)}>
            {t('budget.cancel')}
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={BUTTON_QUIET}
            aria-label={t('budget.form.editLabel', { name: reserve.name })}
            onClick={() => setEditing(true)}
          >
            {t('budget.reserve.edit')}
          </button>
          <button
            type="button"
            className={BUTTON_QUIET}
            aria-label={t('budget.reserve.deleteLabel', { name: reserve.name })}
            onClick={() => setConfirming(true)}
          >
            {t('budget.reserve.delete')}
          </button>
        </div>
      )}
      {change.isError && !editing && (
        <p role="alert" className="text-[13px] text-over-ink">
          {t('budget.saveError', { message: change.error.message })}
        </p>
      )}
    </div>
  )
}
