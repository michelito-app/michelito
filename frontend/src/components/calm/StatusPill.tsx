import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** good: below the reference, owed to you, settled · watch: a moderate rise, due soon · over: a
 * large rise, overdue, failed · new: arrived since the last visit · neutral: about the same. */
export type PillTone = 'good' | 'watch' | 'over' | 'new' | 'neutral'

const TONE: Record<PillTone, string> = {
  good: 'bg-good-soft text-good-ink',
  watch: 'bg-watch-soft text-watch-ink',
  over: 'bg-over-soft text-over-ink',
  new: 'bg-new-soft text-new-ink',
  neutral: 'bg-chip text-ink-soft',
}

interface StatusPillProps {
  tone: PillTone
  /** `small`: the "new" pill beside a transaction's name. */
  size?: 'regular' | 'small'
  className?: string
  /** Always words ("+RD$ 6,050", "in 2 days", "new"): a pill never speaks by colour alone. */
  children: ReactNode
}

/** A soft, fully round status pill (DESIGN.md "Status pill"). */
export function StatusPill({ tone, size = 'regular', className, children }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center rounded-full font-bold tabular-nums whitespace-nowrap',
        size === 'small' ? 'px-2 py-0.5 text-[12px] leading-[1.35]' : 'px-[9px] py-1 text-[12.5px] leading-[1.25]',
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
