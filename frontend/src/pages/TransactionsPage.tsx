import { ListChecks } from 'lucide-react'
import { HostedEmpty } from '@/components/onboarding/HostedEmpty'
import { isHosted, useMode } from '@/lib/demo'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import { AccountPicker } from '@/components/filters/AccountPicker'
import { LoadError } from '@/components/LoadError'
import { AddSheet } from '@/components/add/AddSheet'
import { AddButton } from '@/components/calm/AddButton'
import { HeaderControls } from '@/components/calm/HeaderControls'
import { MonthSteps } from '@/components/calm/MonthSteps'
import { BUTTON_PRIMARY, BUTTON_QUIET, CARD, FOCUS, NOTE } from '@/components/calm/styles'
import { Filters, ProvisionalToggle } from '@/components/transactions/Filters'
import { HistoryTotals } from '@/components/transactions/HistoryTotals'
import { MobileDetail } from '@/components/transactions/MobileDetail'
import { ReversedDetail } from '@/components/transactions/ReversedDetail'
import { type QuickChoice, QuickChips } from '@/components/transactions/QuickChips'
import { BatchNotice, SelectionBar } from '@/components/transactions/SelectionBar'
import { MonthSentence, TxHeadline } from '@/components/transactions/TxHeadline'
import { useQuickSets } from '@/components/transactions/useQuickSets'
import { DETAIL_TITLE_ID, TransactionDetail } from '@/components/transactions/TransactionDetail'
import { TransactionList } from '@/components/transactions/TransactionList'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { tn } from '@/i18n/nodes'
import {
  type AccountRef,
  normalize,
  readStored,
  resolveSelection,
  type Selection,
  writeStored,
} from '@/lib/accountFilter'
import type { Tx } from '@/lib/api'
import { neighbors, resolveMonth, returnTarget } from '@/lib/months'
import { usePublishNavMonth } from '@/lib/navMonth'
import {
  useAccounts,
  useCategories,
  useMonths,
  useSummary,
  useTransactions,
} from '@/lib/queries'
import {
  clearFilters,
  hasNarrowing,
  HISTORY_MAX_ROWS,
  historyLimit,
  type ListFilters,
  parseFilters,
  type SearchScope,
  searchesHistory,
  toParams,
  type TxFilters,
} from '@/lib/transactions'
import { chipLabel, headlineTitle, inSet, quickRows } from '@/lib/transactionsCalm'
import { visibleChosen } from '@/lib/selection'
import { useTxSelection } from '@/lib/useTxSelection'
import { useIsMobile } from '@/lib/useMobile'
import { lockScroll } from '@/lib/scrollLock'
import { usePersistUrlSelection } from '@/lib/useAccountSelection'
import { cn } from '@/lib/utils'

const NO_RANKING: readonly string[] = []

/** Transactions screen: filters and selection in the URL (`month`, `scope`, `accounts`, `kind`,
 * `category`, `q`, `tx`, `group`, `sort`), a list by day, category or merchant and a panel to
 * correct the category or mark a one-off expense. Without `accounts` in the URL the accounts
 * remembered from the Summary apply (or the single `account` of older links). The month is
 * chosen in the same header as the Summary; with `scope=all` the search looks in every month
 * instead, a page at a time. */
export function TransactionsPage() {
  const [params, setParams] = useSearchParams()
  const fromUrl = parseFilters(params)
  const accounts = useAccounts()
  const stored = readStored()
  const ready = !accounts.isPending || (fromUrl.accounts === null && stored === null)
  const selection = effectiveSelection(fromUrl.accounts, stored, accounts.data, accounts.isError)
  usePersistUrlSelection(fromUrl.accounts, stored, accounts.data)
  const filters: TxFilters = { ...fromUrl, accounts: selection }
  const months = useMonths(selection, ready)
  const month = months.data ? resolveMonth(months.data, filters.month) : null
  const history = filters.scope === 'all'
  // Whole history: how many pages are shown; a new search (or other filters) starts at one.
  const pageKey = history ? listKey(filters) : null
  const [paged, setPaged] = useState({ key: pageKey, pages: 1 })
  if (paged.key !== pageKey) setPaged({ key: pageKey, pages: 1 })
  const pages = paged.key === pageKey ? paged.pages : 1
  // The reversed charges come too: listed struck through, counted nowhere.
  const list = useTransactions(month, filters, history ? historyLimit(pages) : undefined, true)
  const categories = useCategories()
  // The month's Summary gives the spending order: category colors match its table.
  const summary = useSummary(month, selection)
  // The chosen (or just saved) row stays in the detail even if it leaves the list.
  const [pinned, setPinned] = useState<Tx | null>(null)
  // Selection mode: the checked fingerprints, the visible rows and the batch result.
  const picker = useTxSelection(list.data?.items)
  const { chosen } = picker
  const mobile = useIsMobile()
  const picking = chosen !== null
  const home = months.data && month ? returnTarget(months.data, month) : null
  usePublishNavMonth(home ? month : null)
  // The quick chips' sets (new since the last visit, to review) and the server's today.
  const view = history ? null : filters.view
  const quick = useQuickSets(month, selection, view)
  // The header's «+»: the cash sheet the floating button used to open.
  const [adding, setAdding] = useState(false)

  const location = useLocation()
  const routerNavigate = useNavigate()
  // Phone: opening a row pushed a history entry (so the system's back closes the detail).
  const pushedDetail = (location.state as { detail?: unknown } | null)?.detail === true
  // Phone: the last row opened, which stays chosen in the list after its detail closes.
  const [revealed, setRevealed] = useState<string | null>(null)

  const navigate = useCallback(
    (update: (current: TxFilters) => TxFilters, replace = false, state?: unknown) =>
      setParams((current) => toParams(update(parseFilters(current))), { replace, state }),
    [setParams],
  )
  const onSearch = useCallback(
    (q: string) => navigate((current) => ({ ...current, q }), true),
    [navigate],
  )

  if (months.isError) {
    return (
      <LoadError
        what={t('transactions.load.months')}
        error={months.error}
        onRetry={() => months.refetch()}
      />
    )
  }
  if (!ready || months.isPending) return <PageSkeleton />
  if (month === null) return <NoStatements />

  const option = months.data.find((o) => o.month === month)!
  // "All" without text: nothing is asked for, the list asks what to search.
  const needsText = history && !searchesHistory(filters)
  const monthItems = needsText ? [] : (list.data?.items ?? [])
  const items = quickRows(monthItems, view, { new: quick.fresh, review: quick.review })
  const reviewCount = history ? 0 : inSet(monthItems, quick.review).length
  const newCount = history ? 0 : inSet(monthItems, quick.fresh).length
  const selected = filters.tx
    ? (items.find((t) => t.fingerprint === filters.tx) ??
      (pinned?.fingerprint === filters.tx ? pinned : null))
    : null
  const ranking = summary.data?.categories.map((c) => c.category) ?? NO_RANKING
  if (mobile && selected && revealed !== selected.fingerprint) setRevealed(selected.fingerprint)

  function select(tx: Tx | null) {
    setPinned(tx)
    navigate((current) => ({ ...current, month, tx: tx?.fingerprint ?? null }), true)
  }

  // Tapping a row. On a phone the detail is a screen of its own: it gets a history entry, so
  // the system's back gesture (or button) closes it instead of leaving Transactions.
  function open(tx: Tx) {
    if (!mobile) {
      select(tx)
      return
    }
    setPinned(tx)
    navigate((current) => ({ ...current, month, tx: tx.fingerprint }), false, { detail: true })
  }

  // «Back» (or Escape): undoes the entry the phone pushed; a link that arrived with `?tx=` (or a
  // wider screen) just drops the row from the URL, so it never leaves the app.
  function closeDetail() {
    if (mobile && pushedDetail && selected) routerNavigate(-1)
    else select(null)
  }

  // "See the whole merchant": on a phone the detail closes to show the list (the row stays
  // chosen, in view if it is in the result).
  function showMerchant(merchant: string) {
    const patch = { category: null, q: merchant }
    if (!mobile) {
      navigate((current) => ({ ...current, month, ...patch }))
      return
    }
    navigate((current) => ({ ...current, month, ...patch, tx: null }), pushedDetail)
  }

  function startPicking() {
    select(null)
    picker.start()
  }

  // Phone: holding a row enters "Select" with that row chosen.
  function pickFrom(tx: Tx) {
    select(null)
    picker.startWith(tx)
  }

  // «This month · All». The chosen row belongs to the list it came from: it is released.
  function setScope(scope: SearchScope) {
    setPinned(null)
    picker.cancel()
    navigate((current) => ({ ...current, month, scope, view: null, tx: null }))
  }

  // A quick chip: the month, a quick view inside it (to review, new) or the whole history.
  function pickQuick(choice: QuickChoice) {
    if (choice === 'all' || (choice === 'month' && history)) {
      setScope(choice === 'all' ? 'all' : 'month')
      return
    }
    setPinned(null)
    picker.cancel()
    const next = choice === 'month' ? null : choice
    navigate((current) => ({ ...current, month, scope: 'month', view: next, tx: null }))
  }

  // «See in its month»: the row's month, with the same search and the row still chosen. On a phone
  // the detail closes to show it in that month's list (it stays marked there).
  function showMonth(tx: Tx) {
    const patch = { scope: 'month' as const, month: tx.day.slice(0, 7) }
    setPinned(tx)
    if (!mobile) {
      navigate((current) => ({ ...current, ...patch, tx: tx.fingerprint }))
      return
    }
    setRevealed(tx.fingerprint)
    navigate((current) => ({ ...current, ...patch, tx: null }), pushedDetail)
  }

  function clearAll() {
    writeStored(null)
    navigate(clearFilters)
  }

  function changeFilters(patch: Partial<TxFilters>) {
    if (patch.accounts !== undefined) writeStored(patch.accounts)
    navigate((current) => ({ ...current, month, ...patch }))
  }

  // Changing the month keeps the other filters; the chosen row belongs to another month and is
  // released. Without a month (the "back to" button) the default one applies.
  function goTo(target: string | null) {
    setPinned(null)
    navigate((current) => ({ ...current, month: target, tx: null }))
  }

  const accountList = accounts.data ?? []
  const accountPicker = accountList.length > 1 && (
    <AccountPicker
      selection={filters.accounts}
      accounts={accountList}
      onChange={(next) => changeFilters({ accounts: next })}
    />
  )
  // «See more» until the API's cap; past it the search has to be narrowed. The button stays
  // focusable while the next rows load (aria-disabled), so the keyboard keeps its place.
  const capped = (list.data?.items.length ?? 0) >= HISTORY_MAX_ROWS
  const more = history && list.data?.next_offset != null && (
    <div className="flex justify-center p-1">
      {capped ? (
        <p className={NOTE}>{t('transactions.all.capped', { shown: HISTORY_MAX_ROWS })}</p>
      ) : (
        <button
          type="button"
          className={cn(BUTTON_QUIET, 'px-5 aria-disabled:opacity-60')}
          aria-disabled={list.isFetching}
          onClick={() => {
            if (!list.isFetching) setPaged({ key: pageKey, pages: pages + 1 })
          }}
        >
          {list.isFetching ? t('transactions.all.loadingMore') : t('transactions.all.more')}
        </button>
      )}
    </div>
  )
  const back = history
    ? { label: t('months.backTo', { month: option.label }), onClick: () => setScope('month') }
    : home && { label: t('months.backTo', { month: home.label }), onClick: () => goTo(null) }
  return (
    <>
      <HeaderControls>
        {!history && (
          <MonthSteps
            month={month}
            label={chipLabel(month, quick.today)}
            months={months.data}
            neighbors={neighbors(months.data, month)}
            onNavigate={goTo}
            alignEnd
          />
        )}
        <AddButton label={t('vouchers.add.label')} onClick={() => setAdding(true)} />
      </HeaderControls>
      {adding && <AddSheet onClose={() => setAdding(false)} />}

      <div className="flex min-w-0 flex-col gap-4">
        <TxHeadline
          title={history ? t('transactions.all.title') : headlineTitle(month, quick.today)}
          sub={
            // null keeps the sentence's place while the list loads; false leaves no line.
            needsText
              ? false
              : !list.data
                ? null
                : history
                  ? <HistoryTotals data={list.data} />
                  : <MonthSentence data={list.data} />
          }
          picker={accountPicker}
          back={back}
        />

        <Filters
          filters={filters}
          categories={categories.data ?? []}
          onChange={changeFilters}
          onSearch={onSearch}
          mobile={mobile}
          provisionalCount={list.data?.provisional_count ?? 0}
          chips={
            <QuickChips
              active={history ? 'all' : (view ?? 'month')}
              reviewCount={reviewCount}
              newCount={newCount}
              onPick={pickQuick}
              leading={
                mobile && (
                  <ProvisionalToggle
                    count={list.data?.provisional_count ?? 0}
                    on={filters.provisional}
                    onChange={changeFilters}
                  />
                )
              }
            />
          }
        >
          {!picking && items.length > 0 && (
            <button
              type="button"
              onClick={startPicking}
              aria-label={mobile ? t('transactions.select') : undefined}
              className={cn(
                'flex h-11 shrink-0 items-center justify-center rounded-full bg-card text-[14px] font-bold text-ink shadow-control transition-colors hover:bg-chip',
                FOCUS,
                mobile ? 'w-11' : 'px-3.5',
              )}
            >
              {mobile ? <ListChecks size={18} aria-hidden="true" /> : t('transactions.select')}
            </button>
          )}
        </Filters>
      </div>

      {picker.note && <BatchNotice note={picker.note} onClose={picker.dismissNote} />}

      <div className="flex flex-wrap items-start gap-6">
        {list.isError ? (
          <div className="min-w-0 flex-[3_1_560px]">
            <LoadError
              what={t('transactions.load.list')}
              error={list.error}
              onRetry={() => list.refetch()}
            />
          </div>
        ) : needsText ? (
          <HistoryHint />
        ) : !list.data ? (
          <ListSkeleton />
        ) : items.length === 0 ? (
          <EmptyList
            message={
              view === 'new'
                ? t('transactions.quick.emptyNew')
                : view === 'review'
                  ? t('transactions.quick.emptyReview')
                  : t('transactions.empty')
            }
            onClear={hasNarrowing(filters) ? clearAll : null}
            onSearchAll={!history && filters.q.trim() !== '' ? () => setScope('all') : null}
          />
        ) : (
          <TransactionList
            items={items}
            selected={selected?.fingerprint ?? (mobile ? revealed : null)}
            ranking={ranking}
            stale={list.isPlaceholderData}
            group={filters.group}
            sort={filters.sort}
            onSelect={open}
            picking={
              chosen && { chosen, onToggle: picker.toggle, onVisible: picker.onVisible }
            }
            onLongPress={mobile && !picking ? pickFrom : null}
            compact={mobile}
            today={quick.today}
            fresh={quick.fresh}
            wholeHistory={history}
            footer={more}
          />
        )}
        <DetailPanel
          open={selected !== null}
          mobile={mobile}
          chosen={selected?.fingerprint ?? null}
          onClose={() => select(null)}
        >
          {selected?.reversal ? (
            <ReversedDetail
              key={selected.fingerprint}
              tx={selected}
              mobile={mobile}
              inList={items.some((t) => t.fingerprint === selected.fingerprint)}
              onSaved={setPinned}
              onClose={mobile ? closeDetail : () => select(null)}
              onShowMerchant={showMerchant}
              onShowMonth={history ? showMonth : null}
            />
          ) : selected && mobile ? (
            <MobileDetail
              key={selected.fingerprint}
              tx={selected}
              categories={categories.data ?? []}
              inList={items.some((t) => t.fingerprint === selected.fingerprint)}
              onSaved={setPinned}
              onClose={closeDetail}
              onShowMerchant={showMerchant}
              onShowMonth={history ? showMonth : null}
            />
          ) : selected ? (
            <TransactionDetail
              key={selected.fingerprint}
              tx={selected}
              categories={categories.data ?? []}
              inList={items.some((t) => t.fingerprint === selected.fingerprint)}
              onSaved={setPinned}
              onClose={() => select(null)}
              onShowMerchant={showMerchant}
              onShowMonth={history ? showMonth : null}
            />
          ) : (
            <p className={NOTE}>{t('transactions.detail.empty')}</p>
          )}
        </DetailPanel>
      </div>
      {chosen && (
        <SelectionBar
          chosen={visibleChosen(items, chosen)}
          visible={picker.visible.length}
          allVisibleChosen={picker.visible.every((fp) => chosen.has(fp))}
          categories={categories.data ?? []}
          onSelectAll={picker.selectVisible}
          onCancel={picker.cancel}
          onDone={picker.done}
        />
      )}
    </>
  )
}

/** The URL's accounts (or the older single `account`) win; otherwise the remembered ones. If the
 * accounts do not load, all of them. */
function effectiveSelection(
  fromUrl: Selection,
  stored: string | null,
  accounts: readonly AccountRef[] | undefined,
  failed: boolean,
): Selection {
  if (failed) return null
  return fromUrl !== null ? normalize(fromUrl, accounts) : resolveSelection(null, stored, accounts)
}

/** What narrows a whole-history search: a change starts it again at its first page. */
function listKey(filters: ListFilters): string {
  return JSON.stringify([
    filters.accounts,
    filters.category,
    filters.q.trim(),
    filters.kind,
    filters.shared,
    filters.provisional,
  ])
}

interface DetailPanelProps {
  open: boolean
  /** Phone: a full-screen page over the list (which keeps its scroll). */
  mobile: boolean
  /** The open row's fingerprint: on a phone, focus returns to it when the detail closes. */
  chosen: string | null
  onClose: () => void
  children: ReactNode
}

/** Side panel from `xl`; narrower, a bottom sheet that only appears with a selection; on a
 * phone, full screen. */
function DetailPanel({ open, mobile, chosen, onClose, children }: DetailPanelProps) {
  const covering = open && mobile
  const last = useRef(chosen)
  useEffect(() => {
    if (chosen) last.current = chosen
  }, [chosen])
  // While the detail covers the page, the page behind neither scrolls (its position is kept) nor
  // takes focus or reaches a screen reader; when it closes, focus goes back to the row.
  useEffect(() => {
    if (!covering) return
    const app = document.getElementById('root')
    const unlock = lockScroll()
    app?.setAttribute('inert', '')
    return () => {
      unlock()
      app?.removeAttribute('inert')
      const fingerprint = last.current
      if (!fingerprint) return
      document
        .querySelector<HTMLElement>(`[data-fingerprint="${CSS.escape(fingerprint)}"]`)
        ?.focus({ preventScroll: true })
    }
  }, [covering])
  if (mobile) {
    if (!open) return null
    // Outside the app's root, which is inert meanwhile.
    return createPortal(
      <aside
        aria-labelledby={DETAIL_TITLE_ID}
        data-mobile-detail=""
        className="fixed inset-0 z-50 overflow-y-auto overscroll-contain bg-background px-4 pb-[max(24px,env(safe-area-inset-bottom))]"
      >
        {children}
      </aside>,
      document.body,
    )
  }
  return (
    <>
      {open && (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/40 animate-in fade-in-0 xl:hidden"
        />
      )}
      <aside
        aria-labelledby={open ? DETAIL_TITLE_ID : undefined}
        aria-label={open ? undefined : t('transactions.detail.label')}
        className={cn(
          'bg-card p-5 text-ink sm:p-6',
          // Phone and tablet: bottom sheet.
          'fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto rounded-t-card shadow-[0_-8px_32px_rgba(18,48,45,0.18)] animate-in slide-in-from-bottom-8 fade-in-0 duration-200',
          // Desktop: sticky card next to the list.
          'xl:sticky xl:top-6 xl:z-auto xl:max-h-[calc(100dvh-48px)] xl:min-w-0 xl:flex-[2_1_340px] xl:rounded-card xl:shadow-card xl:animate-none',
          !open && 'hidden xl:block',
        )}
      >
        {children}
      </aside>
    </>
  )
}

interface EmptyListProps {
  /** What is missing: no match for the filters, or nothing new left to see. */
  message: string
  onClear: (() => void) | null
  /** A month search with no match: offers the same search in the whole history. */
  onSearchAll: (() => void) | null
}

/** Empty list; each button only appears when it has something to do. */
function EmptyList({ message, onClear, onSearchAll }: EmptyListProps) {
  return (
    <div className={cn(CARD, 'flex min-w-0 flex-[3_1_560px] flex-col items-center gap-3 px-6 py-12 text-center')}>
      <p className="text-[15px] font-bold">{message}</p>
      {onSearchAll && (
        <button type="button" className={BUTTON_PRIMARY} onClick={onSearchAll}>
          {t('transactions.all.searchAll')}
        </button>
      )}
      {onClear && (
        <button type="button" className={BUTTON_QUIET} onClick={onClear}>
          {t('transactions.clearFilters')}
        </button>
      )}
    </div>
  )
}

/** "All" with no text yet: what to type (the whole history is never listed in full). */
function HistoryHint() {
  return (
    <div className={cn(CARD, 'flex min-w-0 flex-[3_1_560px] flex-col items-center gap-2 px-6 py-12 text-center')}>
      <p className="text-[15px] font-bold">{t('transactions.all.title')}</p>
      <p className={NOTE}>{t('transactions.all.hint')}</p>
    </div>
  )
}

function NoStatements() {
  if (isHosted(useMode())) return <HostedEmpty view="transactions" />
  return (
    <div className={cn(CARD, 'flex flex-col gap-2 px-6 py-10 text-center')}>
      <h1 className="text-[22px] font-black text-ink">{t('transactions.title')}</h1>
      <p className={NOTE}>
        {tn('transactions.noStatements', {
          command: (
            <code className="rounded bg-chip px-1.5 py-0.5 font-mono text-[13px] text-ink">
              uv run michelito sync
            </code>
          ),
        })}
      </p>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div aria-busy="true" className={cn(CARD, 'min-w-0 flex-[3_1_560px] overflow-hidden')}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex h-14 items-center gap-3 border-b border-line px-4 last:border-b-0">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  )
}

/** The screen's frame while the months load, line for line: the sentence (two lines on a phone),
 * the accounts, the search row, the quick chips and the list, so nothing moves when it arrives. */
function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label={t('transactions.loading')} className="flex flex-col gap-6">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-3 px-1">
          <div className="flex flex-col">
            <Skeleton className="h-[36px] w-64 max-w-full rounded-tile sm:h-[43px]" />
            <Skeleton className="mt-2.5 h-[43px] w-80 max-w-full rounded-tile sm:h-[22px]" />
          </div>
          <Skeleton className="h-11 w-40 rounded-full" />
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-11 rounded-full" />
          <Skeleton className="h-11 w-72 max-w-full rounded-full" />
        </div>
      </div>
      <ListSkeleton />
    </div>
  )
}
