import { ArrowDown, ArrowUp, Equal } from 'lucide-react'
import { Link } from 'react-router'
import { t } from '@/i18n'
import { colorFor, customColors } from '@/lib/categories'
import { type Delta, deltaText, type Direction, type Tone, toneOf } from '@/lib/delta'
import { formatDop, formatSignedDop, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { cn } from '@/lib/utils'

const ICONS: Record<Direction, typeof ArrowUp> = { down: ArrowDown, same: Equal, up: ArrowUp }
const TONE: Record<Tone, string> = { good: 'text-down', neutral: 'text-ink-2', bad: 'text-up' }
const ROW =
  'relative z-[2] -mx-2 flex min-h-12 @max-2xl:min-h-11 @max-2xl:py-1 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-foreground no-underline'
const PRESSABLE = 'outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50'
/** The line under the name lines up with the name, past the chip's square. */
const UNDER_NAME = 'pl-[18px] text-[12.5px] leading-snug text-muted-foreground tabular-nums'

interface VarianceRowProps {
  label: string
  /** The amount now and the one it is compared with, in cents. */
  current: number
  previous: number
  delta: Delta
  /** No longer drawn (the row has no bar); kept so existing callers still type-check. */
  scale?: number
  /** Where the row leads; without it the row is plain text. */
  href?: string
  higherIsBetter?: boolean
  /** What `previous` is (see `referenceLabel`); "before" by default. */
  reference?: string
  /** The category's colour; by default its fixed one (`customColors`). */
  color?: string
  /** A short name for `reference` (e.g. the month, "nov"): on narrow containers the row becomes
   * one line, with "nov: RD$ X" beside the name instead of the line under it. */
  shortReference?: string
}

/** One line of «what changed most»: the category's chip, what it is compared with under it, and
 * the signed difference at the end. */
export function VarianceRow({
  label,
  current,
  previous,
  delta,
  href,
  higherIsBetter = false,
  reference = t('compare.reference.before'),
  color,
  shortReference,
}: VarianceRowProps) {
  const custom = customColors(useCategories().data ?? [])
  const amounts = { current: formatDop(current), previous: formatDop(previous) }
  const content = (
    <>
      <span
        className={cn(
          'flex min-w-0 flex-col gap-0.5',
          shortReference && '@max-2xl:flex-row @max-2xl:items-baseline @max-2xl:gap-2',
        )}
      >
        <CategoryChip label={label} color={color ?? colorFor([label], label, custom)} />
        <span className={cn(UNDER_NAME, shortReference && '@max-2xl:hidden')}>
          {unbreakableDop(t('compare.row.reference', { reference, amount: amounts.previous }))}
        </span>
        {shortReference && (
          <span aria-hidden="true" className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums @2xl:hidden">
            {unbreakableDop(t('compare.row.reference', { reference: shortReference, amount: amounts.previous }))}
          </span>
        )}
      </span>
      <SignedDifference delta={delta} higherIsBetter={higherIsBetter} />
    </>
  )
  const name = t('compare.row.referenceLabel', { label, delta: deltaText(delta), reference, ...amounts })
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

/** A category's route chip: a small square in its colour and its name. */
export function CategoryChip({ label, color }: { label: string; color: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        data-category-color={color}
        className="size-2.5 shrink-0 rounded-[3px]"
        style={{ background: color }}
      />
      <span className="min-w-0 truncate text-[14px] font-medium">{label}</span>
    </span>
  )
}

interface SignedDifferenceProps {
  delta: Delta
  higherIsBetter?: boolean
  className?: string
}

/** The difference in condensed figures with its sign and an arrow, so it reads without colour:
 * "+RD$ 2,300", "−RD$ 1,200" or «Casi igual». */
export function SignedDifference({ delta, higherIsBetter = false, className }: SignedDifferenceProps) {
  const tone = toneOf(delta.direction, higherIsBetter)
  const Icon = ICONS[delta.direction]
  return (
    <span
      data-delta={delta.direction}
      data-tone={tone}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 font-heading text-[17px] font-semibold tracking-[0.02em] whitespace-nowrap tabular-nums',
        TONE[tone],
        className,
      )}
    >
      <Icon size={14} strokeWidth={2.6} aria-hidden="true" className="shrink-0" />
      {delta.direction === 'same'
        ? t('compare.delta.same')
        : unbreakableDop(formatSignedDop(delta.cents))}
    </span>
  )
}
