import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { StatusPill } from '@/components/calm/StatusPill'
import { AMOUNT, BUTTON_PRIMARY, BUTTON_QUIET, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import { selectionFromParams, transactionsHref } from '@/lib/accountFilter'
import { asideNotes, type BudgetLine, capInput, parseDopAmount, warningText } from '@/lib/budget'
import { type CapStatus, capStatus, lineAhead } from '@/lib/budgetCalm'
import { useResolveWarning, useSetCap } from '@/lib/budgetQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { cn } from '@/lib/utils'

const ERROR = 'basis-full text-[13px] text-over-ink'

function pillText(status: CapStatus): string {
  const amount = formatDop(status.cents)
  if (status.kind === 'noCap') return t('budget.pill.noCap')
  return unbreakableDop(
    status.kind === 'over' ? t('budget.pill.over', { amount }) : t('budget.pill.left', { amount }),
  )
}

/** A category's name leads to its expenses of the month (with the URL's accounts). */
function CategoryLink({ category, month }: { category: string; month: string }) {
  const [params] = useSearchParams()
  const href = transactionsHref({ month, category, kind: 'expense' }, selectionFromParams(params))
  return (
    <Link
      to={href}
      className={cn(
        'relative min-w-0 truncate rounded-sm text-[15px] font-bold text-ink underline-offset-2 hover:underline',
        'before:absolute before:-inset-y-3 before:inset-x-0 before:content-[""]',
        FOCUS,
      )}
    >
      {category}
    </Link>
  )
}

interface CategoryRowProps {
  line: BudgetLine
  month: string
  color: string
  /** "Edit caps" is on: the row offers its cap editor. */
  editable: boolean
}

/** Dot and name with the pill at the right, the 8 px bar, then "RD$ 5,100 of RD$ 9,000". */
export function CategoryRow({ line, month, color, editable }: CategoryRowProps) {
  const [editing, setEditing] = useState(false)
  const status = capStatus(line)
  const notes = asideNotes(line)
  const ahead = lineAhead(line)
  const spent = <b className={cn('font-bold text-ink', AMOUNT)}>{unbreakableDop(formatDop(line.spent_cents))}</b>
  return (
    <li
      aria-label={line.category}
      data-testid="budget-line"
      className="flex flex-col gap-2 py-3 [&+&]:border-t [&+&]:border-line"
    >
      <div className="flex min-h-6 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
          <CategoryLink category={line.category} month={month} />
        </span>
        <StatusPill tone={status.tone}>{pillText(status)}</StatusPill>
      </div>
      {line.cap_cents !== null && (
        <ProgressBar
          value={line.spent_cents}
          max={line.cap_cents > 0 ? line.cap_cents : line.spent_cents}
          tone={status.tone === 'over' ? 'over' : 'teal'}
          height={8}
          label={t('budget.line.meter', { category: line.category })}
        />
      )}
      <p className={cn(NOTE, 'flex flex-wrap items-baseline justify-between gap-x-3')}>
        <span>
          {line.cap_cents === null
            ? tn('budget.line.spentNoCap', { spent })
            : tn('budget.line.ofCap', { spent, cap: <span className={AMOUNT}>{unbreakableDop(formatDop(line.cap_cents))}</span> })}
          {notes.length > 0 && ` · ${notes.join(' · ')}`}
        </span>
        {ahead && (
          <span data-testid="budget-line-ahead" className={cn(AMOUNT, 'ml-auto text-right')}>
            {ahead}
          </span>
        )}
      </p>
      {line.warning && <WarningBox line={line} />}
      {editable &&
        (editing ? (
          <CapEditor line={line} onClose={() => setEditing(false)} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={BUTTON_QUIET}
              aria-label={t('budget.line.editLabel', { category: line.category })}
              onClick={() => setEditing(true)}
            >
              {line.cap_cents === null ? t('budget.line.setCap') : t('budget.line.editCap')}
            </button>
            {line.manual && <span className={NOTE}>{t('budget.line.manual')}</span>}
          </div>
        ))}
    </li>
  )
}

function CapEditor({ line, onClose }: { line: BudgetLine; onClose: () => void }) {
  const [text, setText] = useState(capInput(line.cap_cents))
  const [invalid, setInvalid] = useState(false)
  const save = useSetCap()
  const submit = (cents: number | null) =>
    save.mutate({ categoryId: line.category_id, cents }, { onSuccess: onClose })
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const cents = parseDopAmount(text)
        if (cents === null) {
          setInvalid(true)
          return
        }
        submit(cents)
      }}
    >
      <input
        type="text"
        inputMode="decimal"
        aria-label={t('budget.cap.inputLabel', { category: line.category })}
        aria-invalid={invalid}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setInvalid(false)
        }}
        className={cn(
          'h-11 w-32 min-w-0 rounded-full border border-line bg-ground px-4 text-[15px] text-ink tabular-nums',
          FOCUS,
        )}
      />
      <button type="submit" className={BUTTON_PRIMARY} disabled={save.isPending}>
        {t('budget.cap.save')}
      </button>
      <button type="button" className={BUTTON_QUIET} disabled={save.isPending} onClick={() => submit(null)}>
        {t('budget.cap.none')}
      </button>
      <button type="button" className={BUTTON_QUIET} onClick={onClose}>
        {t('budget.cancel')}
      </button>
      {invalid && (
        <p role="alert" className={ERROR}>
          {t('budget.cap.invalid')}
        </p>
      )}
      {save.isError && (
        <p role="alert" className={ERROR}>
          {t('budget.saveError', { message: save.error.message })}
        </p>
      )}
    </form>
  )
}

/** "The usual changed": update the cap or keep it, on a watch-soft tile inside the row. */
function WarningBox({ line }: { line: BudgetLine }) {
  const resolve = useResolveWarning()
  const decide = (accept: boolean) => resolve.mutate({ categoryId: line.category_id, accept })
  return (
    <div
      role="group"
      aria-label={t('budget.warning.label', { category: line.category })}
      className="flex flex-col gap-2 rounded-tile bg-watch-soft p-3"
    >
      <p className="text-[13.5px] leading-[1.4] text-watch-ink">{unbreakableDop(warningText(line))}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON_PRIMARY} disabled={resolve.isPending} onClick={() => decide(true)}>
          {t('budget.warning.accept')}
        </button>
        <button type="button" className={BUTTON_QUIET} disabled={resolve.isPending} onClick={() => decide(false)}>
          {t('budget.warning.keep')}
        </button>
      </div>
      {resolve.isError && (
        <p role="alert" className="text-[13px] text-over-ink">
          {t('budget.saveError', { message: resolve.error.message })}
        </p>
      )}
    </div>
  )
}
