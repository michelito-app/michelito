---
version: 1
slug: "frontend-src-pages-summarypage-tsx"
primary_target: "frontend/src/pages/SummaryPage.tsx"
related_targets: ["frontend/src/components/AppShell.tsx","frontend/src/index.css"]
---

# Summary (home) and app shell

Scope: the Summary route (`/`) and the app shell (phone bottom bar, desktop sidebar), plus the
global tokens every other screen inherits. Mode: Operate.

Audience and job: see PRODUCT.md. On this surface: know within seconds whether the month is going
better or worse than last month at the same day, by how much and why; then reach Transactions,
Budget and Reports in one tap.

Constraints: the verdict logic lives on `feat/summary-verdict` (pace averages, movers); the Summary
build waits for that merge. Tokens and shell ship first from `main`.

## Direction contract

THESIS: The month is a bus route. The screen says whether you run ahead of or behind last month's
schedule, in route-sign lettering, instead of the category's stat-card grid with a big number and a
donut.

OWN-WORLD: Enamelled bus-body ground (cool white by day, night-street navy in dark), deep ink
lettering, and four route colours (route red, mango, route green, ultramarine) used as real route
bands: one per bottom-bar tab, one per category, never as page tints. Condensed sign-painter caps
(Barlow Condensed) for figures and headings, Barlow for reading. Hairline-bordered panels, no
shadows, 6-8px radii like painted signboards.

STORY: The visitor reads the verdict band, sees today's stop on the month's route against last
month's dashed route, checks the three categories that moved most with their difference against
usual, and taps into Budget or Reports from the bar.

FIRST VIEWPORT: Phone 390x844: month and coverage line; full-width ink destination band with the
verdict in large condensed caps and one plain-language line under it; the month route (cumulative
spending, last month dashed, stops at card cut-off and payday, a HOY marker); the three movers as
rows each led by its category route chip and ending in a signed difference. Bottom bar: Summary,
Transactions, Budget, Reports, More, each tab owning its route colour as a top band when active.

FORM: Ruta de guagua (Dominican hand-lettered public buses and route cars), position 6 of the
ordered grounded list; seed:bbfa84624b148b3a. Raises: fixed category identity on every screen;
the month route owns the first viewport; first-class night theme; a route colour per tab; every
row carries its difference against usual.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
