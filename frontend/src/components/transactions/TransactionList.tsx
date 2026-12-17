import { ChevronRight } from 'lucide-react'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { CARD, FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Tx } from '@/lib/api'
import { colorFor, customColors } from '@/lib/categories'
import { displayName } from '@/lib/displayName'
import { formatDop, formatSignedDop } from '@/lib/money'
import { monthTitle } from '@/lib/months'
import { useCategories } from '@/lib/queries'
import { visibleRows } from '@/lib/selection'
import {
  counted,
  dayGroups,
  type DayGroup,
  type FieldGroup,
  fieldGroups,
  type GroupBy,
  groupByMonth,
  groupLine,
  outOfView,
  type SortBy,
} from '@/lib/transactions'
import { calmDayLabel, type DayTotal, dayTotals } from '@/lib/transactionsCalm'
import { cn } from '@/lib/utils'
import { foldOwnPairs } from '@/lib/vouchers'
import { Dot, PickRow, Row } from './TransactionRow'

const NOTHING_NEW: ReadonlySet<string> = new Set()

// Group headers (by category or merchant): they stay on top while their group scrolls by.
const STICKY_HEADER = 'sticky top-0 z-10 border-b border-line bg-card'

interface TransactionListProps {
  items: readonly Tx[]
  selected: string | null
  ranking: readonly string[]
  stale: boolean
  group: GroupBy
  sort: SortBy
  onSelect: (tx: Tx) => void
  /** Selection mode: each row is a checkbox (`chosen`) instead of opening the detail. */
  picking?: Picking | null
  /** Phone: holding a row enters selection mode with it chosen. */
  onLongPress?: ((tx: Tx) => void) | null
  /** Phone: the chosen row jumps into view at once (the full-screen detail hides the list). */
  compact?: boolean
  /** The server's today (ISO), for "Hoy" and "Ayer" over the day cards. */
  today: string
  /** The rows that arrived since the last visit: they carry a "new" pill. */
  fresh?: ReadonlySet<string>
  /** A whole-history search: the days carry the year and each month opens with a divider. */
  wholeHistory?: boolean
  /** After the rows, inside the panel (the whole history's «See more»). */
  footer?: ReactNode
}

export interface Picking {
  chosen: ReadonlySet<string>
  onToggle: (tx: Tx) => void
  /** The visible rows (with groups, only those of the open ones), every time they change. */
  onVisible: (fingerprints: string[]) => void
}

/** List grouped by day, category or merchant; each row is a button that opens the detail (or,
 * in selection mode, a checkbox). An own transfer whose two legs are listed is one row. */
export function TransactionList({
  items: listed,
  selected: chosen,
  ranking,
  stale,
  group,
  sort,
  onSelect,
  picking = null,
  onLongPress = null,
  compact = false,
  today,
  fresh = NOTHING_NEW,
  wholeHistory = false,
  footer = null,
}: TransactionListProps) {
  const items = useMemo(() => foldOwnPairs(listed), [listed])
  // From the listed rows: folding a pair into one row does not change its day's total.
  const totals = useMemo(() => dayTotals(listed), [listed])
  const selected = rowOf(items, chosen)
  const rowProps = { selected, ranking, fresh, onSelect, picking, onLongPress }
  const section = useRef<HTMLElement>(null)
  // On a phone a new list (the whole merchant, say) also brings the chosen row into view.
  // The rows as listed, not folded: a new array only when the list itself changes.
  const phoneItems = compact ? listed : null
  // When the chosen row changes (also when arriving from the Summary, Pending or "Back") the list
  // brings it into view if it is not visible; folding or unfolding a group does not move it.
  useEffect(() => {
    if (!selected) return
    const row = section.current?.querySelector<HTMLElement>(
      `[data-fingerprint="${CSS.escape(selected)}"]`,
    )
    if (row) bringIntoView(row, compact)
  }, [selected, compact, phoneItems])
  const onVisible = picking?.onVisible
  // By day everything is visible; by groups, `FieldGroups` reports it from the open ones.
  // Keyed by the rows themselves: a filtered list is a new array on every render.
  // A reversed charge cannot be edited: it is never among the rows "Select all" picks.
  const visibleKey = counted(items)
    .map((t) => t.fingerprint)
    .join(' ')
  useEffect(() => {
    if (onVisible && group === 'day') onVisible(visibleKey === '' ? [] : visibleKey.split(' '))
  }, [onVisible, group, visibleKey])
  const groups = useMemo(
    () =>
      group === 'day'
        ? { kind: 'day' as const, days: dayGroups([...items], sort, wholeHistory) }
        : { kind: 'field' as const, field: group, fields: fieldGroups([...items], group, sort) },
    [items, group, sort, wholeHistory],
  )
  const renderDay = (day: DayGroup) => (
    <DayCard
      key={day.day}
      day={day}
      total={totals.get(day.day) ?? null}
      label={calmDayLabel(day.day, today, wholeHistory)}
    >
      <Rows items={day.items} {...rowProps} />
    </DayCard>
  )
  return (
    <section
      ref={section}
      aria-label={t('transactions.list.label')}
      aria-busy={stale}
      className={cn(
        '@container flex min-w-0 flex-[3_1_560px] flex-col gap-3.5 transition-opacity',
        stale && 'opacity-60',
      )}
    >
      {groups.kind === 'day' && wholeHistory ? (
        // The month divider scrolls away (only the day labels stay on top): each month's days
        // sit in their own block, so a day label never sticks past its month.
        groupByMonth(groups.days).map((month) => (
          <div key={month.month} role="group" aria-label={monthTitle(month.month)} className="flex flex-col gap-3.5">
            <h2 data-month-divider className="px-1 pt-2 text-[16px] font-extrabold text-ink">
              {monthTitle(month.month)}
            </h2>
            {month.days.map(renderDay)}
          </div>
        ))
      ) : groups.kind === 'day' ? (
        groups.days.map(renderDay)
      ) : (
        // One card for the groups. `clip`, not `hidden`: it cuts the corners without breaking
        // the sticky headers. Changing the grouping closes every group.
        <div className={cn(CARD, 'overflow-clip')}>
          <FieldGroups key={groups.field} groups={groups.fields} field={groups.field} {...rowProps} />
        </div>
      )}
      {footer}
    </section>
  )
}

/** The row that shows the chosen transaction: itself, or the out leg its own pair is folded
 * into (a link to the in leg). */
function rowOf(items: readonly Tx[], chosen: string | null): string | null {
  if (chosen === null || items.some((tx) => tx.fingerprint === chosen)) return chosen
  return items.find((tx) => tx.own_pair && tx.voucher?.pair === chosen)?.fingerprint ?? chosen
}

interface DayCardProps {
  day: DayGroup
  total: DayTotal | null
  label: string
  children: ReactNode
}

/** One card per day; above it, the day ("AYER · JUE 19", stuck on top while its rows scroll by)
 * and the day's total at the right (with a plus, in the good ink, on a day of income). */
function DayCard({ day, total, label, children }: DayCardProps) {
  return (
    <div role="group" aria-label={day.label} className="flex flex-col">
      <div
        data-day-header
        className="sticky top-0 z-10 flex items-baseline justify-between gap-3 bg-ground px-1 pt-1 pb-2 text-[12.5px] font-extrabold tracking-[0.04em] text-ink-soft uppercase"
      >
        <span className="min-w-0 truncate">{label}</span>
        {total && (
          <span
            className={cn(
              'shrink-0 font-bold tracking-normal tabular-nums whitespace-nowrap normal-case',
              total.income && 'text-good-ink',
            )}
          >
            {total.income ? formatSignedDop(total.cents) : formatDop(total.cents)}
          </span>
        )}
      </div>
      {/* `clip`: the corners cut the rows' fills. */}
      <div className={cn(CARD, 'overflow-clip')}>{children}</div>
    </div>
  )
}

/** Centers the row if it is not fully visible. On a tablet the detail sheet covers almost all of
 * it: what matters is that it is in view when the sheet closes. On a phone (`instant`) the
 * full-screen detail hides the list, so it jumps there at once: when the detail closes the row is
 * already in place (no scroll still running). */
function bringIntoView(row: HTMLElement, instant: boolean) {
  if (!outOfView(row.getBoundingClientRect(), window.innerHeight)) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  row.scrollIntoView({ block: 'center', behavior: reduce || instant ? 'auto' : 'smooth' })
}

interface RowsProps {
  items: Tx[]
  selected: string | null
  fresh: ReadonlySet<string>
  ranking: readonly string[]
  onSelect: (tx: Tx) => void
  picking: Picking | null
  onLongPress: ((tx: Tx) => void) | null
}

function Rows({ items, selected, fresh, ranking, onSelect, picking, onLongPress }: RowsProps) {
  const custom = customColors(useCategories().data ?? [])
  return items.map((tx) =>
    picking ? (
      <PickRow
        key={tx.fingerprint}
        tx={tx}
        color={colorFor(ranking, tx.category, custom)}
        checked={picking.chosen.has(tx.fingerprint)}
        fresh={fresh.has(tx.fingerprint)}
        onToggle={picking.onToggle}
      />
    ) : (
      <Row
        key={tx.fingerprint}
        tx={tx}
        color={colorFor(ranking, tx.category, custom)}
        selected={tx.fingerprint === selected}
        fresh={fresh.has(tx.fingerprint)}
        onSelect={onSelect}
        onLongPress={onLongPress}
      />
    ),
  )
}

interface FieldGroupsProps extends Omit<RowsProps, 'items'> {
  groups: FieldGroup[]
  field: 'category' | 'merchant'
}

/** Groups by category or merchant, closed at first (except the chosen row's group). */
function FieldGroups({
  groups,
  field,
  selected,
  fresh,
  ranking,
  onSelect,
  picking,
  onLongPress,
}: FieldGroupsProps) {
  const custom = customColors(useCategories().data ?? [])
  const baseId = useId()
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const chosen = groups.find((g) => g.items.some((t) => t.fingerprint === selected))
    return new Set(chosen ? [chosen.key] : [])
  })
  const onVisible = picking?.onVisible
  useEffect(() => {
    if (onVisible) onVisible(counted(visibleRows(groups, open)).map((t) => t.fingerprint))
  }, [onVisible, groups, open])

  function toggle(key: string) {
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }

  return groups.map((group, index) => {
    const expanded = open.has(group.key)
    const panelId = `${baseId}-${index}`
    return (
      <div key={group.key} role="group" aria-label={group.key}>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={() => toggle(group.key)}
          className={cn(
            STICKY_HEADER,
            'flex min-h-11 w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left hover:bg-ground',
            FOCUS,
            'focus-visible:ring-inset',
          )}
        >
          <ChevronRight
            size={16}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-ink-soft transition-transform',
              expanded && 'rotate-90',
            )}
          />
          {field === 'category' && <Dot color={colorFor(ranking, group.key, custom)} />}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="max-w-full truncate text-[15px] font-bold text-ink">
              {field === 'merchant' ? displayName(group.key) : group.key}
            </span>{' '}
            <span className="text-[13px] text-ink-soft tabular-nums">{groupLine(group)}</span>
          </span>
        </button>
        <div id={panelId} hidden={!expanded}>
          {expanded && (
            <Rows
              items={group.items}
              selected={selected}
              fresh={fresh}
              ranking={ranking}
              onSelect={onSelect}
              picking={picking}
              onLongPress={onLongPress}
            />
          )}
        </div>
      </div>
    )
  })
}

