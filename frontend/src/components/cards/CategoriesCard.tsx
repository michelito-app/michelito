import { Link } from 'react-router'
import { CategoryChip, SignedDifference } from '@/components/compare/VarianceRow'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import type { CategoryLine } from '@/lib/api'
import {
  type CategoryBar,
  categoryBars,
  colorFor,
  customColors,
  referenceLabel,
} from '@/lib/categories'
import { deltaText } from '@/lib/delta'
import { monthSpendingHref } from '@/lib/home'
import { usePace } from '@/lib/homeQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { Card, ROW_LINK } from './Card'

interface CategoriesCardProps {
  month: string
  categories: readonly CategoryLine[]
  selection: Selection
}

/** «Categories»: the five with the most spending, each as a bar of this month in its colour with
 * a tick at its usual (the habitual, or last month to the same day) and the difference. Each row
 * opens the month's expenses of that category; the title, all of them. */
export function CategoriesCard({ month, categories, selection }: CategoriesCardProps) {
  const pace = usePace(month, selection).data
  const custom = customColors(useCategories().data ?? [])
  const { basis, bars } = categoryBars(categories, pace)
  // Without the pace only the habitual is a basis, and it names no month.
  const reference = basis ? referenceLabel(basis, pace?.previous_month ?? month) : null
  const ranking = categories.map((line) => line.category)
  const scale = Math.max(0, ...bars.flatMap((bar) => [bar.cents, bar.usual ?? 0]))
  return (
    <Card
      id="categories"
      title={t('home.categories.title')}
      titleHref={monthSpendingHref(month, selection)}
    >
      {bars.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t('home.categories.none')}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {bars.map((bar) => (
            <li key={bar.category}>
              <BarRow
                bar={bar}
                color={colorFor(ranking, bar.category, custom)}
                scale={scale}
                reference={reference}
                href={transactionsHref({ month, category: bar.category, kind: 'expense' }, selection)}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

interface BarRowProps {
  bar: CategoryBar
  color: string
  scale: number
  reference: string | null
  href: string
}

function BarRow({ bar, color, scale, reference, href }: BarRowProps) {
  const share = (cents: number) => (scale > 0 ? Math.min(100, Math.max(0, (cents / scale) * 100)) : 0)
  const amount = formatDop(bar.cents)
  const comparison =
    bar.usual !== null && bar.delta !== null && reference !== null
      ? { usual: bar.usual, delta: bar.delta, reference }
      : null
  const name = comparison
    ? t('compare.bars.label', {
        label: bar.category,
        amount,
        delta: deltaText(comparison.delta),
        reference: comparison.reference,
        usual: formatDop(comparison.usual),
      })
    : t('compare.bars.only', { label: bar.category, amount })
  return (
    <Link
      to={href}
      aria-label={name}
      data-category-bar={bar.category}
      className={`${ROW_LINK} flex-col items-stretch gap-1.5 py-2`}
    >
      <span className="flex items-baseline justify-between gap-3">
        <CategoryChip label={bar.category} color={color} />
        <span className="shrink-0 font-heading text-[17px] font-semibold tracking-[0.02em] whitespace-nowrap tabular-nums">
          {unbreakableDop(amount)}
        </span>
      </span>
      <span aria-hidden="true" className="relative block h-2 rounded-[2px] bg-track">
        <span
          className="absolute inset-y-0 left-0 rounded-[2px]"
          style={{ width: `${share(bar.cents)}%`, background: color }}
        />
        {comparison && (
          <span
            data-usual-tick=""
            className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `clamp(1px, ${share(comparison.usual)}%, calc(100% - 1px))` }}
          />
        )}
      </span>
      {comparison && (
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate text-[12.5px] text-muted-foreground tabular-nums">
            {unbreakableDop(t('compare.row.reference', {
                reference: comparison.reference,
                amount: formatDop(comparison.usual),
              }))}
          </span>
          <SignedDifference delta={comparison.delta} className="text-[15px]" />
        </span>
      )}
    </Link>
  )
}
