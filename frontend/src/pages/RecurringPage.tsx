import { AccountPicker } from '@/components/filters/AccountPicker'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { Headline } from '@/components/calm/Headline'
import { CARD, CARD_BODY, NOTE } from '@/components/calm/styles'
import { HostedEmpty } from '@/components/onboarding/HostedEmpty'
import { LoadError } from '@/components/LoadError'
import { ComingUpCard } from '@/components/recurring/ComingUpCard'
import { HighlightContext, useHighlight } from '@/components/recurring/highlight'
import { DismissedSection } from '@/components/recurring/DismissedSection'
import { GroupSection } from '@/components/recurring/GroupSection'
import { SwitchedOffSection } from '@/components/recurring/SwitchedOffSection'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import type { Recurring } from '@/lib/api'
import { isHosted, useMode } from '@/lib/demo'
import { formatDop, unbreakableDop } from '@/lib/money'
import { localToday, longDay } from '@/lib/months'
import { useRecurring } from '@/lib/queries'
import { activeSections, riseCount, switchedOff, yearlyTotal } from '@/lib/recurring'
import { useAccountSelection } from '@/lib/useAccountSelection'
import { cn } from '@/lib/utils'

/** The account picker as a calm header chip. */
const PICKER_CHIP = 'rounded-full border-0 bg-card px-3.5 font-bold shadow-control'

/** Recurring screen: one sentence with what the fixed charges cost, the next three charges, and
 * the active charges by group; switched-off and dismissed ones fold at the end. With chosen
 * accounts (the same as the Summary's: the `accounts` URL param or the remembered ones) only
 * theirs. No month: it is always today's picture. */
export function RecurringPage() {
  const { selection, accounts, ready, select } = useAccountSelection()
  const recurring = useRecurring(null, selection, ready)
  const highlight = useHighlight(ready && recurring.isSuccess)

  const picker = accounts.length > 1 && (
    <HeaderControls>
      <AccountPicker
        selection={selection}
        accounts={accounts}
        onChange={select}
        className={PICKER_CHIP}
      />
    </HeaderControls>
  )

  if (recurring.isError) {
    return (
      <LoadError
        what={t('recurring.loadWhat')}
        error={recurring.error}
        onRetry={() => recurring.refetch()}
      />
    )
  }
  if (!ready || recurring.isPending) return <PageSkeleton />

  const data = recurring.data
  const month = data.as_of?.slice(0, 7) ?? null
  const today = localToday()
  const off = switchedOff(data)
  const rows = { month, firstMonth: data.first_month, overview: data, today }
  return (
    <HighlightContext.Provider value={highlight}>
      {picker}
      <header>
        <RecurringHeadline data={data} month={month} />
      </header>
      {data.items.length === 0 && data.dismissed.length === 0 ? (
        <Empty />
      ) : (
        <div className="flex max-w-[960px] flex-col gap-3.5">
          {data.items.length === 0 && <Empty />}
          <ComingUpCard items={data.items} />
          {activeSections(data).map((section) => (
            <GroupSection key={section.group} section={section} {...rows} />
          ))}
          {(off.length > 0 || data.dismissed.length > 0) && (
            <div className="flex flex-col gap-1 pt-1">
              {off.length > 0 && <SwitchedOffSection items={off} {...rows} />}
              {data.dismissed.length > 0 && <DismissedSection items={data.dismissed} />}
            </div>
          )}
          {data.as_of && (
            <p className={cn(NOTE, 'px-1')}>
              {t('recurring.freshness', { day: longDay(data.as_of), year: data.as_of.slice(0, 4) })}
            </p>
          )}
        </div>
      )}
    </HighlightContext.Provider>
  )
}

/** "You pay RD$ 7,914 a month in fixed charges.", and under it the yearly total, how many
 * charges and whether one went up this month. */
function RecurringHeadline({ data, month }: { data: Recurring; month: string | null }) {
  const count = data.items.filter((item) => item.status === 'active').length
  if (count === 0) {
    return (
      <Headline
        intro="recurring"
        introHidden={data.items.length === 0}
        title={t('recurring.headline.none')}
        sub={data.items.length > 0 ? t('recurring.sub.none') : undefined}
      />
    )
  }
  const rose = riseCount(data, month)
  return (
    <Headline
      intro="recurring"
      title={unbreakableDop(t('recurring.headline', { amount: formatDop(data.monthly_cents) }))}
      sub={
        <>
          {tn('recurring.sub.yearly', {
            count,
            amount: <b className="tabular-nums whitespace-nowrap">{formatDop(yearlyTotal(data))}</b>,
          })}
          {rose > 0 && <> {t('recurring.sub.rose', { count: rose })}</>}
        </>
      }
    />
  )
}

function Empty() {
  if (isHosted(useMode())) return <HostedEmpty view="recurring" />
  return (
    <div className={cn(CARD, CARD_BODY, 'flex max-w-[960px] flex-col gap-1.5 py-10 text-center')}>
      <p className="text-[15px] font-bold text-ink">{t('recurring.empty.title')}</p>
      <p className={NOTE}>{t('recurring.empty.hint')}</p>
    </div>
  )
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('recurring.loading')} className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-72 max-w-full rounded-[10px]" />
        <Skeleton className="h-5 w-64 max-w-full" />
      </div>
      <div className="flex max-w-[960px] flex-col gap-3.5">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-36 rounded-card" />
        ))}
      </div>
    </div>
  )
}
