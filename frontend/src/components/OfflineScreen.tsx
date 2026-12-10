import { WifiOff } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'

interface OfflineScreenProps {
  /** A try is under way. */
  retrying: boolean
  /** The last try found no connection either. */
  failedAgain: boolean
  onRetry: () => void
}

/** The app opened without signal: the interface is here (kept on the device) but the data is
 * not, on purpose. Says so, offers a retry, and tries by itself when the signal comes back. */
export function OfflineScreen({ retrying, failedAgain, onRetry }: OfflineScreenProps) {
  useEffect(() => {
    window.addEventListener('online', onRetry)
    return () => window.removeEventListener('online', onRetry)
  }, [onRetry])

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col items-center justify-center gap-5 px-8 pb-[env(safe-area-inset-bottom)] text-center">
      <span
        aria-hidden="true"
        className="flex size-16 items-center justify-center rounded-card bg-chip text-teal"
      >
        <WifiOff size={30} strokeWidth={2} />
      </span>
      <div className="flex flex-col gap-2">
        <h1 className="text-[26px] font-black leading-[1.1] tracking-[-0.02em] text-ink">{t('common.offline.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('common.offline.body')}</p>
      </div>
      <Button
        className="h-12 w-full max-w-60 rounded-full text-sm font-semibold"
        // Not `disabled`: that would drop the focus in the middle of a retry.
        aria-disabled={retrying}
        onClick={retrying ? undefined : onRetry}
      >
        {retrying ? t('common.offline.retrying') : t('common.retry')}
      </Button>
      {/* Always there, so the answer to a retry does not move the button. */}
      <p role="status" className="min-h-5 text-[13px] text-muted-foreground">
        {failedAgain && !retrying ? t('common.offline.stillOffline') : ''}
      </p>
    </main>
  )
}
