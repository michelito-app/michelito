// "Where it goes" on the calm Summary (pure logic): the categories that moved most away from what
// is usual to the same day (last month while there is no month to average), each with a status
// pill. The API sends them in that order (src/michelito/web/pace.py).
import { t } from '@/i18n'
import { type Delta, spendingDelta } from './delta'
import type { CategoryPace, Pace } from './homeQueries'
import { formatDop, formatSignedDop, unbreakableDop } from './money'
import { monthName } from './months'

/** How many categories the card lists. */
export const WHERE_ROWS = 5
/** A rise of more than this share of the reference is large ("over"); smaller, "watch". */
export const LARGE_RISE_SHARE = 0.5

export type WhereTone = 'good' | 'watch' | 'over' | 'neutral'

export interface WhereRow {
  category: string
  current: number
  /** What it is compared with: the usual to the same day, or last month without a usual. */
  reference: number
  against: 'usual' | 'previous'
  delta: Delta
  tone: WhereTone
  /** The pill's words: "+RD$ 6,050", "−RD$ 5,000" or "about the same". */
  pill: string
}

/** over for a large rise, watch for a moderate one, good for a drop, neutral for about the same. */
export function whereTone(delta: Delta, reference: number): WhereTone {
  if (delta.direction === 'same') return 'neutral'
  if (delta.direction === 'down') return 'good'
  return reference <= 0 || delta.cents > reference * LARGE_RISE_SHARE ? 'over' : 'watch'
}

function row(line: CategoryPace): WhereRow {
  const usual = line.usual_same_day_cents
  const reference = usual ?? line.previous_same_day_cents
  const delta = spendingDelta(line.current_cents, reference)
  return {
    category: line.category,
    current: line.current_cents,
    reference,
    against: usual === null ? 'previous' : 'usual',
    delta,
    tone: whereTone(delta, reference),
    pill:
      delta.direction === 'same'
        ? t('home.calm.where.same')
        : unbreakableDop(formatSignedDop(delta.cents)),
  }
}

/** The first `count` categories as the API sends them (the largest change first). */
export function whereRows(pace: Pick<Pace, 'categories'>, count = WHERE_ROWS): WhereRow[] {
  return pace.categories.slice(0, count).map(row)
}

/** A row's caption: what is usual at this point ("usual by this date: RD$ 2,150"), or what last
 * month had when there is no month to average ("in January you were at RD$ 2,150"). */
export function whereCaption(
  row: Pick<WhereRow, 'reference' | 'against'>,
  pace: Pick<Pace, 'finished' | 'previous_month'>,
): string {
  const amount = formatDop(row.reference)
  if (row.against === 'usual') {
    return unbreakableDop(
      t(pace.finished ? 'home.calm.where.usualWhole' : 'home.calm.where.usualToDate', { amount }),
    )
  }
  const month = monthName(pace.previous_month)
  return unbreakableDop(
    pace.finished
      ? t('home.calm.where.beforeWhole', { previous: month.charAt(0).toUpperCase() + month.slice(1), amount })
      : t('home.calm.where.before', { previous: month, amount }),
  )
}
