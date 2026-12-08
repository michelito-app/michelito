import { Link } from 'react-router'
import { t } from '@/i18n'
import { colorFor, customColors } from '@/lib/categories'
import { type Against, type Delta, deltaText, rowAmounts, rowLabel } from '@/lib/delta'
import { formatDop, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { CategoryChip, SignedDifference } from './VarianceRow'

const ROW =
  'relative z-[2] -mx-2 flex min-h-12 flex-col justify-center gap-1 rounded-lg px-2 py-1.5 text-foreground no-underline'
const PRESSABLE = 'outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50'
/** The bar and the line under it line up with the name, past the chip's square. */
const UNDER_NAME = 'ml-[18px]'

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
  /** The category's colour; by default its fixed one (`customColors`). */
  color?: string
}

/** One line of a comparison in Reports (Changes): the category's chip and the signed difference,
 * over a bar of the amount now in the category's colour with a tick where it was before. */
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
  color,
}: ChangeBarRowProps) {
  const custom = customColors(useCategories().data ?? [])
  const fill = color ?? colorFor([label], label, custom)
  const share = (cents: number) => (scale > 0 ? Math.min(100, Math.max(0, (cents / scale) * 100)) : 0)
  const amounts = { current: formatDop(current), previous: formatDop(previous) }
  const showPercent = percent && delta.direction !== 'same' && delta.percent !== null
  const content = (
    <>
      <span className="flex items-center justify-between gap-3">
        <CategoryChip label={label} color={fill} />
        <span className="flex shrink-0 items-baseline gap-1.5">
          {showPercent && (
            <span className="text-[12px] text-muted-foreground tabular-nums">
              {t('compare.delta.percent', { percent: delta.percent ?? 0 })}
            </span>
          )}
          <SignedDifference delta={delta} higherIsBetter={higherIsBetter} />
        </span>
      </span>
      <span aria-hidden="true" className={cn(UNDER_NAME, 'relative my-1 block h-1.5 rounded-full bg-muted')}>
        <span
          className="absolute inset-y-0 left-0 rounded-full"
          style={{ width: `${share(current)}%`, background: fill }}
        />
        <span
          data-testid="variance-before"
          className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
          style={{ left: `clamp(1px, ${share(previous)}%, calc(100% - 1px))` }}
        />
      </span>
      <span className={cn(UNDER_NAME, 'text-[12.5px] leading-snug text-muted-foreground tabular-nums')}>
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
