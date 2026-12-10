// Calm surfaces for the screens that only take the tokens (DESIGN.md): sheets, popovers, fields,
// flat tiles and the headings of the pages that keep their old layout.

/** The deep ambient shadow of a sheet rising from the bottom. */
export const SHEET_SHADOW = 'shadow-[0_-12px_40px_-12px_rgba(6,18,16,0.34)]'
/** The deep ambient shadow of a centred dialog or a popover. */
export const POPOVER_SHADOW = 'shadow-[0_24px_64px_-16px_rgba(6,18,16,0.4)]'

/** A text field, a native select or a textarea: round-ish, the border token, a teal focus ring. */
export const FIELD =
  'rounded-tile border border-border bg-card text-ink outline-none placeholder:text-ink-soft focus-visible:border-teal focus-visible:ring-3 focus-visible:ring-ring/50'

/** A flat block inside a card or a sheet (no border, no shadow): the ground colour. */
export const TILE = 'rounded-tile bg-ground'

/** A page's own heading on a screen that keeps its layout (Headline type, sentence case). */
export const PAGE_TITLE =
  'text-[33px] font-black leading-[1.08] tracking-[-0.025em] text-ink text-balance sm:text-[40px]'
/** The sentence under a page's heading (Body type). */
export const PAGE_SUB = 'max-w-[60ch] text-[15px] leading-[1.4] text-ink-soft'
/** A section's heading between cards (Title type, a step up). */
export const SECTION_TITLE = 'text-[18px] font-extrabold leading-tight text-ink'
/** A card's or a list's own heading (Title type). */
export const TITLE = 'text-[16px] font-extrabold leading-tight text-ink'
/** A small heading over a list inside a card (Label type, sentence case, never uppercase). */
export const LIST_TITLE = 'text-[13px] font-bold leading-[1.3] text-ink-soft'

/** Soft warning and error panels: the watch and over fills, no border. */
export const WATCH_PANEL = 'rounded-tile bg-watch-soft px-3 py-2.5 text-[13px] text-watch-ink'
export const OVER_PANEL = 'rounded-tile bg-over-soft px-3 py-2.5 text-[13px] text-over-ink'

/** A full-width 44 px text field (the calm counterpart of the transactions' `FIELD`). */
export const INPUT = `h-11 w-full min-w-0 px-3 text-sm ${FIELD}`
