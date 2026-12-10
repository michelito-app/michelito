import { Link } from 'react-router'
import { SectionCard } from '@/components/calm/SectionCard'
import { AMOUNT, FOCUS, NOTE, ROW_AMOUNT, ROW_NAME } from '@/components/calm/styles'
import { t } from '@/i18n'
import { type Selection, transactionsHref } from '@/lib/accountFilter'
import { formatDop, unbreakableDop } from '@/lib/money'
import { shortDay } from '@/lib/months'
import { useTransactions } from '@/lib/queries'
import type { ListFilters } from '@/lib/transactions'
import { cn } from '@/lib/utils'

interface OneOffsApartProps {
  month: string
  /** The month's one-off expenses in RD$ (what the comparison left out). */
  total: number
  selection: Selection
}

/** «Apart: one-off expenses»: the purchases the comparison leaves out, so a trip does not read as
 * overspending. Each opens its transaction. */
export function OneOffsApart({ month, total, selection }: OneOffsApartProps) {
  const filters: ListFilters = {
    accounts: selection,
    category: null,
    q: '',
    kind: 'expense',
    shared: null,
    provisional: false,
  }
  const list = useTransactions(month, filters)
  const items = (list.data?.items ?? []).filter((tx) => tx.one_off)
  return (
    <SectionCard
      title={t('reports.changes.apartTitle')}
      aside={<span className={cn(ROW_AMOUNT, 'text-ink-soft')}>{unbreakableDop(formatDop(total))}</span>}
    >
      {list.isError ? (
        <p className={cn(NOTE, 'mt-2')}>{t('reports.changes.apartError')}</p>
      ) : (
        <ul data-testid="changes-one-offs" className="mt-1 flex flex-col">
          {items.map((tx) => (
            <li key={tx.fingerprint} className="[&+&]:border-t [&+&]:border-line">
              <Link
                to={transactionsHref({ month, tx: tx.fingerprint }, selection)}
                className={cn(
                  '-mx-2 flex min-h-11 items-center justify-between gap-3 rounded-tile px-2 py-[11px] text-ink no-underline transition-colors hover:bg-ground',
                  FOCUS,
                )}
              >
                <span className="flex min-w-0 flex-col">
                  <span className={cn(ROW_NAME, 'truncate')}>{tx.merchant}</span>
                  <span className={cn(NOTE, 'truncate')}>
                    {shortDay(tx.day)} · {tx.category}
                  </span>
                </span>
                <span className={cn(ROW_AMOUNT, AMOUNT)}>
                  {unbreakableDop(formatDop(tx.amount_dop_cents ?? tx.amount_cents))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
