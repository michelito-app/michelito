import { ChevronDown } from 'lucide-react'
import { type ReactNode, useId, useState } from 'react'
import { cn } from '@/lib/utils'
import { FOCUS } from './styles'

interface FoldLineProps {
  /** "Settled (2)", "Already reviewed this month (3)". */
  label: ReactNode
  defaultOpen?: boolean
  className?: string
  children: ReactNode
}

/** A collapsed line at the end of a screen or card that opens what it holds. */
export function FoldLine({ label, defaultOpen = false, className, children }: FoldLineProps) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          'flex min-h-11 w-full items-center justify-between gap-3 rounded-tile px-1 text-left text-[14.5px] font-bold text-ink-soft transition-colors hover:text-ink',
          FOCUS,
        )}
      >
        <span className="min-w-0">{label}</span>
        <ChevronDown
          size={18}
          strokeWidth={2.2}
          aria-hidden="true"
          className={cn('shrink-0 transition-transform', open && 'rotate-180')}
        />
      </button>
      <div id={id} hidden={!open} className="flex min-w-0 flex-col gap-3.5 pt-1">
        {open && children}
      </div>
    </div>
  )
}
