import { Link } from 'react-router'
import { type Against, type Delta, deltaText, rowAmounts, rowLabel, type Tone, toneOf } from '@/lib/delta'
import { formatDop, unbreakableDop } from '@/lib/money'
import { cn } from '@/lib/utils'
import { DeltaChip } from './DeltaChip'

const FILL: Record<Tone, string> = { good: 'bg-down', neutral: 'bg-ink-2', bad: 'bg-up' }
const ROW =
  'relative z-[2] -mx-2 flex min-h-11 flex-col justify-center gap-1 rounded-xl px-2 py-1.5 text-foreground no-underline'
const PRESSABLE = 'outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50'

interface ChangeBarRowProps {
  label: string
  /** The amount now and the one it is compared with, in cents. */
  current: number
  previous: number
  delta: Delta
  /** The amount a full bar stands for: the largest among the rows shown together. */
  scale: number
  /** Where the row leads; without it the row is plain text. */
  href?: string
  higherIsBetter?: boolean
  /** Shows the percentage next to the difference (lists with room for it). */
  percent?: boolean
  /** What `previous` is, for the caption: an earlier period unless said otherwise. */
  against?: Against
}

/** One line of a comparison in Reports (Changes): the name and how much it moved, over a bar of the amount now with
 * a tick where it was before. */
export function ChangeBarRow({
  label,
  current,
  previous,
  delta,
  scale,
  href,
  higherIsBetter = false,
  percent = false,
  against,
}: ChangeBarRowProps) {
  const tone = toneOf(delta.direction, higherIsBetter)
  const share = (cents: number) => (scale > 0 ? Math.min(100, Math.max(0, (cents / scale) * 100)) : 0)
  const amounts = { current: formatDop(current), previous: formatDop(previous) }
  const content = (
    <>
      <span className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-[13.5px] font-medium">{label}</span>
        <DeltaChip delta={delta} variant="plain" amountOnly={!percent} higherIsBetter={higherIsBetter} />
      </span>
      <span aria-hidden="true" className="relative my-1 block h-1.5 rounded-full bg-muted">
        <span
          className={cn('absolute inset-y-0 left-0 rounded-full', FILL[tone])}
          style={{ width: `${share(current)}%` }}
        />
        <span
          data-testid="variance-before"
          className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
          style={{ left: `clamp(1px, ${share(previous)}%, calc(100% - 1px))` }}
        />
      </span>
      <span className="text-[12px] text-muted-foreground tabular-nums">
        {unbreakableDop(rowAmounts(amounts, against))}
      </span>
    </>
  )
  const name = rowLabel({ label, delta: deltaText(delta), ...amounts }, against)
  return href ? (
    <Link to={href} data-variance-row="" aria-label={name} className={cn(ROW, PRESSABLE)}>
      {content}
    </Link>
  ) : (
    <div data-variance-row="" role="group" aria-label={name} className={ROW}>
      {content}
    </div>
  )
}
