import { ArrowDown, ArrowUp, Equal } from 'lucide-react'
import { t } from '@/i18n'
import { type Delta, deltaText, type Direction, type Tone, toneOf } from '@/lib/delta'
import { unbreakableDop } from '@/lib/money'
import { cn } from '@/lib/utils'

const ICONS: Record<Direction, typeof ArrowUp> = { down: ArrowDown, same: Equal, up: ArrowUp }
const CHIP_TONE: Record<Tone, string> = {
  good: 'bg-down-soft text-down',
  neutral: 'bg-muted text-ink-2',
  bad: 'bg-up-soft text-up-ink',
}
const PLAIN_TONE: Record<Tone, string> = {
  good: 'text-down',
  neutral: 'text-ink-2',
  bad: 'text-up',
}

interface DeltaChipProps {
  delta: Delta
  /** More is good (income, what was left); by default less is good (spending). */
  higherIsBetter?: boolean
  /** `chip`: a filled pill for a headline; `plain`: coloured text for a row or a sentence. */
  variant?: 'chip' | 'plain'
  /** Leaves the percentage out (narrow rows). */
  amountOnly?: boolean
  className?: string
}

/** How an amount moved against its reference: an arrow, the absolute difference in RD$ with a
 * word («more», «less») and the percentage. The tone is in the colour, the direction in the
 * arrow and the word, so it reads without colour. */
export function DeltaChip({
  delta,
  higherIsBetter = false,
  variant = 'chip',
  amountOnly = false,
  className,
}: DeltaChipProps) {
  const tone = toneOf(delta.direction, higherIsBetter)
  const Icon = ICONS[delta.direction]
  const percent = !amountOnly && delta.direction !== 'same' && delta.percent !== null
  return (
    <span
      data-delta={delta.direction}
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1 font-semibold whitespace-nowrap tabular-nums',
        variant === 'chip'
          ? cn('min-h-7 rounded-full px-2.5 text-[13.5px]', CHIP_TONE[tone])
          : cn('text-[13px]', PLAIN_TONE[tone]),
        className,
      )}
    >
      <Icon size={variant === 'chip' ? 15 : 14} strokeWidth={2.6} aria-hidden="true" className="shrink-0" />
      <span>{unbreakableDop(deltaText(delta))}</span>
      {percent && (
        <span className="font-medium opacity-80">
          · {t('compare.delta.percent', { percent: delta.percent ?? 0 })}
        </span>
      )}
    </span>
  )
}
