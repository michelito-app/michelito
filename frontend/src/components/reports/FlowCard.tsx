import { Link } from 'react-router'
import { ProgressBar, type BarTone } from '@/components/calm/ProgressBar'
import { SectionCard } from '@/components/calm/SectionCard'
import { AMOUNT, BUTTON_QUIET, FOCUS, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { hrefWithSelection, type Selection, transactionsHref } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { afterReservesNote, BUDGET_PATH } from '@/lib/budget'
import { useBudgetOverview } from '@/lib/budgetQueries'
import { CASH_BOX_HREF, cashBoxNote } from '@/lib/cashBox'
import { INVESTMENTS_PATH, investedNote } from '@/lib/investments'
import { formatDop, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { missingLine, outCents } from '@/lib/reportBreakdown'
import { ownMovesNote, provisionalNote, savingsText, spendingHref } from '@/lib/summary'
import { cn } from '@/lib/utils'

interface Bar {
  key: string
  label: string
  cents: number
  tone: BarTone
}

function bars(summary: Summary): Bar[] {
  if (summary.net_cents === null) {
    return [{ key: 'spent', label: t('reports.flow.spent'), cents: summary.total_cents, tone: 'teal' }]
  }
  const left: Bar =
    summary.net_cents >= 0
      ? { key: 'left', label: t('reports.flow.left'), cents: summary.net_cents, tone: 'good' }
      : { key: 'left', label: t('reports.flow.short'), cents: -summary.net_cents, tone: 'watch' }
  return [
    { key: 'income', label: t('reports.flow.income'), cents: summary.income_cents, tone: 'teal-light' },
    { key: 'out', label: t('reports.flow.out'), cents: outCents(summary), tone: 'teal' },
    left,
  ]
}

/** «What came in and what went out»: three bars (came in, went out, left) with their amounts and,
 * under them, the month's notes: statements still missing (the figures show anyway and can
 * rise), income cut short, what is still provisional and what was set aside. */
/** How many income sources show under the bars. */
const INCOME_LINES = 3

export function FlowCard({ summary, selection }: { summary: Summary; selection: Selection }) {
  const shown = bars(summary)
  const max = Math.max(0, ...shown.map((bar) => bar.cents))
  const month = summary.option.month
  const missing = missingLine(month, summary.coverage)
  const through = summary.income_through === null ? null : shortDay(summary.income_through)
  const provisional = provisionalNote(summary.provisional_cents)
  const ownMoves = ownMovesNote(summary.to_cards_cents, summary.to_own_cents)
  const saved =
    summary.net_cents !== null && summary.savings_rate !== null && summary.income_through === null
      ? t('reports.flow.saved', { percent: savingsText(summary.savings_rate) })
      : null
  return (
    <SectionCard title={t('reports.flow.title')}>
      <div data-testid="flow-bars" className="mt-2 grid gap-3">
        {shown.map((bar) => (
          <div
            key={bar.key}
            data-flow={bar.key}
            className="grid grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-2.5 text-[14px] text-ink-soft"
          >
            <span className="truncate">{bar.label}</span>
            <ProgressBar value={bar.cents} max={max} tone={bar.tone} height={12} />
            <b className={cn('text-[15px] font-extrabold text-ink', AMOUNT)}>{unbreakableDop(formatDop(bar.cents))}</b>
          </div>
        ))}
      </div>
      <IncomeLines summary={summary} selection={selection} />
      {missing && (
        <p data-testid="breakdown-missing" className={cn(NOTE, 'mt-3')}>
          {missing}
        </p>
      )}
      <div className={cn(NOTE, 'mt-2 flex flex-col gap-1 empty:hidden')}>
        {summary.net_cents === null && <p>{t('reports.flow.noIncome')}</p>}
        {through && <p data-testid="income-through">{t('reports.flow.through', { day: through })}</p>}
        {saved && <p data-testid="flow-saved">{saved}</p>}
        {provisional && <p data-testid="provisional-total">{unbreakableDop(provisional)}</p>}
        {ownMoves && <p>{unbreakableDop(`${ownMoves} ${t('reports.flow.ownMoves')}`)}</p>}
        <KeptNotes summary={summary} selection={selection} />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {summary.income_cents > 0 && (
          <Link to={transactionsHref({ month, kind: 'income' }, selection)} className={BUTTON_QUIET}>
            {t('reports.flow.incomeLink')}
          </Link>
        )}
        {summary.total_cents > 0 && (
          <Link to={spendingHref(month, selection)} className={BUTTON_QUIET}>
            {t('reports.flow.spendingLink')}
          </Link>
        )}
      </div>
    </SectionCard>
  )
}

/** The income's largest sources under the bars, each opening its transactions. */
function IncomeLines({ summary, selection }: { summary: Summary; selection: Selection }) {
  const lines = summary.incomes ?? []
  if (lines.length === 0) return null
  const shown = lines.slice(0, INCOME_LINES)
  const rest = lines.length - shown.length
  return (
    <p data-testid="income-lines" className={cn(NOTE, 'mt-3')}>
      {t('reports.flow.incomeFrom')}{' '}
      {shown.map((line, index) => (
        <span key={line.category}>
          {index > 0 && ' · '}
          <Link
            to={transactionsHref({ month: summary.option.month, kind: 'income', category: line.category }, selection)}
            className={cn('rounded-sm text-ink-soft underline-offset-2 hover:underline', FOCUS)}
          >
            {line.category} {unbreakableDop(formatDop(line.amount_cents))}
          </Link>
        </span>
      ))}
      {rest > 0 && ` · ${t('reports.flow.incomeMore', { count: rest })}`}
    </p>
  )
}

/** What went to investments, to the cash box or to the reserves does not reduce what was left:
 * each says so and leads where it went. */
function KeptNotes({ summary, selection }: { summary: Summary; selection: Selection }) {
  const overview = useBudgetOverview(summary.option.month, selection)
  const notes = [
    { id: 'invested-note', note: investedNote(summary.invested_cents), to: hrefWithSelection(INVESTMENTS_PATH, {}, selection) },
    { id: 'cash-box-note', note: cashBoxNote(summary.cash_box_cents), to: CASH_BOX_HREF },
    {
      id: 'reserves-note',
      note: afterReservesNote(summary.net_cents, overview.data?.monthly_cents ?? 0),
      to: hrefWithSelection(BUDGET_PATH, {}, selection),
    },
  ]
  return notes.map(({ id, note, to }) =>
    note === null ? null : (
      <p key={id} data-testid={id}>
        <Link to={to} className="font-bold text-teal no-underline hover:underline">
          {unbreakableDop(note)}
        </Link>
      </p>
    ),
  )
}
