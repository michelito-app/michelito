---
name: Michelito
description: Personal finance for Dominican households, lettered like a route bus.
colors:
  route-ink: "#14202b"
  enamel-ground: "#f3f5f6"
  signboard-white: "#ffffff"
  ink-secondary: "#4a5662"
  ink-muted: "#56616c"
  hairline: "#d9dee2"
  divider: "#e9edf0"
  sunken: "#f7f9fa"
  track: "#e2e6ea"
  placeholder: "#b4bcc4"
  route-red: "#d7262e"
  route-mango: "#f2a900"
  route-mango-ink: "#a86f00"
  route-green: "#0f8a5f"
  route-blue: "#1f4fd8"
  destination-band: "#14202b"
  band-lettering: "#ffffff"
  band-muted: "#c9d2da"
  up: "#b81f27"
  up-soft: "#fde7e8"
  up-ink: "#8e161c"
  down: "#0b7a53"
  down-soft: "#e2f4ec"
  income: "#0b7a53"
  income-light: "#cbe8db"
  expense: "#2a3a4a"
  expense-light: "#c9d1d9"
  transfer: "#7d8894"
  transfer-light: "#dde2e6"
  warning-soft: "#fff3d1"
  warning-ink: "#5c3d00"
  info-soft: "#e6edfd"
  info-ink: "#173a9e"
  night-ground: "#0e151c"
  night-signboard: "#17212b"
  night-lettering: "#eef2f5"
  night-ink-secondary: "#c3ccd4"
  night-ink-muted: "#a7b3be"
  night-hairline: "#2a3642"
  night-divider: "#222d38"
  night-primary: "#ffc23d"
  night-route-red: "#ff5a60"
  night-route-mango: "#ffc23d"
  night-route-green: "#34c28e"
  night-route-blue: "#7c9cff"
  night-destination-band: "#050a0f"
  night-band-muted: "#a7b3be"
  night-up: "#ff6066"
  night-up-soft: "#3b1518"
  night-down: "#34c28e"
  night-down-soft: "#0f2e23"
  night-expense: "#dde4ea"
  night-transfer: "#8e99a6"
typography:
  display:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "38px"
    fontWeight: 800
    lineHeight: 0.95
    letterSpacing: "0.02em"
  headline:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.02em"
  figure:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.01em"
    fontFeature: "tnum"
  difference:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 600
    letterSpacing: "0.02em"
    fontFeature: "tnum"
  title:
    fontFamily: "Barlow Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "0.06em"
  body:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.375
    fontFeature: "tnum"
  note:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.375
  label:
    fontFamily: "Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.375
rounded:
  chip: "3px"
  plate: "4px"
  md: "6.4px"
  panel: "8px"
  pill: "9999px"
spacing:
  hair: "4px"
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
  gutter-wide: "40px"
  target: "44px"
  bottom-bar: "60px"
components:
  panel:
    backgroundColor: "{colors.signboard-white}"
    textColor: "{colors.route-ink}"
    rounded: "{rounded.panel}"
    padding: "16px"
  panel-title:
    textColor: "{colors.ink-muted}"
    typography: "{typography.title}"
  verdict-band:
    backgroundColor: "{colors.destination-band}"
    textColor: "{colors.band-lettering}"
    typography: "{typography.display}"
    rounded: "{rounded.panel}"
    padding: "14px 16px 20px"
  today-plate:
    backgroundColor: "{colors.destination-band}"
    textColor: "{colors.route-mango}"
    rounded: "{rounded.plate}"
    padding: "1px 6px"
  bottom-bar:
    backgroundColor: "{colors.signboard-white}"
    height: "{spacing.bottom-bar}"
  bottom-bar-item:
    textColor: "{colors.ink-secondary}"
    height: "{spacing.target}"
  bottom-bar-item-active:
    textColor: "{colors.route-ink}"
  sidebar-link:
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    height: "{spacing.target}"
    padding: "0 12px"
  sidebar-link-active:
    backgroundColor: "{colors.divider}"
    textColor: "{colors.route-ink}"
  coverage-pill:
    backgroundColor: "{colors.signboard-white}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.pill}"
    height: "{spacing.target}"
    padding: "0 8px 0 12px"
  delta-chip-bad:
    backgroundColor: "{colors.up-soft}"
    textColor: "{colors.up-ink}"
    rounded: "{rounded.pill}"
    height: "28px"
    padding: "0 10px"
  delta-chip-good:
    backgroundColor: "{colors.down-soft}"
    textColor: "{colors.down}"
    rounded: "{rounded.pill}"
    height: "28px"
    padding: "0 10px"
  category-bar-track:
    backgroundColor: "{colors.track}"
    rounded: "2px"
    height: "8px"
---

# Design System: Michelito

## Overview

**Creative North Star: "The Route Bus"**

The month is a bus route and the screen is its signage. Michelito borrows from the hand-lettered Dominican public bus and route car: an enamelled body ground, deep ink lettering, four saturated route colours painted as bands, and condensed sign-painter capitals for every figure that matters. The Summary answers one question the way a destination sign does: in big letters, on an ink plate, before anything else.

The world is flat and lettered, not illustrated. Panels are hairline-bordered signboards with 8px corners and no shadow; depth comes from the ground/panel/band tonal steps and from the ink plate. Colour is structural, never atmospheric: route colours mark which section you are in, which category a row belongs to and the edge of the destination band, and they never tint a page or fill a background. The night theme is first-class (the app is opened at night as a PWA): the enamel turns night-street navy, the panels a lifted slate, and the primary accent swaps from ink to mango.

Density is phone-first. The first viewport on a 390px phone carries the month line, the destination band, the month route and the three categories that moved most; the desktop adds a sidebar and a second column, never new concepts.

**Key Characteristics:**
- Condensed caps (Barlow Condensed 600-800) for figures, headings and the verdict; Barlow for reading.
- Four route colours as bands and marks: route red, mango, route green, ultramarine.
- One ink destination band per screen, edged by all four route colours.
- Hairline borders, 8px signboard corners, no shadows on panels.
- Tabular figures everywhere (`font-variant-numeric: tabular-nums` on the root).
- Every comparison carries a sign and an arrow as well as a tone.

## Colors

An enamelled-bus palette: cool white ground and deep blue-black ink, four saturated route colours used only as bands and marks, and a separate red/green tone pair that carries "more" and "less" spending. All values below are the day theme; the `night-*` tokens are the same roles under `prefers-color-scheme: dark`.

### Primary
- **Route Ink** (route-ink; night: night-primary): the lettering colour, the primary action and link colour by day, the selection text colour. At night the primary role moves to mango (night-primary) while lettering becomes night-lettering, so links and primary buttons read as mango on navy.
- **Destination Band** (destination-band; night: night-destination-band): the ink plate behind the Summary's verdict, the "today" plate on the route chart and the logo's plate. Lettering on it is band-lettering, its secondary line band-muted.

### Secondary: the route colours
- **Route Red** (route-red): the Summary's route. Its band tops the active Summary tab, its icon marks the active sidebar link.
- **Mango** (route-mango): the Transactions route, the first stop of the verdict band's edge, the "today" plate lettering, the selection highlight and the incomplete-coverage dot. On light surfaces, thin marks (the tab band, the sidebar icon) use **Mango Ink** (route-mango-ink) to hold 3:1; at night the two are the same mango.
- **Route Green** (route-green): the Budget route.
- **Ultramarine** (route-blue): the Reports route, the focus ring colour and the text caret.

### Tertiary: tone and money flow
- **Up / More Spending** (up, up-soft, up-ink): spending above the reference. Text and the route chart's line in up; soft chips in up-soft with up-ink lettering. Also the destructive colour.
- **Down / Less Spending** (down, down-soft): spending below the reference, income and positive balances.
- **Flow colours** (income, expense, transfer, each with a `-light` partner): money flow in charts, legends and KPIs. Income is green, expenses are ink slate (deliberately not an alarm), transfers to third parties are grey; the light partner marks months not selected or still in progress. Last month's route line uses transfer grey.
- **Category palette** (ten fixed hues, in `lib/categories.ts`): `#1F4FD8`, `#0596A8`, `#E0A100`, `#7A3FC2`, `#B5651D`, `#D9488F`, `#7C8A1E`, `#A3267A`, `#E8590C`, `#9CCC1F`. Each expense category keeps the same colour on every screen and month: the server stores it on the category's first use (`categories.auto_color`, `analysis/category_colors.py`, mirrored in Python), giving each new category the hue whose holders share the fewest months with it; the user's own pick wins. Unused and non-expense categories show grey. The palette avoids the flow colours and route red so a category never reads as income or alarm. It is theme-invariant (the same hex by day and night).

### Neutral
- **Enamel Ground** (enamel-ground; night: night-ground): the page ground.
- **Signboard White** (signboard-white; night: night-signboard): panels, the sidebar, the bottom bar, sheets.
- **Ink Secondary** (ink-secondary; night: night-ink-secondary): inactive navigation labels, notes, legends, the neutral tone.
- **Ink Muted** (ink-muted; night: night-ink-muted): panel titles, fine print, axis labels.
- **Hairline** (hairline; night: night-hairline): every border and chart gridline. **Divider** (divider; night: night-divider): row dividers and the active sidebar link's fill. **Sunken** and **Track**: soft panels and bar tracks. **Placeholder**: input placeholders.
- **Status panels**: warning-soft with warning-ink (pending statements), up-soft with up-ink (failures), info-soft with info-ink (information).

### Named Rules
**The Route Band Rule.** A route colour is a band or a mark (a 3px tab band, a 6px band edge, a 10px category square, an icon, a dot), never a page tint, panel fill or text block.

**The One Route Per Section Rule.** Summary is red, Transactions mango, Budget green, Reports ultramarine; "More" uses ink. A section never borrows another's route colour.

**The Tone Is Not A Route Rule.** "More spending" and "less spending" use the up/down tone pair, not the route colours, and the category palette avoids both so a category never reads as a verdict.

## Typography

**Display Font:** Barlow Condensed (with Barlow, ui-sans-serif, system-ui), loaded at 600, 700 and 800.
**Body Font:** Barlow (with ui-sans-serif, system-ui), loaded at 400, 500, 600 and 700.

**Character:** Barlow Condensed is the sign-painter's voice: tall, narrow capitals that fit a long amount on a phone and read like a destination board. Barlow is the same family's reading voice, plain and slightly rounded, so the two never fight.

### Hierarchy
- **Display** (Condensed 800, 38px on phones and 44px from 640px, line-height 0.95, +0.02em, uppercase): the verdict on the destination band. One per screen.
- **Headline** (Condensed 800, 26px; 30px from 640px, line-height 1, +0.02em, uppercase): the month title in the month header.
- **Figure** (Condensed 700, 24px, line-height 1, +0.01em, tabular): the month's total and other big amounts. The logo wordmark is Condensed 800 at 20px (17px compact), uppercase, wide tracking.
- **Difference** (Condensed 600, 17px; 15px inside category bars, +0.02em, tabular): signed differences at the end of rows, always with an arrow.
- **Title** (Condensed 700, 14px, line-height 1.25, +0.06em, uppercase, ink-muted): a panel's own heading. Navigation in the bottom bar is Condensed 13px (500 inactive, 600 active); sidebar group labels are Condensed 700 13px, +0.08em, uppercase.
- **Body** (Barlow 400-500, 14px, line-height 1.375): row names, sheet content, sidebar links. Plain-language lines max out at 60ch.
- **Note** (Barlow 400, 13px): explanatory lines under figures, empty states, links like "see all" (600, primary colour).
- **Label** (Barlow 500, 12px to 12.5px): fine print, legends, the line under a row's name. 12px is the floor.

### Named Rules
**The Sign-Painter Rule.** Figures, headings and the verdict are condensed; anything meant to be read as a sentence is Barlow. No condensed paragraphs.

**The Tabular Figures Rule.** Every amount uses tabular figures and never breaks across lines (amounts are joined with non-breaking spaces).

**The Twelve Pixel Floor.** No label, legend or caption under 12px.

## Layout

Phone first. Below 768px the app is one column: the page sits on enamel ground with 16px side gutters, a compact wordmark above the month header, and a fixed bottom bar (60px plus the safe-area inset) that the page clears with bottom padding. From 768px a sidebar (flex basis 232px, card ground, hairline right border) replaces the bottom bar and the main column widens to 40px gutters from 640px up.

The Summary stacks: month header (title, arrows, coverage pill), the destination band, then the route panel, then shorter widgets. From 1024px the lower widgets split into a 3fr/2fr grid. Inside the route panel a container query (42rem) moves "what changed most" into a right column of up to 18rem beside the route chart.

Spacing rhythm is a 4px base with a few working steps: 12px inside panels (gap between title and content, between band and panel), 16px between grid panels and as panel padding on phones, 20px panel padding from 640px, 24px between page sections. Row targets are 44px minimum (mover rows 48px on wide panels, 44px and one line on phones).

## Elevation & Depth

Panels are flat. Depth comes from three tonal steps (enamel ground, signboard panel, ink band) and from the hairline border, which is a panel's only elevation. Pressable panels respond with a darker border on hover and a muted fill while pressed, not a lift.

Overlays that float above the page do carry soft, ambient shadows: the bottom sheet (`0 -8px 32px rgba(27,29,33,0.16)`), popovers and the month picker (`0 8px 32px rgba(27,29,33,0.16)`), the floating selection bar (`0 -8px 24px rgba(27,29,33,0.12)`) and the floating quick-cash button (`0 6px 20px rgba(27,29,33,0.22)`).

### Named Rules
**The Signboard Rule.** A panel sitting in the page has a hairline border and no shadow. Only things that float over the page (sheets, popovers, floating buttons) cast a soft shadow, and never a hard offset one.

## Shapes

Painted-signboard corners: panels, the destination band, the route chart skeleton and pressable rows use 8px; sidebar links and small buttons 6.4px (`--radius` 0.5rem times 0.8). Small marks get small corners: the category square 3px, the "today" plate 4px, bar tracks 2px. Pills (the coverage pill, delta chips) are fully round, as are chart dots. The tab band is a 3px strip with rounded bottom corners. Borders are 1px hairlines throughout.

## Components

### Panels
Hairline signboards that hold one idea each.
- **Corner Style:** 8px.
- **Background:** signboard-white on enamel-ground.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px hairline.
- **Internal Padding:** 16px on phones, 20px from 640px; 12px gap between title and content.
- **Pressable panels:** a stretched link covers the whole panel; hover darkens the border (ink-secondary at 40%), press fills it with muted at 40%, keyboard focus draws the 3px ring. Transition: colours over 100ms.

### Panel Title
The panel's heading itself, never a label stacked above another heading: Condensed 700, 14px, uppercase, +0.06em, ink-muted, followed by a 14px chevron when the title or panel is a link. A linked title keeps a 44px hit area.

### Destination Band (verdict band)
The Summary's hero: a full-width ink plate (destination-band, 8px corners, 14px/16px/20px padding, 20px horizontal from 640px) with the verdict in Display caps, one plain-language line under it in band-muted (14px, max 60ch), and the four route colours as equal segments of a 6px stripe along its bottom edge. The whole band is one link; it scales to 0.99 while pressed. While loading, the same plate shows two skeleton bars in band-muted at 25%.

### Month Route (route chart)
The month's cumulative spending as a route. This month is a 3.5px solid line in the verdict's tone (up, down, or lettering when equal); last month is a 2.5px dotted line (dash 1 6, round caps) in transfer grey. The gap between them up to today is shaded in the route tone at 14% opacity. Today gets a 12px dot in the tone with a 2px panel-coloured ring, a hairline vertical tick and an ink "today" plate (Condensed 800, 12px, +0.08em, mango lettering) with the signed difference beside it. Two hairline gridlines carry compact scale labels in a left gutter; one-off expenses are 12px hollow dots, each inside a 44px link. Height is 168px, or 92px when the plot is narrower than 400px (phones), so the three movers stay in the first viewport. A legend under it (12px, ink-secondary) repeats the line styles in words.

### Mover Row
One line of "what changed most": a category chip (10px square in the category colour with 3px corners, then the name in Barlow 500 14px), the reference amount under the name in Label size aligned past the square, and a signed difference at the end in Difference type with an arrow. 48px minimum, 8px corners, hover fills muted at 60%.

### Category Bar
A category's spending this month: chip and amount on one line, an 8px track (track colour, 2px corners) filled in the category colour, a 2px ink tick at the usual amount, and the reference line with its signed difference below.

### Coverage Pill
A 44px pill (signboard-white, hairline border, 13px Barlow 500, ink-secondary) that states the month's statement coverage in plain words, led by an 8px dot (down when complete, mango when not) and ended by a chevron. It opens a bottom sheet with one row per account.

### Delta Chip
A 28px pill for a headline comparison: arrow, difference with a word, optional percentage at 80% opacity. Good is down-soft/down, bad is up-soft/up-ink, neutral is muted/ink-secondary. A plain variant is coloured 13px text for sentences.

### Navigation
- **Bottom bar (phones):** fixed, signboard-white, hairline top border, 60px tall plus safe area. Five items share the width: Summary, Transactions, Budget, Reports, More. Each item is at least 44px, an 18px icon over a Condensed 13px label. Inactive items are ink-secondary 500; the active one turns lettering-colour 600 and gets its route colour as a 3px band across its top (ink for More). More opens a bottom sheet with the remaining sections in two groups.
- **Sidebar (768px and up):** wordmark with the route-plate logo, the four main sections, then two labelled groups (money, settings and data) under Condensed caps group labels. Links are 44px, 14px Barlow, 6.4px corners; the active link fills with the secondary surface, turns 600 and paints its icon in its route colour.

### Month Header
The month title in Headline caps opens the month grid; 44px arrow buttons (10px corners, hairline border) step between months; on phones the header also accepts a horizontal swipe.

### Focus
Every interactive element shows a 3px ring in ultramarine at 50% on `:focus-visible` (60% on the ink band); the outline itself is removed.

### Motion
There is no motion system. Feedback is limited to 100ms colour transitions on pressable panels and links, a 0.99 press scale on the destination band, an opacity fade (to 60%) while placeholder data shows, and the sheet and popover enter/exit animations from the component library.

## Do's and Don'ts

### Do:
- **Do** letter every figure, heading and verdict in Barlow Condensed, and every sentence in Barlow.
- **Do** keep one route colour per main section: red Summary, mango Transactions, green Budget, ultramarine Reports, ink for More.
- **Do** use mango-ink, not mango, for thin marks on light surfaces.
- **Do** carry direction in a sign and an arrow as well as the up/down tone; colour never works alone.
- **Do** give every tappable thing a 44px target, including chart dots and linked titles.
- **Do** keep labels at 12px or larger.
- **Do** set every value for both themes; the night theme is first-class, not a flipped day palette.
- **Do** keep a category's colour fixed across screens and months.

### Don't:
- **Don't** put a small uppercase label (a kicker or eyebrow) above a heading; a panel title is the heading itself.
- **Don't** paint a coloured stripe down one side of a rounded panel; route colours run along a band's bottom edge or across a tab's top.
- **Don't** give panels shadows, and never use a hard offset shadow anywhere.
- **Don't** use route colours as page tints, panel fills or long text.
- **Don't** use the up/down tones or route red for categories.
- **Don't** add a second destination band to a screen.
