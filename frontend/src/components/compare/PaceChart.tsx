import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { LOCALE, t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { curvePoints, txHref } from '@/lib/home'
import type { Pace } from '@/lib/homeQueries'
import type { Direction } from '@/lib/delta'
import { formatDop, formatSignedDop, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { cn } from '@/lib/utils'
import { axisTop, monthSubject, routeDirection } from '@/lib/verdict'

export const PACE_CHART_HEIGHT = 168
/** A plot narrower than this (a phone) gets the shorter chart, so the first viewport still
 * reaches the categories under it. */
const NARROW_PLOT = 400
const NARROW_HEIGHT = 92
const PAD_TOP = 8 // room for the dots at the top
const PAD_BOTTOM = 8 // room for the dots on the baseline
/** Closer than this (percent of the width) to an end, today's tick replaces that end's day. */
const TICK_CLEARANCE = 14
// Last month's line: the app's neutral grey, 3.7:1 on the card (see lib/colors.ts).
const PREVIOUS_STROKE = 'var(--color-transfer)'
/** This month's line takes the verdict's tone: route red above last month, green below. */
const ROUTE_STROKE: Record<Direction, string> = {
  up: 'var(--up)',
  down: 'var(--down)',
  same: 'var(--foreground)',
}
const ROUTE_DOT: Record<Direction, string> = { up: 'bg-up', down: 'bg-down', same: 'bg-foreground' }
const ROUTE_TEXT: Record<Direction, string> = { up: 'text-up', down: 'text-down', same: 'text-ink-2' }
/** The gap between both months up to today, shaded softly in the route's tone. */
const GAP_OPACITY = 0.14
/** The HOY plate and the difference need this much room above today's point; else they go beside it. */
const NOTE_ROOM = 44
const NOTE_GAP = 8
/** Past this share of the width, the note hangs to the left of today's point. */
const NOTE_FLIP = 50
// The note's estimated size (px), to tell whether last month's line runs through it.
const PLATE_HEIGHT = 20
const DIFF_HEIGHT = 17
const DIFF_CHAR = 6.5
const DIFF_PADDING = 4
const SHORT_MONTH = new Intl.DateTimeFormat(LOCALE, { month: 'short', timeZone: 'UTC' })

// The gridline labels live in a gutter left of the plot, in short form («80 mil»): the card
// already says everything is RD$.
const GUTTER = 'ml-11'
const SHORT = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 })

/** The month's route: both cumulative curves without one-off expenses (this month solid in the
 * verdict's tone, last month dashed grey) over two labelled gridlines (the scale), the gap
 * between them shaded up to today, a «HOY» plate with the difference at today, today on the day
 * axis, last month's closing amount in the legend and each one-off expense as a dot that opens
 * it. Card cut-offs and paydays are not marked: the pace does not carry them. */
export function PaceChart({ pace, selection }: { pace: Pace; selection: Selection }) {
  const plot = useRef<HTMLDivElement>(null)
  const width = useWidth(plot)
  const height = width > 0 && width < NARROW_PLOT ? NARROW_HEIGHT : PACE_CHART_HEIGHT
  const days = curvePoints(pace.current_cents, pace.previous_cents, pace.days_in_month).length
  const top = axisTop(Math.max(0, ...pace.current_cents, ...pace.previous_cents))
  const x = (day: number) => (days <= 1 ? 0 : ((day - 1) / (days - 1)) * 100)
  const y = (cents: number) =>
    PAD_TOP + (1 - cents / top) * (height - PAD_TOP - PAD_BOTTOM)
  const path = (values: readonly number[]) =>
    values.map((cents, index) => `${index === 0 ? 'M' : 'L'}${x(index + 1)},${y(cents)}`).join(' ')
  const today = pace.through_day
  const todayCents = pace.current_cents[today - 1] ?? 0
  const previousEnd = pace.previous_cents[pace.previous_cents.length - 1] ?? 0
  const hasPrevious = previousEnd > 0
  const marksToday = today > 0 && !pace.finished
  const direction = routeDirection(pace)
  // Last month at today's day (all of it when it is shorter than that).
  const previousAt = (day: number) =>
    pace.previous_cents[Math.min(day, pace.previous_cents.length) - 1] ?? 0
  const gapDays = Math.min(today, pace.current_cents.length)
  const gap =
    hasPrevious && gapDays > 1
      ? [
          ...pace.current_cents.slice(0, gapDays).map((cents, index) => `${x(index + 1)},${y(cents)}`),
          ...Array.from({ length: gapDays }, (_, index) => gapDays - index).map(
            (day) => `${x(day)},${y(previousAt(day))}`,
          ),
        ].join(' ')
      : null
  const difference = hasPrevious && today > 0 ? todayCents - previousAt(today) : null
  const differenceText =
    difference === null
      ? null
      : t('home.route.diff', {
          amount: formatSignedDop(difference),
          previous: SHORT_MONTH.format(new Date(`${pace.previous_month}-01T00:00:00Z`)),
        })
  const high = y(Math.max(todayCents, hasPrevious ? previousAt(today) : 0))
  const low = y(Math.min(todayCents, hasPrevious ? previousAt(today) : todayCents))
  const placement = placeNote({
    at: x(today),
    high,
    low,
    height,
    width,
    plate: marksToday,
    differenceWidth: differenceText === null ? 0 : differenceText.length * DIFF_CHAR + DIFF_PADDING,
    // Last month's line at a horizontal position (px), where it is drawn.
    previousY: (px) => {
      const length = pace.previous_cents.length
      if (!hasPrevious || length < 2 || width <= 0) return null
      const day = 1 + (px / width) * (days - 1)
      if (day < 1 || day > length) return null
      const before = Math.floor(day)
      const after = Math.min(before + 1, length)
      const share = day - before
      return y(previousAt(before) * (1 - share) + previousAt(after) * share)
    },
  })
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
      <div ref={plot} className={`pointer-events-none relative ${GUTTER}`} style={{ height }}>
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
        {(marksToday || difference !== null) && today > 0 && (
          <TodayNote
            at={x(today)}
            placement={placement}
            plate={marksToday}
            difference={differenceText}
            tone={direction}
          />
        )}
        <svg
          role="img"
          aria-label={description}
          viewBox={`0 0 100 ${height}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {gap && (
            <polygon
              data-testid="pace-gap"
              points={gap}
              fill={ROUTE_STROKE[direction]}
              fillOpacity={GAP_OPACITY}
              stroke="none"
            />
          )}
          {hasPrevious && pace.previous_cents.length > 1 && (
            <path
              data-series="previous"
              d={path(pace.previous_cents)}
              fill="none"
              stroke={PREVIOUS_STROKE}
              strokeWidth={2.5}
              strokeDasharray="1 6"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {pace.current_cents.length > 1 && (
            <path
              data-series="current"
              d={path(pace.current_cents)}
              fill="none"
              data-direction={direction}
              stroke={ROUTE_STROKE[direction]}
              strokeWidth={3.5}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {today > 0 && (
          <span
            data-testid="curve-today"
            aria-hidden="true"
            className={cn(
              'absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card',
              ROUTE_DOT[direction],
            )}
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
          <span className={cn('h-1 w-4 rounded', ROUTE_DOT[direction])} />
          {monthSubject(pace.month)}
        </span>
        {hasPrevious && (
          <span data-testid="pace-previous-end" className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dotted border-transfer" />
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
          {today}
        </span>
      )}
    </div>
  )
}

/** The width (px) of `ref`'s element, kept up to date; 0 before it is measured. */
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

/** Where the note sits: `y` (px) is its bottom, top or middle edge; it hangs on the `side` of
 * today's point, `offset` px away from it (negative: overlapping it a little). */
interface NotePlacement {
  y: number
  anchor: 'bottom' | 'top' | 'middle'
  side: 'left' | 'right'
  offset: number
}

interface PlaceNoteInput {
  /** Today's position, percent of the width. */
  at: number
  /** The higher and the lower of both curves at today (px from the top). */
  high: number
  low: number
  /** The plot's size (px); a width of 0 is not measured yet. */
  height: number
  width: number
  plate: boolean
  /** The difference's estimated width (px); 0 without one. */
  differenceWidth: number
  /** Last month's line at a horizontal position (px); null where it is not drawn. */
  previousY: (px: number) => number | null
}

/** The note goes above both curves when there is room, otherwise beside today's point in the
 * middle of the gap, on the left of today past the middle of the month. When last month's line
 * runs through the difference there, it goes below today's point, and without room below, it is
 * lifted over that line. */
function placeNote(input: PlaceNoteInput): NotePlacement {
  const { at, high, low, height, width, plate, differenceWidth, previousY } = input
  const side = at > NOTE_FLIP ? 'left' : 'right'
  const first: NotePlacement =
    high >= NOTE_ROOM
      ? { y: high - NOTE_GAP, anchor: 'bottom', side, offset: -6 }
      : { y: (high + low) / 2, anchor: 'middle', side, offset: NOTE_GAP }
  if (differenceWidth <= 0 || width <= 0) return first
  const stack = (plate ? PLATE_HEIGHT : 0) + DIFF_HEIGHT
  const atPx = (at / 100) * width
  // The span the difference covers, horizontally (px) and vertically (px from the top).
  const columns = (place: NotePlacement): [number, number] =>
    place.side === 'right'
      ? [atPx + place.offset, atPx + place.offset + differenceWidth]
      : [atPx - place.offset - differenceWidth, atPx - place.offset]
  const rows = (place: NotePlacement): [number, number] => {
    const bottom =
      place.anchor === 'bottom' ? place.y : place.anchor === 'top' ? place.y + stack : place.y + stack / 2
    return [bottom - DIFF_HEIGHT, bottom]
  }
  // Highest and lowest point of last month's line over a horizontal span.
  const previousRange = ([left, right]: [number, number]): [number, number] | null => {
    const points = [left, right, ...Array.from({ length: 9 }, (_, i) => left + ((i + 1) * (right - left)) / 10)]
      .map(previousY)
      .filter((point): point is number => point !== null)
    return points.length === 0 ? null : [Math.min(...points), Math.max(...points)]
  }
  const crosses = (place: NotePlacement) => {
    const range = previousRange(columns(place))
    if (range === null) return false
    const [top, bottom] = rows(place)
    return range[0] <= bottom && range[1] >= top
  }
  if (!crosses(first)) return first
  const below: NotePlacement = { y: low + NOTE_GAP, anchor: 'top', side, offset: -6 }
  if (low + NOTE_GAP + stack <= height && !crosses(below)) return below
  const over = previousRange(columns({ ...first, anchor: 'bottom', offset: -6 }))
  const lifted = Math.min(high, over?.[0] ?? high) - NOTE_GAP
  return { y: Math.max(stack, lifted), anchor: 'bottom', side, offset: -6 }
}

const NOTE_TRANSFORM_Y = { bottom: '-100%', top: '0', middle: '-50%' } as const

interface TodayNoteProps {
  /** Today's position, percent of the width. */
  at: number
  placement: NotePlacement
  /** The «HOY» plate: only in a month in progress. */
  plate: boolean
  /** «+RD$ 2,140 vs. ene»; null without last month. */
  difference: string | null
  tone: Direction
}

/** The ink «HOY» plate with mango lettering and, under it, the difference at today in the
 * route's tone on an opaque plate, where `placement` puts them. The chart's label already says
 * it, so it is hidden from assistive technology. */
function TodayNote({ at, placement, plate, difference, tone }: TodayNoteProps) {
  const { y, anchor, side, offset } = placement
  const shiftX = side === 'right' ? `${offset}px` : `calc(-100% - ${offset}px)`
  return (
    <div
      aria-hidden="true"
      data-testid="pace-today-note"
      data-anchor={anchor}
      className={cn('absolute z-[1] flex flex-col gap-0.5', side === 'left' ? 'items-end' : 'items-start')}
      style={{ left: `${at}%`, top: y, transform: `translate(${shiftX}, ${NOTE_TRANSFORM_Y[anchor]})` }}
    >
      {plate && (
        <span
          data-testid="pace-today-plate"
          className="rounded-[4px] bg-band px-1.5 py-px font-heading text-[12px] leading-[1.35] font-extrabold tracking-[0.08em] text-route-mango uppercase"
        >
          {t('home.route.today')}
        </span>
      )}
      {difference && (
        <span
          data-testid="pace-difference"
          className={cn(
            'rounded-[4px] bg-card px-0.5 font-heading text-[13px] leading-tight font-bold whitespace-nowrap tabular-nums',
            ROUTE_TEXT[tone],
          )}
        >
          {unbreakableDop(difference)}
        </span>
      )}
    </div>
  )
}
