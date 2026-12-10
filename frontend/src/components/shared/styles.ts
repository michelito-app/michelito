// Classes shared by the Shared screens (calm: DESIGN.md): balance colours, rows, chips and list
// cards.
import { CARD, FOCUS } from '@/components/calm/styles'
import type { Tone } from '@/lib/ledger'
import { cn } from '@/lib/utils'

/** A balance in words, in the pill tones' inks: owed to the user, owed by the user, settled. */
export const TONE_CLASS: Record<Tone, string> = {
  owed: 'text-good-ink',
  owe: 'text-watch-ink',
  settled: 'text-ink-soft',
}

/** A 44 px row-like button or link look. */
export const ROW_BUTTON = cn(
  'flex min-h-14 w-full min-w-0 items-center gap-3 px-4 py-2 text-left text-ink no-underline transition-colors hover:bg-chip/60',
  FOCUS,
  'focus-visible:ring-inset',
)

export const CHIP = cn(
  'inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-sm font-bold transition-colors',
  FOCUS,
)
export const CHIP_ON = 'border-teal bg-chip text-chip-ink'
export const CHIP_OFF = 'border-line bg-card text-ink-soft hover:bg-chip'

/** A list's card (the calm card, rows divided by a hairline). */
export const LIST_CARD = cn(
  CARD,
  'flex flex-col overflow-hidden [&>li]:border-b [&>li]:border-line [&>li:last-child]:border-b-0',
)
