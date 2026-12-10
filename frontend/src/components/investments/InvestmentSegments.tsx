import { FOCUS } from '@/components/calm/styles'
import { t } from '@/i18n'
import { CHIPS, type Chip } from '@/lib/investments'
import { segmentLabel } from '@/lib/investmentsCalm'
import { cn } from '@/lib/utils'

interface InvestmentSegmentsProps {
  chip: Chip
  counts: Record<Chip, number>
  onChange: (chip: Chip) => void
}

/** Active · Closed · All as a round segmented control (like Shared's People | Groups). */
export function InvestmentSegments({ chip, counts, onChange }: InvestmentSegmentsProps) {
  return (
    <div
      role="group"
      aria-label={t('investments.chipsLabel')}
      className="grid grid-cols-3 rounded-full bg-track p-[3px]"
    >
      {CHIPS.map((option) => (
        <button
          key={option.chip}
          type="button"
          aria-pressed={chip === option.chip}
          onClick={() => onChange(option.chip)}
          className={cn(
            'min-h-11 min-w-0 rounded-full px-2 text-[13.5px] font-bold whitespace-nowrap tabular-nums transition-colors',
            FOCUS,
            chip === option.chip ? 'bg-card text-ink shadow-card' : 'text-ink-soft hover:text-ink',
          )}
        >
          {segmentLabel(option.chip, counts)}
        </button>
      ))}
    </div>
  )
}
