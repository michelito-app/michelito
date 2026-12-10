import { MonthPicker } from '@/components/MonthPicker'
import type { MonthOption } from '@/lib/api'
import type { Neighbors } from '@/lib/months'
import { useMonthSwipeTarget } from '@/lib/monthSwipe'

interface MonthChipProps {
  month: string
  /** The month as it reads ("Febrero", or "Febrero 2025" outside this year). */
  label: string
  /** Months with data (newest to oldest), for the grid. */
  months: readonly MonthOption[]
  neighbors: Neighbors
  onNavigate: (month: string) => void
}

/** The header's month control: a round pill with the month and a chevron that opens the month
 * grid. While it is on screen, a sideways swipe on the page moves to the neighbour months (it
 * replaces `MonthHeader`, which used to offer them). */
export function MonthChip({ month, label, months, neighbors, onNavigate }: MonthChipProps) {
  useMonthSwipeTarget(neighbors, onNavigate)
  return (
    <div data-month-chip="" className="min-w-0">
      <MonthPicker month={month} label={label} options={months} onNavigate={onNavigate} variant="chip" />
    </div>
  )
}
