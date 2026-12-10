import { useState } from 'react'
import { SectionCard } from '@/components/calm/SectionCard'
import { BUTTON_PRIMARY, CARD_LINK, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Category } from '@/lib/api'
import { type Budget, FILTERED_NOTE, missingText } from '@/lib/budget'
import { splitLines } from '@/lib/budgetCalm'
import { useActivateBudget } from '@/lib/budgetQueries'
import { colorFor, customColors } from '@/lib/categories'
import { cn } from '@/lib/utils'
import { CategoryRow } from './CategoryRow'

interface CategoryBudgetProps {
  budget: Budget
  categories: readonly Category[] | undefined
}

/** "Categories": the four over or closest to their cap, then "See all N categories"; "Edit caps"
 * shows every category with its cap editor. Not activated, it offers to activate it. */
export function CategoryBudget({ budget, categories }: CategoryBudgetProps) {
  const [editing, setEditing] = useState(false)
  const [expanded, setExpanded] = useState(false)
  if (!budget.active) return <Activate />
  const custom = customColors(categories ?? [])
  const missing = missingText(budget.missing)
  const { shown, more } = splitLines(budget.lines)
  const moreActive = more.filter((line) => line.active)
  const rows = editing ? [...shown, ...more] : expanded ? [...shown, ...moreActive] : shown
  const total = shown.length + moreActive.length
  return (
    <SectionCard
      title={t('budget.categories.title')}
      aside={
        <button
          type="button"
          aria-pressed={editing}
          className={cn(CARD_LINK, 'bg-transparent')}
          onClick={() => setEditing((value) => !value)}
        >
          {editing ? t('budget.categories.done') : t('budget.categories.edit')}
        </button>
      }
    >
      {editing && <p className={cn(NOTE, 'mt-1.5')}>{t('budget.categories.help')}</p>}
      {budget.filtered && (
        <p data-testid="budget-filtered" className={cn(NOTE, 'mt-1.5 font-bold')}>
          {FILTERED_NOTE}
        </p>
      )}
      {missing && (
        <p role="status" data-testid="budget-partial" className="mt-1.5 text-[13px] leading-[1.4] text-watch-ink">
          {missing}
        </p>
      )}
      <ul className="mt-1 flex flex-col">
        {rows.map((line) => (
          <CategoryRow
            key={line.category_id}
            line={line}
            month={budget.month}
            color={colorFor([], line.category, custom)}
            editable={editing}
          />
        ))}
      </ul>
      {!editing && moreActive.length > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className={cn(
            'mt-1 flex min-h-11 w-full items-center justify-center rounded-full text-[14px] font-bold text-teal transition-colors hover:bg-chip',
            FOCUS,
          )}
        >
          {expanded ? t('budget.categories.fewer') : t('budget.categories.all', { count: total })}
        </button>
      )}
    </SectionCard>
  )
}

function Activate() {
  const activate = useActivateBudget()
  return (
    <SectionCard title={t('budget.categories.title')}>
      <p className={cn(NOTE, 'mt-1.5 text-[14.5px]')}>{t('budget.activate.help')}</p>
      <div className="mt-3.5">
        <button
          type="button"
          className={BUTTON_PRIMARY}
          disabled={activate.isPending}
          onClick={() => activate.mutate()}
        >
          {activate.isPending ? t('budget.activate.pending') : t('budget.activate.button')}
        </button>
      </div>
      {activate.isError && (
        <p role="alert" className="mt-2 text-[13px] text-over-ink">
          {t('budget.activate.error', { message: activate.error.message })}
        </p>
      )}
    </SectionCard>
  )
}
