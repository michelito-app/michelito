// Classes of the calm design system (DESIGN.md), shared by every migrated screen.

export const FOCUS = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-offset-0'

/** A card: white (night: one tone up), 16 px corners, a soft shadow (none at night), no border. */
export const CARD = 'rounded-card bg-card text-ink shadow-card'
/** The card's own padding: 16 px all round. */
export const CARD_BODY = 'p-4'
/** Title type (800, 16 px). */
export const CARD_TITLE = 'text-[16px] font-extrabold leading-tight text-ink'
/** A card's teal link at the right of its title ("See all 3"), with a 44 px target. */
export const CARD_LINK = `-my-2.5 -mr-2 inline-flex min-h-11 shrink-0 items-center rounded-full px-2 text-[13px] font-bold text-teal no-underline transition-colors hover:bg-chip ${FOCUS}`

/** Headline type: the screen's sentence (900, 33 px on phones, 40 px from 640 px). */
export const HEADLINE = 'text-[33px] font-black leading-[1.08] tracking-[-0.025em] text-ink text-balance sm:text-[40px]'
/** Body type in ink-soft, amounts inside it in ink 700 (`<b>`), at most 60ch. */
export const BODY = 'max-w-[60ch] text-[15.5px] leading-[1.4] text-ink-soft [&_b]:font-bold [&_b]:text-ink'
/** Note type: captions under a row name, comparison labels, the freshness line. */
export const NOTE = 'text-[13px] leading-[1.4] text-ink-soft'
/** Figure type: an amount that deserves weight inside a line. */
export const FIGURE = 'text-[20px] font-black leading-[1.1] tracking-[-0.01em] tabular-nums whitespace-nowrap'
/** Every amount: tabular figures and no line break. */
export const AMOUNT = 'tabular-nums whitespace-nowrap'

/** A row inside a card: name and caption at the left, an action or an amount at the right. */
export const ROW = 'flex min-h-11 items-center justify-between gap-3 py-[11px] [&+&]:border-t [&+&]:border-line last:pb-0'
/** A row's name (700, 15 px). */
export const ROW_NAME = 'text-[15px] font-bold leading-[1.4] text-ink'
/** A row's amount at the right (800, 15 px). */
export const ROW_AMOUNT = `text-[15px] font-extrabold text-ink ${AMOUNT}`

const BUTTON = `inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-bold whitespace-nowrap no-underline transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`
/** The first and most useful action in a card. */
export const BUTTON_PRIMARY = `${BUTTON} bg-teal text-on-teal hover:bg-[color-mix(in_oklch,var(--teal),var(--ink)_12%)]`
/** The other actions. */
export const BUTTON_QUIET = `${BUTTON} bg-chip text-chip-ink hover:bg-[color-mix(in_oklch,var(--chip),var(--ink)_6%)]`
/** A second, lighter choice ("No, it is normal"): no fill until pointed at. */
export const BUTTON_GHOST = `${BUTTON} bg-transparent text-chip-ink hover:bg-chip`
