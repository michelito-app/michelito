import { SectionCard } from '@/components/calm/SectionCard'
import { CARD_LINK, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { atypicalNote, flagText } from '@/lib/anomalies'
import type { MonthTotal } from '@/lib/api'
import { fillShare } from '@/lib/calm'
import { formatDop } from '@/lib/money'
import { monthPhrase, monthShortName } from '@/lib/months'
import { LONG_SPAN, SHORT_SPAN, type Span } from '@/lib/reportTrends'
import { cn } from '@/lib/utils'

interface TrendChartProps {
  /** The months shown, oldest first. */
  points: readonly MonthTotal[]
  /** The month in view: its column sits on the ground colour. */
  month: string
  span: Span
  onSpan: (span: Span) => void
  onSelect: (month: string) => void
}

/** A column's spoken name: the month, what came in, what was spent and, when atypical, why. */
function columnLabel(point: MonthTotal): string {
  const base = t('reports.trends.columnLabel', {
    month: monthPhrase(point.month),
    income: formatDop(point.income_cents),
    spent: formatDop(point.total_cents),
  })
  const flag = flagText(point)
  return flag ? `${base} ${t('reports.trends.columnFlag', { flag })}` : base
}

type Arrow = 'up' | 'down'

/** The arrows over an atypical column: spending first, then income (up above the usual, down below). */
function flagArrows(point: MonthTotal): Arrow[] {
  return [point.spent_flag, point.income_flag]
    .filter((flag) => flag !== null)
    .map((flag) => (flag === 'down' ? 'down' : 'up'))
}

/** One arrow, drawn rather than typed: a text glyph takes the width of whatever font the system
 * falls back to, and two of them could spill out of a narrow column. The glyph stays as hidden
 * text so the mark still reads ▲ or ▼. */
function ArrowMark({ arrow }: { arrow: Arrow }) {
  return (
    <>
      <svg width="8" height="7" viewBox="0 0 8 7" className="fill-current">
        <polygon points={arrow === 'up' ? '4,0 8,7 0,7' : '0,0 8,0 4,7'} />
      </svg>
      <span className="sr-only">{arrow === 'up' ? '▲' : '▼'}</span>
    </>
  )
}

/** «Last 6 months»: paired bars per month, what came in (teal-light) and what was spent (teal).
 * A column opens its month; «See 12» widens the chart to the twelve months. */
export function TrendChart({ points, month, span, onSpan, onSelect }: TrendChartProps) {
  const max = Math.max(0, ...points.flatMap((point) => [point.income_cents, point.total_cents]))
  const other: Span = span === SHORT_SPAN ? LONG_SPAN : SHORT_SPAN
  const note = atypicalNote([...points])
  const columns = { gridTemplateColumns: `repeat(${Math.max(points.length, 1)}, minmax(0, 1fr))` }
  return (
    <SectionCard
      title={t('reports.trends.chartTitle', { count: span })}
      aside={
        <button type="button" aria-pressed={span === LONG_SPAN} onClick={() => onSpan(other)} className={CARD_LINK}>
          {t('reports.trends.see', { count: other })}
        </button>
      }
    >
      <p className={cn(NOTE, 'mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1')}>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-teal-light" />
          {t('reports.trends.legendIncome')}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-teal" />
          {t('reports.trends.legendSpent')}
        </span>
        <span>{t('reports.trends.legendUnit')}</span>
      </p>
      <ul
        aria-label={t('reports.trends.monthsLabel')}
        data-no-swipe=""
        className="mt-3.5 grid h-[170px] items-end gap-1.5 border-b border-track"
        style={columns}
      >
        {points.map((point) => {
          const selected = point.month === month
          const flag = flagText(point)
          return (
            <li key={point.month} className="flex h-full min-w-0">
              <button
                type="button"
                aria-label={columnLabel(point)}
                aria-current={selected ? 'true' : undefined}
                title={columnLabel(point)}
                onClick={() => onSelect(point.month)}
                className={cn(
                  'relative flex h-full w-full items-end justify-center gap-[3px] rounded-t-[10px] px-0.5 transition-colors hover:bg-ground/70',
                  selected && 'bg-ground hover:bg-ground',
                  FOCUS,
                )}
              >
                {flag && (
                  <span
                    aria-hidden="true"
                    data-testid="trend-mark"
                    className="absolute top-1.5 flex gap-0.5 text-watch-ink"
                  >
                    {flagArrows(point).map((arrow, index) => (
                      <ArrowMark key={index} arrow={arrow} />
                    ))}
                  </span>
                )}
                {[
                  { cents: point.income_cents, fill: 'bg-teal-light' },
                  { cents: point.total_cents, fill: 'bg-teal' },
                ].map((bar) => (
                  <span
                    key={bar.fill}
                    aria-hidden="true"
                    className={cn('block w-full max-w-[13px] rounded-t-[5px]', bar.fill, point.partial && 'opacity-60')}
                    style={{ height: `${fillShare(bar.cents, max) * 0.86}%` }}
                  />
                ))}
              </button>
            </li>
          )
        })}
      </ul>
      <div aria-hidden="true" className="mt-1.5 grid gap-1.5 text-center text-[12px] text-ink-soft" style={columns}>
        {points.map((point) => (
          <span key={point.month} className={cn('truncate', point.month === month && 'font-extrabold text-ink')}>
            {monthShortName(point.month)}
          </span>
        ))}
      </div>
      {note && <p className={cn(NOTE, 'mt-2.5')}>{note}</p>}
    </SectionCard>
  )
}
