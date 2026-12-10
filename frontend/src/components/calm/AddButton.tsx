import { Plus } from 'lucide-react'
import { t } from '@/i18n'
import { cn } from '@/lib/utils'
import { FOCUS } from './styles'

interface AddButtonProps {
  /** What it adds, for screen readers ("Add cash", "Add a shared expense"). */
  label?: string
  onClick: () => void
  className?: string
}

/** The header's round teal add button; it replaces the floating buttons. It always opens a sheet,
 * so it says so to screen readers. */
export function AddButton({ label = t('shell.add'), onClick, className }: AddButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      onClick={onClick}
      data-add-button=""
      className={cn(
        'flex size-11 shrink-0 items-center justify-center rounded-full bg-teal text-on-teal shadow-control transition-colors hover:bg-[color-mix(in_oklch,var(--teal),var(--ink)_12%)]',
        FOCUS,
        className,
      )}
    >
      <Plus size={20} strokeWidth={2.4} aria-hidden="true" />
    </button>
  )
}
