import type { ReactNode } from 'react'
import { FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { QuickView } from '@/lib/transactions'
import { cn } from '@/lib/utils'

/** What a chip shows: the month, a quick view inside it, or the whole history. */
export type QuickChoice = 'month' | QuickView | 'all'

interface QuickChipsProps {
  active: QuickChoice
  /** Rows of the month to review and rows not shown yet; a chip with none is left out (unless it
   * is the one on). */
  reviewCount: number
  newCount: number
  onPick: (choice: QuickChoice) => void
  /** First in the row (the phone's pending filter, with its count). */
  leading?: ReactNode
}

/** One row of round chips over the list: This month (teal when on), To review · N, New · N and
 * All. It scrolls sideways when it does not fit, and that never changes the month. */
export function QuickChips({ active, reviewCount, newCount, onPick, leading = null }: QuickChipsProps) {
  const chips: { choice: QuickChoice; label: string; shown: boolean; plain?: boolean }[] = [
    { choice: 'month', label: t('transactions.filters.scopeMonth'), shown: true },
    { choice: 'review', label: t('transactions.quick.review', { count: reviewCount }), shown: reviewCount > 0 },
    { choice: 'new', label: t('transactions.quick.new', { count: newCount }), shown: newCount > 0 },
    { choice: 'all', label: t('transactions.filters.scopeAll'), shown: true, plain: true },
  ]
  return (
    <div
      role="group"
      aria-label={t('transactions.filters.scope')}
      data-no-swipe=""
      className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0"
    >
      {leading}
      {chips
        .filter((chip) => chip.shown || chip.choice === active)
        .map((chip) => {
          const on = chip.choice === active
          return (
            <button
              key={chip.choice}
              type="button"
              aria-pressed={on}
              onClick={() => {
                if (!on) onPick(chip.choice)
              }}
              // The pill is 34 px; the button around it makes the 44 px target.
              className={cn('group flex min-h-11 shrink-0 items-center rounded-full', FOCUS)}
            >
              <span
                className={cn(
                  'rounded-full px-[13px] py-[7px] text-[13.5px] leading-[1.45] font-bold whitespace-nowrap tabular-nums transition-colors',
                  on
                    ? 'bg-teal text-on-teal'
                    : chip.plain
                      ? 'text-ink-soft shadow-[inset_0_0_0_1px_var(--track)] group-hover:bg-chip'
                      : 'bg-chip text-chip-ink group-hover:bg-[color-mix(in_oklch,var(--chip),var(--ink)_6%)]',
                )}
              >
                {chip.label}
              </span>
            </button>
          )
        })}
    </div>
  )
}
