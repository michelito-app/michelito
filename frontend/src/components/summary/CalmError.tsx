import { BUTTON_QUIET, NOTE } from '@/components/calm/styles'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

interface CalmErrorProps {
  /** What did not load, as a catalog phrase ("the month's comparison"). */
  what: string
  error: Error
  onRetry: () => void
  className?: string
}

/** A part of the calm Summary that did not load: the reason in one line and «Retry». */
export function CalmError({ what, error, onRetry, className }: CalmErrorProps) {
  return (
    <div role="alert" className={cn('flex flex-wrap items-center justify-between gap-x-3 gap-y-1', className)}>
      <p className={cn(NOTE, 'min-w-0')}>
        {t('common.loadError', { what })} {error.message}
      </p>
      <button type="button" onClick={onRetry} className={BUTTON_QUIET}>
        {t('common.retry')}
      </button>
    </div>
  )
}
