import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChangeBarRow } from '@/components/compare/ChangeBarRow'
import { CompareBars } from '@/components/calm/CompareBars'
import { FoldLine } from '@/components/calm/FoldLine'
import { Headline } from '@/components/calm/Headline'
import { SectionCard } from '@/components/calm/SectionCard'
import { AMOUNT, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { LoadError } from '@/components/LoadError'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { MonthOption } from '@/lib/api'
import { colorFor, customColors } from '@/lib/categories'
import { formatDop, unbreakableDop } from '@/lib/money'
import { monthName } from '@/lib/months'
import { useCategories } from '@/lib/queries'
import {
  barLabels,
  type ChangeRow,
  type Changes,
  changeRows,
  changesHeadline,
  changesState,
  changesSub,
  type Reference,
  referenceChoices,
  rowAgainst,
  rowBarLabels,
  rowHref,
  useChanges,
} from '@/lib/reportTabs'
import { isEarly } from '@/lib/verdict'
import { cn } from '@/lib/utils'
import { OneOffsApart } from './OneOffsApart'

interface ReferenceSelectProps {
  month: string
  months: readonly MonthOption[]
  value: Reference
  onChange: (reference: Reference) => void
}

/** «Compare with»: the previous month, the three-month average, the same month last year, or
 * any other month with data, as a round pill. */
export function ReferenceSelect({ month, months, value, onChange }: ReferenceSelectProps) {
  const choices = referenceChoices(month, months)
  return (
    <label className="mt-3 flex min-w-0 items-center gap-2 text-[13.5px] text-ink-soft">
      <span className="shrink-0">{t('reports.changes.refLabel')}</span>
      <span className="relative min-w-0">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            'h-11 max-w-full min-w-0 cursor-pointer appearance-none truncate rounded-full bg-card pr-8 pl-3.5 text-base font-bold text-ink shadow-control md:text-[14px]',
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
        <ChevronDown
          size={14}
          strokeWidth={2.4}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink"
        />
      </span>
    </label>
  )
}

interface ChangesTabProps {
  month: string
  months: readonly MonthOption[]
  reference: Reference
  onReference: (reference: Reference) => void
  selection: Selection
}

/** «Compare»: the Summary's sentence and two bars against the chosen reference, then «What
 * changed» (the largest change first, each category opening its transactions) and, apart, the
 * month's one-off expenses. Same rules as the Summary's verdict: no one-offs, to the same day
 * while a month is in progress. */
export function ChangesTab({ month, months, reference, onReference, selection }: ChangesTabProps) {
  const changes = useChanges(month, reference, selection)
  const select = <ReferenceSelect month={month} months={months} value={reference} onChange={onReference} />
  if (changes.isError) {
    return (
      <div className="flex flex-col gap-4">
        {select}
        <LoadError what={t('reports.page.comparison')} error={changes.error} onRetry={() => changes.refetch()} />
      </div>
    )
  }
  if (!changes.data) {
    return (
      <div aria-busy="true" className="flex flex-col gap-4">
        <Skeleton className="h-40 rounded-card" />
        <Skeleton className="h-72 rounded-card" />
      </div>
    )
  }
  const data = changes.data
  const oneOffs = data.total_cents - data.current_cents
  return (
    <div
      aria-busy={changes.isPlaceholderData}
      className={cn(
        'grid min-w-0 items-start gap-4 transition-opacity lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-6',
        changes.isPlaceholderData && 'opacity-60',
      )}
    >
      <ChangesHeadline changes={data}>{select}</ChangesHeadline>
      <div className="flex min-w-0 flex-col gap-4">
        <ChangeList changes={data} selection={selection} />
        {oneOffs > 0 && <OneOffsApart month={data.month} total={oneOffs} selection={selection} />}
      </div>
    </div>
  )
}

/** The verdict: which way the month went against the reference, by how much and why, with the
 * reference picker and the two bars. Never coloured by the verdict. */
function ChangesHeadline({ changes, children }: { changes: Changes; children: ReactNode }) {
  const state = changesState(changes)
  const month = monthName(changes.month)
  const subject = month.charAt(0).toUpperCase() + month.slice(1)
  const { moved } = changeRows(changes)
  const direction = Math.sign(changes.current_cents - changes.reference_cents)
  const title =
    state === 'compared'
      ? `${changesHeadline(changes)}.`
      : state === 'noReference'
        ? t('reports.changes.noReference', { month: subject })
        : t('reports.changes.notStarted', { month: subject })
  const sub =
    state === 'compared'
      ? changesSub(changes, moved)
      : state === 'noReference'
        ? t('reports.changes.noReferenceNote')
        : unbreakableDop(t('reports.changes.notStartedNote', { amount: formatDop(changes.reference_cents) }))
  const labels = barLabels(changes)
  return (
    <Headline
      intro="reports"
      className="lg:sticky lg:top-6"
      title={
        <span
          data-testid="changes-headline"
          data-state={state === 'compared' ? (direction > 0 ? 'up' : direction < 0 ? 'down' : 'same') : state}
        >
          {title}
        </span>
      }
      sub={<span data-testid="changes-sub">{sub}</span>}
    >
      {children}
      {state !== 'noReference' && (
        <CompareBars
          className="mt-4"
          current={{ label: labels.current, cents: changes.current_cents, text: unbreakableDop(formatDop(changes.current_cents)) }}
          reference={{
            label: labels.reference,
            cents: changes.reference_cents,
            text: unbreakableDop(formatDop(changes.reference_cents)),
          }}
        />
      )}
      {state === 'compared' && isEarly(changes) && <p className={cn(NOTE, 'mt-3')}>{t('home.verdict.early')}</p>}
    </Headline>
  )
}

/** «What changed»: what moved first (the largest change on top), then what barely did, folded.
 * Without a reference, the month's amounts alone. */
function ChangeList({ changes, selection }: { changes: Changes; selection: Selection }) {
  const compared = changesState(changes) !== 'noReference'
  const { moved, steady } = changeRows(changes)
  const all = [...moved, ...steady]
  const scale = Math.max(0, ...all.flatMap((row) => [row.current, row.reference]))
  const against = rowAgainst(changes)
  const bars = rowBarLabels(changes)
  const row = (item: ChangeRow) => (
    <li key={item.category} className="[&+&]:border-t [&+&]:border-line">
      <ChangeBarRow
        label={item.category}
        current={item.current}
        previous={item.reference}
        delta={item.delta}
        scale={scale}
        bars={bars}
        against={against}
        href={rowHref(item.category, changes.month, selection)}
      />
    </li>
  )
  return (
    <SectionCard title={compared ? t('reports.changes.title') : t('reports.changes.amountsTitle')}>
      {compared && all.length > 0 && <p className={cn(NOTE, 'mt-1.5')}>{t('reports.changes.hint')}</p>}
      {all.length === 0 ? (
        <p className={cn(NOTE, 'mt-2')}>{t('reports.changes.none')}</p>
      ) : !compared ? (
        <ul data-testid="changes-amounts" className="mt-1 flex flex-col">
          {[...all]
            .sort((a, b) => b.current - a.current)
            .map((item) => (
              <li key={item.category} className="[&+&]:border-t [&+&]:border-line">
                <PlainRow item={item} href={rowHref(item.category, changes.month, selection)} />
              </li>
            ))}
        </ul>
      ) : (
        <>
          {moved.length > 0 && (
            <ul data-testid="changes-moved" className="mt-1 flex flex-col">
              {moved.map(row)}
            </ul>
          )}
          {steady.length > 0 && (
            <FoldLine
              // A new month or reference starts folded (or open, when nothing moved) again.
              key={`${changes.month}:${changes.reference}`}
              label={t('reports.changes.steady', { count: steady.length })}
              defaultOpen={moved.length === 0}
              className={cn('mt-1', moved.length > 0 && 'border-t border-line pt-1')}
            >
              <ul data-testid="changes-steady" className="flex flex-col">
                {steady.map(row)}
              </ul>
            </FoldLine>
          )}
        </>
      )}
    </SectionCard>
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
        '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-tile px-2 py-[11px] text-ink no-underline transition-colors hover:bg-ground',
        FOCUS,
      )}
    >
      <span className={cn(ROW_NAME, 'flex min-w-0 items-center gap-2')}>
        <span
          aria-hidden="true"
          className="size-2.5 shrink-0 rounded-full"
          style={{ background: colorFor([item.category], item.category, custom) }}
        />
        <span className="min-w-0 truncate">{item.category}</span>
      </span>
      <span className={cn(ROW_AMOUNT, AMOUNT)}>{unbreakableDop(amount)}</span>
    </Link>
  )
}
