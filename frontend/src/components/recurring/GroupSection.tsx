import { AMOUNT } from '@/components/calm/styles'
import { SectionCard } from '@/components/calm/SectionCard'
import { t } from '@/i18n'
import type { Recurring } from '@/lib/api'
import { formatDop } from '@/lib/money'
import type { Section } from '@/lib/recurring'
import { cn } from '@/lib/utils'
import { RecurringRow } from './RecurringRow'

interface GroupSectionProps {
  section: Section
  month: string | null
  firstMonth: string | null
  /** The whole screen: the targets of "Join with…" come from it. */
  overview: Recurring
  today: string
}

/** A group (subscriptions, utilities…) as a card: its monthly total at the right of the title
 * and its active charges below. */
export function GroupSection({ section, month, firstMonth, overview, today }: GroupSectionProps) {
  const { group, total, items } = section
  return (
    <SectionCard
      title={group}
      aside={
        total && (
          <b className={cn('shrink-0 text-[14px] font-bold text-ink', AMOUNT)}>
            {t('recurring.groupTotal', { amount: formatDop(total.monthly_cents) })}
          </b>
        )
      }
      className="pb-1.5"
    >
      <RecurringList
        items={items}
        month={month}
        firstMonth={firstMonth}
        overview={overview}
        today={today}
      />
    </SectionCard>
  )
}

type RecurringListProps = Omit<GroupSectionProps, 'section'> & { items: Section['items'] }

/** The rows of a card or of the fold at the end. */
export function RecurringList({ items, ...rest }: RecurringListProps) {
  return (
    <ul className="mt-1">
      {items.map((item) => (
        <RecurringRow key={`${item.merchant}|${item.currency}`} item={item} {...rest} />
      ))}
    </ul>
  )
}
