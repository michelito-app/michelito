import { useState } from 'react'
import { Link } from 'react-router'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { SectionCard } from '@/components/calm/SectionCard'
import { CARD_LINK, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import type { CategoryLine } from '@/lib/api'
import { colorFor, customColors } from '@/lib/categories'
import { formatDop, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { CATEGORY_ROWS, categoryCaption } from '@/lib/reportBreakdown'
import { splitTop } from '@/lib/summary'
import { cn } from '@/lib/utils'

interface CategoriesCardProps {
  month: string
  categories: readonly CategoryLine[]
  selection: Selection
}

/** «Categories»: dot, name and amount, a bar in the category's colour and its usual under it (or
 * «one-off»). Four rows, then «See all». Each opens its transactions of the month. */
export function CategoriesCard({ month, categories, selection }: CategoriesCardProps) {
  const [all, setAll] = useState(false)
  const custom = customColors(useCategories().data ?? [])
  const max = Math.max(0, ...categories.map((c) => c.amount_cents))
  const { shown, rest } = splitTop(categories, CATEGORY_ROWS, all)
  return (
    <SectionCard
      title={t('reports.categories.title')}
      aside={
        (all || rest.length > 0) && (
          <button type="button" aria-expanded={all} onClick={() => setAll((value) => !value)} className={CARD_LINK}>
            {all ? t('reports.categories.seeLess') : t('reports.categories.seeAll', { count: categories.length })}
          </button>
        )
      }
    >
      {categories.length === 0 ? (
        <p className={cn(NOTE, 'mt-2')}>{t('reports.categories.empty')}</p>
      ) : (
        <ul data-testid="breakdown-categories" className="mt-1 flex flex-col">
          {shown.map((line) => {
            const color = colorFor([], line.category, custom)
            const caption = categoryCaption(line)
            return (
              <li key={line.category} className="[&+&]:border-t [&+&]:border-line">
                <Link
                  to={transactionsHref({ month, category: line.category }, selection)}
                  aria-label={t('reports.categories.rowLabel', {
                    label: line.category,
                    amount: formatDop(line.amount_cents),
                  })}
                  className={cn(
                    '-mx-2 flex flex-col rounded-tile px-2 py-[13px] text-ink no-underline transition-colors hover:bg-ground',
                    FOCUS,
                  )}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className={cn(ROW_NAME, 'flex min-w-0 items-center gap-2')}>
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
                      <span className="min-w-0 truncate">{line.category}</span>
                    </span>
                    <span className={ROW_AMOUNT}>{unbreakableDop(formatDop(line.amount_cents))}</span>
                  </span>
                  <ProgressBar value={line.amount_cents} max={max} color={color} height={8} className="mt-2.5 mb-[7px]" />
                  {caption && <span className={NOTE}>{caption}</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}
