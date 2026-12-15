import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { FOCUS } from '@/components/summary/styles'
import { t } from '@/i18n'
import type { MonthOption } from '@/lib/api'
import {
  adjacentYear,
  GRID_COLUMNS,
  gridYears,
  type MonthCell,
  monthCells,
  moveFocus,
} from '@/lib/monthGrid'
import { localToday } from '@/lib/months'
import { cn } from '@/lib/utils'

interface MonthPickerProps {
  month: string
  label: string
  options: readonly MonthOption[]
  onNavigate: (month: string) => void
  /** Text only for screen readers before the month in the title ("Transactions"). */
  title?: string
  /** The title's level: `h1` on a month screen; `h2` where the screen has its own title. */
  heading?: 'h1' | 'h2'
  /** `chip`: the calm header's round month pill (no heading; the screen's sentence is the h1),
   * with the grid opening under it from the right. `steps`: the same, plain, between the
   * Summary's month arrows (the pill around them is theirs), the grid opening from the left. */
  variant?: 'title' | 'chip' | 'steps'
  /** From `sm` up, open the grid from the right edge (for a control at the right of its row).
   * By default only the `chip` does. */
  alignEnd?: boolean
}

const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -GRID_COLUMNS,
  ArrowDown: GRID_COLUMNS,
}

/** Below `sm` (640 px) the grid is a modal bottom sheet. */
const PHONE_QUERY = '(max-width: 639.98px)'
/** What Tab reaches inside the sheet (the months use a roving focus). */
const TABBABLE = 'button:not([disabled]):not([tabindex="-1"])'

function subscribePhone(onChange: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  )
}

/** In the modal sheet, Tab and Shift+Tab wrap around inside `panel`. */
function trapTab(event: KeyboardEvent<HTMLDivElement>, panel: HTMLElement | null): void {
  if (event.key !== 'Tab' || panel === null) return
  const items = [...panel.querySelectorAll<HTMLElement>(TABBABLE)]
  if (items.length === 0) return
  const first = items[0]
  const last = items[items.length - 1]
  const at = document.activeElement
  if (event.shiftKey && (at === first || !panel.contains(at))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (at === last || !panel.contains(at))) {
    event.preventDefault()
    first.focus()
  }
}

function yearOf(month: string): number {
  return Number(month.slice(0, 4))
}

/** Month title (the month label and ▾) that opens the year's grid: a popover from `sm` up, a
 * bottom sheet on phones. */
export function MonthPicker({
  month,
  label,
  options,
  onNavigate,
  title,
  heading: Heading = 'h1',
  variant = 'title',
  alignEnd = variant === 'chip',
}: MonthPickerProps) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(() => yearOf(month))
  const wrapper = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  function close(returnFocus: boolean) {
    setOpen(false)
    if (returnFocus) trigger.current?.focus()
  }

  // A click (or tap) outside closes it.
  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  function onBlur(event: FocusEvent<HTMLDivElement>) {
    // Focus went elsewhere on the page (Tab): close. If it was lost (null), don't.
    const next = event.relatedTarget
    if (open && next instanceof Node && !wrapper.current?.contains(next)) setOpen(false)
  }

  const chip = variant !== 'title'
  const button = (
    <button
      ref={trigger}
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      aria-label={chip ? t('months.chipLabel', { month: label }) : undefined}
      onClick={() => {
        if (open) return close(false)
        setYear(yearOf(month))
        setOpen(true)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        close(true)
      }}
      className={cn(
        variant === 'steps'
          ? 'flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-1.5 text-[14.5px] font-extrabold text-ink transition-colors hover:bg-chip aria-expanded:bg-chip'
          : chip
          ? 'flex min-h-11 max-w-full items-center gap-1.5 rounded-full bg-card px-3.5 text-[14px] font-bold text-ink shadow-control transition-colors hover:bg-chip aria-expanded:bg-chip'
          : 'flex min-h-11 max-w-full items-center gap-1.5 rounded-[10px] px-1.5 text-left transition-colors hover:bg-muted aria-expanded:bg-muted',
        FOCUS,
      )}
    >
      <span className="min-w-0 truncate">{label}</span>
      <ChevronDown
        size={chip ? 14 : 20}
        strokeWidth={2.4}
        aria-hidden="true"
        className={cn('shrink-0 transition-transform', chip ? 'text-ink' : 'text-muted-foreground', open && 'rotate-180')}
      />
    </button>
  )

  return (
    <div ref={wrapper} className="relative min-w-0" onBlur={onBlur}>
      {chip ? (
        button
      ) : (
        <Heading
          className={cn(
            'min-w-0 font-bold tracking-[-0.02em]',
            Heading === 'h1' ? 'text-[26px] sm:text-[30px]' : 'text-[20px] sm:text-[22px]',
          )}
        >
          {title && <span className="sr-only">{title}: </span>}
          {button}
        </Heading>
      )}
      {open && (
        <MonthPanel
          id={panelId}
          month={month}
          year={year}
          options={options}
          alignEnd={alignEnd}
          onYear={setYear}
          onPick={(target) => {
            close(true)
            if (target !== month) onNavigate(target)
          }}
          onClose={close}
        />
      )}
    </div>
  )
}

interface MonthPanelProps {
  id: string
  month: string
  year: number
  options: readonly MonthOption[]
  /** From sm up, open under the trigger's right edge (the header's month chip). */
  alignEnd?: boolean
  onYear: (year: number) => void
  onPick: (month: string) => void
  onClose: (returnFocus: boolean) => void
}

function MonthPanel({ id, month, year, options, alignEnd = false, onYear, onPick, onClose }: MonthPanelProps) {
  const grid = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const phone = useIsPhone()
  const yearId = useId()
  const years = gridYears(options)
  const older = adjacentYear(years, year, -1)
  const newer = adjacentYear(years, year, 1)
  const cells = monthCells(options, year, localToday().slice(0, 7))
  const selectedAt = cells.findIndex((c) => c.month === month)
  // The month that gets focus with Tab: the selected one if it is in this year; otherwise the
  // first one with data.
  const anchor = selectedAt >= 0 ? selectedAt : cells.findIndex((c) => c.enabled)

  // On open, focus goes to the selected month.
  useEffect(() => {
    grid.current?.querySelector<HTMLButtonElement>('[data-anchor]')?.focus()
  }, [])

  function onGridKey(event: KeyboardEvent<HTMLDivElement>) {
    const from = Number((event.target as HTMLElement).dataset.index)
    if (Number.isNaN(from)) return
    let to: number | null = null
    if (event.key in KEY_STEPS) to = moveFocus(cells, from, KEY_STEPS[event.key])
    if (event.key === 'Home') to = cells.findIndex((c) => c.enabled)
    if (event.key === 'End') to = cells.findLastIndex((c) => c.enabled)
    if (to === null) return
    event.preventDefault()
    grid.current?.querySelector<HTMLButtonElement>(`[data-index="${to}"]`)?.focus()
  }

  return (
    <>
      <div
        aria-hidden="true"
        onClick={() => onClose(true)}
        // Above the phone's bottom bar (z-40), like the sheet itself (z-50).
        className="fixed inset-0 z-[45] bg-black/40 animate-in fade-in-0 sm:hidden"
      />
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={t('months.pick')}
        aria-modal={phone || undefined}
        onKeyDown={(event) => {
          if (phone) trapTab(event, panel.current)
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onClose(true)
        }}
        className={cn(
          'z-50 flex flex-col gap-3 border border-border bg-card p-4 text-base font-normal tracking-normal text-foreground',
          // Phone: bottom sheet.
          'fixed inset-x-0 bottom-0 rounded-t-2xl pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(27,29,33,0.16)] animate-in slide-in-from-bottom-8 fade-in-0 duration-200',
          // From sm up: popover under the title.
          'sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:mt-2 sm:w-[320px] sm:rounded-xl sm:pb-4 sm:shadow-[0_8px_32px_rgba(27,29,33,0.16)] sm:slide-in-from-bottom-0 sm:zoom-in-95',
          alignEnd ? 'sm:right-0' : 'sm:left-0',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <YearArrow target={older} label={t('months.previousYear')} onYear={onYear}>
            <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          </YearArrow>
          <span id={yearId} className="text-[15px] font-semibold tabular-nums" aria-live="polite">
            {year}
          </span>
          <YearArrow target={newer} label={t('months.nextYear')} onYear={onYear}>
            <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
          </YearArrow>
        </div>
        <div
          ref={grid}
          role="group"
          aria-labelledby={yearId}
          onKeyDown={onGridKey}
          className="grid grid-cols-3 gap-1.5"
        >
          {cells.map((cell, index) => (
            <MonthButton
              key={cell.month}
              cell={cell}
              index={index}
              selected={index === selectedAt}
              anchor={index === anchor}
              onPick={onPick}
            />
          ))}
        </div>
      </div>
    </>
  )
}

interface YearArrowProps {
  target: number | null
  label: string
  onYear: (year: number) => void
  children: ReactNode
}

/** `aria-disabled` rather than `disabled`: focus is not lost on reaching the last year. */
function YearArrow({ target, label, onYear, children }: YearArrowProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={target === null}
      onClick={() => target !== null && onYear(target)}
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card text-ink-2 transition-colors hover:bg-muted aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-card',
        FOCUS,
      )}
    >
      {children}
    </button>
  )
}

interface MonthButtonProps {
  cell: MonthCell
  index: number
  selected: boolean
  anchor: boolean
  onPick: (month: string) => void
}

function MonthButton({ cell, index, selected, anchor, onPick }: MonthButtonProps) {
  return (
    <button
      type="button"
      data-index={index}
      data-anchor={anchor || undefined}
      tabIndex={anchor ? 0 : -1}
      disabled={!cell.enabled}
      aria-label={cell.current ? t('months.currentCell', { month: cell.label }) : cell.label}
      aria-current={selected ? 'date' : undefined}
      onClick={() => onPick(cell.month)}
      className={cn(
        'relative flex h-11 items-center justify-center rounded-lg text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:font-medium disabled:text-muted-foreground/60',
        selected
          ? 'bg-primary text-primary-foreground'
          : 'text-foreground enabled:hover:bg-muted',
        cell.current && !selected && 'ring-1 ring-primary/50 ring-inset',
        FOCUS,
      )}
    >
      {cell.short}
      {cell.current && (
        <span
          aria-hidden="true"
          className={cn(
            'absolute bottom-1.5 size-1 rounded-full',
            selected ? 'bg-primary-foreground' : 'bg-primary',
          )}
        />
      )}
    </button>
  )
}
