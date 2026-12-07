import { t } from '@/i18n'
import type { RecurringAlert } from '@/lib/api'
import { dueText, type UpcomingItem } from '@/lib/home'
import { displayName } from '@/lib/displayName'
import { alertTone } from '@/lib/recurring'
import { upcomingAmount } from '@/lib/upcomingAmount'
import { cn } from '@/lib/utils'
import { Card } from './Card'
import { CardError } from './CardError'

interface UpcomingCardProps {
  items: readonly UpcomingItem[]
  /** Recurring warnings (a price rise, a new charge, a charge after cancelling). */
  alerts: readonly RecurringAlert[]
  today: string
  href: string
  /** The recurring charges did not load. */
  failure?: { error: Error; retry: () => void }
}

/** «Upcoming»: what is due in the next 7 days, from every source (the recurring charges and
 * the scheduled cash), and the first recurring warning with how many there are; the card leads
 * to Recurring. Amounts follow the Summary's convention: spending without a sign, income with
 * «+» in the income tone. */
export function UpcomingCard({ items, alerts, today, href, failure }: UpcomingCardProps) {
  return (
    <Card id="upcoming" title={t('home.upcoming.title')} href={href}>
      {failure ? (
        <CardError what={t('home.what.recurring')} error={failure.error} onRetry={failure.retry} />
      ) : (
        <>
          {alerts.length > 0 && <AlertLine alerts={alerts} />}
          {items.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">{t('home.upcoming.none')}</p>
          ) : (
            <ul className="flex flex-col">
              {items.slice(0, 4).map((item, index) => (
                <Row key={item.key} item={item} today={today} first={index === 0} />
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

function Row({ item, today, first }: { item: UpcomingItem; today: string; first: boolean }) {
  const amount = upcomingAmount(item)
  return (
    <li
      className={cn(
        'flex items-baseline justify-between gap-3 py-1.5 text-[13.5px]',
        !first && 'border-t border-divider',
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium" title={item.name}>
          {displayName(item.name)}
        </span>
        <span className="text-[12px] text-muted-foreground">{dueText(today, item.day)}</span>
      </span>
      <span
        data-testid="upcoming-amount"
        className={cn(
          'shrink-0 font-semibold whitespace-nowrap tabular-nums',
          amount.income && 'text-down',
        )}
      >
        {amount.text}
      </span>
    </li>
  )
}

function AlertLine({ alerts }: { alerts: readonly RecurringAlert[] }) {
  const first = alerts[0]
  const up = alertTone(first.kind) === 'up'
  return (
    <div data-testid="upcoming-alerts" className="flex flex-col gap-0.5 rounded-xl bg-surface-sunken px-3 py-2">
      <span className={cn('text-[12px] font-semibold', up ? 'text-up' : 'text-ink-2')}>
        {t('home.upcoming.alerts', { count: alerts.length })}
      </span>
      <span className="text-[13px] leading-snug text-ink-2">
        <span className="font-medium text-foreground" title={first.name}>
          {displayName(first.name)}
        </span>{' '}
        · {first.detail}
      </span>
    </div>
  )
}
