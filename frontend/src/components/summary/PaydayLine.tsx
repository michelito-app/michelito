import { ProgressBar } from '@/components/calm/ProgressBar'
import { AMOUNT } from '@/components/calm/styles'
import { t } from '@/i18n'
import type { PaydayLine as Line } from '@/lib/payday'
import { cn } from '@/lib/utils'

/** Under the bars, when the next pay falls this month: when it comes and in how many days, a
 * thin bar from the last pay to the next (filled: the days gone), and what can go per day until
 * then. A late pay says so, with no per-day figure. */
export function PaydayLine({ line }: { line: Line }) {
  return (
    <div
      data-testid="payday-line"
      data-late={line.late ? '' : undefined}
      className="mt-3.5 flex flex-col gap-2 border-t border-track pt-3 text-[14.5px] text-ink-soft"
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1">
        <b className={cn('font-bold', line.late ? 'text-watch-ink' : 'text-ink')}>{line.title}</b>
        {line.side && <span className="tabular-nums">{line.side}</span>}
      </p>
      {line.progress !== null && (
        <ProgressBar
          value={line.progress}
          max={100}
          tone={line.late ? 'watch' : 'teal'}
          height={8}
          label={t('home.calm.payday.progress')}
        />
      )}
      {line.detail && (
        <p data-testid="payday-detail">
          {line.detail.map((part, index) =>
            part.strong ? (
              <b key={index} className={cn(AMOUNT, 'font-bold text-ink')}>
                {part.text}
              </b>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
        </p>
      )}
    </div>
  )
}
