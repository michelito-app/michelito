import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { CARD_LINK, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import type { Selection } from '@/lib/accountFilter'
import { amountText, shortAccountLabel } from '@/lib/accounts'
import type { AccountTotal, Rate } from '@/lib/api'
import { interestYear, nextDueText, yearTotalText } from '@/lib/interest'
import { formatDop, formatUsd, unbreakableDop } from '@/lib/money'
import { monthName } from '@/lib/months'
import { useInterest } from '@/lib/queries'
import { ACCOUNT_LIMIT, accountNote, byMovement, splitTop } from '@/lib/summary'
import { cn } from '@/lib/utils'

const LINK_ROW = `-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-tile px-2 py-[11px] text-ink no-underline transition-colors hover:bg-ground ${FOCUS}`

interface CardsCardProps {
  month: string
  accounts: readonly AccountTotal[]
  rate: Rate | null
  selection: Selection
  /** The chosen accounts include a card: the payment due and the year's interest. */
  withCards: boolean
}

/** «Cards and accounts»: a watch-soft block for a card payment that is due, the month's spending
 * per account (each opens it in Accounts) and the year's interest. */
export function CardsCard({ month, accounts, rate, selection, withCards }: CardsCardProps) {
  const [all, setAll] = useState(false)
  const sorted = byMovement(accounts)
  const { shown, rest } = splitTop(sorted, ACCOUNT_LIMIT, all)
  return (
    <SectionCard
      title={t('reports.cards.title')}
      aside={
        (all || rest.length > 0) && (
          <button type="button" aria-expanded={all} onClick={() => setAll((value) => !value)} className={CARD_LINK}>
            {all ? t('reports.categories.seeLess') : t('reports.categories.seeAll', { count: sorted.length })}
          </button>
        )
      }
    >
      {withCards && <NextDue month={month} selection={selection} />}
      {sorted.length === 0 ? (
        <p className={cn(NOTE, 'mt-2')}>{t('reports.categories.empty')}</p>
      ) : (
        <ul data-testid="breakdown-accounts" className="mt-1 flex flex-col">
          {shown.map((account) => (
            <li key={account.key} className="[&+&]:border-t [&+&]:border-line">
              <Link to={`/accounts?${new URLSearchParams({ account: account.key })}`} title={account.label} className={LINK_ROW}>
                <span className="flex min-w-0 flex-col">
                  <span className={cn(ROW_NAME, 'truncate')}>{shortAccountLabel(account.label)}</span>
                  <span className={cn(NOTE, 'truncate')}>
                    {t('reports.cards.spentIn', { month: monthName(month) })} · {accountNote(account, rate)}
                  </span>
                </span>
                <span className={ROW_AMOUNT}>{unbreakableDop(formatDop(account.total_cents))}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {withCards && <YearInterest month={month} selection={selection} />}
    </SectionCard>
  )
}

function NextDue({ month, selection }: { month: string; selection: Selection }) {
  const interest = useInterest(interestYear(month), selection)
  const next = interest.data?.next_due
  if (!next) return null
  return (
    <Link
      to={`/accounts?${new URLSearchParams({ account: next.key })}`}
      data-testid="cards-due"
      className={cn(
        'mt-2.5 flex min-h-11 items-center justify-between gap-3 rounded-tile bg-watch-soft px-3 py-[11px] text-watch-ink no-underline',
        FOCUS,
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] font-bold">{unbreakableDop(nextDueText(next))}</span>
        <span className="text-[12.5px] [overflow-wrap:anywhere]">{next.label}</span>
      </span>
      <ChevronRight size={16} aria-hidden="true" className="shrink-0" />
    </Link>
  )
}

/** The year's interest: its total and, under it, the cards it came from. */
function YearInterest({ month, selection }: { month: string; selection: Selection }) {
  const year = interestYear(month)
  const interest = useInterest(year, selection)
  if (interest.isPending) return <Skeleton className="mt-2 h-11 rounded-tile" />
  if (interest.isError) {
    return (
      <p role="alert" className={cn(NOTE, 'mt-2')}>
        {t('reports.cards.loadError')}
      </p>
    )
  }
  const data = interest.data
  const from = data.lines.map((line) => `${shortAccountLabel(line.label)} ${amountText(line.total_cents, line.currency)}`)
  return (
    <div data-testid="cards-interest" className="mt-1 flex min-h-11 items-center justify-between gap-3 border-t border-line pt-[11px]">
      <span className="flex min-w-0 flex-col">
        <span className={ROW_NAME}>{t('reports.cards.interest', { year })}</span>
        <span className={cn(NOTE, '[overflow-wrap:anywhere]')}>
          {data.lines.length === 0 ? t('reports.cards.noInterest') : unbreakableDop(from.join(' · '))}
          {data.unconverted_usd_cents > 0 &&
            ` · ${t('reports.cards.unconverted', { amount: formatUsd(data.unconverted_usd_cents) })}`}
        </span>
      </span>
      <span className={ROW_AMOUNT}>{unbreakableDop(yearTotalText(data))}</span>
    </div>
  )
}
