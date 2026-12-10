import { useState } from 'react'
import { Link } from 'react-router'
import { DateTiles } from '@/components/calm/DateTiles'
import { SectionCard } from '@/components/calm/SectionCard'
import { StatusPill } from '@/components/calm/StatusPill'
import { CARD_LINK, NOTE, ROW, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { t } from '@/i18n'
import type { RecurringAlert } from '@/lib/api'
import { tileDate } from '@/lib/calm'
import { displayName } from '@/lib/displayName'
import { dueText } from '@/lib/home'
import { unbreakableDop } from '@/lib/money'
import { type ComingItem, COMING_TILES, comingTiles } from '@/lib/summaryComing'
import { cn } from '@/lib/utils'
import { CalmError } from './CalmError'

interface ComingCardProps {
  items: readonly ComingItem[]
  today: string
  /** Recurring warnings (a price rise, a new charge). */
  alerts: readonly RecurringAlert[]
  recurringHref: string
  failure?: { error: Error; retry: () => void }
  className?: string
}

/** «What is coming»: the next three dated events as tiles (cards due, recurring charges,
 * scheduled cash, loan payments; the month's end when there are fewer), the first recurring
 * warning, and «See all» with the rest of the next two weeks. */
export function ComingCard({ items, today, alerts, recurringHref, failure, className }: ComingCardProps) {
  const [open, setOpen] = useState(false)
  const tiles = comingTiles(items, today)
  const more = items.length > COMING_TILES
  return (
    <div data-card="upcoming" className={cn('flex min-w-0 flex-col', className)}>
    <SectionCard
      title={t('home.calm.coming.title')}
      className="flex-1"
      aside={
        more && (
          <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={CARD_LINK}>
            {t('home.calm.coming.all')}
          </button>
        )
      }
    >
        {failure && (
          <CalmError what={t('home.what.recurring')} error={failure.error} onRetry={failure.retry} className="mt-2" />
        )}
        {tiles.length === 0 ? (
          <p className={cn(NOTE, 'mt-1.5')}>{t('home.calm.coming.none')}</p>
        ) : (
          <DateTiles
            tiles={tiles.map((tile) => ({
              key: tile.key,
              label: tileDate(tile.day),
              name: <span title={tile.name}>{tile.name}</span>,
              caption: tile.caption === null ? undefined : unbreakableDop(tile.caption),
              due: tile.due,
            }))}
          />
        )}
        {alerts.length > 0 && <AlertLine alerts={alerts} href={recurringHref} />}
      {open && (
        <BottomSheet title={t('home.calm.coming.sheet')} onClose={() => setOpen(false)}>
          <ul className="flex flex-col">
            {items.map((item) => (
              <li key={item.key} className={ROW}>
                <span className="flex min-w-0 flex-col">
                  {item.href ? (
                    <Link to={item.href} replace className={cn(ROW_NAME, 'truncate no-underline hover:underline')}>
                      {item.name}
                    </Link>
                  ) : (
                    <span className={cn(ROW_NAME, 'truncate')}>{item.name}</span>
                  )}
                  <span className={NOTE}>
                    {tileDate(item.day)} · {dueText(today, item.day)}
                  </span>
                </span>
                {item.caption && <span className={ROW_AMOUNT}>{unbreakableDop(item.caption)}</span>}
              </li>
            ))}
          </ul>
          <Link to={recurringHref} replace className={cn(CARD_LINK, 'mr-0 self-start')}>
            {t('home.calm.coming.recurring')}
          </Link>
        </BottomSheet>
      )}
    </SectionCard>
    </div>
  )
}

/** The first recurring warning, with how many there are; it leads to Recurring. */
function AlertLine({ alerts, href }: { alerts: readonly RecurringAlert[]; href: string }) {
  const first = alerts[0]
  return (
    <Link
      to={href}
      data-testid="upcoming-alerts"
      className="mt-3 flex min-h-11 items-center gap-2.5 rounded-tile text-[14px] text-ink-soft no-underline hover:text-ink"
    >
      <StatusPill tone="watch">{t('home.calm.coming.alerts', { count: alerts.length })}</StatusPill>
      <span className="min-w-0">
        <b className="font-bold text-ink" title={first.name}>
          {displayName(first.name)}
        </b>{' '}
        · {first.detail}
      </span>
    </Link>
  )
}
