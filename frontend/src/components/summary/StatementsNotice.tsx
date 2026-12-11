import { Mail } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { Forwarding } from '@/lib/forwarding'
import { localToday } from '@/lib/months'
import { type Dismissal, isHidden, noticeOf, readDismissal, storeDismissal } from '@/lib/statementsNotice'
import { cn } from '@/lib/utils'

/** Where its link leads: the statements section in Settings. */
export const STATEMENTS_HREF = '/settings#statements'

/** The Summary's statements notice, above the month (a month change neither reloads nor moves
 * it): "N late statements · See" (or "N statements to upload" when only statements due by
 * hand are left) and a dismiss button, which hides it on this device until another statement is late or
 * a week passes. Nothing when nothing is late or due by hand. */
export function StatementsNotice({ data }: { data: Forwarding }) {
  const [dismissal, setDismissal] = useState<Dismissal | null>(readDismissal)
  const notice = noticeOf(data)
  if (notice === null || isHidden(notice, dismissal, localToday())) return null
  const text =
    notice.kind === 'late'
      ? t('forwarding.notice.late', { count: notice.count })
      : t('forwarding.notice.byHand', { count: notice.count })

  function dismiss() {
    if (notice === null) return
    const next = { entries: notice.entries, on: localToday() }
    storeDismissal(next)
    setDismissal(next)
  }

  return (
    <section
      aria-label={t('forwarding.notice.label')}
      data-statements-notice={notice.kind}
      className="flex min-h-11 items-center gap-2.5 rounded-[14px] bg-warning-soft py-1 pr-1.5 pl-3 text-[14px] text-warning-ink"
    >
      <Mail size={18} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
      <p className="min-w-0 flex-1 leading-[1.3]">
        <b className="font-extrabold">{text}</b>
        {' · '}
        <Link
          to={STATEMENTS_HREF}
          className={cn('inline-flex min-h-11 items-center font-extrabold text-warning-ink underline underline-offset-3', FOCUS)}
        >
          {t('forwarding.notice.see')}
        </Link>
      </p>
      <button
        type="button"
        onClick={dismiss}
        className={cn(
          'inline-flex min-h-11 shrink-0 items-center rounded-full px-3 font-extrabold text-warning-ink transition-colors hover:bg-[color-mix(in_oklch,var(--warning-soft),var(--warning-ink)_10%)]',
          FOCUS,
        )}
      >
        {t('forwarding.notice.dismiss')}
        <span className="sr-only">{t('forwarding.notice.dismissHint')}</span>
      </button>
    </section>
  )
}
