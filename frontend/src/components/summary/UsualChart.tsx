import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { FOCUS, NOTE } from '@/components/calm/styles'
import { LOCALE, t } from '@/i18n'
import type { Pace } from '@/lib/homeQueries'
import { unbreakableDop } from '@/lib/money'
import { monthName } from '@/lib/months'
import { oneOffsTotal } from '@/lib/verdict'
import { type ChartLabel, chartLabels, pathOf, usualChart, usualToDate } from '@/lib/usual'
import { cn } from '@/lib/utils'
import { monthSubject } from '@/lib/verdict'

/** The plot and its day labels: its height is held before it is measured, so nothing moves. */
export const USUAL_CHART_HEIGHT = 160
const LABEL_Y = USUAL_CHART_HEIGHT - 3
const GAP_OPACITY = 0.12
/** Room on the left for the amounts of the scale (px). */
export const Y_GUTTER = 54
const SHORT = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

/** This month against what is usual: the month's cumulative spending without one-offs (solid,
 * teal) and the mean of up to six months before (dashed, soft), every day, over a scale of round
 * amounts; the gap between them shaded up to today, today's dots with their values and «HOY» in a
 * month in progress, the usual whole month at the end of the dashed line, a legend (which says
 * when one-offs are left out) and a visible link to the month's expenses. The plot itself is not a
 * link: tapping it does nothing. */
export function UsualChart({ pace, href }: { pace: Pace; href: string }) {
  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  const plot = Math.max(width - Y_GUTTER, 0)
  const chart = usualChart(pace, plot, USUAL_CHART_HEIGHT)
  const month = monthSubject(pace.month)
  const labels = chart && chartLabels(chart, plot, pace.finished)
  const usualEnd = pace.average_cents[pace.average_cents.length - 1] ?? 0
  // The dots' values: the month so far, and what is usual by today (the same figure the line
  // above the chart says).
  const monthNow = pace.current_cents[pace.current_cents.length - 1] ?? 0
  const usualNow = usualToDate(pace)
  const withoutOneOffs = oneOffsTotal(pace).count > 0
  return (
    <div className="mt-4" data-usual-chart="" data-finished={pace.finished ? '' : undefined}>
      <div>
        <div ref={box} style={{ height: USUAL_CHART_HEIGHT }}>
          {chart && (
            <svg
              width={width}
              height={USUAL_CHART_HEIGHT}
              viewBox={`0 0 ${width} ${USUAL_CHART_HEIGHT}`}
              role="img"
              aria-label={t('home.calm.chart.label')}
              className="block overflow-visible"
            >
              {chart.ticks.map((tick) => (
                <g key={tick.cents} data-tick={tick.cents}>
                  <line x1={Y_GUTTER} x2={width} y1={tick.y} y2={tick.y} stroke="var(--track)" strokeDasharray="2 3" />
                  <text x={Y_GUTTER - 6} y={tick.y} textAnchor="end" dominantBaseline="middle" className="fill-ink-soft text-[10.5px] tabular-nums">
                    {unbreakableDop(`RD$ ${SHORT.format(tick.cents / 100)}`)}
                  </text>
                </g>
              ))}
              <text x={Y_GUTTER - 6} y={chart.zero} textAnchor="end" dominantBaseline="middle" className="fill-ink-soft text-[10.5px] tabular-nums">
                0
              </text>
              <g transform={`translate(${Y_GUTTER},0)`}>
              <line x1={0} x2={plot} y1={chart.zero} y2={chart.zero} stroke="var(--track)" />
              <path d={pathOf(chart.gap, true)} fill="var(--teal)" opacity={GAP_OPACITY} />
              <path
                d={pathOf(chart.usual)}
                fill="none"
                stroke="var(--ink-soft)"
                strokeWidth={2}
                strokeDasharray="4 4"
                strokeLinecap="round"
                data-line="usual"
              />
              <path
                d={pathOf(chart.month)}
                fill="none"
                stroke="var(--teal)"
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                data-line="month"
              />
              <circle cx={chart.end.usual.x} cy={chart.end.usual.y} r={3.5} fill="var(--card)" stroke="var(--ink-soft)" strokeWidth={1.8} />
              <circle cx={chart.end.month.x} cy={chart.end.month.y} r={5} fill="var(--teal)" stroke="var(--background)" strokeWidth={2} />
              {labels && (
                <>
                  <Value label={labels.usual} className="fill-ink-soft text-[11.5px]" data="usual">
                    {pace.finished
                      ? t('home.calm.chart.usualMonth', { amount: short(usualNow) })
                      : t('home.calm.chart.usualToday', { amount: short(usualNow) })}
                  </Value>
                  <Value label={labels.month} className="fill-teal text-[12.5px] font-bold" data="month">
                    {t('home.calm.chart.mine', { amount: short(monthNow) })}
                  </Value>
                  {labels.whole && (
                    <Value label={labels.whole} className="fill-ink-soft text-[11.5px]" data="whole">
                      {t('home.calm.chart.usualMonth', { amount: short(usualEnd) })}
                    </Value>
                  )}
                </>
              )}
              {chart.today !== null && (
                <text x={chart.today} y={LABEL_Y} textAnchor={todayAnchor(chart.today, plot)} className="fill-ink text-[10.5px] font-bold tracking-[.04em]" data-today="">
                  {t('home.calm.chart.today')}
                </text>
              )}
              {!nearToday(chart.today, 0) && (
                <text x={0} y={LABEL_Y} className="fill-ink-soft text-[10.5px] font-bold">
                  1
                </text>
              )}
              {!nearToday(chart.today, plot) && (
                <text x={plot} y={LABEL_Y} textAnchor="end" className="fill-ink-soft text-[10.5px] font-bold">
                  {chart.days}
                </text>
              )}
              </g>
            </svg>
          )}
        </div>
      </div>
      <div className={cn(NOTE, 'mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]')}>
        <span className="flex items-center gap-1.5">
          <i className="w-[18px] border-t-[2.6px] border-teal" />
          {withoutOneOffs ? t('home.calm.chart.withoutOneOffs', { month }) : month}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="w-[18px] border-t-2 border-dashed border-ink-soft" />
          {t('home.calm.chart.usual', { count: pace.average_months })}
        </span>
      </div>
      <Link
        to={href}
        className={cn('mt-2.5 inline-block rounded-sm text-[14px] font-bold text-teal no-underline hover:underline', FOCUS)}
      >
        {t('home.calm.chart.link', { month: monthName(pace.month) })} →
      </Link>
    </div>
  )
}

/** An amount on the chart, short ("RD$ 42 k"); never broken. */
function short(cents: number): string {
  return unbreakableDop(`RD$ ${SHORT.format(cents / 100)}`)
}

/** A value written beside its dot, over a halo of the page's colour. */
function Value({ label, className, data, children }: { label: ChartLabel; className: string; data: string; children: string }) {
  return (
    // A halo of the page's colour under the letters: a line passing behind never crosses them.
    <text
      x={label.x}
      y={label.y}
      textAnchor={label.anchor}
      dominantBaseline="middle"
      stroke="var(--background)"
      strokeWidth={4}
      strokeLinejoin="round"
      paintOrder="stroke"
      className={cn('tabular-nums', className)}
      data-value={data}
    >
      {children}
    </text>
  )
}

/** The element's width, followed as it changes (0 before it is laid out). */
function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setWidth(element.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

/** How close (px) «HOY» may come to an axis label before that label steps aside. */
const LABEL_CLEARANCE = 24

/** Whether «HOY» sits where an axis label at `x` would be. */
function nearToday(today: number | null, x: number): boolean {
  return today !== null && Math.abs(today - x) < LABEL_CLEARANCE
}

/** «HOY» grows inwards at the ends of the month, so it never leaves the chart. */
function todayAnchor(today: number, width: number): 'start' | 'middle' | 'end' {
  if (today < LABEL_CLEARANCE) return 'start'
  if (today > width - LABEL_CLEARANCE) return 'end'
  return 'middle'
}
