import type { ReactNode } from 'react'
import { Headline } from '@/components/calm/Headline'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { AMOUNT, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import type { BudgetStanding } from '@/lib/budgetCalm'
import { formatDop, unbreakableDop } from '@/lib/money'
import { cn } from '@/lib/utils'

/** An amount inside a sentence: ink 700 (the Headline's `<b>`), never broken. */
function money(cents: number): ReactNode {
  return <b className={AMOUNT}>{unbreakableDop(formatDop(cents))}</b>
}

function title(standing: BudgetStanding): string {
  const amount = unbreakableDop(formatDop(standing.overCents))
  if (standing.kind === 'noCaps') return t('budget.head.noCaps')
  if (standing.kind === 'over') {
    return standing.current ? t('budget.head.over', { amount }) : t('budget.head.closedOver', { amount })
  }
  return standing.current ? t('budget.head.within') : t('budget.head.closedWithin')
}

function sub(standing: BudgetStanding): ReactNode {
  if (standing.kind === 'noCaps') return t('budget.sub.noCaps')
  const spent = money(standing.spentCents)
  const cap = money(standing.capCents)
  const left = money(standing.leftCents)
  const count = standing.daysLeft
  const head = standing.current
    ? standing.kind === 'over'
      ? tn('budget.sub.over', { spent, cap, count })
      : tn('budget.sub.within', { left, cap, count })
    : standing.kind === 'over'
      ? tn('budget.sub.closedOver', { spent, cap })
      : tn('budget.sub.closedWithin', { spent, cap, left })
  if (standing.overCount === 0) return head
  const key = standing.current ? 'budget.sub.overCount' : 'budget.sub.closedOverCount'
  return (
    <>
      {head} {t(key, { count: standing.overCount })}
    </>
  )
}

/** The screen's sentence ("You are within budget."), what is left for the days to come, then
 * one 12 px bar for the whole budget with what was spent and "Day 20 of 28" under it. */
export function BudgetHeadline({ standing }: { standing: BudgetStanding }) {
  const hasCaps = standing.kind !== 'noCaps'
  return (
    <Headline title={title(standing)} sub={sub(standing)} intro="budget">
      {hasCaps && (
        <div data-testid="budget-whole" className="mt-4 flex flex-col gap-2">
          <ProgressBar
            value={standing.spentCents}
            max={standing.capCents}
            tone={standing.kind === 'over' ? 'over' : 'teal'}
            height={12}
            label={unbreakableDop(
              t('budget.bar.label', {
                spent: formatDop(standing.spentCents),
                cap: formatDop(standing.capCents),
              }),
            )}
          />
          <p className={cn(NOTE, 'flex flex-wrap items-baseline justify-between gap-x-3')}>
            <span>
              {tn('budget.bar.spent', {
                amount: (
                  <b className={cn('text-[14.5px] font-bold text-ink', AMOUNT)}>
                    {unbreakableDop(formatDop(standing.spentCents))}
                  </b>
                ),
              })}
            </span>
            <span className={AMOUNT}>
              {standing.current
                ? t('budget.bar.day', { day: standing.day, days: standing.days })
                : t('budget.bar.closed')}
            </span>
          </p>
        </div>
      )}
    </Headline>
  )
}

/** The headline before the budget is activated. */
export function InactiveHeadline() {
  return <Headline title={t('budget.head.inactive')} sub={t('budget.sub.inactive')} intro="budget" />
}
