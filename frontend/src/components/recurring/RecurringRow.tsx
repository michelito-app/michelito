import { EllipsisVertical } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { StatusPill } from '@/components/calm/StatusPill'
import { FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { selectionFromParams, transactionsHref } from '@/lib/accountFilter'
import type { Recurring, RecurringItem } from '@/lib/api'
import { displayName } from '@/lib/displayName'
import { costLines, extrasText, membersText, pillsOf, rowCaption } from '@/lib/recurring'
import { cn } from '@/lib/utils'
import { useIsHighlighted } from './highlight'
import { RecurringActions } from './RecurringActions'

// Initial | name, caption (and notes) | amount | menu; the pills take a line of their own under
// the name so a long one ("Went up from US$ 9.99 to US$ 11.99") never squeezes the amount.
const GRID = 'grid grid-cols-[36px_minmax(0,1fr)_auto_44px] items-start gap-x-3'

interface RecurringRowProps {
  item: RecurringItem
  /** Month ("YYYY-MM") that decides the "new" and "went up" pills. */
  month: string | null
  /** Month of the first transaction: nothing is marked "new" there. */
  firstMonth: string | null
  /** The whole screen: the targets of "Join with…" come from it. */
  overview: Recurring
  /** Today ("YYYY-MM-DD"), to say when the next charge comes. */
  today: string
}

/** A recurring charge: a round initial, its name and when it charges, the monthly cost at the
 * right and the menu with the user's marks. */
export function RecurringRow({ item, month, firstMonth, overview, today }: RecurringRowProps) {
  const actionsId = useId()
  const [open, setOpen] = useState(false)
  const active = item.status === 'active'
  const cost = costLines(item)
  const pills = pillsOf(item, month, firstMonth)
  const members = membersText(item)
  const extras = extrasText(item)
  const [params] = useSearchParams()
  // The charge a Discover card was about: tinted (the page brings it into view).
  const isHighlighted = useIsHighlighted(item.merchant)
  // The name opens its last charge's month in Transactions, searching the merchant.
  const chargesHref = transactionsHref(
    { month: item.last_day.slice(0, 7), q: item.merchant },
    selectionFromParams(params),
  )
  return (
    <li
      data-highlighted={isHighlighted ? '' : undefined}
      className={cn('border-line py-3 [&+&]:border-t', isHighlighted && '-mx-4 bg-new-soft px-4')}
    >
      <div className={GRID}>
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 flex size-9 items-center justify-center rounded-full text-[14px] font-extrabold',
            active ? 'bg-chip text-chip-ink' : 'bg-track text-ink-soft',
          )}
        >
          {displayName(item.name).charAt(0).toUpperCase()}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <Link
            to={chargesHref}
            className={cn(
              ROW_NAME,
              'relative self-start rounded-sm underline-offset-2 [overflow-wrap:anywhere] hover:underline',
              'before:absolute before:-inset-y-3 before:inset-x-0 before:content-[""]',
              FOCUS,
              !active && 'text-ink-soft',
            )}
          >
            {displayName(item.name)}
          </Link>
          <span className={NOTE}>{rowCaption(item, today)}</span>
          {members && (
            <span className={cn(NOTE, '[overflow-wrap:anywhere]')}>
              {t('recurring.row.includes', { members })}
            </span>
          )}
          {extras && <span className={cn(NOTE, 'font-bold text-ink')}>{extras}</span>}
        </span>
        <span className="flex flex-col items-end gap-0.5 pt-px text-right">
          <span className={cn(ROW_AMOUNT, !active && 'text-ink-soft')}>{cost.main}</span>
          <span className={cn(NOTE, 'whitespace-nowrap tabular-nums')}>{cost.detail}</span>
        </span>
        <button
          type="button"
          aria-label={t('recurring.row.markNamed', { name: item.name })}
          aria-expanded={open}
          aria-controls={actionsId}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            '-my-1 flex size-11 cursor-pointer items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-chip hover:text-ink',
            open && 'bg-chip text-ink',
            FOCUS,
          )}
        >
          <EllipsisVertical size={18} aria-hidden="true" />
        </button>
        {pills.length > 0 && (
          <span className="col-span-3 col-start-2 flex flex-wrap gap-1.5 pt-2">
            {pills.map((pill) => (
              <StatusPill key={pill.text} tone={pill.tone} className="whitespace-normal">
                {pill.text}
              </StatusPill>
            ))}
          </span>
        )}
      </div>
      {open && <RecurringActions item={item} id={actionsId} overview={overview} />}
    </li>
  )
}
