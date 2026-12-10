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

Constraints: the logo stays exactly as it is. The Summary and the shell move to the new system
first; other screens follow one by one. The data for "left to spend", "what is coming" and "since
your last visit" comes from the backend (see `.superpowers/sdd/calm-redesign.md`).

## Direction contract

THESIS: Michelito opens with a sentence, not a dashboard. One calm line says how the month is going
against the reference and what was left out of the comparison; under it, the few things that need
the person today.

OWN-WORLD: Soft green-grey ground, white cards with 16px corners and a soft shadow, deep green-black
ink, one teal accent, Lato in sentence case with a 900 headline, soft status pills that always carry
words. Calm, mainstream finance references (Monarch Money first; YNAB's status pills; Quicken
Simplifi's "left" and "coming"). No transport metaphor, no saturated fills, no condensed capitals.

STORY: The visitor reads the sentence, sees this month against the reference as two bars and what is
left per day, checks what is coming this week, sees what arrived since the last visit, and clears
"your turn" with one tap per item.

FIRST VIEWPORT: Phone 390x844: logo, month control and add button; the headline sentence with its
explanation; the two-bar comparison; the "left to spend" line; the "What is coming" card with three
date tiles; the "Since yesterday" card; the top of "Your turn". Bottom bar: Summary, Transactions,
Budget, Reports, More, the active one in teal.

FORM: Pinned by the owner from references and three rounds of comps (`.impeccable/mocks/summary-calma`);
seed: none (pinned). Raises: a sentence headline on every main screen; one accent; status in pills
with words; one "your turn" queue instead of scattered panels.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, and DESIGN.md matching what shipped.
