import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { t } from '@/i18n'
import type { Pending } from '@/lib/api'
import { formatDop, formatUsd } from '@/lib/money'
import { pendingAddsMore } from '@/lib/sharedLine'
import type { Total } from '@/lib/sharedApi'
import { cn } from '@/lib/utils'
import { Card, FIGURE, ROW_LINK } from './Card'
import { CardError } from './CardError'

const NBSP = (text: string) => text.replace(/(RD|US)\$ /g, '$1$ ')

function amount(currency: string, cents: number): string {
  return currency === 'USD' ? formatUsd(cents) : formatDop(cents)
}

interface SharedCardProps {
  /** Shared's balances per currency (`/api/shared`). */
  totals: readonly Total[]
  href: string
  /** Who owes you and whom you owe across shared expenses and exchanges, with the chosen
   * accounts (`/api/pending`): the Pending screen's figures. */
  pending: Pending | undefined
  pendingHref: string
  failure?: { error: Error; retry: () => void }
}

/** «Shared»: what you are owed and what you owe, one line per direction with every currency
 * (the card leads to Shared). When Pending carries more than these balances (exchanges, US$
 * converted) a short link leads there; it does not repeat the figures (critique F16). */
export function SharedCard({ totals, href, pending, pendingHref, failure }: SharedCardProps) {
  const open = totals.filter((total) => total.owed_to_me_cents !== 0 || total.i_owe_cents !== 0)
  return (
    <Card id="shared" title={t('home.shared.title')} href={href}>
      {failure ? (
        <CardError what={t('home.what.shared')} error={failure.error} onRetry={failure.retry} />
      ) : open.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">{t('home.shared.settled')} ✓</p>
      ) : (
        <dl className="flex flex-col">
          <Side
            label={t('home.shared.owedToMe')}
            testId="shared-owed"
            values={open.map((total) => amount(total.currency, total.owed_to_me_cents))}
            className="text-down"
          />
          <Side
            label={t('home.shared.iOwe')}
            testId="shared-owe"
            values={open.map((total) => amount(total.currency, total.i_owe_cents))}
          />
        </dl>
      )}
      {!failure && pendingAddsMore(totals, pending) && (
        <Link to={pendingHref} data-testid="shared-pending" className={cn(ROW_LINK, 'text-[13px]')}>
          <span className="min-w-0 flex-1 text-ink-2">{t('home.shared.pendingLink')}</span>
          <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-muted-foreground" />
        </Link>
      )}
    </Card>
  )
}

interface SideProps {
  label: string
  testId: string
  values: string[]
  className?: string
}

/** One direction on one line: its label, then each currency's figure. */
function Side({ label, testId, values, className }: SideProps) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-divider py-1.5 first:border-t-0">
      <dt className="text-[13px] text-ink-2">{label}</dt>
      <dd className="flex min-w-0 flex-wrap justify-end gap-x-3">
        {values.map((value, index) => (
          <span
            key={index}
            data-testid={testId}
            className={cn('truncate text-[16px]', FIGURE, className)}
          >
            {NBSP(value)}
          </span>
        ))}
      </dd>
    </div>
  )
}
