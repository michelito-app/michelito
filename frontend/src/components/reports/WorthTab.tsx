import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { BalanceChart } from '@/components/accounts/BalanceChart'
import { StatusPill } from '@/components/calm/StatusPill'
import { CARD, CARD_BODY, FOCUS, NOTE } from '@/components/calm/styles'
import { LoadError } from '@/components/LoadError'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { NetWorth } from '@/lib/api'
import { formatDop, formatSignedDop, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { changeOf, estimatedCount, PERIODS, type Period, periodName, periodPhrase, pointsFor } from '@/lib/netWorth'
import { useNetWorth } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { WorthParts } from './WorthParts'

/** «Net worth»: the one tab where a figure leads. The amount, its change over the chosen range,
 * the range chips, the chart (dashed where estimated), what you have and what you owe, and the
 * way to the accounts. It always counts every account. */
export function WorthTab() {
  const worth = useNetWorth()
  if (worth.isError) {
    return <LoadError what={t('accounts.netWorth.loadWhat')} error={worth.error} onRetry={() => worth.refetch()} />
  }
  if (worth.data === undefined) return <Skeleton className="h-64 rounded-card" />
  return <Worth worth={worth.data} />
}

function Worth({ worth }: { worth: NetWorth }) {
  const [period, setPeriod] = useState<Period>('3M')
  const points = pointsFor(worth.history, period)
  const change = changeOf(points)
  const estimated = estimatedCount(points)
  const hasOwed = worth.holdings.some((h) => h.group === 'owed' || h.group === 'owing')
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section aria-labelledby="net-worth-title" data-testid="net-worth" className="flex min-w-0 flex-col pt-1">
        <h1 id="net-worth-title" className="text-[15.5px] text-ink-soft">
          {t('reports.worth.title')}
        </h1>
        <span
          data-testid="net-worth-total"
          className="mt-1.5 text-[40px] leading-none font-black tracking-[-0.03em] whitespace-nowrap text-ink tabular-nums"
        >
          {unbreakableDop(formatDop(worth.net_cents))}
        </span>
        {change !== null && (
          <p className="mt-2.5 flex flex-wrap items-center gap-2 text-[15px] text-ink-soft">
            <StatusPill tone={change > 0 ? 'good' : change < 0 ? 'over' : 'neutral'}>
              {unbreakableDop(formatSignedDop(change))}
            </StatusPill>
            {periodPhrase(period)}
          </p>
        )}
      </section>
      <div role="group" aria-label={t('accounts.netWorth.periods')} className="flex flex-wrap gap-2">
        {PERIODS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={p === period}
            onClick={() => setPeriod(p)}
            className={cn(
              'min-h-11 min-w-11 rounded-full px-3.5 text-[13.5px] font-bold transition-colors',
              p === period ? 'bg-teal text-on-teal' : 'text-ink-soft shadow-[inset_0_0_0_1px_var(--track)] hover:bg-chip',
              FOCUS,
            )}
          >
            {periodName(p)}
          </button>
        ))}
      </div>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <WorthChart worth={worth} points={points} estimated={estimated} hasOwed={hasOwed} />
        <WorthParts worth={worth} />
      </div>
      <Link
        to="/accounts"
        className={cn(
          '-mx-2 inline-flex min-h-11 items-center gap-0.5 self-start rounded-full px-2 text-[14px] font-bold text-teal no-underline hover:bg-chip',
          FOCUS,
        )}
      >
        {t('reports.worth.accounts')}
        <ChevronRight size={15} strokeWidth={2.4} aria-hidden="true" className="mt-px" />
      </Link>
      <p className={NOTE}>{t('reports.worth.note')}</p>
    </div>
  )
}

interface WorthChartProps {
  worth: NetWorth
  points: ReturnType<typeof pointsFor>
  estimated: number
  hasOwed: boolean
}

/** The chart card: a teal line with its area, dashed where estimated, three date labels and one
 * line of explanation. */
function WorthChart({ worth, points, estimated, hasOwed }: WorthChartProps) {
  const notes = [
    estimated > 0 ? t('reports.worth.estimated') : null,
    worth.unconverted ? t('accounts.netWorth.unconverted') : null,
    hasOwed ? t('accounts.netWorth.owedToday') : null,
  ].filter((note): note is string => note !== null)
  const middle = points[Math.floor((points.length - 1) / 2)]
  return (
    <div className={cn(CARD, CARD_BODY, 'flex min-w-0 flex-col pb-3')}>
      {points.length >= 2 ? (
        <>
          <BalanceChart
            points={points.map((p) => ({ day: p.day, value: p.net_cents }))}
            format={formatDop}
            estimatedUntil={estimated}
            tone="var(--teal)"
          />
          <div aria-hidden="true" className="mt-1.5 grid grid-cols-3 text-[12px] text-ink-soft">
            <span>{shortDay(points[0].day)}</span>
            <span className="text-center">{points.length > 2 && middle ? shortDay(middle.day) : ''}</span>
            <span className="text-right font-extrabold text-ink">{t('reports.worth.today')}</span>
          </div>
        </>
      ) : (
        <p className={NOTE}>{t('accounts.netWorth.noHistory')}</p>
      )}
      {notes.length > 0 && <p className={cn(NOTE, 'mt-2.5')}>{notes.join(' ')}</p>}
    </div>
  )
}
