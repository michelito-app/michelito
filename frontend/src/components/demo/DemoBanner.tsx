import { MessageSquare, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { FeedbackDialog } from '@/components/demo/FeedbackDialog'
import { RestartDialog } from '@/components/demo/RestartDialog'
import { FOCUS } from '@/components/summary/styles'
import { t } from '@/i18n'
import { useMode } from '@/lib/demo'
import { cn } from '@/lib/utils'

/** The demo's sticky header on one line: the notice (shorter on a phone, still with the 24 h, and
 * whole on one line at 360 px), the repo link, "Start over" and a quiet "Feedback" (both only their
 * icon, 44 px, on a phone). It sits in the page flow (stuck to the top when scrolling), so it does
 * not cover content on a phone. */
export function DemoBanner() {
  const mode = useMode()
  const [open, setOpen] = useState<'feedback' | 'restart' | null>(null)
  const restart = t('demo.banner.restart')
  const feedback = t('demo.banner.feedback')
  return (
    <header
      aria-label={t('demo.banner.label')}
      className="sticky top-0 z-20 flex w-full items-center gap-2 border-b border-border bg-secondary px-3 py-1 text-[12px] text-secondary-foreground sm:gap-3 sm:px-4 sm:text-[13px]"
    >
      <p className="min-w-0 flex-1 truncate py-2">
        {/* The phone always gets the short notice (it keeps the 24 h); wider screens show the
            server's own notice when it sends one. */}
        <span className="sm:hidden">{t('demo.banner.short')}</span>
        <span className="max-sm:hidden">{mode.notice ?? t('demo.banner.notice')}</span>
        {mode.repo && (
          <span className="max-sm:hidden">
            {' · '}
            <a href={mode.repo} className="font-semibold underline" rel="noreferrer">
              {t('demo.banner.openSource')}
            </a>
          </span>
        )}
      </p>
      <button
        type="button"
        aria-label={restart}
        title={restart}
        onClick={() => setOpen('restart')}
        className={cn(
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[10px] text-sm font-semibold hover:bg-muted/70 sm:px-3',
          FOCUS,
        )}
      >
        <RotateCcw size={16} aria-hidden="true" />
        <span className="max-sm:hidden">{restart}</span>
      </button>
      <button
        type="button"
        aria-label={feedback}
        title={feedback}
        onClick={() => setOpen('feedback')}
        className={cn(
          'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[10px] border border-border bg-card/60 text-sm font-semibold text-foreground hover:bg-muted sm:px-3',
          FOCUS,
        )}
      >
        <MessageSquare size={16} aria-hidden="true" />
        <span className="max-sm:hidden">{feedback}</span>
      </button>
      {open === 'feedback' && <FeedbackDialog onClose={() => setOpen(null)} />}
      {open === 'restart' && <RestartDialog onClose={() => setOpen(null)} />}
    </header>
  )
}
