---
name: Michelito
description: Personal finance for Dominican households, calm and plain-spoken.
colors:
  ground: "#f4f7f6"
  card: "#ffffff"
  ink: "#12302d"
  ink-soft: "#5b6f6c"
  line: "#edf1f0"
  track: "#dfe7e5"
  teal: "#0f6b5f"
  teal-light: "#9fc4bd"
  chip: "#e6f2ef"
  chip-ink: "#0b5a50"
  on-teal: "#ffffff"
  good-soft: "#dcf3e6"
  good-ink: "#0c5a2a"
  watch-soft: "#fdebc8"
  watch-ink: "#7a4300"
  over-soft: "#fde0db"
  over-ink: "#8f1d0f"
  new-soft: "#e3e8ff"
  new-ink: "#2630a8"
  logo-plate: "#14202b"
  logo-line: "#f2a900"
  night-ground: "#0d1a18"
  night-card: "#152723"
  night-ink: "#e9f3f1"
  night-ink-soft: "#9db3af"
  night-line: "#1f3531"
  night-track: "#213a35"
  night-teal: "#5fd3c0"
  night-teal-light: "#2f6b62"
  night-chip: "#1c3530"
  night-chip-ink: "#a9e6dc"
  night-on-teal: "#0d1a18"
  night-good-soft: "#123a22"
  night-good-ink: "#8fe6ae"
  night-watch-soft: "#402c08"
  night-watch-ink: "#ffcf80"
  night-over-soft: "#42160f"
  night-over-ink: "#ffb3a6"
  night-new-soft: "#1c2254"
  night-new-ink: "#b9c1ff"
  night-logo-plate: "#061210"
typography:
  headline:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "33px"
    fontWeight: 900
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  figure:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 900
    lineHeight: 1.1
    letterSpacing: "-0.01em"
    fontFeature: "tnum"
  title:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 800
    lineHeight: 1.25
  row:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.4
    fontFeature: "tnum"
  body:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
    fontFeature: "tnum"
  note:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Lato, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.3
  wordmark:
    fontFamily: "Barlow Condensed, ui-sans-serif, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.04em"
rounded:
  tile: "12px"
  card: "16px"
  pill: "9999px"
spacing:
  hair: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  target: "44px"
  bottom-bar: "64px"
components:
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "16px"
  card-title:
    textColor: "{colors.ink}"
    typography: "{typography.title}"
  card-link:
    textColor: "{colors.teal}"
    typography: "{typography.note}"
  button-primary:
    backgroundColor: "{colors.teal}"
    textColor: "{colors.on-teal}"
    rounded: "{rounded.pill}"
    padding: "9px 14px"
  button-quiet:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.chip-ink}"
    rounded: "{rounded.pill}"
    padding: "9px 14px"
  status-pill-good:
    backgroundColor: "{colors.good-soft}"
    textColor: "{colors.good-ink}"
    rounded: "{rounded.pill}"
    padding: "4px 9px"
  status-pill-watch:
    backgroundColor: "{colors.watch-soft}"
    textColor: "{colors.watch-ink}"
    rounded: "{rounded.pill}"
    padding: "4px 9px"
  status-pill-over:
    backgroundColor: "{colors.over-soft}"
    textColor: "{colors.over-ink}"
    rounded: "{rounded.pill}"
    padding: "4px 9px"
  status-pill-new:
    backgroundColor: "{colors.new-soft}"
    textColor: "{colors.new-ink}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  date-tile:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.tile}"
    padding: "10px"
  compare-track:
    backgroundColor: "{colors.track}"
    rounded: "{rounded.pill}"
    height: "10px"
  bottom-bar:
    backgroundColor: "{colors.card}"
    height: "{spacing.bottom-bar}"
  bottom-bar-item:
    textColor: "{colors.ink-soft}"
    typography: "{typography.label}"
  bottom-bar-item-active:
    textColor: "{colors.teal}"
---

# Design System: Michelito

## Overview

**Creative North Star: "Calm"**

Michelito is a quiet companion that tells you how the month is going in a sentence, then hands you the few things that need you. The screen is light and airy: a soft green-grey ground, white cards with generous corners, deep green-black lettering and one teal accent. Nothing shouts. The headline is a sentence in the product's own voice, not a figure on a plate, and status is carried by small soft pills instead of loud colour.

The references are calm, mainstream finance apps (Monarch Money first, with YNAB's status pills and Quicken Simplifi's "what is left" and "what is coming"). What makes it Michelito's own is the voice, the honest comparison with last month, and the existing logo, which is kept as it is.

Status: the whole app follows this system. The shell and the eight main screens (Summary, Transactions, Budget, Reports, Accounts, Shared, Recurring, Review) have the calm layout; every other screen uses its tokens, type and cards with its earlier layout. Installments and Investments have drawn comps that are not approved yet. Do not bring back the previous look anywhere.

**Key Characteristics:**
- One sentence leads each main screen, set in Lato 900 at headline size, in sentence case.
- White cards (16px corners, soft shadow, no border) on a soft ground; one idea per card.
- One accent: teal, for the primary action, links and the active tab.
- Soft status pills (good, watch, over, new) carry state; colour never works without words.
- Tabular figures for every amount; amounts never break across lines.
- Light and dark are both first-class.

## Colors

A calm green-grey palette with a single teal accent. Values below are the light theme; each `night-*` token is the same role under the dark theme.

### Primary
- **Teal** (teal; night: night-teal): the primary button, links such as "see all", the active tab, this month's bar in a comparison. Text on it uses on-teal.
- **Teal Light** (teal-light; night: night-teal-light): the reference in a comparison (last month's bar).

### Neutral
- **Ground** (ground; night: night-ground): the page.
- **Card** (card; night: night-card): cards, the bottom bar, the sidebar, sheets, the month control.
- **Ink** (ink; night: night-ink): headings, row names, amounts.
- **Ink Soft** (ink-soft; night: night-ink-soft): sentences under a heading, row captions, inactive tabs. It holds 4.5:1 on ground and card.
- **Line** (line; night: night-line): row dividers inside a card and the bar's top edge. **Track** (track; night: night-track): bar tracks and the rule above a summary line.
- **Chip** with **Chip Ink** (chip, chip-ink; night: night-chip, night-chip-ink): quiet buttons and neutral pills.

### Status
- **Good** (good-soft, good-ink): spending below the reference, money owed to you, something settled.
- **Watch** (watch-soft, watch-ink): a moderate rise, something due soon.
- **Over** (over-soft, over-ink): a large rise, something overdue or failed. Also the destructive colour.
- **New** (new-soft, new-ink): something that arrived since the last visit.

Status colours live in pills, small date labels and thin marks. They never tint a page, fill a card or colour a headline.

### Fixed
- **Logo** (logo-plate, logo-line; night: night-logo-plate): the existing mark, unchanged. The mango line is the only place that colour appears.
- **Category palette** (ten fixed hues, in `lib/categories.ts`): `#1F4FD8`, `#0596A8`, `#E0A100`, `#7A3FC2`, `#B5651D`, `#D9488F`, `#7C8A1E`, `#A3267A`, `#E8590C`, `#9CCC1F`. Each expense category keeps the same colour on every screen and month (the server stores it on first use; the user's own pick wins). A category shows as a 10px round dot before its name. The palette is the same in both themes.

### Named Rules
**The One Accent Rule.** Teal is the only accent. A second accent colour is not added for emphasis; emphasis comes from weight and size.

**The Words With Colour Rule.** A status pill always says what it means ("+RD$ 6,050", "in 2 days", "new"); a coloured pill with no words does not exist.

**The Calm Headline Rule.** The headline is never coloured by the verdict. A hard month reads in the same ink as a good one, and the sentence carries the news.

## Typography

**Font:** Lato (with ui-sans-serif, system-ui), loaded at 400, 700 and 900 from `@fontsource/lato`. Lato has no 800 face: text set at 800 renders in the 900 face, so 800 and 900 look the same on screen.
**Wordmark only:** Barlow Condensed 800, uppercase, for the name beside the logo.

**Character:** Lato is warm and round without being playful; at 900 it gives the headline weight without capitals.

### Hierarchy
- **Headline** (900, 33px on phones, 40px from 640px, line-height 1.08, -0.025em, sentence case): the sentence that leads the screen. One per screen, balanced across lines.
- **Figure** (900, 20px, tabular): an amount that deserves weight inside a line, such as what is left.
- **Title** (800, 16px): a card's own heading. A card link ("See all 3") sits at its right in Note size, 700, teal.
- **Row** (700, 15px): the name of a row; amounts at the end of a row use 800.
- **Body** (400, 15px to 15.5px, ink-soft): the sentence under the headline and inside cards, with amounts in ink 700. Maximum 60ch.
- **Note** (400, 13px to 13.5px, ink-soft): the caption under a row name, comparison labels, the freshness line.
- **Label** (700, 12px): tab labels, date labels on tiles (800, +0.04em, uppercase), pill text (12.5px).

### Named Rules
**The Sentence Case Rule.** Headings, titles and buttons are sentence case. Uppercase is reserved for the wordmark and the short date label on a tile ("SUN 22").

**The Tabular Figures Rule.** Every amount uses tabular figures and never breaks across lines (amounts are joined with non-breaking spaces).

**The Twelve Pixel Floor.** No label, legend or caption under 12px.

## Layout

Phone first. Below 768px the app is one column on the ground with a fixed bottom bar (64px plus the safe-area inset) that the page clears with bottom padding. The header row holds the logo at the left and, at the right, the month control and the add button. The headline block has 20px side padding; cards have 16px side margins, 14px between them and 16px inside.

From 768px a sidebar replaces the bottom bar and the content column is capped near 1100px. On wide screens the headline block sits beside the first card ("What is coming") instead of stretching.

The Summary order on a phone: header row; headline, its sentence and the two-bar comparison; the "left to spend" line; "What is coming"; "Since yesterday"; "Your turn"; "Where it goes"; "Latest"; the freshness line.

Row targets are 44px minimum. A row is name and caption at the left, and either an action button or an amount with its pill at the right.

## Elevation & Depth

Cards carry one soft shadow and no border: `0 1px 2px rgba(18,48,45,0.06), 0 8px 24px -12px rgba(18,48,45,0.18)`. In the dark theme cards have no shadow; the step from night-ground to night-card is the depth. The month control uses the small first layer of that shadow only. Sheets and popovers use a deeper ambient shadow. There are no hard offset shadows and no bordered cards.

### Named Rules
**The Border Or Shadow Rule.** A surface declares depth once: cards by shadow (light) or tone (dark), never by a border plus a shadow.

## Shapes

Cards are 16px, tiles inside a card 12px. Buttons, pills, bar tracks and the month control are fully round. Category marks are 10px round dots. Icons are a single outline set at 1.8px stroke; the tab icons are the plain ones (home, list, wallet, bars, more).

## Components

### Headline block
The screen's sentence in Headline type, one Body sentence under it that explains the comparison in plain words (what was left out and why), then a two-bar comparison: this month in teal and the reference in teal-light, each a 10px round track with its label at the left in Note size and its amount at the right in ink 700. Under the bars, a line separated by a 1px track rule: what is left at the left (label in Body, amount in Figure) and the per-day amount with the days left at the right.

### Card
One idea per card: Title at the top with an optional teal link at its right, then either a short Body paragraph or a list of rows divided by 1px lines. The last row has no bottom padding.

### Action row
A row whose right end is a button. The first and most useful action in a card is primary (teal); the rest are quiet (chip). Buttons name what happens: "Review", "Yes, I paid", "Already paid", "Paid me".

### Date tiles
Three equal tiles in a card for the next dated events. Each has an uppercase date label (teal; watch-ink when a payment is due), the name in ink 800 15px and an amount or a short caption in Note size. Tiles sit on the ground colour inside the white card.

### Category row
A 10px category dot, the name with the reference under it ("in January you were at RD$ 2,150"), and at the right the amount in ink 800 with a status pill under it: over for a large rise, watch for a moderate one, good for a drop, neutral chip for "about the same".

### Status pill
A fully round pill, 12.5px 700, soft fill with its ink. The "new" pill beside a transaction name is smaller (11.5px, 2px 8px).

### Navigation
- **Bottom bar (phones):** card colour with a 1px line above, 64px plus safe area, five items (Summary, Transactions, Budget, Reports, More). Inactive items are ink-soft; the active one is teal. Labels are 12px 700.
- **Header controls:** the month control is a round card-coloured pill with the month name and a chevron; the add button is a round teal button with a plus, and it replaces the floating button.
- **Sidebar (768px and up):** the logo and wordmark, the main sections, then the grouped links. The active link uses chip fill and teal text.

### Logo
The existing mark, unchanged: an ink rounded plate with a mango trend line and a white ring, followed by the wordmark in Barlow Condensed 800 uppercase. Do not redraw, recolour or restyle it.

### Focus
Every interactive element shows a 3px teal ring at 50% on `:focus-visible`. Selection uses a light teal fill with ink text.

### Motion
Colour transitions of 100ms on pressable things, the sheet and popover transitions from the component library, and a fade while placeholder data shows. Nothing else moves.

## Do's and Don'ts

### Do:
- **Do** lead each main screen with one sentence in the product's voice.
- **Do** keep teal as the only accent and use weight for emphasis.
- **Do** put words in every status pill, and a sign on every difference.
- **Do** keep a category's colour fixed across screens and months.
- **Do** give every tappable thing a 44px target.
- **Do** set every value for both themes.
- **Do** keep the logo exactly as it is.

### Don't:
- **Don't** use a transport, route or bus metaphor anywhere (bands, stops, plates, route colours). That direction was retired.
- **Don't** fill a header or a card with a saturated colour, and never with yellow.
- **Don't** set headings in condensed capitals; uppercase is for the wordmark and tile date labels only.
- **Don't** put a small uppercase label above a heading.
- **Don't** colour the headline by the verdict or turn the screen red in a hard month.
- **Don't** give a card both a border and a shadow, or nest a card in a card (tiles are flat ground-coloured blocks).
- **Don't** show a label under 12px.
