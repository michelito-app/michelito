import { Link } from 'react-router'
import { DeltaChip } from '@/components/compare/DeltaChip'
import { ChangeBarRow } from '@/components/compare/ChangeBarRow'
import { CategoryChip } from '@/components/compare/VarianceRow'
import { LoadError } from '@/components/LoadError'
import { FOCUS, PANEL, PANEL_TITLE } from '@/components/summary/styles'
import { Disclosure } from '@/components/ui/disclosure'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { MonthOption } from '@/lib/api'
import { colorFor, customColors } from '@/lib/categories'
import { spendingDelta } from '@/lib/delta'
import { formatDop, unbreakableDop } from '@/lib/money'
import { monthName } from '@/lib/months'
import { useCategories } from '@/lib/queries'
import {
  againstNote,
  type ChangeRow,
  type Changes,
  changeRows,
  changesHeadline,
  changesState,
  type Reference,
  referenceChoices,
  rowAgainst,
  rowHref,
  useChanges,
} from '@/lib/reportTabs'
import { isEarly } from '@/lib/verdict'
import { cn } from '@/lib/utils'

const NOTE = 'text-[13px] leading-snug text-ink-2'
const FINE = 'text-[12.5px] leading-snug text-muted-foreground'

interface ReferenceSelectProps {
  month: string
  months: readonly MonthOption[]
  value: Reference
  onChange: (reference: Reference) => void
}

/** «Compare with»: the previous month, the three-month average, the same month last year, or
 * any other month with data. */
export function ReferenceSelect({ month, months, value, onChange }: ReferenceSelectProps) {
  const choices = referenceChoices(month, months)
  return (
    <label className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
      <span className="shrink-0">{t('reports.changes.refLabel')}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'h-11 min-w-0 flex-1 rounded-[10px] border border-border bg-card px-2 text-base md:text-sm font-medium text-foreground sm:flex-none',
          FOCUS,
        )}
      >
        {choices.shortcuts.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
        {choices.months.length > 0 && (
          <optgroup label={t('reports.changes.ref.other')}>
            {choices.months.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  )
}

interface ChangesTabProps {
  month: string
  reference: Reference
  selection: Selection
}

/** «Compare»: what changed in the month's spending against the reference. A headline with the
 * difference, then one row per category (the largest change first) that opens its transactions
 * of the month. Same rules as the Summary's verdict: no one-off expenses, to the same day while
 * a month is in progress. */
export function ChangesTab({ month, reference, selection }: ChangesTabProps) {
  const changes = useChanges(month, reference, selection)
  if (changes.isError) {
    return <LoadError what={t('reports.page.comparison')} error={changes.error} onRetry={() => changes.refetch()} />
  }
  if (!changes.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-36 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    )
  }
  return (
    <div
      aria-busy={changes.isPlaceholderData}
      className={cn(
        'grid min-w-0 items-start gap-4 transition-opacity lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-6',
        changes.isPlaceholderData && 'opacity-60',
      )}
    >
      <Headline changes={changes.data} />
      <ChangeList changes={changes.data} selection={selection} />
    </div>
  )
}

/** The verdict: which way the month went against the reference and by how much. */
function Headline({ changes }: { changes: Changes }) {
  const state = changesState(changes)
  const month = monthName(changes.month)
  const subject = month.charAt(0).toUpperCase() + month.slice(1)
  const delta = spendingDelta(changes.current_cents, changes.reference_cents)
  const oneOffs = changes.total_cents - changes.current_cents
  return (
    <section
      aria-labelledby="changes-headline"
      className={cn(PANEL, 'flex min-w-0 flex-col gap-3 px-5 py-5 sm:px-6 lg:sticky lg:top-6')}
    >
      <h2
        id="changes-headline"
        data-testid="changes-headline"
        data-state={state === 'compared' ? delta.direction : state}
        className="text-[22px] leading-[1.15] font-bold tracking-[-0.02em] text-balance sm:text-[24px]"
      >
        {state === 'compared'
          ? changesHeadline(changes)
          : state === 'noReference'
            ? t('reports.changes.noReference', { month: subject })
            : t('reports.changes.notStarted', { month: subject })}
      </h2>
      {state === 'compared' ? (
        <>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <DeltaChip delta={delta} />
            <span data-testid="changes-basis" className={cn(NOTE, 'tabular-nums')}>
              {unbreakableDop(
                t('reports.changes.basis', {
                  current: formatDop(changes.current_cents),
                  amount: formatDop(changes.reference_cents),
                }),
              )}
            </span>
          </p>
          <p data-testid="changes-against" className={FINE}>
            {againstNote(changes)}
          </p>
          {isEarly(changes) && <p className={FINE}>{t('home.verdict.early')}</p>}
        </>
      ) : (
        <p data-testid="changes-note" className={NOTE}>
          {state === 'noReference'
            ? t('reports.changes.noReferenceNote')
            : unbreakableDop(
                t('reports.changes.notStartedNote', { amount: formatDop(changes.reference_cents) }),
              )}
        </p>
      )}
      {oneOffs > 0 && (
        <p data-testid="changes-total" className={FINE}>
          {unbreakableDop(
            t('reports.changes.withOneOffs', { month, amount: formatDop(changes.total_cents) }),
          )}
        </p>
      )}
    </section>
  )
}

/** One row per category: what moved first (the largest change on top), then what barely did,
 * folded. Without a reference, the month's amounts alone. */
function ChangeList({ changes, selection }: { changes: Changes; selection: Selection }) {
  const compared = changesState(changes) !== 'noReference'
  const { moved, steady } = changeRows(changes)
  const all = [...moved, ...steady]
  const scale = Math.max(0, ...all.flatMap((row) => [row.current, row.reference]))
  const against = rowAgainst(changes)
  const row = (item: ChangeRow) => (
    <li key={item.category}>
      <ChangeBarRow
        label={item.category}
        current={item.current}
        previous={item.reference}
        delta={item.delta}
        scale={scale}
        percent
        against={against}
        href={rowHref(item.category, changes.month, selection)}
      />
    </li>
  )
  return (
    <section
      aria-labelledby="changes-list"
      className={cn(PANEL, 'flex min-w-0 flex-col gap-2 px-5 py-5 sm:px-6')}
    >
      <div className="flex flex-col gap-1">
        <h2 id="changes-list" className={PANEL_TITLE}>
          {compared ? t('reports.changes.title') : t('reports.changes.amountsTitle')}
        </h2>
        {compared && all.length > 0 && <p className={FINE}>{t('reports.changes.hint')}</p>}
      </div>
      {all.length === 0 ? (
        <p className={NOTE}>{t('reports.changes.none')}</p>
      ) : !compared ? (
        <ul data-testid="changes-amounts" className="flex flex-col">
          {[...all]
            .sort((a, b) => b.current - a.current)
            .map((item) => (
              <li key={item.category}>
                <PlainRow item={item} href={rowHref(item.category, changes.month, selection)} />
              </li>
            ))}
        </ul>
      ) : (
        <>
          {moved.length > 0 && (
            <ul data-testid="changes-moved" className="flex flex-col">
              {moved.map(row)}
            </ul>
          )}
          {steady.length > 0 && (
            <Disclosure
              // A new month or reference starts folded (or open, when nothing moved) again.
              key={`${changes.month}:${changes.reference}`}
              summary={t('reports.changes.steady', { count: steady.length })}
              defaultOpen={moved.length === 0}
              className="-mx-2"
            >
              <ul data-testid="changes-steady" className="mx-2 flex flex-col">
                {steady.map(row)}
              </ul>
            </Disclosure>
          )}
        </>
      )}
    </section>
  )
}

function PlainRow({ item, href }: { item: ChangeRow; href: string }) {
  const custom = customColors(useCategories().data ?? [])
  const amount = formatDop(item.current)
  return (
    <Link
      to={href}
      aria-label={t('reports.changes.plainLabel', { label: item.category, amount })}
      className={cn(
        '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-xl px-2 text-foreground no-underline hover:bg-muted/60',
        FOCUS,
      )}
    >
      <CategoryChip label={item.category} color={colorFor([item.category], item.category, custom)} />
      <span className="font-heading text-[17px] font-semibold tracking-[0.02em] whitespace-nowrap tabular-nums">
        {amount}
      </span>
    </Link>
  )
}
