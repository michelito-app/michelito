import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MonthPicker } from '@/components/MonthPicker'
import { t } from '@/i18n'
import type { MonthOption } from '@/lib/api'
import type { Neighbors } from '@/lib/months'
import { useMonthSwipeTarget } from '@/lib/monthSwipe'
import { cn } from '@/lib/utils'
import { FOCUS } from './styles'

interface MonthStepsProps {
  month: string
  /** The month as it reads ("Marzo", or "Marzo 2025" outside this year). */
  label: string
  /** Months with data (newest to oldest), for the grid. */
  months: readonly MonthOption[]
  neighbors: Neighbors
  onNavigate: (month: string) => void
  /** From `sm` up, the month grid opens from the right (for the steps at the right of a row, as
   * in the shell's header); by default from the left, as on the Summary. */
  alignEnd?: boolean
}

const ARROW = cn(
  'flex size-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors hover:bg-chip disabled:cursor-default disabled:text-track disabled:hover:bg-transparent',
  FOCUS,
)

/** «‹ Marzo ›»: the month between a step back and a step forward (each 44 px, named for screen
 * readers, disabled with no month that way), the name opening the month grid to jump far. A
 * sideways swipe on the page still moves to the neighbour months. */
export function MonthSteps({ month, label, months, neighbors, onNavigate, alignEnd = false }: MonthStepsProps) {
  useMonthSwipeTarget(neighbors, onNavigate)
  const { older, newer } = neighbors
  return (
    <div data-month-steps="" className="flex h-11 min-w-0 items-center rounded-full bg-card shadow-control">
      <button
        type="button"
        aria-label={t('months.steps.older')}
        disabled={older === null}
        onClick={() => older && onNavigate(older)}
        className={ARROW}
        data-step="older"
      >
        <ChevronLeft size={17} strokeWidth={2.4} aria-hidden="true" />
      </button>
      <div data-month-chip="" className="min-w-0">
        <MonthPicker month={month} label={label} options={months} onNavigate={onNavigate} variant="steps" alignEnd={alignEnd} />
      </div>
      <button
        type="button"
        aria-label={t('months.steps.newer')}
        disabled={newer === null}
        onClick={() => newer && onNavigate(newer)}
        className={ARROW}
        data-step="newer"
      >
        <ChevronRight size={17} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </div>
  )
}
