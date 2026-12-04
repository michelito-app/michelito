// Reports: the tabs, the month's reference and «what changed» (pure logic). The comparison rule
// lives on the server (`pace.month_changes` in src/michelito/web/pace.py): the same one as the
// Summary's verdict (no one-off expenses, RD$, to the same day while a month is in progress).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { t } from '@/i18n'
import { hrefWithSelection, type Selection, selectionParam, transactionsHref, withAccounts } from './accountFilter'
import { type MonthOption, request } from './api'
import { type Against, type Delta, spendingDelta } from './delta'
import { monthName, monthPhrase } from './months'
import { FRESH_MS } from './queries'

export const TABS = ['compare', 'trends', 'breakdown', 'worth'] as const
export type ReportTab = (typeof TABS)[number]
export const TAB_PARAM = 'tab'
export const MONTH_PARAM = 'month'
/** What the month is compared with: a shortcut or another month (`YYYY-MM`). */
export const REFERENCE_PARAM = 'vs'
/** `view=table` opens the months × categories grid in Trends. */
export const VIEW_PARAM = 'view'
export const TABLE_VIEW = 'table'

export const SHORTCUTS = ['previous', 'average', 'last_year'] as const
export type Shortcut = (typeof SHORTCUTS)[number]
export type Reference = Shortcut | string
export const DEFAULT_REFERENCE: Shortcut = 'previous'

export const TAB_LABELS: Record<ReportTab, string> = {
  compare: t('reports.tabs.compare'),
  trends: t('reports.tabs.trends'),
  breakdown: t('reports.tabs.breakdown'),
  worth: t('reports.tabs.worth'),
}

function isTab(value: string | null): value is ReportTab {
  return (TABS as readonly string[]).includes(value ?? '')
}

function isShortcut(value: string | null): value is Shortcut {
  return (SHORTCUTS as readonly string[]).includes(value ?? '')
}

/** The tab the URL names; Compare when it names none (or an unknown one). */
export function parseTab(params: URLSearchParams): ReportTab {
  const value = params.get(TAB_PARAM)
  return isTab(value) ? value : 'compare'
}

/** The reference the URL names: a shortcut, or another month with data; otherwise the default. */
export function parseReference(
  params: URLSearchParams,
  month: string,
  months: readonly MonthOption[],
): Reference {
  const value = params.get(REFERENCE_PARAM)
  if (isShortcut(value)) return value
  if (value && value !== month && months.some((o) => o.month === value)) return value
  return DEFAULT_REFERENCE
}

/** A tab's address with its month and accounts (Compare is the default: no `tab`). */
export function reportsHref(tab: ReportTab, month: string, selection: Selection): string {
  const params: Record<string, string> = tab === 'compare' ? { month } : { [TAB_PARAM]: tab, month }
  return hrefWithSelection('/reports', params, selection)
}

function monthBefore(month: string): string {
  const year = Number(month.slice(0, 4))
  const number = Number(month.slice(5, 7))
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, '0')}`
}

export interface Choice {
  value: Reference
  label: string
}

/** What `month` can be compared with: the three shortcuts and every other month with data. */
export function referenceChoices(
  month: string,
  months: readonly MonthOption[],
): { shortcuts: Choice[]; months: Choice[] } {
  return {
    shortcuts: [
      { value: 'previous', label: t('reports.changes.ref.previous', { month: monthName(monthBefore(month)) }) },
      { value: 'average', label: t('reports.changes.ref.average') },
      { value: 'last_year', label: t('reports.changes.ref.lastYear') },
    ],
    months: months.filter((o) => o.month !== month).map((o) => ({ value: o.month, label: o.label })),
  }
}

export interface CategoryChange {
  category: string
  current_cents: number
  reference_cents: number
}

/** GET /api/reports/changes: a month against a reference, per category, without one-offs. */
export interface Changes {
  month: string
  reference: Reference
  /** The months compared with; empty when none of them is on record. */
  reference_months: string[]
  through_day: number
  days_in_month: number
  finished: boolean // whole months are compared
  today: string
  current_cents: number
  reference_cents: number
  total_cents: number // the month with its one-offs
  categories: CategoryChange[]
}

/** Under the Summary's key, like the pace: whatever changes a month refreshes its comparison. */
export function useChanges(month: string, reference: Reference, selection: Selection, enabled = true) {
  const query = new URLSearchParams({ month, reference })
  return useQuery({
    queryKey: ['summary', 'changes', month, reference, selectionParam(selection) ?? 'all'] as const,
    queryFn: () => request<Changes>(withAccounts(`/api/reports/changes?${query}`, selection)),
    staleTime: FRESH_MS,
    enabled,
    placeholderData: keepPreviousData,
  })
}

export type ChangesState =
  /** There is something on both sides. */
  | 'compared'
  /** Nothing on record to compare with (the first month, a year without data). */
  | 'noReference'
  /** A month in progress with nothing spent yet. */
  | 'notStarted'

export function changesState(changes: Changes): ChangesState {
  if (changes.reference_months.length === 0) return 'noReference'
  if (!changes.finished && changes.total_cents === 0) return 'notStarted'
  return 'compared'
}

export interface ChangeRow {
  category: string
  current: number
  reference: number
  delta: Delta
}

/** The categories that moved (the largest change first) and the ones that barely did (by
 * amount). Only the floor in RD$ decides, as in the Summary's movers. */
export function changeRows(changes: Pick<Changes, 'categories'>): { moved: ChangeRow[]; steady: ChangeRow[] } {
  const rows = changes.categories.map((line) => ({
    category: line.category,
    current: line.current_cents,
    reference: line.reference_cents,
    delta: spendingDelta(line.current_cents, line.reference_cents, 0),
  }))
  const byName = (a: ChangeRow, b: ChangeRow) => a.category.localeCompare(b.category)
  return {
    moved: rows
      .filter((row) => row.delta.direction !== 'same')
      .sort((a, b) => Math.abs(b.delta.cents) - Math.abs(a.delta.cents) || byName(a, b)),
    steady: rows
      .filter((row) => row.delta.direction === 'same')
      .sort((a, b) => b.current - a.current || byName(a, b)),
  }
}

/** A row's list: the month's expenses of that category. */
export function rowHref(category: string, month: string, selection: Selection): string {
  return transactionsHref({ month, category, kind: 'expense' }, selection)
}

/** What each row's second amount is: the average, the same month of another year, or simply an
 * earlier period. */
export function rowAgainst(changes: Pick<Changes, 'reference' | 'reference_months'>): Against {
  if (changes.reference === 'average') return { kind: 'average' }
  const other = changes.reference_months[0]
  if (changes.reference === 'last_year' && other !== undefined) {
    return { kind: 'year', year: other.slice(0, 4) }
  }
  return { kind: 'before' }
}

/** What the month is compared with, as it reads inside a sentence. */
export function referenceName(changes: Pick<Changes, 'month' | 'reference' | 'reference_months'>): string {
  if (changes.reference === 'average') {
    return t('reports.changes.name.average', { count: changes.reference_months.length })
  }
  const other = changes.reference_months[0]
  if (other === undefined) return t('reports.changes.name.none')
  return other.slice(0, 4) === changes.month.slice(0, 4) ? monthName(other) : monthPhrase(other)
}

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "February is running above January": the headline of a comparison. */
export function changesHeadline(changes: Changes): string {
  const names = { month: capitalized(monthName(changes.month)), reference: referenceName(changes) }
  const { direction } = spendingDelta(changes.current_cents, changes.reference_cents)
  if (direction === 'up') {
    return changes.finished ? t('reports.changes.aboveWhole', names) : t('reports.changes.above', names)
  }
  if (direction === 'down') {
    return changes.finished ? t('reports.changes.belowWhole', names) : t('reports.changes.below', names)
  }
  return changes.finished ? t('reports.changes.sameWhole', names) : t('reports.changes.same', names)
}

/** How far both sides count: whole months, or up to the same day. */
export function againstNote(changes: Pick<Changes, 'finished' | 'through_day'>): string {
  return changes.finished
    ? t('reports.changes.whole')
    : t('reports.changes.toDay', { day: changes.through_day })
}
