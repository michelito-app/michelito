import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Pace } from '@/lib/homeQueries'
import { oneOffLine } from '@/lib/summaryHeadline'
import { pathOf, usualChart } from '@/lib/usual'
import { cn } from '@/lib/utils'
import { monthSubject } from '@/lib/verdict'
import { Segments } from './Segments'

/** The plot and its day labels: its height is held before it is measured, so nothing moves. */
export const USUAL_CHART_HEIGHT = 128
const LABEL_Y = USUAL_CHART_HEIGHT - 3
const GAP_OPACITY = 0.12

/** This month against what is usual: the month's cumulative spending without one-offs (solid,
 * teal) and the mean of up to six months before (dashed, soft), every day; the gap between them
 * shaded up to today, today's dots with «HOY» in a month in progress, a legend that names the
 * dashed line and, under it, the one-offs left out. The plot opens the month's expenses. */
export function UsualChart({ pace, href }: { pace: Pace; href: string }) {
  const box = useRef<HTMLDivElement>(null)
  const width = useWidth(box)
  const chart = usualChart(pace, width, USUAL_CHART_HEIGHT)
  const month = monthSubject(pace.month)
  const oneOffs = oneOffLine(pace)
  return (
    <div className="mt-4" data-usual-chart="" data-finished={pace.finished ? '' : undefined}>
      <Link
        to={href}
        aria-label={t('home.calm.chart.link', { month })}
        className={cn('-mx-1 block rounded-tile px-1 no-underline', FOCUS)}
      >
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
              <line x1={0} x2={width} y1={chart.zero} y2={chart.zero} stroke="var(--track)" />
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
              {chart.today !== null && (
                <text x={chart.today} y={LABEL_Y} textAnchor={todayAnchor(chart.today, width)} className="fill-ink text-[10.5px] font-bold tracking-[.04em]" data-today="">
                  {t('home.calm.chart.today')}
                </text>
              )}
              {!nearToday(chart.today, 0) && (
                <text x={0} y={LABEL_Y} className="fill-ink-soft text-[10.5px] font-bold">
                  1
                </text>
              )}
              {!nearToday(chart.today, width) && (
                <text x={width} y={LABEL_Y} textAnchor="end" className="fill-ink-soft text-[10.5px] font-bold">
                  {chart.days}
                </text>
              )}
            </svg>
          )}
        </div>
      </Link>
      <div className={cn(NOTE, 'mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]')}>
        <span className="flex items-center gap-1.5">
          <i className="w-[18px] border-t-[2.6px] border-teal" />
          {month}
        </span>
        <span className="flex items-center gap-1.5">
          <i className="w-[18px] border-t-2 border-dashed border-ink-soft" />
          {t('home.calm.chart.usual', { count: pace.average_months })}
        </span>
      </div>
      {oneOffs && (
        <p className={cn(NOTE, 'mt-2 [&_b]:font-bold [&_b]:text-ink [&_b]:tabular-nums')} data-one-offs="">
          <Segments parts={oneOffs} />
        </p>
      )}
    </div>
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
