// Reports' «Breakdown» tab (pure logic): the month's sentence, the three flow bars and the line
// about missing statements.
import { t } from '@/i18n'
import type { CategoryLine, Coverage, Summary } from './api'
import { formatDop, unbreakableDop } from './money'
import { monthName } from './months'
import { oneOffsText } from './summary'

/** Categories shown before «See all». */
export const CATEGORY_ROWS = 4

/** What went out of the month: spending plus transfers to third parties (they are not spending,
 * but they leave). */
export function outCents(summary: Pick<Summary, 'total_cents' | 'third_party_cents'>): number {
  return summary.total_cents + summary.third_party_cents
}

export interface BreakdownHeadline {
  title: string
  sub: string
}

/** "In February you had RD$ 7,233 left." (or how much more went out), with what came in and what
 * went out, naming the one-offs when they are in. Cards only: what was spent. */
export function breakdownHeadline(
  summary: Pick<
    Summary,
    'option' | 'net_cents' | 'income_cents' | 'total_cents' | 'third_party_cents' | 'one_offs_cents' | 'categories'
  >,
): BreakdownHeadline {
  const month = monthName(summary.option.month)
  const oneOffs = summary.one_offs_cents > 0 ? oneOffsText(summary.categories) : null
  const tail = oneOffs ? t('reports.breakdown.sub.withOneOffs', { where: oneOffs }) : ''
  if (summary.net_cents === null) {
    return {
      title: unbreakableDop(t('reports.breakdown.headline.spent', { month, amount: formatDop(summary.total_cents) })),
      sub: t('reports.breakdown.sub.cardsOnly'),
    }
  }
  const title =
    summary.net_cents >= 0
      ? t('reports.breakdown.headline.left', { month, amount: formatDop(summary.net_cents) })
      : t('reports.breakdown.headline.over', { month, amount: formatDop(-summary.net_cents) })
  const sub = t('reports.breakdown.sub.flow', {
    income: formatDop(summary.income_cents),
    out: formatDop(outCents(summary)),
    tail,
  })
  return { title: unbreakableDop(title), sub: unbreakableDop(sub) }
}

/** How many statements the month still lacks (0 when it is covered). */
export function missingStatements(coverage: readonly Coverage[]): number {
  return coverage.filter((c) => !c.complete).length
}

/** "4 February statements are missing: these figures can still rise."; null when none is. */
export function missingLine(month: string, coverage: readonly Coverage[]): string | null {
  const count = missingStatements(coverage)
  if (count === 0) return null
  return t('reports.breakdown.missing', { count, month: monthName(month) })
}

/** Under a category: its usual, or that it is a one-off. */
export function categoryCaption(line: CategoryLine): string | null {
  if (line.one_offs_cents > 0 && line.one_offs_cents >= line.amount_cents) return t('reports.breakdown.oneOff')
  if (line.habitual_cents === null) return null
  if (line.habitual_cents === 0) return t('reports.breakdown.fresh')
  return unbreakableDop(t('reports.breakdown.usual', { amount: formatDop(line.habitual_cents) }))
}
