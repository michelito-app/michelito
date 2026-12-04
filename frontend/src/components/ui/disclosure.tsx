import { ChevronRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { FOCUS } from '@/components/summary/styles'
import { cn } from '@/lib/utils'

interface DisclosureProps {
  summary: string
  /** Rendered only while open (what it loads is not asked for before). */
  children: ReactNode
  defaultOpen?: boolean
  className?: string
}

/** A closed-by-default section: its title row opens what is under it. */
export function Disclosure({ summary, children, defaultOpen = false, className }: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn('group flex min-w-0 flex-col', className)}
    >
      <summary
        className={cn(
          'flex min-h-11 cursor-pointer list-none items-center gap-1.5 self-start rounded-[10px] px-2 text-sm font-semibold text-primary select-none hover:bg-muted [&::-webkit-details-marker]:hidden',
          FOCUS,
        )}
      >
        <ChevronRight
          size={16}
          strokeWidth={2.4}
          aria-hidden="true"
          className="shrink-0 transition-transform group-open:rotate-90"
        />
        {summary}
      </summary>
      {open && <div className="mt-2 flex min-w-0 flex-col">{children}</div>}
    </details>
  )
}
