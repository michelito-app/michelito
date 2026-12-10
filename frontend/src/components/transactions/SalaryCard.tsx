import { useId } from 'react'
import { FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { salaryText } from '@/lib/payday'
import { useSalary, useSetSalary } from '@/lib/salaryQueries'
import { cn } from '@/lib/utils'

/** «Es mi salario» under the statement text: a switch that says whether this deposit is the pay
 * (what Michelito detected, or what the person said) and a sentence on what that means. Only on
 * income in «Salario» (the server says which); each change goes to the log with its undo. */
export function SalaryCard({ tx }: { tx: Tx }) {
  const id = useId()
  const state = useSalary(tx.fingerprint, tx.kind === 'income')
  const save = useSetSalary()
  const data = state.data
  if (!data?.eligible) return null
  // The switch moves with the click; the server's answer settles it (or a failure puts it back).
  const checked = save.isPending && save.variables ? save.variables.isSalary === true : data.is_salary
  return (
    <section
      data-testid="salary-card"
      aria-labelledby={`${id}-title`}
      className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-3.5 py-3"
    >
      <div className="flex min-h-11 items-center justify-between gap-3">
        <label id={`${id}-title`} htmlFor={id} className="text-[15px] font-bold text-ink">
          {t('transactions.salary.title')}
        </label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-describedby={`${id}-text`}
          // Not `disabled`: the focus stays on the switch while it saves.
          aria-disabled={save.isPending}
          onClick={() => {
            if (!save.isPending) save.mutate({ fingerprint: tx.fingerprint, isSalary: !checked })
          }}
          className={cn(
            'relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors aria-disabled:opacity-70',
            checked ? 'bg-teal' : 'bg-track',
            FOCUS,
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-[3px] left-[3px] size-6 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-transform',
              // At night the knob is light on the track and dark on the teal.
              checked && 'translate-x-5 dark:bg-card',
            )}
          />
        </button>
      </div>
      <p id={`${id}-text`} data-testid="salary-text" className="text-[13px] leading-[1.4] text-ink-soft">
        {salaryText(data)}
      </p>
      {save.isError && (
        <p role="alert" className="text-[13px] text-destructive">
          {t('transactions.salary.failed')}
        </p>
      )}
    </section>
  )
}
