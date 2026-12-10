import { fillShare } from '@/lib/calm'
import { cn } from '@/lib/utils'

export type BarTone = 'teal' | 'teal-light' | 'over' | 'good' | 'watch'

const FILL: Record<BarTone, string> = {
  teal: 'var(--teal)',
  'teal-light': 'var(--teal-light)',
  over: 'var(--over-ink)',
  good: 'var(--good-ink)',
  watch: 'var(--watch-ink)',
}

interface ProgressBarProps {
  value: number
  max: number
  /** A named tone, or any CSS colour (a category's). */
  tone?: BarTone
  color?: string
  /** Track height in px: 8 for a row, 10 for a comparison, 12 for a whole budget. */
  height?: 8 | 10 | 12
  /** Read aloud (the visible text says the figures). */
  label?: string
  className?: string
}

/** A fully round bar on the track colour (DESIGN.md "compare-track"). */
export function ProgressBar({ value, max, tone = 'teal', color, height = 8, label, className }: ProgressBarProps) {
  const share = fillShare(value, max)
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('relative block w-full overflow-hidden rounded-full bg-track', className)}
      style={{ height }}
    >
      <span
        className="absolute inset-y-0 left-0 rounded-full"
        style={{ width: `${share}%`, background: color ?? FILL[tone] }}
      />
    </span>
  )
}
