// Classes shared by the Summary's pieces.
import type { Tone } from '@/lib/summary'

/** A panel of the world: hairline border, card ground, 8 px corners like a painted signboard, no
 * shadow (the border is its only elevation). */
export const PANEL = 'rounded-lg border border-border bg-card'
/** A panel's own heading, in route-sign lettering: condensed caps, quiet ink. It is the heading,
 * not a label above another one. */
export const PANEL_TITLE =
  'font-heading text-[14px] font-bold uppercase leading-tight tracking-[0.06em] text-muted-foreground'
export const ROW_DIVIDER = 'border-b border-divider last:border-b-0'
export const FOCUS =
  'outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-0'

/** The short widgets at the bottom of the Summary: as tall as their content. */
export const WIDGET = `${PANEL} flex min-w-0 flex-col gap-3 px-4 py-4 sm:px-5`
/** "See all" link or button in a widget header (44 px tall). */
export const WIDGET_ACTION = `-mr-2 inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-primary no-underline hover:bg-muted/60 ${FOCUS}`

export const TONE_TEXT: Record<Tone, string> = {
  up: 'text-up',
  down: 'text-down',
  same: 'text-muted-foreground',
  none: 'text-muted-foreground',
}
