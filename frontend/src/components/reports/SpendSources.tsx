import { type ReactNode, useState } from 'react'
import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { AMOUNT, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { RateEditor } from '@/components/summary/RateEditor'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { BUILTIN, builtinName, THIRD_PARTY } from '@/lib/categories'
import { formatDop, formatUsd, unbreakableDop } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { oneOffsText, rateNote, rateText, thirdPartyHref, versusHabitual } from '@/lib/summary'
import { cn } from '@/lib/utils'

const ROW = 'flex min-h-11 items-center justify-between gap-3 py-[11px]'
const LINK_ROW = `-mx-2 rounded-tile px-2 text-ink no-underline transition-colors hover:bg-ground ${FOCUS}`

interface SourceRowProps {
  name: string
  caption: ReactNode
  amount: ReactNode
  /** Where the row leads (its transactions). */
  to?: string
  /** The link's spoken name, when the visible words are not enough. */
  label?: string
  testId: string
}

function SourceRow({ name, caption, amount, to, label, testId }: SourceRowProps) {
  const body = (
    <>
      <span className="flex min-w-0 flex-col">
        <span className={ROW_NAME}>{name}</span>
        <span className={NOTE}>{caption}</span>
      </span>
      <span className={cn(ROW_AMOUNT, 'text-right')}>{amount}</span>
    </>
  )
  return (
    <li data-source={testId} className="[&+&]:border-t [&+&]:border-line">
      {to ? (
        <Link to={to} aria-label={label} className={cn(ROW, LINK_ROW)}>
          {body}
        </Link>
      ) : (
        <div className={ROW}>{body}</div>
      )}
    </li>
  )
}

/** Under «everyday spending»: against the usual, or why the month is not compared. */
function usualCaption(summary: Summary): string {
  if (summary.habitual_cents === null) {
    return summary.option.partial ? t('reports.sources.partial') : t('reports.sources.noUsual')
  }
  return unbreakableDop(versusHabitual(summary.regular_total_cents, summary.habitual_cents).text)
}

/** «Where the spending comes from»: everyday spending (without one-offs), the one-offs, transfers
 * to others (they are not spending) and what was spent in dollars, with its rate to change. */
export function SpendSources({ summary, selection }: { summary: Summary; selection: Selection }) {
  const categories = useCategories()
  const month = summary.option.month
  const oneOffs = oneOffsText(summary.categories)
  const thirdParty = builtinName(categories.data ?? [], BUILTIN.thirdParty, THIRD_PARTY)
  const dop = (cents: number) => unbreakableDop(formatDop(cents))
  return (
    <SectionCard title={t('reports.sources.title')}>
      <ul className="mt-1 flex flex-col">
        <SourceRow
          testId="regular"
          name={t('reports.sources.regular')}
          caption={
            <>
              {t('reports.sources.regularNote')} · {usualCaption(summary)}
            </>
          }
          amount={dop(summary.regular_total_cents)}
          to={transactionsHref({ month, kind: 'expense' }, selection)}
        />
        <SourceRow
          testId="one-offs"
          name={t('reports.sources.oneOffs')}
          caption={oneOffs ?? t('reports.sources.noneThisMonth')}
          amount={dop(summary.one_offs_cents)}
          to={oneOffs ? transactionsHref({ month }, selection) : undefined}
        />
        <SourceRow
          testId="third-party"
          name={t('reports.sources.thirdParty')}
          caption={t('reports.sources.thirdPartyNote')}
          amount={dop(summary.third_party_cents)}
          to={summary.third_party_cents > 0 ? thirdPartyHref(month, selection, thirdParty) : undefined}
          label={summary.third_party_cents > 0 ? t('reports.sources.thirdPartyLabel') : undefined}
        />
        <Dollars summary={summary} />
      </ul>
    </SectionCard>
  )
}

/** «In dollars»: the amount, its RD$ value at the month's rate and a «change rate» that opens the
 * rate field in place. */
function Dollars({ summary }: { summary: Summary }) {
  const [editing, setEditing] = useState(false)
  const { rate, usd_in_dop_cents: inDop } = summary
  const other = rate ? rateNote(rate, summary.option.month) : null
  const edit = (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={cn(
        'relative rounded-sm font-bold text-teal before:absolute before:-inset-x-2 before:-inset-y-3.5 before:content-[""]',
        FOCUS,
      )}
    >
      {t('reports.sources.changeRate')}
    </button>
  )
  const caption = editing ? null : rate === null ? (
    <>
      {t('reports.sources.noRate')} · {edit}
    </>
  ) : (
    <>
      {t('reports.sources.rate', { rate: rateText(rate.value) })}
      {other && ` · ${other}`} · {edit}
    </>
  )
  return (
    <li data-source="dollars" className="flex flex-col py-[11px] [&+&]:border-t [&+&]:border-line">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          <span className={ROW_NAME}>{t('reports.sources.dollars')}</span>
          {caption && <span className={NOTE}>{caption}</span>}
        </span>
        <span className="flex flex-col items-end">
          <span className={ROW_AMOUNT}>{formatUsd(summary.usd_cents).replace(' ', ' ')}</span>
          {summary.usd_cents !== 0 && inDop !== null && (
            <span className={cn(NOTE, AMOUNT)}>{unbreakableDop(t('reports.sources.inDop', { amount: formatDop(inDop) }))}</span>
          )}
        </span>
      </div>
      {editing && (
        <div className="mt-2">
          <RateEditor
            key={summary.option.month}
            month={summary.option.month}
            current={rate?.value ?? null}
            onClose={() => setEditing(false)}
          />
        </div>
      )}
    </li>
  )
}
