import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { AMOUNT } from './styles'

export interface DateTile {
  key: string
  /** Short uppercase date ("SUN 22"). */
  label: string
  name: ReactNode
  /** An amount or a short caption, in Note size. */
  caption?: ReactNode
  /** A payment due: the date label goes to the watch ink. */
  due?: boolean
}

/** Three equal ground-coloured tiles inside a card, for the next dated events (flat: tiles are
 * not cards). Wider sets scroll sideways and keep the month swipe off them. */
export function DateTiles({ tiles, className }: { tiles: readonly DateTile[]; className?: string }) {
  return (
    <ul className={cn('mt-2.5 grid grid-cols-3 gap-2', className)} data-no-swipe="">
      {tiles.map((tile) => (
        <li key={tile.key} className="min-w-0 rounded-tile bg-ground p-2.5 text-[13px] leading-[1.3] text-ink-soft">
          <span
            className={cn(
              'block text-[12px] font-extrabold tracking-[0.04em] uppercase',
              tile.due ? 'text-watch-ink' : 'text-teal',
            )}
          >
            {tile.label}
          </span>
          <b className="mt-1 mb-px block truncate text-[15px] font-extrabold text-ink">{tile.name}</b>
          {tile.caption !== undefined && <span className={cn('block truncate', AMOUNT)}>{tile.caption}</span>}
        </li>
      ))}
    </ul>
  )
}
