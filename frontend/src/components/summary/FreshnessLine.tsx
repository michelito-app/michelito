import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { FOCUS, NOTE, ROW } from '@/components/calm/styles'
import { coverageLine } from '@/components/cards/coverageLine'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { t } from '@/i18n'
import type { Coverage } from '@/lib/api'
import { shortDay } from '@/lib/links'
import { formatDop, unbreakableDop } from '@/lib/money'
import { coverageText } from '@/lib/summary'
import { latestThrough } from '@/lib/summaryLabels'
import { cn } from '@/lib/utils'

interface FreshnessLineProps {
  coverage: readonly Coverage[]
  /** Spending the bank has not confirmed yet (RD$). */
  provisional: number
  /** Which days and accounts the month covers (the sheet says it). */
  scope: string
}

/** The Summary's last line: how fresh the data is and which statements are missing; it opens a
 * sheet with the month's scope and each account. */
export function FreshnessLine({ coverage, provisional, scope }: FreshnessLineProps) {
  const [open, setOpen] = useState(false)
  const statements = coverageLine(coverage)
  if (statements === null) return null
  const through = latestThrough(coverage)
  const parts = [
    through ? t('home.calm.fresh.through', { day: shortDay(through) }) : null,
    statements,
    provisional > 0 ? unbreakableDop(t('home.calm.fresh.provisional', { amount: formatDop(provisional) })) : null,
  ].filter((part) => part !== null)
  return (
    <>
      <button
        type="button"
        data-testid="coverage-pill"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn(
          NOTE,
          'inline-flex min-h-11 items-center gap-1 self-start rounded-tile px-1 text-left transition-colors hover:text-ink',
          FOCUS,
        )}
      >
        <span>{parts.join(' · ')}</span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
      </button>
      {open && (
        <BottomSheet title={t('home.coverage.sheetTitle')} onClose={() => setOpen(false)}>
          <p data-testid="coverage-scope" className={NOTE}>
            {scope}
          </p>
          <ul aria-label={t('summary.coverage.label')} className="flex flex-col">
            {coverage.map((c) => (
              <li key={c.key} className={cn(ROW, 'text-[14.5px]')}>
                <span className="min-w-0 truncate font-bold text-ink">{c.label}</span>
                <span className={cn('shrink-0', c.complete ? 'text-good-ink' : 'text-ink-soft')}>{coverageText(c)}</span>
              </li>
            ))}
          </ul>
          {coverage.some((c) => !c.complete) && <p className={NOTE}>{t('home.coverage.sheetNote')}</p>}
        </BottomSheet>
      )}
    </>
  )
}
