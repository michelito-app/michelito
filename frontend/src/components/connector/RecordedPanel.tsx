import { Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { LoadError } from '@/components/LoadError'
import { LogEntryRow } from '@/components/log/LogEntryRow'
import { PANEL } from '@/components/summary/styles'
import { Button } from '@/components/ui/button'
import { SECTION_TITLE } from '@/components/ui/surfaces'
import { t } from '@/i18n'
import { recordedBy, useRecorded } from '@/lib/recorded'
import { cn } from '@/lib/utils'

const SHOWN = 3

/** Review → what an AI recorded directly in the last days: each change as the log shows it, with
 * its "Undo". Nothing to answer here, so it comes after what waits. `focused`: the AI's link
 * leads to it. */
export function RecordedPanel({ focused }: { focused: boolean }) {
  const found = useRecorded()
  const [all, setAll] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const ready = (found.data?.length ?? 0) > 0

  useEffect(() => {
    if (focused && ready) ref.current?.scrollIntoView({ block: 'start' })
  }, [focused, ready])

  if (found.error && !found.data) {
    return <LoadError what={t('connector.recorded.what')} error={found.error} onRetry={() => void found.refetch()} />
  }
  if (!found.data || !ready) return null
  const shown = all ? found.data : found.data.slice(0, SHOWN)
  return (
    <section ref={ref} aria-labelledby="recorded-title" data-testid="recorded" className="flex scroll-mt-20 flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="recorded-title" className={cn(SECTION_TITLE, 'flex items-center gap-2')}>
          <Sparkles size={18} aria-hidden="true" className="text-primary" />
          {t('connector.recorded.title', { source: recordedBy(found.data) })}
        </h2>
        <p className="text-sm text-muted-foreground">{t('connector.recorded.lead')}</p>
      </div>
      <div className={cn(PANEL, 'flex flex-col px-5 py-1')}>
        <ul className="flex flex-col">
          {shown.map((entry) => (
            <LogEntryRow key={entry.id} entry={entry} />
          ))}
        </ul>
        {found.data.length > SHOWN && (
          <Button variant="ghost" className="mb-2 h-11 self-start px-3" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('connector.recorded.less') : t('connector.recorded.all', { count: found.data.length })}
          </Button>
        )}
      </div>
    </section>
  )
}
