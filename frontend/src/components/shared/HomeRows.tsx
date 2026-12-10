// The Shared home's rows (calm): a person with their pill and "Paid me" / "I paid", and a group
// with its members and balance pills.
import { Link } from 'react-router'
import { StatusPill, type PillTone } from '@/components/calm/StatusPill'
import { BUTTON_PRIMARY, BUTTON_QUIET, FOCUS, NOTE, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { approxText, groupBalanceText, groupSides, personBalanceText, type Tone } from '@/lib/ledger'
import type { GroupRow, Person } from '@/lib/sharedApi'
import { debtOf, personCaption } from '@/lib/sharedHome'
import { cn } from '@/lib/utils'
import { Avatar } from './parts'

const PILL: Record<Tone, PillTone> = { owed: 'good', owe: 'watch', settled: 'neutral' }

/** A row of a home list: divided from the one above by a hairline, 13 px above and below. */
const HOME_ROW = 'relative flex min-w-0 items-center gap-3 py-[13px] [&+&]:border-t [&+&]:border-line'

/** The card holding a home list. */
export const HOME_LIST = 'flex flex-col rounded-card bg-card px-4 py-1.5 text-ink shadow-card'

interface PersonRowProps {
  person: Person
  today: string
  from: { from: string }
  /** Whether the row's button is the card's primary one (the first row). */
  primary: boolean
  onPay?: (person: Person) => void
}

/** A person: a round initial, the name with the group and how old the balance is, and at the
 * right a pill ("owes you RD$ 2,200") with "Paid me" / "I paid" under it. The whole row opens the
 * person; the button opens the payment sheet filled in. */
export function PersonRow({ person, today, from, primary, onPay }: PersonRowProps) {
  const debt = debtOf(person)
  const total = approxText(person.total)
  const owed = debt.tone === 'owed'
  return (
    <li className={HOME_ROW}>
      <Avatar name={person.name} />
      <Link
        to={`/shared/people/${person.id}`}
        state={from}
        className={cn(
          'flex min-h-11 min-w-0 flex-1 flex-col justify-center no-underline after:absolute after:inset-0 after:rounded-tile',
          FOCUS,
          'focus-visible:ring-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50',
        )}
      >
        <span className={cn(ROW_NAME, 'truncate')}>{person.name}</span>
        <span className={cn(NOTE, 'truncate')}>{personCaption(person, debt, today)}</span>
      </Link>
      <span className="pointer-events-none relative flex shrink-0 flex-col items-end gap-[7px] text-right">
        <StatusPill tone={PILL[debt.tone]}>{personBalanceText(person.balance)}</StatusPill>
        {total && <span className="text-[12px] text-ink-soft tabular-nums">{total}</span>}
        {onPay && debt.tone !== 'settled' && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={t(owed ? 'shared.people.paidMeLabel' : 'shared.people.iPaidLabel', { name: person.name })}
            onClick={() => onPay(person)}
            className={cn(primary ? BUTTON_PRIMARY : BUTTON_QUIET, 'pointer-events-auto min-h-11 px-3 text-[13px]')}
          >
            {t(owed ? 'shared.people.paidMe' : 'shared.people.iPaid')}
          </button>
        )}
      </span>
    </li>
  )
}

/** A group: the same row with its initial, name, members (and what needs a look) and one pill
 * per side, never netted (different people never cancel). */
export function GroupRowItem({ group, onOpen }: { group: GroupRow; onOpen: (id: number) => void }) {
  const parts = groupSides(group.owed_to_me, group.i_owe)
  const owed = parts.filter((part) => part.cents > 0)
  const owe = parts.filter((part) => part.cents < 0)
  const total = approxText(group.total)
  const caption = [
    group.people.join(', '),
    group.archived ? t('shared.groups.archived') : '',
    group.unattributed ? t('shared.groups.unattributed', { count: group.unattributed }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <li className={HOME_ROW}>
      <button
        type="button"
        onClick={() => onOpen(group.id)}
        className={cn('-my-[13px] flex min-h-14 w-full min-w-0 items-center gap-3 py-[13px] text-left', FOCUS)}
      >
        <Avatar name={group.name} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cn(ROW_NAME, 'truncate')}>{group.name}</span>
          {caption && <span className={cn(NOTE, 'truncate')}>{caption}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1.5 text-right">
          {owed.length > 0 && <StatusPill tone="good">{groupBalanceText(owed)}</StatusPill>}
          {owe.length > 0 && <StatusPill tone="watch">{groupBalanceText(owe)}</StatusPill>}
          {parts.length === 0 && <StatusPill tone="neutral">{t('shared.balance.settled')}</StatusPill>}
          {total && <span className="text-[12px] text-ink-soft tabular-nums">{total}</span>}
        </span>
      </button>
    </li>
  )
}
