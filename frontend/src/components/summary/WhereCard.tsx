import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { StatusPill } from '@/components/calm/StatusPill'
import { CARD_LINK, FOCUS, NOTE, ROW, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { colorFor, customColors } from '@/lib/categories'
import { reportsMonthHref } from '@/lib/home'
import type { Pace } from '@/lib/homeQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { whereCaption, whereRows } from '@/lib/summaryWhere'
import { cn } from '@/lib/utils'
import { moverHref } from '@/lib/verdict'

interface WhereCardProps {
  pace: Pace
  selection: Selection
  className?: string
}

/** «Where it goes»: the categories that changed most against last month to the same day, each
 * with its amount and a pill (over for a large rise, watch for a moderate one, good for a drop,
 * neutral for about the same); each row opens the month's expenses of that category. */
export function WhereCard({ pace, selection, className }: WhereCardProps) {
  const custom = customColors(useCategories().data ?? [])
  const rows = whereRows(pace)
  if (rows.length === 0) return null
  return (
    <div data-card="categories" className={cn('flex min-w-0 flex-col', className)}>
      <SectionCard
        title={t('home.calm.where.title')}
        className="flex-1"
        aside={
          <Link to={reportsMonthHref(pace.month, selection)} className={CARD_LINK}>
            {t('home.calm.where.reports')}
          </Link>
        }
      >
        <ul className="mt-1 flex flex-col">
          {rows.map((row) => (
            <li key={row.category} className="[&+&]:border-t [&+&]:border-line">
              <Link
                to={moverHref(row.category, pace.month, selection)}
                data-where-row={row.category}
                data-tone={row.tone}
                className={cn(ROW, '-mx-2 rounded-tile px-2 no-underline hover:bg-ground', FOCUS)}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: colorFor([], row.category, custom) }}
                  />
                  <span className={cn(ROW_NAME, 'min-w-0')}>
                    <span className="block truncate">{row.category}</span>
                    <small className={cn(NOTE, 'block font-normal')}>{whereCaption(row.previous, pace)}</small>
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={ROW_AMOUNT}>{unbreakableDop(formatDop(row.current))}</span>
                  <StatusPill tone={row.tone}>{row.pill}</StatusPill>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  )
}
