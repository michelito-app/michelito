import { useEffect, useId, useRef } from 'react'
import { Link } from 'react-router'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { StatusPill } from '@/components/calm/StatusPill'
import { BUTTON_QUIET, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { LIST_TITLE, WATCH_PANEL } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import type { Investment } from '@/lib/api'
import {
  entryRole,
  excessWarning,
  investmentStats,
  isWrittenOff,
  STATUS_LABELS,
  unconvertedWarning,
} from '@/lib/investments'
import {
  type CaptionContext,
  cardCaption,
  cardFigures,
  remainingText,
  withWhomText,
} from '@/lib/investmentsCalm'
import { formatMoney, linkPagePath } from '@/lib/links'
import { shortDay } from '@/lib/months'
import { useIsMobile } from '@/lib/useMobile'
import { cn } from '@/lib/utils'

interface InvestmentRowProps {
  investment: Investment
  /** The list's rate and year, for the caption. */
  context: CaptionContext
  expanded: boolean
  onToggle: () => void
  /** The URL "Back" returns to from the investment's screen (with this one expanded). */
  from: string
  /** When coming back with this one expanded: it is shown and its row gets focus only once. */
  reveal: boolean
  onRevealed: () => void
}

/** One investment (calm): the name and the capital still to come back, with whom, three
 * figures and one caption. Tapping it expands it with its contributions, returns and capital
 * returned (a sheet on a phone); "Manage…" opens its screen. The list is read-only. */
export function InvestmentRow({
  investment,
  context,
  expanded,
  onToggle,
  from,
  reveal,
  onRevealed,
}: InvestmentRowProps) {
  const ids = useId()
  const row = useRef<HTMLLIElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  // On a phone the detail opens in a bottom sheet instead of under the row.
  const mobile = useIsMobile()

  useEffect(() => {
    if (!reveal) return
    button.current?.focus({ preventScroll: true })
    row.current?.scrollIntoView({ block: 'center' })
    onRevealed()
    // On a phone, coming back shows the row (focused) without opening its sheet again.
    if (mobile && expanded) onToggle()
  }, [reveal, onRevealed, mobile, expanded, onToggle])

  return (
    <li ref={row} className="[&+&]:border-t [&+&]:border-line">
      <button
        ref={button}
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? `${ids}-detail` : undefined}
        onClick={onToggle}
        className={cn(
          '-mx-2 flex w-[calc(100%+1rem)] min-w-0 flex-col rounded-tile px-2 py-3.5 text-left transition-colors hover:bg-ground',
          FOCUS,
        )}
      >
        <CardBody investment={investment} context={context} />
      </button>
      {expanded && !mobile && (
        <div id={`${ids}-detail`} className="flex flex-col gap-3 pt-1 pb-4">
          <Stats investment={investment} />
          <Details investment={investment} />
          <Manage investment={investment} from={from} />
        </div>
      )}
      {expanded && mobile && !reveal && (
        <BottomSheet title={investment.title} onClose={onToggle}>
          <div id={`${ids}-detail`} className="flex flex-col gap-3">
            <Stats investment={investment} />
            <Details investment={investment} />
            <Manage investment={investment} from={from} inSheet />
          </div>
        </BottomSheet>
      )}
    </li>
  )
}

function CardBody({ investment, context }: { investment: Investment; context: CaptionContext }) {
  const remaining = remainingText(investment)
  const withWhom = withWhomText(investment)
  return (
    <>
      <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
        <span className={cn(ROW_NAME, 'min-w-0 break-words')}>{investment.title}</span>
        {remaining && <span className={ROW_AMOUNT}>{remaining}</span>}
      </span>
      {withWhom && <span className={cn(NOTE, 'break-words')}>{withWhom}</span>}
      {isWrittenOff(investment) && (
        <StatusPill tone="neutral" className="mt-1.5 self-start">
          {STATUS_LABELS.written_off}
        </StatusPill>
      )}
      <span data-testid="investment-stats" className="mt-2.5 grid w-full grid-cols-3 gap-2">
        {cardFigures(investment).map((figure) => (
          <span key={figure.key} className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[12px] leading-tight text-ink-soft">{figure.label}</span>
            <span className="text-[14px] font-extrabold text-ink tabular-nums whitespace-nowrap">
              {figure.value}
            </span>
          </span>
        ))}
      </span>
      <span data-testid="investment-caption" className={cn(NOTE, 'mt-2 break-words')}>
        {cardCaption(investment, context)}
      </span>
    </>
  )
}

/** Every figure of the investment, in its currency (the card shows three of them). */
function Stats({ investment }: { investment: Investment }) {
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-3">
      {investmentStats(investment).map((stat) => (
        <div key={stat.key} className="flex min-w-0 flex-col">
          <dt className="text-[12px] text-ink-soft">{stat.label}</dt>
          <dd className="text-[15px] font-bold break-words text-ink tabular-nums">{stat.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** `inSheet`: the link takes the sheet's history entry instead of leaving it behind. */
function Manage({ investment, from, inSheet = false }: { investment: Investment; from: string; inSheet?: boolean }) {
  return (
    <div>
      <Link
        to={linkPagePath(investment.first_fingerprint)}
        state={{ from }}
        replace={inSheet}
        aria-label={t('investments.row.manageLabel', { title: investment.title })}
        className={BUTTON_QUIET}
      >
        {t('investments.row.manage')}
      </Link>
    </div>
  )
}

function Details({ investment }: { investment: Investment }) {
  const warning = unconvertedWarning(investment)
  const excess = excessWarning(investment)
  const contributions = investment.entries.filter((e) => e.role === 'contribution')
  const credits = investment.entries.filter((e) => e.role !== 'contribution')
  return (
    <>
      {[excess, warning].map(
        (text) =>
          text && (
            <p key={text} className={WATCH_PANEL}>
              {text}
            </p>
          ),
      )}
      <section
        aria-label={t('investments.row.contributionsLabel', { title: investment.title })}
        className="flex flex-col gap-1.5"
      >
        <h3 className={LIST_TITLE}>{t('investments.row.contributions')}</h3>
        <EntryList entries={contributions} />
      </section>
      <section
        aria-label={t('investments.row.creditsLabel', { title: investment.title })}
        className="flex flex-col gap-1.5"
      >
        <h3 className={LIST_TITLE}>{t('investments.row.credits')}</h3>
        {credits.length === 0 ? (
          <p className="text-[13px] text-ink-soft">{t('investments.row.noCredits')}</p>
        ) : (
          <EntryList entries={credits} />
        )}
      </section>
    </>
  )
}

function EntryList({ entries }: { entries: Investment['entries'] }) {
  return (
    <ul className="flex flex-col gap-2">
      {entries.map((e) => (
        <li key={e.fingerprint} className="flex flex-col text-[13px]">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 font-bold break-words text-ink">
              {e.merchant}{' '}
              <span className="font-normal text-ink-soft">({shortDay(e.day)})</span>
            </span>
            <span className="ml-auto font-extrabold whitespace-nowrap text-ink tabular-nums">
              {formatMoney(e.amount_cents, e.currency)}
            </span>
          </span>
          <span className="break-words text-ink-soft">
            {entryRole(e)} · {e.account_label}
            {!e.counted && t('investments.row.notCounted')}
          </span>
        </li>
      ))}
    </ul>
  )
}
