import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'
import { NetWorthHeader } from '@/components/accounts/NetWorthHeader'
import { NetWorthSummary } from '@/components/accounts/NetWorthSummary'
import { LoadError } from '@/components/LoadError'
import { FOCUS } from '@/components/summary/styles'
import { Skeleton } from '@/components/ui/skeleton'
import { t } from '@/i18n'
import { useNetWorth } from '@/lib/queries'
import { cn } from '@/lib/utils'

/** «Net worth»: what you have and what you owe over time (the Accounts screen's figures), with
 * the way to the accounts. It always counts every account. */
export function WorthTab() {
  const worth = useNetWorth()
  if (worth.isError) {
    return <LoadError what={t('accounts.netWorth.loadWhat')} error={worth.error} onRetry={() => worth.refetch()} />
  }
  if (worth.data === undefined) return <Skeleton className="h-64 rounded-2xl" />
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
        <NetWorthHeader worth={worth.data} />
        <NetWorthSummary worth={worth.data} />
      </div>
      <p className="text-[13px] text-muted-foreground">{t('reports.worth.note')}</p>
      <Link
        to="/accounts"
        className={cn(
          '-mx-2 inline-flex min-h-11 items-center gap-0.5 self-start rounded-lg px-2 text-sm font-semibold text-primary no-underline hover:bg-muted',
          FOCUS,
        )}
      >
        {t('reports.worth.accounts')}
        <ChevronRight size={15} strokeWidth={2.4} aria-hidden="true" className="mt-px" />
      </Link>
    </div>
  )
}
