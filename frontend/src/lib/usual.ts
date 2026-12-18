// The Summary against what is usual (pure logic): the month's spending without one-offs against
// the mean of up to six months before it, day by day (`Pace.average_cents`), and the chart that
// draws both curves.
import { spendingDelta } from './delta'
import type { CategoryPace, Pace } from './homeQueries'
import { axisTop, type Verdict } from './verdict'

type UsualPace = Pick<
  Pace,
  'finished' | 'through_day' | 'total_to_date_cents' | 'current_cents' | 'average_cents' | 'average_months' | 'average_same_day_cents'
>

/** What is usual up to the day compared: today's day number in a month in progress, the whole
 * month once it is over. */
export function usualToDate(pace: UsualPace): number {
  const curve = pace.average_cents
  if (pace.finished) return curve[curve.length - 1] ?? 0
  return curve[pace.through_day - 1] ?? pace.average_same_day_cents ?? curve[curve.length - 1] ?? 0
}

/** The month against what is usual; `previous` holds the usual amount (the reference). */
export function usualVerdict(pace: UsualPace): Verdict {
  if (pace.average_months === 0 || pace.average_cents.length === 0) return { kind: 'first' }
  const usual = usualToDate(pace)
  if (!pace.finished && pace.total_to_date_cents === 0) return { kind: 'notStarted', previous: usual }
  const current = pace.current_cents[pace.current_cents.length - 1] ?? 0
  return { kind: 'compared', current, previous: usual, delta: spendingDelta(current, usual) }
}

export interface Point {
  x: number
  y: number
}

export interface UsualChart {
  /** The month so far (solid). */
  month: Point[]
  /** What is usual, every day of the month (dashed). */
  usual: Point[]
  /** The gap between both, up to the last day the month has (a closed polygon). */
  gap: Point[]
  /** The last point of each line: today in a month in progress, the last day once it is over. */
  end: { month: Point; usual: Point }
  /** Where «HOY» sits on the day axis; null in a finished month. */
  today: number | null
  /** The last day of the month (the axis' right label). */
  days: number
  /** Where zero spending sits (the baseline). */
  zero: number
  /** The scale: round amounts (the top and its half) and where each sits. */
  ticks: { cents: number; y: number }[]
}

/** Room for the day labels under the plot (px). */
export const AXIS_ROOM = 18
/** Room for the dots at the top and at both ends (px). */
const PAD = 6

/** Both curves scaled into `width` × `height` (the plot above the day labels). */
export function usualChart(pace: Pick<Pace, 'current_cents' | 'average_cents' | 'days_in_month' | 'finished'>, width: number, height: number): UsualChart | null {
  const usual = pace.average_cents
  const month = pace.current_cents
  if (usual.length === 0 || month.length === 0 || width <= 0) return null
  const days = Math.max(pace.days_in_month, usual.length, month.length)
  const plot = height - AXIS_ROOM
  // A round top, so the scale's labels read as round amounts.
  const top = axisTop(Math.max(...usual, ...month, 1))
  // Refunds can take the month below zero: the scale starts at the lowest value, never inside it.
  const bottom = Math.min(...usual, ...month, 0)
  const yOf = (cents: number) => PAD + ((top - cents) / (top - bottom)) * (plot - PAD)
  const at = (values: readonly number[]): Point[] =>
    values.map((cents, index) => ({
      x: PAD + (days === 1 ? 0 : (index / (days - 1)) * (width - 2 * PAD)),
      y: yOf(cents),
    }))
  const monthPoints = at(month)
  const usualPoints = at(usual)
  const reach = Math.min(monthPoints.length, usualPoints.length)
  const gap = [...monthPoints.slice(0, reach), ...usualPoints.slice(0, reach).reverse()]
  const end = { month: monthPoints[monthPoints.length - 1], usual: usualPoints[Math.max(reach - 1, 0)] }
  return { month: monthPoints, usual: usualPoints, gap, end, today: pace.finished ? null : end.month.x, days, zero: yOf(0), ticks: [top, top / 2].map((cents) => ({ cents, y: yOf(cents) })) }
}

/** An SVG path through `points` (`closed`: back to the start, for an area). */
export function pathOf(points: readonly Point[], closed = false): string {
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`)
  return closed ? `${line.join(' ')}Z` : line.join(' ')
}

/** The category that moved the month most away from what is usual, in the verdict's direction
 * («RD$ 2,000 more than your average, mainly because of Restaurants»); null when the verdict is
 * no comparison, is even, or no category moved that way. */
export function usualDriver(found: Verdict, lines: readonly CategoryPace[]): string | null {
  if (found.kind !== 'compared' || found.delta.direction === 'same') return null
  const sign = found.delta.cents > 0 ? 1 : -1
  let best: { category: string; cents: number } | null = null
  for (const line of lines) {
    if (line.usual_same_day_cents === null) continue
    const cents = (line.current_cents - line.usual_same_day_cents) * sign
    const better = best === null || cents > best.cents || (cents === best.cents && line.category.localeCompare(best.category) < 0)
    if (cents > 0 && better) best = { category: line.category, cents }
  }
  return best?.category ?? null
}

/** Where a value is written beside its dot: `anchor` says which way the text grows from `x`. */
export interface ChartLabel {
  x: number
  y: number
  anchor: 'start' | 'end'
}

/** The values written on the chart: the month's and the usual's at today (the last day once it is
 * over) and, in a month in progress, the usual whole month at the end of the dashed line. */
export interface ChartLabels {
  month: ChartLabel
  usual: ChartLabel
  whole: ChartLabel | null
}

/** Space between a dot and its value (px). */
const LABEL_GAP = 8
/** Width a value needs ("usual RD$ 42.5 k"), to choose its side and to keep labels apart (px). */
const LABEL_WIDTH = 120
/** Height of a line of labels: two values closer than this are pulled apart (px). */
export const LABEL_LINE = 14

/** How far a value sits above the higher dot / below the lower one, off both lines (px). */
const LABEL_RISE = 11
const LABEL_DROP = 13
/** A value never goes above this, or it would be cut at the top of the plot (px). */
const LABEL_TOP = 7

/** Today's values beside their dots, each off both lines: the higher dot's value above it and to
 * its left (the lines climb from the left, below it), the lower one's under it and to its right
 * (the dashed line goes on rising to the right); each takes the other side when there is no room.
 * Then the usual whole month under the end of the dashed line, when it does not sit on today's
 * values. `width` is the plot's. */
export function chartLabels(chart: Pick<UsualChart, 'end' | 'usual' | 'zero'>, width: number, finished: boolean): ChartLabels {
  const { month, usual } = chart.end
  const at = (point: Point, y: number, left: boolean): ChartLabel =>
    left
      ? { x: point.x - LABEL_GAP, y: Math.max(y, LABEL_TOP), anchor: 'end' }
      : { x: point.x + LABEL_GAP, y: Math.max(y, LABEL_TOP), anchor: 'start' }
  const upper = (point: Point) => at(point, point.y - LABEL_RISE, point.x >= LABEL_WIDTH)
  const lower = (point: Point) => at(point, point.y + LABEL_DROP, width - point.x < LABEL_WIDTH)
  const monthAbove = month.y < usual.y
  let high = upper(monthAbove ? month : usual)
  let low = lower(monthAbove ? usual : month)
  // Under the zero line sit «HOY» and the days: the lower value stays above it, the higher one
  // a line above that.
  const floor = chart.zero - LABEL_LINE / 2
  if (low.y > floor) low = { ...low, y: floor }
  if (low.y - high.y < LABEL_LINE) high = { ...high, y: low.y - LABEL_LINE }
  const labels = monthAbove ? { month: high, usual: low } : { month: low, usual: high }
  const last = chart.usual[chart.usual.length - 1]
  // Finished, or on the last day: the usual dot already is the whole month.
  if (finished || last === undefined || usual.x >= last.x) return { ...labels, whole: null }
  const whole: ChartLabel = { x: width, y: last.y + LABEL_LINE, anchor: 'end' }
  const clashes = [labels.month, labels.usual].some((label) => overlap(label, whole))
  return { ...labels, whole: clashes ? null : whole }
}

/** Whether two labels would be drawn over each other. */
function overlap(a: ChartLabel, b: ChartLabel): boolean {
  const span = (label: ChartLabel) => (label.anchor === 'start' ? [label.x, label.x + LABEL_WIDTH] : [label.x - LABEL_WIDTH, label.x])
  const [aFrom, aTo] = span(a)
  const [bFrom, bTo] = span(b)
  return aFrom < bTo && bFrom < aTo && Math.abs(a.y - b.y) < LABEL_LINE
}
