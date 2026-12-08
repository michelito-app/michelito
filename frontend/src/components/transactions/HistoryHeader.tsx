import { Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '@/i18n'
import type { Transactions } from '@/lib/api'
import { historyTotalsParts } from '@/lib/transactions'
import { cn } from '@/lib/utils'
import { FOCUS } from '@/components/summary/styles'

interface HistoryHeaderProps {
  /** The month the screen goes back to ("Back to <month>"). */
  monthLabel: string
  onBack: () => void
  /** Account picker, next to the title. */
  picker?: ReactNode
  /** Which accounts are searched ("all your accounts", "VISA ···4242"…). */
  scope: string
  /** Screen name, only for screen readers, before the title. */
  title: string
  children?: ReactNode
}

/** Header of a whole-history search: no month arrows or picker (the search spans every month),
 * only the title and the way back to the month. Same lettering as the month header. */
export function HistoryHeader({
  monthLabel,
  onBack,
  picker,
  scope,
  title,
  children,
}: HistoryHeaderProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 px-1.5 font-heading text-[26px] leading-none font-extrabold tracking-[0.02em] uppercase sm:text-[30px]">
            <span className="sr-only">{title}: </span>
            {t('transactions.all.title')}
          </h1>
          <button
            type="button"
            onClick={onBack}
            className={cn(
              'flex h-11 items-center gap-2 rounded-[10px] border border-border bg-card px-3 text-sm font-medium text-primary transition-colors hover:bg-muted',
              FOCUS,
            )}
          >
            <Undo2 size={16} strokeWidth={2.2} aria-hidden="true" />
            {t('months.backTo', { month: monthLabel })}
          </button>
          {picker}
        </div>
        <p className="text-sm text-muted-foreground">{t('transactions.all.scope', { scope })}</p>
      </div>
      {children}
    </header>
  )
}

/** N results · RD$ X spent · income · US$ without a rate · from month A to month B. */
export function HistoryTotals({ data }: { data: Transactions }) {
  const parts = historyTotalsParts(data)
  return (
    <span className="text-sm text-ink-2 tabular-nums" aria-live="polite">
      {parts.count}
      {parts.total && (
        <>
          {' · '}
          <strong className="font-semibold text-foreground">{parts.total}</strong>
        </>
      )}
      {parts.income && (
        <>
          {' · '}
          <span className="whitespace-nowrap">{parts.income}</span>
        </>
      )}
      {parts.unconverted && <span className="text-muted-foreground"> · {parts.unconverted}</span>}
      {parts.span && <span className="text-muted-foreground"> · {parts.span}</span>}
    </span>
  )
}
