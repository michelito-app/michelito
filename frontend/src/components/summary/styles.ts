// Classes shared by the Summary's pieces.
import type { Tone } from '@/lib/summary'

/** A panel is a calm card (DESIGN.md): 16 px corners, a soft shadow in the day theme and the tone
 * step at night, no border. */
export const PANEL = 'rounded-card bg-card shadow-card'
/** A panel's own heading: Title type (800, 16 px) in ink, sentence case. */
export const PANEL_TITLE = 'text-[16px] font-extrabold leading-tight text-ink'
export const ROW_DIVIDER = 'border-b border-line last:border-b-0'
export const FOCUS =
  'outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-0'

/** The short widgets at the bottom of the Summary: as tall as their content. */
export const WIDGET = `${PANEL} flex min-w-0 flex-col gap-3 px-4 py-4 sm:px-5`
/** "See all" link or button in a widget header (44 px tall). */
export const WIDGET_ACTION = `-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 text-[13px] font-bold text-teal no-underline hover:bg-chip ${FOCUS}`

export const TONE_TEXT: Record<Tone, string> = {
  up: 'text-up',
  down: 'text-down',
  same: 'text-muted-foreground',
  none: 'text-muted-foreground',
}
