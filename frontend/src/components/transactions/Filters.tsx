import { Clock, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { t } from '@/i18n'
import type { Category } from '@/lib/api'
import { categoryGroups, NEW_CATEGORY, NEW_CATEGORY_ACTION } from '@/lib/categories'
import {
  activeFilterCount,
  GROUP_OPTIONS,
  KIND_OPTIONS,
  SORT_OPTIONS,
  type TxFilters,
} from '@/lib/transactions'
import { cn } from '@/lib/utils'
import { FOCUS } from '@/components/calm/styles'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { Button } from '@/components/ui/button'

/** Wait after the last key press before searching. */
const SEARCH_DEBOUNCE_MS = 250
const ALL = ''

/** A round card-coloured field with the small control shadow (no border). */
const FIELD =
  'flex h-11 min-w-0 max-w-full items-center rounded-full bg-card shadow-control transition-colors focus-within:ring-3 focus-within:ring-ring/50'

/** A round toggle in the filters (the sheet's button, the provisional filter): teal-tinted when on. */
function toggleClass(on: boolean): string {
  return cn(
    'flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-bold transition-colors',
    on ? 'bg-chip text-chip-ink' : 'bg-card text-ink shadow-control hover:bg-chip',
    FOCUS,
  )
}

interface FiltersProps {
  filters: TxFilters
  categories: Category[]
  /** Changes kind, category, grouping or sort (adds a history entry). The month and the accounts
   * are chosen in the header. */
  onChange: (patch: Partial<TxFilters>) => void
  /** Search, already debounced (replaces the history entry). */
  onSearch: (q: string) => void
  /** Under the row: the quick chips (this month, to review, new, all). */
  chips?: ReactNode
  /** At the end of the row (the select button). */
  children?: ReactNode
  /** Phone: the search stays visible; the rest goes into a sheet behind "Filters (N)". */
  mobile?: boolean
  /** How many listed rows are pending (bank alerts or vouchers): above zero a desktop offers
   * their filter, with the count (a phone shows `ProvisionalToggle` in its quick chips). */
  provisionalCount?: number
}

/** Search, filters, grouping and sort of the list; all of it lives in the URL. */
export function Filters({
  filters,
  categories,
  onChange,
  onSearch,
  chips,
  children,
  mobile = false,
  provisionalCount = 0,
}: FiltersProps) {
  if (mobile) {
    return (
      <MobileFilters
        filters={filters}
        categories={categories}
        onChange={onChange}
        onSearch={onSearch}
        chips={chips}
      >
        {children}
      </MobileFilters>
    )
  }
  return (
    <div role="search" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchField q={filters.q} onSearch={onSearch} />
        <FilterFields
          filters={filters}
          categories={categories}
          onChange={onChange}
          provisionalCount={provisionalCount}
        />
        {children}
      </div>
      {chips}
    </div>
  )
}

/** The phone's rows: search, the button that opens the filter sheet and the select button; below,
 * the quick chips (a row of their own: next to the field they would leave no room to type). */
function MobileFilters({
  filters,
  categories,
  onChange,
  onSearch,
  chips,
  children,
}: FiltersProps) {
  const [open, setOpen] = useState(false)
  // The pending toggle sits over the list (TransactionsPage), not in the sheet: not counted here.
  const count = activeFilterCount(filters) - (filters.provisional ? 1 : 0)
  return (
    <div role="search" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SearchField q={filters.q} onSearch={onSearch} />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={toggleClass(count > 0)}
        >
          <SlidersHorizontal size={17} aria-hidden="true" />
          {t('transactions.filters.open', { count })}
        </button>
        {children}
        {open && (
          <BottomSheet title={t('transactions.filters.title')} onClose={() => setOpen(false)}>
            <div className="flex flex-col gap-2.5 [&>label]:w-full">
              <FilterFields
                filters={filters}
                categories={categories}
                onChange={onChange}
                provisionalCount={null}
              />
            </div>
            <Button className="h-11 rounded-full text-sm font-bold" onClick={() => setOpen(false)}>
              {t('transactions.filters.done')}
            </Button>
          </BottomSheet>
        )}
      </div>
      {chips}
    </div>
  )
}

interface FilterFieldsProps extends Pick<FiltersProps, 'filters' | 'categories' | 'onChange'> {
  /** The pending rows' count for their toggle; null leaves the toggle out (the phone shows it
   * over the list, not in the sheet). */
  provisionalCount: number | null
}

/** Kind, category, grouping, sort, the pending filter with its count (on a desktop) and the
 * shared filter (when set). */
function FilterFields({ filters, categories, onChange, provisionalCount }: FilterFieldsProps) {
  return (
    <>
      <SelectField
        label={t('transactions.filters.kind')}
        value={filters.kind ?? ALL}
        onChange={(value) =>
          onChange({ kind: KIND_OPTIONS.find((o) => o.kind === value)?.kind ?? null })
        }
      >
        <option value={ALL}>{t('transactions.filters.allKinds')}</option>
        {KIND_OPTIONS.map((o) => (
          <option key={o.kind} value={o.kind}>
            {o.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label={t('transactions.filters.category')}
        value={filters.category ?? ALL}
        onChange={(value) => onChange({ category: value || null })}
      >
        <option value={ALL}>{t('transactions.filters.allCategories')}</option>
        <CategoryOptions categories={categories} current={filters.category} />
      </SelectField>
      <SelectField
        label={t('transactions.filters.groupBy')}
        value={filters.group}
        onChange={(value) =>
          onChange({ group: GROUP_OPTIONS.find((o) => o.group === value)?.group ?? 'day' })
        }
      >
        {GROUP_OPTIONS.map((o) => (
          <option key={o.group} value={o.group}>
            {o.label}
          </option>
        ))}
      </SelectField>
      <SelectField
        label={t('transactions.filters.sort')}
        value={filters.sort}
        onChange={(value) =>
          onChange({ sort: SORT_OPTIONS.find((o) => o.sort === value)?.sort ?? 'date' })
        }
      >
        {SORT_OPTIONS.map((o) => (
          <option key={o.sort} value={o.sort}>
            {o.label}
          </option>
        ))}
      </SelectField>
      {provisionalCount !== null && (
        <ProvisionalToggle count={provisionalCount} on={filters.provisional} onChange={onChange} />
      )}
      {filters.shared === 'pending' && (
        <button
          type="button"
          onClick={() => onChange({ shared: null })}
          aria-label={t('transactions.filters.removeShared')}
          className={toggleClass(true)}
        >
          {t('transactions.filters.sharedPending')}
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </>
  )
}

interface ProvisionalToggleProps {
  count: number
  on: boolean
  onChange: (patch: Partial<TxFilters>) => void
}

/** The pending filter with its count: only the rows still waiting for their statement. Shown
 * when there are some or it is on. */
export function ProvisionalToggle({ count, on, onChange }: ProvisionalToggleProps) {
  if (count === 0 && !on) return null
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange({ provisional: !on })}
      className={toggleClass(on)}
    >
      <Clock size={15} aria-hidden="true" />
      {t('vouchers.filter.count', { count })}
    </button>
  )
}

interface CategoryOptionsProps {
  categories: readonly Category[]
  current: string | null
  /** Adds a "new category" option at the end (value `NEW_CATEGORY`). */
  allowNew?: boolean
}

/** Categories in an `<optgroup>` per kind, without the hidden ones (except the current one); if
 * the current one is missing (or they are still loading), it goes first. */
export function CategoryOptions({ categories, current, allowNew = false }: CategoryOptionsProps) {
  const known = current === null || categories.some((c) => c.name === current)
  return (
    <>
      {!known && <option value={current}>{current}</option>}
      {categoryGroups(categories, current).map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </optgroup>
      ))}
      {allowNew && (
        <option value={NEW_CATEGORY} data-action={NEW_CATEGORY_ACTION}>
          {t('transactions.filters.newCategory')}
        </option>
      )}
    </>
  )
}

interface SearchFieldProps {
  q: string
  onSearch: (q: string) => void
}

function SearchField({ q, onSearch }: SearchFieldProps) {
  const [text, setText] = useState(q)
  const [synced, setSynced] = useState(q)
  // If the URL changes from outside (clear filters, see the whole merchant), the field follows it.
  if (q !== synced) {
    setSynced(q)
    if (q !== text.trim()) setText(q)
  }

  useEffect(() => {
    if (text.trim() === q) return
    const timer = setTimeout(() => onSearch(text.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, q, onSearch])

  return (
    <label className={cn(FIELD, 'flex-[1_1_260px] gap-2 px-3.5 text-ink-soft')}>
      <Search size={16} aria-hidden="true" className="shrink-0" />
      <span className="sr-only">{t('transactions.filters.search')}</span>
      <input
        type="search"
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') onSearch(text.trim())
        }}
        placeholder={t('transactions.filters.searchPlaceholder')}
        className="h-full min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-soft md:text-[14.5px] [&::-webkit-search-cancel-button]:hidden"
      />
      {text !== '' && (
        <button
          type="button"
          aria-label={t('transactions.filters.clearSearch')}
          onClick={() => {
            setText('')
            onSearch('')
          }}
          className={cn(
            '-mr-2 flex size-9 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-chip hover:text-ink',
            FOCUS,
          )}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </label>
  )
}

interface SelectFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}

function SelectField({ label, value, onChange, children }: SelectFieldProps) {
  return (
    <label className={cn(FIELD, 'flex-[1_1_auto] gap-1.5 pl-3.5 text-[13px] text-ink-soft sm:flex-none')}>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-full max-w-full min-w-0 flex-1 cursor-pointer truncate rounded-r-full bg-transparent pr-3 text-base font-bold text-ink outline-none sm:max-w-[240px] md:text-sm"
      >
        {children}
      </select>
    </label>
  )
}
