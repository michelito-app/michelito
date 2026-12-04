import { HostedEmpty } from '@/components/onboarding/HostedEmpty'
import { PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import { isHosted, useMode } from '@/lib/demo'
import { cn } from '@/lib/utils'

/** Reports without a single month of data. */
export function NoReportMonths() {
  if (isHosted(useMode())) return <HostedEmpty view="reports" />
  return (
    <p className={cn(PANEL, 'px-6 py-5 text-sm text-muted-foreground')}>{t('reports.page.empty')}</p>
  )
}
