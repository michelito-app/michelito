import { ChevronLeft, ChevronRight, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import type { MonthOption } from '@/lib/api'
import { lastDay, monthName, type Neighbors } from '@/lib/months'
import { useMonthSwipeTarget } from '@/lib/monthSwipe'
import { FOCUS } from '@/components/summary/styles'
import { MonthPicker } from './MonthPicker'

interface MonthHeaderProps {
  month: string
  label: string
  /** Months with data (newest to oldest), for the grid. */
  months: readonly MonthOption[]
  neighbors: Neighbors
  onNavigate: (month: string) => void
  /** Default month one can go back to; null when already on it. */
  home: MonthOption | null
  onReturn: () => void
  /** Account picker, next to the month (or on the `aside` line when there is one). */
  picker?: ReactNode
  /** Compact second line: the picker and this (the Summary's coverage pill) side by side. */
  aside?: ReactNode
  /** At the end of the month line (the Summary's "+ Cash" on a wider screen). */
  actions?: ReactNode
  /** Which accounts the transactions belong to ("all your accounts", "VISA ···4242"…); null
   * leaves the scope line out (the Summary says it in its coverage sheet). */
  scope?: string | null
  /** Screen name, only for screen readers, before the month in the title. */
  title?: string
  /** The month title's level (`h2` where the screen has its own `h1`). */
  heading?: 'h1' | 'h2'
  children?: ReactNode
}

/** The month title (the picker's h1) in condensed route-sign caps, like the destination on a
 * bus's sign. */
const MONTH_LETTERING =
  '[&_h1]:font-heading [&_h1]:font-extrabold [&_h1]:uppercase [&_h1]:tracking-[0.02em] [&_h1]:leading-none'

interface ArrowProps {
  target: string | null
  label: string
  onNavigate: (month: string) => void
  children: ReactNode
}

function Arrow({ target, label, onNavigate, children }: ArrowProps) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={target === null}
      onClick={() => target && onNavigate(target)}
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card text-ink-2 transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-card',
        FOCUS,
      )}
    >
      {children}
    </button>
  )
}

/** Month title in route-sign lettering (opens the month grid) with arrows (disabled at the
 * ends) and whatever goes on the right. With `aside`, a compact header: the month line, then
 * the picker and the aside on one line. Shared by Summary, Transactions and other month screens. */
export function MonthHeader({
  month,
  label,
  months,
  neighbors,
  onNavigate,
  home,
  onReturn,
  picker,
  aside,
  actions,
  scope = t('common.allYourAccounts'),
  title,
  heading,
  children,
}: MonthHeaderProps) {
  // While this header is on screen, a sideways swipe on the page moves between its months.
  useMonthSwipeTarget(neighbors, onNavigate)
  const compact = aside !== undefined
  return (
    <header
      className={cn(
        'flex flex-wrap items-end justify-between',
        compact ? 'gap-2' : 'gap-4',
        MONTH_LETTERING,
      )}
    >
      <div className={cn('flex min-w-0 flex-col', compact ? 'w-full gap-2' : 'gap-1.5')}>
        <div className="flex flex-wrap items-center gap-2">
          <Arrow target={neighbors.older} label={t('months.previous')} onNavigate={onNavigate}>
            <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          </Arrow>
          <MonthPicker
            month={month}
            label={label}
            options={months}
            onNavigate={onNavigate}
            title={title}
            heading={heading}
          />
          <Arrow target={neighbors.newer} label={t('months.next')} onNavigate={onNavigate}>
            <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
          </Arrow>
          {home && (
            <button
              type="button"
              onClick={onReturn}
              className={cn(
                'flex h-11 items-center gap-2 rounded-[10px] border border-border bg-card px-3 text-sm font-medium text-primary transition-colors hover:bg-muted',
                FOCUS,
              )}
            >
              <Undo2 size={16} strokeWidth={2.2} aria-hidden="true" />
              {t('months.backTo', { month: home.label })}
            </button>
          )}
          {!compact && picker}
          {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
        </div>
        {compact && (
          <div className="flex min-w-0 items-center gap-2 [&>*:first-child]:min-w-0">
            {picker}
            {aside}
          </div>
        )}
        {scope !== null && (
          <p className="text-sm text-muted-foreground">
            {t('months.headerScope', { last: lastDay(month), month: monthName(month), scope })}
          </p>
        )}
      </div>
      {children}
    </header>
  )
}
