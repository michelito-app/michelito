import { useId } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'

const OPTIONS = [
  { value: 'direct', label: 'connector.permission.direct', hint: 'connector.permission.directHint' },
  { value: 'propose', label: 'connector.permission.propose', hint: 'connector.permission.proposeHint' },
] as const

interface Props {
  /** Whether the AI records directly; null: not chosen yet. */
  direct: boolean | null
  onChange: (direct: boolean) => void
  legend: string
  disabled?: boolean
  /** It was sent without choosing. */
  missing?: boolean
}

/** What an AI may do with what the person asks it: record it at once, or only propose it. The
 * same choice on the consent screen (nothing chosen beforehand) and in Settings. */
export function PermissionChoice({ direct, onChange, legend, disabled = false, missing = false }: Props) {
  const ids = useId()
  return (
    <div className="flex flex-col gap-2">
      <p id={`${ids}-legend`} className="text-sm font-semibold">
        {legend}
      </p>
      <RadioGroup
        aria-labelledby={`${ids}-legend`}
        aria-describedby={missing ? `${ids}-missing` : undefined}
        value={direct === null ? null : direct ? 'direct' : 'propose'}
        onValueChange={(value) => onChange(value === 'direct')}
        disabled={disabled}
      >
        {OPTIONS.map((option) => (
          <label
            key={option.value}
            htmlFor={`${ids}-${option.value}`}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-tile border border-border px-4 py-3 has-data-checked:border-primary has-data-checked:bg-chip',
              disabled && 'cursor-default',
            )}
          >
            <RadioGroupItem
              id={`${ids}-${option.value}`}
              value={option.value}
              aria-labelledby={`${ids}-${option.value}-label`}
              aria-describedby={`${ids}-${option.value}-hint`}
              className="mt-0.5"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span id={`${ids}-${option.value}-label`} className="text-sm font-semibold">
                {t(option.label)}
              </span>
              <span id={`${ids}-${option.value}-hint`} className="text-[13px] text-ink-2">
                {t(option.hint)}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {missing && (
        <p id={`${ids}-missing`} role="alert" className="text-sm text-destructive">
          {t('connector.permission.missing')}
        </p>
      )}
    </div>
  )
}
