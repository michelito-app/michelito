import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { BUTTON_QUIET, CARD, NOTE } from '@/components/calm/styles'
import { SECTION_TITLE } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import {
  type ByHand,
  type Forwarding,
  type Overdue,
  arrivalLine,
  problemLine,
  shortDate,
} from '@/lib/forwarding'
import { localToday, monthName } from '@/lib/months'
import { accountMask, bankName } from '@/lib/onboarding'
import { useScrollToHash } from '@/lib/useScrollToHash'
import { cn } from '@/lib/utils'

export const STATEMENTS_ANCHOR = 'statements'
const DAY_MS = 86_400_000
const GROUP = 'mt-2 text-[12px] font-extrabold tracking-[.06em] text-ink-soft uppercase'
const ITEM = cn(CARD, 'px-3.5 py-3')

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY_MS)
}

function account(item: { bank: string; kind: string; identifier: string }): string {
  return `${bankName(item.bank)} · ${accountMask(item.kind, item.identifier)}`
}

function lateLine(item: Overdue, today: string): string {
  return t('forwarding.statements.lateLine', {
    closed: shortDate(item.expected),
    lag: t('forwarding.statements.days', { count: daysBetween(item.expected, item.arrives) }),
    late: daysBetween(item.arrives, today),
  })
}

function byHandLine(item: ByHand): string {
  return t('forwarding.statements.byHandLine', {
    month: monthName(item.closes.slice(0, 7)),
    closes: shortDate(item.closes),
  })
}

/** Settings, the statements section (hosted, once forwarding is set up): the statements grouped as late
 * (when they usually arrive and for how long they have not), due by hand (accounts whose
 * statements never came by email, with a way to upload) and up to date (what arrived lately),
 * then any problem reading what came. The Summary's notice leads here. */
export function StatementsSettings({ data }: { data: Forwarding }) {
  useScrollToHash(STATEMENTS_ANCHOR)
  const today = localToday()
  const problems = [...new Set(data.problems.map(problemLine).filter((line): line is string => line !== null))]
  return (
    <section
      id={STATEMENTS_ANCHOR}
      aria-labelledby="settings-statements"
      data-statements-settings=""
      className="flex scroll-mt-20 flex-col gap-2"
    >
      <h2 id="settings-statements" className={SECTION_TITLE}>
        {t('forwarding.card.title')}
      </h2>
      <Group title={t('forwarding.statements.late')} name="late" count={data.overdue.length}>
        {data.overdue.map((item) => (
          <li key={`${item.bank}-${item.identifier}`} className={ITEM}>
            <p className="font-extrabold">{account(item)}</p>
            <p className={cn(NOTE, 'mt-0.5')}>{lateLine(item, today)}</p>
          </li>
        ))}
      </Group>
      <Group title={t('forwarding.statements.byHand')} name="byHand" count={data.by_hand.length}>
        {data.by_hand.map((item) => (
          <li key={`${item.bank}-${item.identifier}`} className={ITEM}>
            <p className="font-extrabold">{account(item)}</p>
            <p className={cn(NOTE, 'mt-0.5')}>{byHandLine(item)}</p>
            <Link to="/import" className={cn(BUTTON_QUIET, 'mt-2.5')}>
              {t('forwarding.statements.upload')}
            </Link>
          </li>
        ))}
      </Group>
      <Group title={t('forwarding.statements.current')} name="current" count={data.arrivals.length}>
        {data.arrivals.map((arrival) => (
          <li key={`${arrival.bank}-${arrival.identifier}-${arrival.at}`} className={ITEM}>
            <p className="font-extrabold">{arrivalLine(arrival)}</p>
            <p className={cn(NOTE, 'mt-0.5')}>{t('forwarding.statements.arrived', { date: shortDate(arrival.at) })}</p>
          </li>
        ))}
      </Group>
      {data.overdue.length + data.by_hand.length + data.arrivals.length === 0 && (
        <p className={NOTE}>{t('forwarding.card.none')}</p>
      )}
      {problems.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label={t('forwarding.card.attention')}>
          {problems.map((line) => (
            <li key={line} className="text-sm text-destructive">
              {line}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Group({ title, name, count, children }: { title: string; name: string; count: number; children: ReactNode }) {
  if (count === 0) return null
  return (
    <>
      <h3 className={GROUP} id={`statements-${name}`}>
        {title}
      </h3>
      <ul aria-labelledby={`statements-${name}`} data-statements-group={name} className="flex flex-col gap-2">
        {children}
      </ul>
    </>
  )
}
