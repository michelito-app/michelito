import { t } from '@/i18n'

/** The start-up screen while the interface finds out where it is running: the same mark on the
 * same background as the static one in index.html (`#boot`), so nothing moves between the two. */
export function BootSplash() {
  return (
    <div role="status" aria-label={t('common.starting')} className="boot-splash">
      <svg width="72" height="72" viewBox="0 0 28 28" aria-hidden="true">
        <rect width="28" height="28" rx="8" fill="#1F6F5C" />
        <path
          d="M8 18l5-6 4 3 4-6"
          stroke="#FFFFFF"
          strokeWidth="2.2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  )
}
