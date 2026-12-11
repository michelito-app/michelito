import { type ReactNode, useId } from 'react'
import { cn } from '@/lib/utils'
import { CARD, CARD_BODY, CARD_TITLE } from './styles'

interface SectionCardProps {
  /** The card's anchor (`#id` in a link lands on it). */
  id?: string
  title: ReactNode
  /** At the right of the title: a total in ink, or a teal link (`CARD_LINK`). */
  aside?: ReactNode
  className?: string
  /** `section` by default; `div` when the card sits inside a list of its own. */
  as?: 'section' | 'div'
  children?: ReactNode
}

/** One idea per card: its title with an optional total or link at the right, then a paragraph or
 * a list of rows (`ROW`). */
export function SectionCard({ id: anchor, title, aside, className, as: Tag = 'section', children }: SectionCardProps) {
  const id = useId()
  return (
    <Tag id={anchor} aria-labelledby={id} className={cn(CARD, CARD_BODY, 'flex min-w-0 scroll-mt-4 flex-col', className)}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 id={id} className={cn(CARD_TITLE, 'min-w-0')}>
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </Tag>
  )
}
