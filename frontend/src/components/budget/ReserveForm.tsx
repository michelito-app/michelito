import { useState } from 'react'
import { BUTTON_PRIMARY, BUTTON_QUIET, FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Category } from '@/lib/api'
import {
  type Reserve,
  type ReserveBody,
  type Schedule,
  SCHEDULES,
  parseDopAmount,
  scheduleMonths,
  scheduleOf,
} from '@/lib/budget'
import { choosable } from '@/lib/categories'
import { cn } from '@/lib/utils'

const FIELD = cn(
  'h-11 w-full min-w-0 rounded-tile border border-line bg-ground px-3 text-[15px] text-ink',
  FOCUS,
)
const LABEL = 'flex min-w-0 flex-col gap-1.5 text-[13px] font-bold text-ink-soft'

interface ReserveFormProps {
  categories: readonly Category[]
  /** To edit: the current reserve (otherwise, a new one). */
  current?: Reserve
  /** This month (YYYY-MM), for the default due date. */
  today: string
  busy: boolean
  error: string | null
  onSave: (body: ReserveBody) => void
  onCancel: () => void
}

/** Name, estimated amount (RD$), category, how often (every year, every 6 months or once), the
 * due date (YYYY-MM) and whether it gathers several expenses. */
export function ReserveForm({
  categories,
  current,
  today,
  busy,
  error,
  onSave,
  onCancel,
}: ReserveFormProps) {
  const usable = choosable(categories.filter((c) => c.kind === 'expense' && !c.hidden))
  const [name, setName] = useState(current?.name ?? '')
  const [amount, setAmount] = useState(current ? String(current.amount_cents / 100) : '')
  const [categoryId, setCategoryId] = useState(String(current?.category_id ?? usable[0]?.id ?? ''))
  const [schedule, setSchedule] = useState<Schedule>(scheduleOf(current?.every_months ?? 12))
  const [due, setDue] = useState(current?.due_month ?? today)
  const [multiple, setMultiple] = useState(current?.multiple ?? false)
  const [problem, setProblem] = useState<string | null>(null)

  function submit() {
    const cents = parseDopAmount(amount)
    if (!name.trim()) return setProblem(t('budget.form.nameMissing'))
    if (cents === null || cents <= 0) return setProblem(t('budget.form.amountInvalid'))
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(due)) return setProblem(t('budget.form.dueMissing'))
    setProblem(null)
    onSave({
      name: name.trim(),
      amount_cents: cents,
      category_id: Number(categoryId),
      due_month: due,
      every_months: scheduleMonths(schedule),
      multiple,
    })
  }

  return (
    <form
      aria-label={current ? t('budget.form.editLabel', { name: current.name }) : t('budget.form.newLabel')}
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label className={LABEL}>
        {t('budget.form.name')}
        <input
          aria-label={t('budget.form.nameLabel')}
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        {t('budget.form.amount')}
        <input
          aria-label={t('budget.form.amount')}
          inputMode="decimal"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          className={FIELD}
        />
      </label>
      <label className={LABEL}>
        {t('budget.form.category')}
        <select
          aria-label={t('budget.form.categoryLabel')}
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          className={cn(FIELD, 'cursor-pointer')}
        >
          {usable.map((c) => (
            <option key={c.id} value={String(c.id)}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className={LABEL}>
        {schedule === 'once' ? t('budget.form.dueOnce') : t('budget.form.dueFirst')}
        <input
          type="month"
          aria-label={t('budget.form.dueLabel')}
          value={due}
          onChange={(event) => setDue(event.target.value)}
          className={FIELD}
        />
      </label>
      <fieldset className="flex flex-wrap gap-2 sm:col-span-2">
        <legend className="pb-2 text-[13px] font-bold text-ink-soft">
          {t('budget.form.schedule')}
        </legend>
        {SCHEDULES.map((option) => (
          <label
            key={option.value}
            className={cn(
              'flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-3.5 text-[14px] font-bold',
              schedule === option.value ? 'bg-teal-light text-ink' : 'bg-chip text-chip-ink',
            )}
          >
            <input
              type="radio"
              name="reserve-schedule"
              checked={schedule === option.value}
              onChange={() => setSchedule(option.value)}
              className="size-[18px] cursor-pointer accent-teal"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14.5px] text-ink sm:col-span-2">
        <input
          type="checkbox"
          checked={multiple}
          onChange={(event) => setMultiple(event.target.checked)}
          className="size-[18px] cursor-pointer accent-teal"
        />
        {t('budget.form.multiple')}
      </label>
      {(problem || error) && (
        <p role="alert" className="text-[13px] text-over-ink sm:col-span-2">
          {problem ?? t('budget.saveError', { message: error ?? '' })}
        </p>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button
          type="submit"
          disabled={busy}
          className={BUTTON_PRIMARY}
        >
          {current ? t('budget.form.saveChanges') : t('budget.form.create')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={BUTTON_QUIET}
        >
          {t('budget.cancel')}
        </button>
      </div>
    </form>
  )
}
