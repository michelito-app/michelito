import { Button } from '@/components/ui/button'
import { PANEL } from '@/components/summary/styles'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

interface LoadErrorProps {
  what: string
  error: Error
  onRetry: () => void
}

/** Inline load error, without alarm, with a button to retry. */
export function LoadError({ what, error, onRetry }: LoadErrorProps) {
  return (
    <div
      role="alert"
      className={cn(PANEL, 'flex flex-wrap items-center justify-between gap-3 px-5 py-4')}
    >
      <div className="flex flex-col gap-1">
        <p className="text-[15px] font-bold text-ink">{t('common.loadError', { what })}</p>
        <p className="text-[13px] text-ink-soft">{error.message}</p>
      </div>
      <Button variant="secondary" className="h-11 rounded-full px-4 font-bold" onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </div>
  )
}
