import type { UseQueryResult } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { AddButton } from '@/components/calm/AddButton'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { MonthSteps } from '@/components/calm/MonthSteps'
import { NoMonths } from '@/components/cards/NoMonths'
import { DiscoverSlot } from '@/components/discovery/DiscoverCard'
import { useIsSetUp } from '@/lib/discoveryHooks'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { SummaryOnboarding } from '@/components/onboarding/SummaryOnboarding'
import { AddCashSheet } from '@/components/summary/AddCashSheet'
import { ComingCard } from '@/components/summary/ComingCard'
import { FreshnessLine } from '@/components/summary/FreshnessLine'
import { RecentCard } from '@/components/summary/RecentCard'
import { SinceCard } from '@/components/summary/SinceCard'
import { StatementsNotice } from '@/components/summary/StatementsNotice'
import { SummaryLead } from '@/components/summary/SummaryLead'
import { TurnCard } from '@/components/summary/TurnCard'
import { WhereCard } from '@/components/summary/WhereCard'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { ACCOUNTS_PARAM, type AccountRef, scopeText, type Selection } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { cashSource, CASH_ACCOUNT_HREF } from '@/lib/cashBox'
import { isHosted, useMode } from '@/lib/demo'
import { useForwarding } from '@/lib/forwarding'
import { monthSpendingHref, recurringHref, recurringSource, upcoming } from '@/lib/home'
import { type Pace, usePace } from '@/lib/homeQueries'
import { useLoans } from '@/lib/loanQueries'
import {
  lastDay,
  localToday,
  monthName,
  neighbors,
  type Neighbors,
  resolveMonth,
  returnTarget,
} from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import { useCashBox, useMonths, useRecurring, useSummary } from '@/lib/queries'
import { useScrollMemory } from '@/lib/scrollMemory'
import { COMING_DAYS, comingItems } from '@/lib/summaryComing'
import { chipLabel } from '@/lib/summaryLabels'
import { useSummaryPrefetch } from '@/lib/summaryPrefetch'
import { useSeenRecord } from '@/lib/summarySeen'
import { type CardDue, hasNews, type Payday, type Today } from '@/lib/today'
import { useToday } from '@/lib/todayQueries'
import { useAccountSelection } from '@/lib/useAccountSelection'
import { cn } from '@/lib/utils'

const NO_NEIGHBORS: Neighbors = { older: null, newer: null }
const TWO_COLUMNS = 'grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-6'
const STACK = 'flex min-w-0 flex-col gap-3.5'

/** Summary screen: a sentence on how the month goes against what is usual, then what is coming,
 * what arrived since the last visit, your turn, where the money goes and the latest, for the
 * month (`?month=YYYY-MM`, by default the newest, in progress) and the chosen accounts
 * (`accounts=k1,k2`, also remembered in the browser). On top, outside the month, the statements
 * notice (hosted); then one row of filters: «‹ month ›», the accounts and, on desktop, the add
 * button (on phones it stays in the header). Going back returns to the same scroll position. */
export function SummaryPage() {
  const [params, setParams] = useSearchParams()
  const { selection, accounts, ready, select } = useAccountSelection()
  const months = useMonths(selection, ready)
  const month = months.data ? resolveMonth(months.data, params.get('month')) : null
  const summary = useSummary(month, selection)
  const home = months.data && month ? returnTarget(months.data, month) : null
  const around = months.data && month ? neighbors(months.data, month) : NO_NEIGHBORS
  const [adding, setAdding] = useState(false)
  const hosted = isHosted(useMode())
  // Loaded with the Summary, so the notice never pushes the month down after the first paint.
  const forwarding = useForwarding(hosted)
  // The server's today: which year the chip leaves out, and the cards and «Since…» below.
  const today = useToday(month ?? '', selection, month !== null)
  useSummaryPrefetch(month, around, selection, summary.isSuccess && !summary.isPlaceholderData)
  usePublishNavMonth(home ? month : null)
  useScrollMemory()

  // Changing the month keeps the URL's accounts (when it has them).
  function goTo(target: string | null) {
    const next = new URLSearchParams(target ? { month: target } : {})
    const chosen = params.get(ACCOUNTS_PARAM)
    if (chosen) next.set(ACCOUNTS_PARAM, chosen)
    setParams(next)
  }

  if (months.isError) {
    return <LoadError what={t('summary.page.months')} error={months.error} onRetry={() => months.refetch()} />
  }
  // The notice sits above everything: the Summary waits for its first answer so it does not push
  // the page in, but not through retries or while offline (then the notice simply comes later).
  const noticeComing =
    hosted && forwarding.isPending && forwarding.fetchStatus === 'fetching' && forwarding.failureCount === 0
  if (!ready || months.isPending || noticeComing) return <SummarySkeleton />
  if (month === null) return <NoMonths />

  const option = months.data.find((o) => o.month === month) ?? months.data[0]
  return (
    <>
      <HeaderControls>
        <AddButton label={t('cashBox.quick.label')} onClick={() => setAdding(true)} className="lg:hidden" />
      </HeaderControls>
      {adding && <AddCashSheet onClose={() => setAdding(false)} />}
      {forwarding.data && <StatementsNotice data={forwarding.data} />}
      <div data-testid="summary-header" className="flex flex-wrap items-center gap-2">
        <MonthSteps
          month={month}
          label={chipLabel(option, today.data?.today ?? localToday())}
          months={months.data}
          neighbors={around}
          onNavigate={goTo}
        />
        {accounts.length > 1 && (
          <AccountPicker
            selection={selection}
            accounts={accounts}
            onChange={select}
            className="h-11 rounded-full border-0 bg-card shadow-control"
          />
        )}
        <AddButton
          label={t('cashBox.quick.label')}
          onClick={() => setAdding(true)}
          className="ml-auto hidden lg:flex"
        />
      </div>
      <SummaryOnboarding />
      {summary.isError ? (
        <LoadError what={t('summary.page.summary')} error={summary.error} onRetry={() => summary.refetch()} />
      ) : (
        <SummaryBody
          month={month}
          title={option.label}
          summary={summary.data}
          busy={summary.isPlaceholderData}
          selection={selection}
          accounts={accounts}
          today={today}
        />
      )}
    </>
  )
}

interface SummaryBodyProps {
  month: string
  /** "Febrero 2026": the heading while the comparison loads. */
  title: string
  summary: Summary | undefined
  busy: boolean
  selection: Selection
  accounts: readonly AccountRef[]
  /** `/api/today` for the month and accounts. */
  today: UseQueryResult<Today>
}

/** Phone: one column in the brief's order. Desktop: the lead beside «What is coming» (and the
 * «Since…» card), then «Your turn» and «Where it goes» beside «Latest». */
function SummaryBody({ month, title, summary, busy, selection, accounts, today }: SummaryBodyProps) {
  const pace = usePace(month, selection)
  const data = today.data
  const serverToday = data?.today ?? pace.data?.today ?? localToday()
  const current = serverToday.slice(0, 7) === month
  const seen = useSeenRecord(data?.since)
  const news = data && current && hasNews(data.since) ? data.since : null
  const fresh = useMemo(() => new Set(news?.fingerprints ?? []), [news])
  const spending = monthSpendingHref(month, selection)
  const cards = current ? (data?.cards_due ?? []) : []
  // The first screen (the lead, «What is coming», «Since…») settles before the rest is laid
  // under it, so nothing already on screen jumps when its data arrives.
  const recurring = useRecurring(month, selection)
  const cash = useCashBox()
  const settling = pace.isPending || today.isPending || (current && (recurring.isPending || cash.isPending))
  // The intro, like the Discover card, waits until setting up is out of the way.
  const isSetUp = useIsSetUp()

  return (
    <div
      data-testid="summary-cards"
      role="region"
      aria-label={t('home.cards.label')}
      aria-busy={busy}
      className={cn(STACK, 'transition-opacity', busy && 'opacity-60')}
    >
      <div className={TWO_COLUMNS}>
        <SummaryLead
          pace={pace}
          room={current ? (data?.room ?? null) : null}
          payday={current ? (data?.payday ?? null) : null}
          today={serverToday}
          spendingHref={spending}
          monthTitle={title}
          introHidden={!isSetUp}
          className="lg:pt-2"
        />
        <div className={STACK}>
          {current && (
            <Coming
              month={month}
              selection={selection}
              today={serverToday}
              cards={cards}
              payday={data?.payday ?? null}
              held={today.isPending}
            />
          )}
          {news && (
            <SinceCard since={news} today={serverToday} href={spending} onShown={seen.shown} onOpen={seen.sendNow} />
          )}
        </div>
      </div>
      {!settling && (
        <SummaryRest
          month={month}
          selection={selection}
          cards={cards}
          pace={pace.data}
          fresh={fresh}
          summary={summary}
          accounts={accounts}
        />
      )}
    </div>
  )
}

interface SummaryRestProps {
  month: string
  selection: Selection
  cards: readonly CardDue[]
  pace: Pace | undefined
  fresh: ReadonlySet<string>
  summary: Summary | undefined
  accounts: readonly AccountRef[]
}

/** Under the first screen: «Your turn» and «Where it goes» beside «Latest», then the freshness line. */
function SummaryRest({ month, selection, cards, pace, fresh, summary, accounts }: SummaryRestProps) {
  return (
    <>
      <div className={TWO_COLUMNS}>
        <div className={STACK}>
          <TurnCard month={month} selection={selection} cards={cards} />
          {pace && pace.average_months > 0 && <WhereCard pace={pace} selection={selection} />}
        </div>
        <RecentCard month={month} selection={selection} fresh={fresh} />
      </div>
      <DiscoverSlot />
      {summary ? (
        <FreshnessLine
          coverage={summary.coverage}
          provisional={summary.provisional_cents}
          scope={t('months.headerScope', {
            last: lastDay(month),
            month: monthName(month),
            scope: scopeText(selection, accounts),
          })}
        />
      ) : (
        <Skeleton className="h-11 w-64 rounded-full" />
      )}
    </>
  )
}

interface ComingProps {
  month: string
  selection: Selection
  today: string
  cards: readonly CardDue[]
  payday: Payday | null
  /** `/api/today` has not answered yet. */
  held: boolean
}

/** «What is coming», merged from the cards due, the recurring charges, the scheduled cash and
 * the loans; its place is held until the recurring charges and the cash answer. */
function Coming({ month, selection, today, cards, payday, held }: ComingProps) {
  const recurring = useRecurring(month, selection)
  const cash = useCashBox()
  const loans = useLoans()
  const link = recurringHref(selection)
  if (held || recurring.isPending || cash.isPending) {
    return <Skeleton data-held-card="upcoming" className="h-[148px] rounded-card" />
  }
  const items = comingItems({
    today,
    cards,
    upcoming: upcoming(
      [recurringSource(recurring.data?.items ?? [], link), cashSource(cash.data?.schedules ?? [], CASH_ACCOUNT_HREF)],
      today,
      COMING_DAYS,
    ),
    loans: loans.data ?? [],
    payday,
  })
  return (
    <ComingCard
      items={items}
      today={today}
      alerts={recurring.data?.alerts ?? []}
      recurringHref={link}
      failure={recurring.isError ? { error: recurring.error, retry: () => void recurring.refetch() } : undefined}
    />
  )
}

function SummarySkeleton() {
  return (
    <div aria-busy="true" aria-label={t('summary.page.loading')} className={STACK}>
      <Skeleton className="h-10 w-72 max-w-full rounded-lg" />
      <Skeleton className="h-5 w-80 max-w-full rounded-lg" />
      <Skeleton className="h-16 rounded-lg" />
      <Skeleton className="h-[148px] rounded-card" />
      <Skeleton className="h-[200px] rounded-card" />
    </div>
  )
}
