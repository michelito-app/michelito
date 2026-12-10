// Reports' «Trends» tab (pure logic): the sentence from the months on record, the window the chart
// shows and the tone of what was left each month.
import { t } from '@/i18n'
import type { MonthTotal } from './api'
import { formatDop, formatSignedDop, unbreakableDop } from './money'
import { monthName } from './months'

/** Months the chart shows on a phone by default, and with «See 12». */
export const SHORT_SPAN = 6
export const LONG_SPAN = 12
export type Span = typeof SHORT_SPAN | typeof LONG_SPAN
/** `span=12` in the URL: the chart shows twelve months. */
export const SPAN_PARAM = 'span'

/** Rows of «Month by month» before «See all months». */
export const MONTH_ROWS = 4

/** Less than this share of what came in left over: a tight month (a watch pill). */
export const TIGHT_SHARE = 0.1

export function parseSpan(value: string | null): Span {
  return value === String(LONG_SPAN) ? LONG_SPAN : SHORT_SPAN
}

/** The last `span` months of the trend, up to the month in view (oldest first). */
export function trendWindow(trend: readonly MonthTotal[], month: string, span: Span): MonthTotal[] {
  const end = trend.findIndex((point) => point.month === month)
  const upTo = end === -1 ? trend : trend.slice(0, end + 1)
  return upTo.slice(-span)
}

/** What came in minus what was spent. */
export function leftOf(point: Pick<MonthTotal, 'income_cents' | 'total_cents'>): number {
  return point.income_cents - point.total_cents
}

export type LeftTone = 'good' | 'watch' | 'over' | 'neutral'

/** A month in progress is not judged yet; more out than in is over; little left is watch. */
export function leftTone(point: MonthTotal): LeftTone {
  if (point.partial) return 'neutral'
  const left = leftOf(point)
  if (left < 0) return 'over'
  return left < point.income_cents * TIGHT_SHARE ? 'watch' : 'good'
}

/** "+RD$ 7,233", "−RD$ 2,100". */
export function leftText(point: MonthTotal): string {
  return formatSignedDop(leftOf(point))
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export interface TrendHeadline {
  title: string
  sub: string | null
}

/** The sentence over the chart, from the complete months shown (newest last). Whole streaks of
 * spending less than came in are counted from the newest complete month back. */
export function trendHeadline(points: readonly MonthTotal[]): TrendHeadline {
  const complete = points.filter((point) => !point.partial)
  if (complete.length === 0) return { title: t('reports.trends.headline.none'), sub: null }
  if (complete.every((point) => point.income_cents <= 0)) {
    const average = complete.reduce((sum, point) => sum + point.total_cents, 0) / complete.length
    return {
      title: t('reports.trends.headline.spentOnly', { count: complete.length }),
      sub: unbreakableDop(t('reports.trends.sub.spentAverage', { amount: formatDop(Math.round(average)) })),
    }
  }
  const newest = complete[complete.length - 1]
  const left = complete.map(leftOf)
  const average = Math.round(left.reduce((sum, cents) => sum + cents, 0) / left.length)
  const averageLine = t('reports.trends.sub.average', { amount: formatDop(Math.abs(average)) })
  const averageText = average >= 0 ? averageLine : t('reports.trends.sub.averageOver', { amount: formatDop(-average) })
  if (leftOf(newest) < 0) {
    return {
      title: t('reports.trends.headline.over', { month: capitalized(monthName(newest.month)) }),
      sub: unbreakableDop(
        `${t('reports.trends.sub.overBy', { amount: formatDop(-leftOf(newest)) })} ${averageText}`,
      ),
    }
  }
  let streak = 0
  for (let index = complete.length - 1; index >= 0 && leftOf(complete[index]) >= 0; index -= 1) streak += 1
  const title =
    streak === 1
      ? t('reports.trends.headline.one', { month: monthName(newest.month) })
      : t('reports.trends.headline.streak', { count: streak })
  const tightest = complete.reduce((low, point) => (leftOf(point) < leftOf(low) ? point : low))
  const tight =
    complete.length >= 3 && tightest.month !== newest.month
      ? ` ${t('reports.trends.sub.tightest', { month: capitalized(monthName(tightest.month)) })}`
      : complete.length >= 3
        ? ` ${t('reports.trends.sub.tightestNow')}`
        : ''
  return { title, sub: unbreakableDop(`${averageText}${tight}`) }
}
