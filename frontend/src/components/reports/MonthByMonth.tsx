import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { StatusPill } from '@/components/calm/StatusPill'
import { AMOUNT, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { MonthTotal } from '@/lib/api'
import { formatDop, NBSP } from '@/lib/money'
import { monthShortName } from '@/lib/months'
import { leftText, leftTone, MONTH_ROWS } from '@/lib/reportTrends'
import { reportsHref } from '@/lib/reportTabs'
import { cn } from '@/lib/utils'

interface MonthByMonthProps {
  /** The months up to the one in view, newest first. */
  rows: readonly MonthTotal[]
  month: string
  selection: Selection
  /** The months × categories table is open. */
  table: boolean
  onTable: (open: boolean) => void
}

const GRID = 'grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2'

function unbroken(text: string): string {
  return text.replace(/ /g, NBSP)
}

/** «Month by month»: what came in, what was spent and a pill with what was left (good; watch
 * when little was left; over with a minus when more went out). Each month opens its breakdown;
 * «See all months» opens the months × categories table. */
export function MonthByMonth({ rows, month, selection, table, onTable }: MonthByMonthProps) {
  const shown = rows.slice(0, MONTH_ROWS)
  return (
    <SectionCard title={t('reports.trends.byMonthTitle')}>
      <div aria-hidden="true" className={cn(GRID, 'pt-2 pb-1 text-[12px] font-bold text-ink-soft')}>
        <span />
        <span>{t('reports.trends.legendIncome')}</span>
        <span>{t('reports.trends.legendSpent')}</span>
        <span className="text-right">{t('reports.trends.left')}</span>
      </div>
      <ul data-testid="months-rows" className="flex flex-col">
        {shown.map((point) => (
          <li key={point.month} className="[&+&]:border-t [&+&]:border-line">
            <Link
              to={reportsHref('breakdown', point.month, selection)}
              aria-label={t('reports.trends.rowLabel', {
                month: point.label,
                income: formatDop(point.income_cents),
                spent: formatDop(point.total_cents),
                left: leftText(point),
              })}
              aria-current={point.month === month ? 'true' : undefined}
              className={cn(
                GRID,
                '-mx-2 min-h-11 rounded-tile px-2 py-[11px] text-[13.5px] text-ink-soft no-underline transition-colors hover:bg-ground',
                FOCUS,
              )}
            >
              <b className="text-[14.5px] font-bold text-ink">{monthShortName(point.month)}</b>
              <span className={cn('truncate', AMOUNT)}>{unbroken(formatDop(point.income_cents))}</span>
              <span className={cn('truncate', AMOUNT)}>{unbroken(formatDop(point.total_cents))}</span>
              <StatusPill tone={leftTone(point)}>{unbroken(leftText(point))}</StatusPill>
            </Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className={cn(NOTE, 'mt-2')}>{t('reports.page.empty')}</p>}
      <button
        type="button"
        aria-expanded={table}
        onClick={() => onTable(!table)}
        className={cn(
          '-mx-2 mt-1 flex min-h-11 items-center self-start rounded-full px-2 text-[14px] font-bold text-teal transition-colors hover:bg-chip',
          FOCUS,
        )}
      >
        {table ? t('reports.trends.hideTable') : t('reports.trends.showTable')}
      </button>
    </SectionCard>
  )
}
