import { WifiOff } from 'lucide-react'
import { t } from '@/i18n'
import { useOnline } from '@/lib/connection'

/** While the phone has no signal: a thin strip across the top of the page (it stays there while
 * the page scrolls) saying that what is on screen is what was in memory and may be out of date.
 * Gone when the signal is back, when what is on screen is asked for again. Goes first inside the
 * shell's `main`, whose padding it cancels to reach the edges. */
export function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div
      role="status"
      data-testid="offline-banner"
      className="sticky top-0 z-30 -mx-4 -mt-6 flex items-center justify-center gap-2 bg-foreground px-3 pt-[calc(env(safe-area-inset-top)+0.375rem)] pb-1.5 text-xs font-medium text-background sm:-mx-10 sm:-mt-8"
    >
      <WifiOff size={14} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0">{t('common.offline.banner')}</span>
    </div>
  )
}
