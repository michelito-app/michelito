import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { StatusPill } from '@/components/calm/StatusPill'
import { CARD_LINK, FOCUS, NOTE, ROW, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import { displayName } from '@/lib/displayName'
import { latest, txHref } from '@/lib/home'
import { shortDay } from '@/lib/months'
import { useTransactions } from '@/lib/queries'
import { AMOUNT_TONE_CLASS, amountLines, amountTone, type ListFilters } from '@/lib/transactions'
import { cn } from '@/lib/utils'
import { CalmError } from './CalmError'

interface RecentCardProps {
  month: string
  selection: Selection
  /** What arrived since the last visit: those rows carry «new». */
  fresh: ReadonlySet<string>
  className?: string
}

/** «Latest»: the month's five newest transactions, each opening its own detail; «new» on what
 * arrived since the last visit. */
export function RecentCard({ month, selection, fresh, className }: RecentCardProps) {
  const filters: ListFilters = {
    accounts: selection,
    category: null,
    q: '',
    kind: null,
    shared: null,
    provisional: false,
  }
  const list = useTransactions(month, filters)
  const rows = list.data ? latest(list.data.items) : []
  return (
    <div data-card="latest" className={cn('flex min-w-0 flex-col', className)}>
      <SectionCard
        title={t('home.calm.latest.title')}
        className="flex-1"
        aside={
          <Link to={transactionsHref({ month }, selection)} className={CARD_LINK}>
            {t('home.calm.latest.all')}
          </Link>
        }
      >
        {list.isPending ? (
          <Skeleton className="mt-2 h-40 rounded-tile" />
        ) : list.isError ? (
          <CalmError what={t('home.what.latest')} error={list.error} onRetry={() => void list.refetch()} className="mt-2" />
        ) : rows.length === 0 ? (
          <p className={cn(NOTE, 'mt-1.5')}>{t('home.latest.none')}</p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {rows.map((tx) => (
              <li key={tx.fingerprint} className="[&+&]:border-t [&+&]:border-line">
                <Link
                  to={txHref(tx, selection)}
                  className={cn(ROW, '-mx-2 rounded-tile px-2 no-underline hover:bg-ground', FOCUS)}
                >
                  <span className={cn(ROW_NAME, 'min-w-0')}>
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate" title={tx.merchant}>
                        {displayName(tx.merchant)}
                      </span>
                      {fresh.has(tx.fingerprint) && (
                        <StatusPill tone="new" size="small">
                          {t('home.calm.latest.new')}
                        </StatusPill>
                      )}
                    </span>
                    <small className={cn(NOTE, 'block truncate font-normal')}>
                      {shortDay(tx.day)} · {tx.category}
                    </small>
                  </span>
                  <span className={cn(ROW_AMOUNT, AMOUNT_TONE_CLASS[amountTone(tx)])}>{amountLines(tx).main}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
