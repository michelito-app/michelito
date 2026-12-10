import { TriangleAlert } from 'lucide-react'
import { FOCUS, PANEL } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

interface CrashScreenProps {
  error: Error
  /** Outside the shell (nothing else on the page): centered, with room around it. */
  standalone?: boolean
}

/** What a screen that threw while rendering leaves in its place: what happened, that the data is
 * fine, and the one way out that always works (a reload brings fresh code and fresh data). */
export function CrashScreen({ error, standalone = false }: CrashScreenProps) {
  const card = (
    <section
      role="alert"
      className={cn(PANEL, 'flex max-w-[560px] flex-col items-start gap-4 px-6 py-7 sm:px-8')}
    >
      <span
        aria-hidden="true"
        className="flex size-11 items-center justify-center rounded-tile bg-chip text-primary"
      >
        <TriangleAlert size={22} strokeWidth={2} />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-[26px] font-black leading-[1.1] tracking-[-0.02em] text-ink">{t('shell.crash.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('shell.crash.body')}</p>
      </div>
      <Button
        className="h-11 rounded-full px-5 text-sm font-semibold"
        onClick={() => window.location.reload()}
      >
        {t('shell.crash.reload')}
      </Button>
      <details className="w-full text-[13px] text-muted-foreground">
        <summary className={cn('inline-flex min-h-11 cursor-pointer items-center rounded-full', FOCUS)}>
          {t('shell.crash.detail')}
        </summary>
        <p className="rounded-tile bg-ground px-3 py-2 font-mono text-xs break-words">
          {error.name}: {error.message}
        </p>
      </details>
    </section>
  )
  if (!standalone) return card
  return <main className="mx-auto flex min-h-screen max-w-xl items-center p-6">{card}</main>
}
