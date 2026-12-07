# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two audiences carry equal weight in design decisions:

- **The owner and their household**, daily, mostly on a phone (installed PWA). They know every
  screen and want a fast answer to "is this month going well?" plus quick chores: confirm a cash
  expense, settle a shared debt, check what is still pending from the bank.
- **People in the Dominican Republic arriving through the public demo or the hosted alpha**
  (`demo.michelito.app`, `michelito.app`). First visit, no prior context, made-up or freshly
  imported data. They have to understand what they are looking at without a tour.

## Product Purpose

Michelito turns Dominican bank statements, card alerts and cash entries into a clear picture of
where the money goes, in DOP and USD. Success is a user who opens the app and knows within a few
seconds whether the month is going better or worse than the last one, and why.

## Positioning

What a generic finance app cannot truthfully claim:

1. **Built for Dominican banks.** Reads Popular, BHD and Banreservas statements (credit cards,
   savings and checking) and Popular's purchase alerts; amounts live in DOP and USD side by side.
2. **"Am I doing OK this month?" at a glance.** Spending to date is compared with the previous
   month at the same day (and the three-month average), with a pace curve and the categories that
   changed most, instead of a raw total.
3. **Shared expenses built in.** Splitwise-style groups for the household and trips, tied to the
   real transactions.

## Operating Context

- Statements arrive by Gmail or upload; parsing is deterministic and a statement is stored only if
  its transactions add up to the totals the bank prints. Between statements, purchase alerts give
  provisional transactions.
- The month is the unit of work: month picker and swipe, a coverage indicator for which accounts
  already have their statement for the month.
- Usage moments: a quick phone check during the day; a longer desktop session to review, categorize
  and compare months.
- Hosting: self-hosted single-user mode, a hosted alpha with per-account encrypted databases, and a
  public demo where each visitor gets a 24-hour copy of a made-up person's data.

## Capabilities and Constraints

- Summary (monthly verdict), Transactions, Budget and reserves, Reports, Shared, Investments,
  Recurring, Installments, Cash box, Review queue, Categories and Tags, Import, Log, Settings.
- Decided information architecture: phone bottom bar = Summary, Transactions, Budget, Reports,
  More. Reports is organized as tabs Compare (default), Trends, Breakdown, Net worth, answering
  "what changed in my spending?".
- Privacy is a hard constraint: no AI or third-party services touch bank data; real figures or
  names never appear in docs, fixtures or screenshots.
- The UI is Spanish only (catalogs under `frontend/src/i18n/es/`); the codebase and docs are English.
- Stack: React 19, Vite, Tailwind CSS v4, shadcn/ui on Base UI, TanStack Query; FastAPI and SQLite
  behind it. Open source under AGPL-3.0.

## Brand Commitments

- Name: **Michelito**. Domain `michelito.app`.
- Voice: close and Dominican, a companion rather than a bank. The current copy already shows it,
  for example:
  <!-- spanish-data: begin -->
  «¿Pagaste Limpieza?», «¿Rosa te pagó? Te debe en «Viaje a la playa»».
  <!-- spanish-data: end -->
  Plain words over accounting jargon.

## Evidence on Hand

- The public demo's generated dataset (`src/michelito/demo/generate.py`): a made-up person with
  24 months of activity. Use it for every screenshot and mock.
- No testimonials, user counts or press exist. Do not invent them.

## Product Principles

1. **Verdict before inventory.** Every screen leads with the answer (going better or worse, by
   how much, because of what) and puts the lists after it.
2. **Honest numbers.** Never alarm or reassure with an incomplete month: compare at the same day,
   account for income that has not arrived yet, and say which accounts are still unconfirmed.
3. **Talk like a person from here.** Dominican Spanish, short sentences, no internal terms
   (statement coverage, medians, CLI commands) on the surface.
4. **Phone first, desktop deeper.** The phone answers in seconds; the desktop adds room for review
   and comparison, never different concepts.
5. **First visit and daily use both work.** A stranger in the demo understands it without a tour;
   the owner is never slowed down by explanations they no longer need.

## Accessibility & Inclusion

- Text no smaller than 12px for labels; meaning never carried by color alone (the up/down pair
  must also use sign or arrow).
- Touch targets of at least 44px (already the norm in the app).
- A dark theme is expected: the app is opened at night as a PWA.
