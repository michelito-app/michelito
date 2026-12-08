import { t } from '@/i18n'

/** The start-up screen while the interface finds out where it is running: the same mark on the
 * same background as the static one in index.html (`#boot`), so nothing moves between the two. */
export function BootSplash() {
  return (
    <div role="status" aria-label={t('common.starting')} className="boot-splash">
      <svg width="72" height="72" viewBox="0 0 28 28" aria-hidden="true">
        <rect width="28" height="28" rx="6" fill="#14202B" />
        <path
          d="M6 19l5-6 4 3 5-7"
          stroke="#F2A900"
          strokeWidth="2.4"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="20" cy="9" r="2.6" fill="#14202B" stroke="#FFFFFF" strokeWidth="1.6" />
      </svg>
    </div>
  )
}
