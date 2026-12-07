import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import type { Summary } from '@/lib/api'
import { type SettledFlow, type WaitingFlow, flowView, usualIncome } from '@/lib/flow'
import { formatDop, unbreakableDop } from '@/lib/money'
import { reportsHref } from '@/lib/reportTabs'
import { incomeThroughNote, NO_FLOW_NOTE } from '@/lib/summary'
import { cn } from '@/lib/utils'
import { Card, FIGURE } from './Card'

const ROW = 'flex items-baseline justify-between gap-3 border-t border-divider py-1.5 first:border-t-0'
/** A row with its own bar under the label and figure; both rows share one scale. */
const BAR_ROW =
  'grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 border-t border-divider py-1.5 first:border-t-0'
const dop = (cents: number) => unbreakableDop(formatDop(cents))

interface FlowCardProps {
  summary: Summary
  selection: Selection
}

/** «Flow»: what came in, went out and stayed; it leads to the month in Reports. A month in
 * progress whose income has not arrived does not show a negative leftover (critique F3): it
 * shows what has come in and gone out so far, against the income a month usually brings. Keeping
 * less than nothing gets a dot only once the month's income is complete. */
export function FlowCard({ summary, selection }: FlowCardProps) {
  const href = reportsHref('breakdown', summary.option.month, selection)
  const net = summary.net_cents
  if (net === null) {
    return (
      <Card id="flow" title={t('home.flow.title')} href={href}>
        <p className="text-[13px] text-muted-foreground">{NO_FLOW_NOTE}</p>
      </Card>
    )
  }
  const view = flowView({
    partial: summary.option.partial,
    incomeCents: summary.income_cents,
    netCents: net,
    incomeThrough: summary.income_through,
    usualCents: usualIncome(summary.trend, summary.option.month),
  })
  const through = incomeThroughNote(summary.income_through)
  return view.kind === 'waiting' ? (
    <Card
      id="flow"
      title={t('home.flow.title')}
      href={href}
      label={t('home.flow.waitingLabel', { in: formatDop(view.inCents), out: formatDop(view.outCents) })}
    >
      <Waiting view={view} through={through} />
    </Card>
  ) : (
    <Card
      id="flow"
      title={t('home.flow.title')}
      href={href}
      label={`${t('home.flow.title')}: ${t('home.flow.kept')} ${formatDop(view.keptCents)}`}
    >
      <Settled view={view} through={through} />
    </Card>
  )
}

/** Income in its tone only when some came in: nothing is not good news. */
const inTone = (cents: number) => (cents > 0 ? 'text-down' : 'text-foreground')

/** A thin bar under a row: its figure against the card's scale. */
function RowBar({ share, tone }: { share: number; tone: string }) {
  return (
    <dd aria-hidden="true" className="col-span-2 flex h-1.5 overflow-hidden rounded-full bg-track" data-testid="flow-bar">
      <span className={cn('h-full rounded-full', tone)} style={{ width: `${share * 100}%` }} />
    </dd>
  )
}

/** «In» and «out» (so far, while the month waits), each with its bar on the same scale. */
function InOutRows({
  view,
  through,
  inText,
  outText,
}: {
  view: SettledFlow | WaitingFlow
  through: string | null
  inText: string
  outText: string
}) {
  return (
    <>
      <div className={BAR_ROW}>
        <InLabel text={inText} through={through} />
        <dd className={cn('text-[16px]', FIGURE, inTone(view.inCents))}>{dop(view.inCents)}</dd>
        <RowBar share={view.inShare} tone="bg-down" />
      </div>
      <div className={BAR_ROW}>
        <dt className="text-[13px] text-ink-2">{outText}</dt>
        <dd className={cn('text-[16px]', FIGURE)}>{dop(view.outCents)}</dd>
        <RowBar share={view.outShare} tone="bg-ink-2" />
      </div>
    </>
  )
}

function InLabel({ text, through }: { text: string; through: string | null }) {
  return (
    <dt className="flex flex-col text-[13px] text-ink-2">
      {text}
      {through && (
        <span data-testid="flow-through" className="text-[12px] text-muted-foreground">
          {through}
        </span>
      )}
    </dt>
  )
}

function Settled({ view, through }: { view: SettledFlow; through: string | null }) {
  return (
    <dl className="flex flex-col">
      <InOutRows view={view} through={through} inText={t('home.flow.in')} outText={t('home.flow.out')} />
      <div className={ROW}>
        <dt className="text-[13px] text-ink-2">{t('home.flow.kept')}</dt>
        <dd
          data-testid="flow-kept"
          className={cn(
            'flex items-center gap-1.5 text-[16px]',
            FIGURE,
            view.keptCents > 0 ? 'text-down' : 'text-foreground',
          )}
        >
          {view.overspent && (
            <span
              data-testid="flow-overspent"
              aria-label={t('home.flow.overspent')}
              role="img"
              className="size-2 shrink-0 rounded-full bg-up"
            />
          )}
          {dop(view.keptCents)}
        </dd>
      </div>
    </dl>
  )
}

/** Before the income: what came in and went out so far, each bar against the usual income, and no
 * leftover line. */
function Waiting({ view, through }: { view: WaitingFlow; through: string | null }) {
  return (
    <>
      <dl className="flex flex-col">
        <InOutRows
          view={view}
          through={through}
          inText={t('home.flow.inSoFar')}
          outText={t('home.flow.outSoFar')}
        />
        {view.expectedCents !== null && (
          <div className={ROW}>
            <dt className="text-[13px] text-ink-2">{t('home.flow.expected')}</dt>
            <dd data-testid="flow-expected" className={cn('text-[16px] text-ink-2', FIGURE)}>
              {t('home.flow.expectedAmount', { amount: dop(view.expectedCents) })}
            </dd>
          </div>
        )}
      </dl>
      <p data-testid="flow-waiting" className="text-[13px] text-muted-foreground">
        {view.inCents <= 0 ? t('home.flow.noIncomeYet') : t('home.flow.keptLater')}
      </p>
    </>
  )
}
