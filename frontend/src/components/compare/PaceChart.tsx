import { Link } from 'react-router'
import { LOCALE, t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { curvePoints, txHref } from '@/lib/home'
import type { Pace } from '@/lib/homeQueries'
import { formatDop, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { axisTop, monthSubject } from '@/lib/verdict'

export const PACE_CHART_HEIGHT = 168
const PAD_TOP = 8 // room for the dots at the top
const PAD_BOTTOM = 8 // room for the dots on the baseline
/** Closer than this (percent of the width) to an end, today's tick replaces that end's day. */
const TICK_CLEARANCE = 14
// Last month's line: the app's neutral grey, 3.7:1 on the card (see lib/colors.ts).
const PREVIOUS_STROKE = 'var(--color-transfer)'

// The gridline labels live in a gutter left of the plot, in short form («80 mil»): the card
// already says everything is RD$.
const GUTTER = 'ml-11'
const SHORT = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

/** The two cumulative curves without one-off expenses (this month solid green, last month
 * dashed grey) over two labelled gridlines (the scale); today marked on the curve and on the day axis, last
 * month's closing amount in the legend and each one-off expense as a dot that opens it. */
export function PaceChart({ pace, selection }: { pace: Pace; selection: Selection }) {
  const days = curvePoints(pace.current_cents, pace.previous_cents, pace.days_in_month).length
  const top = axisTop(Math.max(0, ...pace.current_cents, ...pace.previous_cents))
  const x = (day: number) => (days <= 1 ? 0 : ((day - 1) / (days - 1)) * 100)
  const y = (cents: number) =>
    PAD_TOP + (1 - cents / top) * (PACE_CHART_HEIGHT - PAD_TOP - PAD_BOTTOM)
  const path = (values: readonly number[]) =>
    values.map((cents, index) => `${index === 0 ? 'M' : 'L'}${x(index + 1)},${y(cents)}`).join(' ')
  const today = pace.through_day
  const todayCents = pace.current_cents[today - 1] ?? 0
  const previousEnd = pace.previous_cents[pace.previous_cents.length - 1] ?? 0
  const hasPrevious = previousEnd > 0
  const marksToday = today > 0 && !pace.finished
  const description = pace.finished
    ? t('home.spending.chartWhole', {
        current: formatDop(todayCents),
        previous: formatDop(pace.previous_same_day_cents),
      })
    : t('home.spending.chart', {
        current: formatDop(todayCents),
        day: today,
        previous: formatDop(pace.previous_same_day_cents),
      })
  return (
    <div data-testid="pace-chart" className="flex flex-col gap-1.5">
      <div className={`pointer-events-none relative ${GUTTER}`} style={{ height: PACE_CHART_HEIGHT }}>
        {[top, top / 2].map((cents) => (
          <div
            key={cents}
            aria-hidden="true"
            data-testid="pace-gridline"
            className="absolute inset-x-0 border-t border-border"
            style={{ top: y(cents) }}
          >
            <span className="absolute right-full -translate-y-1/2 pr-1.5 text-[10.5px] leading-none whitespace-nowrap text-muted-foreground tabular-nums">
              {SHORT.format(cents / 100)}
            </span>
          </div>
        ))}
        <div aria-hidden="true" className="absolute inset-x-0 border-t border-ink-2/40" style={{ top: y(0) }} />
        {marksToday && (
          <div
            aria-hidden="true"
            className="absolute w-px bg-border"
            style={{ left: `${x(today)}%`, top: y(todayCents), bottom: PAD_BOTTOM }}
          />
        )}
        <svg
          role="img"
          aria-label={description}
          viewBox={`0 0 100 ${PACE_CHART_HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {hasPrevious && pace.previous_cents.length > 1 && (
            <path
              data-series="previous"
              d={path(pace.previous_cents)}
              fill="none"
              stroke={PREVIOUS_STROKE}
              strokeWidth={2}
              strokeDasharray="5 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {pace.current_cents.length > 1 && (
            <path
              data-series="current"
              d={path(pace.current_cents)}
              fill="none"
              stroke="var(--primary)"
              strokeWidth={2.5}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {today > 0 && (
          <span
            data-testid="curve-today"
            aria-hidden="true"
            className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary"
            style={{ left: `${x(today)}%`, top: y(todayCents) }}
          />
        )}
        {pace.one_offs.map((item) => {
          const day = Number(item.day.slice(8, 10))
          return (
            <Link
              key={item.fingerprint}
              to={txHref(item, selection)}
              data-one-off=""
              aria-label={t('home.spending.oneOff', {
                merchant: item.merchant,
                amount: formatDop(item.amount_cents),
                day: shortDay(item.day),
              })}
              className="group pointer-events-auto absolute z-[2] flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              style={{ left: `${x(day)}%`, top: y(pace.current_cents[day - 1] ?? 0) }}
            >
              <span className="size-3 rounded-full border-2 border-ink-2 bg-card group-hover:bg-ink-2" />
            </Link>
          )
        })}
      </div>
      <DayAxis days={days} today={marksToday ? today : null} at={x} />
      <p aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-primary" />
          {monthSubject(pace.month)}
        </span>
        {hasPrevious && (
          <span data-testid="pace-previous-end" className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-transfer" />
            {unbreakableDop(
              t('home.spending.legendPrevious', {
                previous: monthSubject(pace.previous_month),
                amount: formatDop(previousEnd),
              }),
            )}
          </span>
        )}
        {pace.one_offs.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-full border-2 border-ink-2" />
            {t('home.spending.legendOneOff')}
          </span>
        )}
      </p>
    </div>
  )
}

interface DayAxisProps {
  days: number
  /** Today's day in a month in progress; null in a finished month. */
  today: number | null
  at: (day: number) => number
}

/** The day axis: the first and last day, and today in between (it takes the place of an end it
 * would sit on). */
function DayAxis({ days, today, at }: DayAxisProps) {
  const position = today === null ? null : at(today)
  const nearStart = position !== null && position < TICK_CLEARANCE
  const nearEnd = position !== null && position > 100 - TICK_CLEARANCE
  return (
    <div
      aria-hidden="true"
      className={`relative h-3.5 ${GUTTER} text-[10.5px] leading-none text-muted-foreground tabular-nums`}
    >
      {!nearStart && <span className="absolute left-0">1</span>}
      {!nearEnd && <span className="absolute right-0">{days}</span>}
      {today !== null && position !== null && (
        <span
          data-testid="pace-today-tick"
          className="absolute font-semibold whitespace-nowrap text-foreground"
          style={
            nearStart
              ? { left: 0 }
              : nearEnd
                ? { right: 0 }
                : { left: `${position}%`, transform: 'translateX(-50%)' }
          }
        >
          {t('home.spending.todayTick', { day: today })}
        </span>
      )}
    </div>
  )
}
