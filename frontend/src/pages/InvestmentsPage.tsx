import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { Headline } from '@/components/calm/Headline'
import { SectionCard } from '@/components/calm/SectionCard'
import { BUTTON_QUIET, CARD, NOTE } from '@/components/calm/styles'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { InvestmentRow } from '@/components/investments/InvestmentRow'
import { FindRow, InvestmentSearch } from '@/components/investments/InvestmentSearch'
import { InvestmentSegments } from '@/components/investments/InvestmentSegments'
import { LoadError } from '@/components/LoadError'
import { InvestmentHints } from '@/components/onboarding/InvestmentHints'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import type { InvestmentList } from '@/lib/api'
import { isHosted, useMode } from '@/lib/demo'
import {
  chipCounts,
  emptyText,
  filterInvestments,
  investmentParams,
  noneText,
  OPEN_PARAM,
  parseChip,
  parseOpen,
  QUERY_PARAM,
  STATUS_PARAM,
  withPinned,
} from '@/lib/investments'
import {
  type CaptionContext,
  type InvestmentGroup,
  investedHeadline,
  investmentGroups,
  lastPaymentDay,
  lastPaymentText,
  toComeBackText,
  yearReturns,
} from '@/lib/investmentsCalm'
import { resolveMonth } from '@/lib/months'
import { useInvestmentList, useMonths } from '@/lib/queries'
import { useToday } from '@/lib/todayQueries'
import { useAccountSelection } from '@/lib/useAccountSelection'
import { cn } from '@/lib/utils'

/** The account filter as a round header pill, as on Reports. */
const FILTER_CHIP =
  'h-11 max-w-[60vw] rounded-full border-0 bg-card px-3.5 text-[14px] font-bold text-ink shadow-control hover:bg-chip data-[popup-open]:bg-chip sm:max-w-none'

/** Investments (calm): one sentence with what is invested and what it returned, Active · Closed
 * · All, one card per group with a block per investment, and «Find an investment» at the end.
 * No month: everything, from every month, with the chosen accounts (the header's chip). The
 * segment (`status`), the search (`q`) and the expanded one (`investment`) live in the URL, so
 * "Back" from an investment's screen returns to the same view. */
export function InvestmentsPage() {
  const { selection, accounts, ready, select } = useAccountSelection()
  const list = useInvestmentList(selection, ready)

  const header = accounts.length > 1 && (
    <HeaderControls>
      <AccountPicker selection={selection} accounts={accounts} onChange={select} className={FILTER_CHIP} />
    </HeaderControls>
  )
  if (list.isError) {
    return (
      <div className="flex min-w-0 flex-col gap-3.5">
        {header}
        <LoadError what={t('investments.load')} error={list.error} onRetry={() => list.refetch()} />
      </div>
    )
  }
  if (!ready || list.isPending) {
    return (
      <div aria-busy="true" aria-label={t('investments.loading')} className="flex flex-col gap-5">
        {header}
        <Skeleton className="h-24 rounded-card" />
        <Skeleton className="h-11 rounded-full" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    )
  }

  const data = list.data
  return (
    <div className="flex max-w-[720px] min-w-0 flex-col gap-3.5">
      {header}
      {data.investments.length === 0 ? (
        <>
          <Headline title={t('investments.calm.headlineEmpty')} className="mb-1.5" />
          <Empty text={emptyText(selection !== null)} />
        </>
      ) : (
        <Content data={data} />
      )}
    </div>
  )
}

/** "This year they returned RD$ 48,600. The last payment came in 9 days ago." The days are
 * counted to the server's today; without it (or without a payment) that sentence is left out.
 * `/api/today` is keyed by the server's default month, as the Summary opens with (never the
 * browser's clock, which can be in another month near midnight or in another timezone). */
function Sub({ data }: { data: InvestmentList }) {
  const last = lastPaymentDay(data.investments)
  const months = useMonths(null, last !== null)
  const month = months.data ? resolveMonth(months.data, null) : null
  const today = useToday(month ?? '', null, last !== null && month !== null)
  const amount = yearReturns(data)
  const serverToday = today.data?.today
  return (
    <>
      {amount === null
        ? t('investments.calm.yearNone')
        : tn('investments.calm.yearReturns', { amount: <b>{amount}</b> })}
      {last !== null && serverToday !== undefined && ` ${lastPaymentText(last, serverToday)}`}
    </>
  )
}

function Content({ data }: { data: InvestmentList }) {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const chip = parseChip(params.get(STATUS_PARAM))
  const query = params.get(QUERY_PARAM) ?? ''
  const open = parseOpen(params.get(OPEN_PARAM))
  // Like Shared: the one expanded on return is shown and gets focus once, and stays in the list
  // even if it no longer matches until the segment or the search changes.
  const [arrived, setArrived] = useState(open)
  const [pinned, setPinned] = useState(open)
  // The search shows when the user opens it, or when the URL already has one.
  const [searching, setSearching] = useState(false)
  const all = data.investments
  const shown = withPinned(all, filterInvestments(all, chip, query), pinned)
  const context: CaptionContext = { rate: data.rate, year: data.year }

  const update = (next: Parameters<typeof investmentParams>[1]) => {
    if (next.chip !== undefined || next.query !== undefined) setPinned(null)
    const current = new URLSearchParams(window.location.search)
    setParams(investmentParams(current, next), { replace: true })
  }
  const fromFor = (id: number) => `${location.pathname}?${investmentParams(params, { open: id }).toString()}`
  const rowsOf = (group: InvestmentGroup) => (
    <ul aria-label={t(`investments.calm.list.${group.key}`)} className="mt-1 flex flex-col">
      {group.investments.map((investment) => (
        <InvestmentRow
          key={investment.id}
          investment={investment}
          context={context}
          expanded={open === investment.id}
          reveal={arrived === investment.id}
          onRevealed={() => setArrived(null)}
          from={fromFor(investment.id)}
          onToggle={() => update({ open: open === investment.id ? null : investment.id })}
        />
      ))}
    </ul>
  )

  const isSearchOpen = searching || query !== ''
  const groups = investmentGroups(shown)
  return (
    <>
      <Headline
        title={investedHeadline(data)}
        sub={<Sub data={data} />}
        className="mb-1.5"
        intro="investments"
      />
      <InvestmentSegments chip={chip} counts={chipCounts(all)} onChange={(next) => update({ chip: next })} />
      {isSearchOpen && (
        <InvestmentSearch query={query} onChange={(next) => update({ query: next })} focus={searching} />
      )}
      {groups.length === 0 ? (
        <p className={cn(CARD, 'p-4 text-[15px] text-ink-soft')}>{noneText(chip, query)}</p>
      ) : (
        groups.map((group) => {
          // Of the ones shown: with a search it says so, so it never passes for the headline's.
          const total = group.key === 'active' ? toComeBackText(group.investments, all) : null
          return (
            <SectionCard
              key={group.key}
              title={group.title}
              aside={total && <span className="text-right text-[13px] font-bold text-ink-soft">{total}</span>}
              className="pb-1"
            >
              {rowsOf(group)}
            </SectionCard>
          )
        })
      )}
      {!isSearchOpen && <FindRow onOpen={() => setSearching(true)} />}
    </>
  )
}

function Empty({ text }: { text: string }) {
  if (isHosted(useMode())) return <InvestmentHints />
  return (
    <div className={cn(CARD, 'flex flex-col items-center gap-2 px-6 py-10 text-center')}>
      <p className="text-[16px] font-extrabold text-ink">{text}</p>
      <p className={NOTE}>{t('investments.emptyHelp')}</p>
      <Link to="/transactions" className={BUTTON_QUIET}>
        {t('investments.goToTransactions')}
      </Link>
    </div>
  )
}
