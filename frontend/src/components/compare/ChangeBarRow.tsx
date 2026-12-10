import { Link } from 'react-router'
import { ProgressBar } from '@/components/calm/ProgressBar'
import { StatusPill } from '@/components/calm/StatusPill'
import { AMOUNT, FOCUS, ROW_NAME } from '@/components/calm/styles'
import { colorFor, customColors } from '@/lib/categories'
import { type Against, type Delta, deltaText, rowLabel } from '@/lib/delta'
import { formatDop, formatSignedDop, NBSP } from '@/lib/money'
import { useCategories } from '@/lib/queries'
import { changeTone } from '@/lib/reportTabs'
import { cn } from '@/lib/utils'

interface ChangeBarRowProps {
  label: string
  /** The amount now and the one it is compared with, in cents. */
  current: number
  previous: number
  delta: Delta
  /** The amount a full bar stands for: the largest among the rows shown together. */
  scale: number
  /** The two bars' short labels ("feb", "ene"). */
  bars: { current: string; reference: string }
  /** Where the row leads; without it the row is plain text. */
  href?: string
  /** What `previous` is, for the spoken name: an earlier period unless said otherwise. */
  against?: Against
}

function unbroken(text: string): string {
  return text.replace(/ /g, NBSP)
}

/** One category of «What changed»: its dot and name with a status pill of the signed difference,
 * then two thin bars (this month in teal, the reference in teal-light) with their amounts. */
export function ChangeBarRow({ label, current, previous, delta, scale, bars, href, against }: ChangeBarRowProps) {
  const custom = customColors(useCategories().data ?? [])
  const dot = colorFor([label], label, custom)
  const content = (
    <>
      <span className="flex items-center justify-between gap-3">
        <span className={cn(ROW_NAME, 'flex min-w-0 items-center gap-2')}>
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: dot }} />
          <span className="min-w-0 truncate">{label}</span>
        </span>
        <StatusPill tone={changeTone(delta)}>
          {delta.direction === 'same' ? deltaText(delta) : unbroken(formatSignedDop(delta.cents))}
        </StatusPill>
      </span>
      <span aria-hidden="true" className="mt-2 grid gap-[5px]">
        {[
          { text: bars.current, cents: current, tone: 'teal' as const },
          { text: bars.reference, cents: previous, tone: 'teal-light' as const },
        ].map((bar) => (
          <span
            key={bar.tone}
            data-bar={bar.tone}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)_5.75rem] items-center gap-2 text-[12.5px] text-ink-soft"
          >
            <span className="truncate">{bar.text}</span>
            <ProgressBar value={bar.cents} max={scale} tone={bar.tone} height={8} />
            <span className={cn('text-right font-bold text-ink', AMOUNT)}>{unbroken(formatDop(bar.cents))}</span>
          </span>
        ))}
      </span>
    </>
  )
  const amounts = { current: formatDop(current), previous: formatDop(previous) }
  const name = rowLabel({ label, delta: deltaText(delta), ...amounts }, against)
  const row = 'flex min-h-11 flex-col justify-center py-[13px] text-ink no-underline'
  return href ? (
    <Link
      to={href}
      data-variance-row=""
      aria-label={name}
      className={cn(row, '-mx-2 rounded-tile px-2 transition-colors hover:bg-ground', FOCUS)}
    >
      {content}
    </Link>
  ) : (
    <div data-variance-row="" role="group" aria-label={name} className={row}>
      {content}
    </div>
  )
}
