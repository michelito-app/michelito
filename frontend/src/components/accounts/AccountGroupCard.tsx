import { ChevronDown } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { Link } from 'react-router'
import { StatusPill } from '@/components/calm/StatusPill'
import { AMOUNT, CARD, CARD_BODY, CARD_TITLE, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import type { Pill } from '@/lib/accountsOverview'
import { formatDop } from '@/lib/money'
import { cn } from '@/lib/utils'

interface AccountGroupCardProps {
  title: string
  /** The group's total in RD$; null while unknown. */
  total: number | null
  children: ReactNode
}

/** A group of accounts in one card: its title with the total and a chevron at the right; the
 * whole title row folds the group. */
export function AccountGroupCard({ title, total, children }: AccountGroupCardProps) {
  const [open, setOpen] = useState(true)
  const listId = useId()
  return (
    <section className={cn(CARD, CARD_BODY, 'flex min-w-0 flex-col')}>
      <h2 className="-mx-2 -my-2.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            'flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-tile px-2 text-left transition-colors hover:bg-chip/60',
            FOCUS,
          )}
        >
          <span className={cn(CARD_TITLE, 'min-w-0')}>{title}</span>
          <span className="flex shrink-0 items-center gap-1.5">
            {total !== null && <span className={ROW_AMOUNT}>{formatDop(total)}</span>}
            <ChevronDown
              size={18}
              strokeWidth={2.2}
              aria-hidden="true"
              className={cn('text-ink-soft transition-transform', !open && '-rotate-90')}
            />
          </span>
        </button>
      </h2>
      <ul id={listId} hidden={!open} className="mt-2.5 flex flex-col">
        {open && children}
      </ul>
    </section>
  )
}

interface AccountRowProps {
  to: string
  name: string
  caption: string
  /** The balance in each currency: the first one in bold, the rest under it. */
  balances: readonly string[]
  pills?: readonly (Pill | null)[]
  /** Under the pills: a quiet action ("Already paid"), outside the row's link. */
  action?: ReactNode
  testId?: string
}

/** One account: its name and caption at the left, its balances at the right; under them, the
 * pills that carry its state and an action. The name and balances open the account. */
export function AccountRow({ to, name, caption, balances, pills = [], action, testId }: AccountRowProps) {
  const shown = pills.filter((pill) => pill !== null)
  const [first, ...rest] = balances
  return (
    <li className="flex min-w-0 flex-col py-[11px] last:pb-0 [&+&]:border-t [&+&]:border-line">
      <Link
        to={to}
        data-testid={testId}
        className={cn(
          '-mx-2 flex min-h-11 items-start justify-between gap-3 rounded-tile px-2 text-ink no-underline transition-colors hover:bg-chip/60',
          FOCUS,
        )}
      >
        <span className="flex min-w-0 flex-col">
          <span className={cn(ROW_NAME, 'truncate')}>{name}</span>
          <span className={NOTE}>{caption}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className={ROW_AMOUNT}>{first ?? '—'}</span>
          {rest.map((line) => (
            <span key={line} className={cn(NOTE, AMOUNT)}>
              {line}
            </span>
          ))}
        </span>
      </Link>
      {(shown.length > 0 || action) && (
        <div className="flex flex-col items-start gap-2 pt-1.5">
          {shown.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {shown.map((pill) => (
                <StatusPill key={pill.text} tone={pill.tone}>
                  {pill.text}
                </StatusPill>
              ))}
            </div>
          )}
          {action}
        </div>
      )}
    </li>
  )
}
