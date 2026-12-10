import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { ProgressBar } from './ProgressBar'
import { AMOUNT } from './styles'

export interface CompareRow {
  /** "February", "January", "Budget". */
  label: string
  cents: number
  /** The amount as it reads ("RD$ 16,728"). */
  text: ReactNode
}

interface CompareBarsProps {
  /** This month (teal) and the reference (teal-light). */
  current: CompareRow
  reference: CompareRow
  className?: string
}

/** The two-bar comparison under a headline: each a 10 px round track with its label at the left
 * and its amount in ink 700 at the right; both share one scale. */
export function CompareBars({ current, reference, className }: CompareBarsProps) {
  const max = Math.max(current.cents, reference.cents)
  return (
    <div className={cn('grid gap-[9px]', className)} data-compare-bars="">
      {[
        { row: current, tone: 'teal' as const },
        { row: reference, tone: 'teal-light' as const },
      ].map(({ row, tone }) => (
        <div
          key={tone}
          className="grid grid-cols-[minmax(62px,auto)_1fr_auto] items-center gap-2.5 text-[13.5px] text-ink-soft"
        >
          <span className="truncate">{row.label}</span>
          <ProgressBar value={row.cents} max={max} tone={tone} height={10} />
          <b className={cn('text-[14px] font-bold text-ink', AMOUNT)}>{row.text}</b>
        </div>
      ))}
    </div>
  )
}
