"""Feature discovery: which feature cards the person's own data fires, in priority order.

`CARDS` is the queue: the Summary shows the first one still in it. A card fires only while the
person does not use its feature yet (a newcomer is who it teaches), from a signal Michelito
already computes:

- installments: no plans, and recent card charges look like installments ("CUOTA 3/12").
- recurring: no recurring marks, and recurring charges are active.
- shared: no groups, and expenses look shared (what Shared itself suggests when empty).
- one_off: nothing marked as a one-off, and the latest `ONE_OFF_MONTHS` months have one-off
  suggestions (newest month first).
- investments: no investments, and large transfers to third parties leave a bank account
  (`investments.LARGE_CONTRIBUTION_DOP` or more), or credits are categorized as investment
  returns.
- reserves: no reserves, and reserve suggestions stand.
- budget: no budget caps, and at least `BUDGET_MONTHS` complete months.

A card in state opened or dismissed (`analysis.discovery_store`) leaves the queue and is not
computed. `INTROS` are the 13 section intros (every section but Settings and Import): they only
have a state. Pure: `discovery_routes` loads the `Context`.
"""

from __future__ import annotations

from collections.abc import Callable, Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal

from michelito.analysis import categories, discovery_store, investments, ledger_suggest, one_offs
from michelito.analysis.accounts import BANK_KINDS
from michelito.analysis.links import Links
from michelito.analysis.rates import rate_for, to_dop
from michelito.analysis.spending import Movement
from michelito.web import budget as budget_view
from michelito.web import recurring as recurring_view

CARDS = ("installments", "recurring", "shared", "one_off", "investments", "reserves", "budget")
SECTIONS = (
    "summary",
    "transactions",
    "accounts",
    "budget",
    "categories",
    "installments",
    "investments",
    "log",
    "pending",
    "recurring",
    "reports",
    "shared",
    "tags",
)
INTROS = tuple(f"intro:{section}" for section in SECTIONS)
IDS = (*CARDS, *INTROS)
RECENT_DAYS = 92  # how far back an installment charge counts (about three statements)
BUDGET_MONTHS = 3
ONE_OFF_MONTHS = 3  # the latest months with expenses where a one-off counts
CREDIT_CARD = "credit_card"


@dataclass(frozen=True)
class Card:
    id: str
    count: int
    amount_dop: Decimal | None = None
    target: str | None = None  # where "See" lands: a fingerprint or a recurring series key


@dataclass(frozen=True)
class Context:
    """What the detectors read (already loaded); `budget` carries the flow, accounts, rates,
    today, recurring marks, caps and reserves."""

    budget: budget_view.Inputs
    links: Links
    has_plans: bool
    planned: Collection[str]  # fingerprints already in an installment plan
    has_groups: bool
    one_off_dismissed: Collection[str]


def all_gone(states: Mapping[str, str]) -> bool:
    """Whether every card was already opened or dismissed, so no detector needs to run."""
    return all(states.get(card_id) in discovery_store.GONE for card_id in CARDS)


def queue(ctx: Context, states: Mapping[str, str]) -> list[Card]:
    """The cards that fire, in priority order, minus the ones opened or dismissed."""
    found = []
    for card_id in CARDS:
        if states.get(card_id) in discovery_store.GONE:
            continue
        card = _DETECTORS[card_id](ctx)
        if card is not None:
            found.append(card)
    return found


def _newest_first(moves: Iterable[Movement]) -> list[Movement]:
    return sorted(moves, key=lambda m: (m.day, m.fingerprint), reverse=True)


def _from_moves(
    card_id: str, moves: Iterable[Movement], ctx: Context, *, in_order: bool = False
) -> Card | None:
    """A card about these movements; the target is the newest one, or the first one with
    `in_order` (the movements already come in the order their destination shows)."""
    ranked = list(moves) if in_order else _newest_first(moves)
    if not ranked:
        return None
    rates = ctx.budget.rates
    values = [to_dop(abs(m.amount), m.currency, rate_for(rates, m.month)) for m in ranked]
    total = sum((v for v in values if v is not None), Decimal(0))
    return Card(card_id, len(ranked), total, ranked[0].fingerprint)


def _installments(ctx: Context) -> Card | None:
    if ctx.has_plans:
        return None
    flow = ctx.budget.flow
    if not flow:
        return None
    cards = {a.key for a in ctx.budget.accounts if a.kind == CREDIT_CARD}
    since = max(m.day for m in flow) - timedelta(days=RECENT_DAYS)
    found = (
        m
        for m in flow
        if m.account in cards
        and m.amount > 0
        and m.day >= since
        and m.fingerprint not in ctx.planned
        and one_offs.is_installment(m.description)
    )
    return _from_moves("installments", found, ctx)


def _expenses(ctx: Context) -> list[Movement]:
    return [m for m in ctx.budget.flow if m.kind == "expense"]


def _recurring(ctx: Context) -> Card | None:
    if ctx.budget.marks:
        return None
    # As the Recurring screen does: a plan's installments are not a recurring series.
    expenses = [m for m in _expenses(ctx) if m.fingerprint not in ctx.planned]
    if not expenses:
        return None
    found = recurring_view.build_overview(
        expenses,
        {},
        ctx.budget.rates,
        None,
        as_of=max(m.day for m in expenses),
        unions=ctx.budget.unions,
    )
    active = [i for i in found.items if i.status == "active"]
    if not active:
        return None
    top = max(active, key=lambda i: (i.monthly_dop or Decimal(0), i.merchant))
    total = sum((i.monthly_dop or Decimal(0) for i in active), Decimal(0))
    return Card("recurring", len(active), total, top.merchant)


def _shared(ctx: Context) -> Card | None:
    if ctx.has_groups:
        return None
    found = ledger_suggest.empty_suggestions(
        ctx.budget.flow, ctx.links, ctx.budget.today, ctx.budget.rates
    )
    # In the order Shared lists them, so "See" lands on the first one it shows.
    return _from_moves("shared", found, ctx, in_order=True)


def _one_off(ctx: Context) -> Card | None:
    expenses = _expenses(ctx)
    if not expenses or any(m.one_off for m in ctx.budget.flow):
        return None
    latest = sorted({m.month for m in expenses}, reverse=True)[:ONE_OFF_MONTHS]
    found = [
        suggestion
        for month in latest
        for suggestion in one_offs.suggest(
            ctx.budget.flow,
            month,
            rate_for_month=lambda m: rate_for(ctx.budget.rates, m),
            dismissed=ctx.one_off_dismissed,
            marks=ctx.budget.marks,
            unions=ctx.budget.unions,
        )
    ]
    if not found:
        return None
    total = sum((s.amount_dop for s in found), Decimal(0))
    return Card("one_off", len(found), total, found[0].fingerprint)


def _investments(ctx: Context) -> Card | None:
    """Large unlinked transfers to third parties from a bank account (they may be
    contributions; card payments, own transfers and loans never are) and credits categorized as
    investment returns. "See" lands on the newest transfer: an investment starts from one."""
    if ctx.links.investments:
        return None
    flow = ctx.budget.flow
    banks = {a.key for a in ctx.budget.accounts if a.kind in BANK_KINDS}
    transfers = _newest_first(
        m
        for m in flow
        if m.account in banks
        and m.kind == "transfer"
        and investments.is_contribution_candidate(m, ctx.links)
        and (to_dop(m.amount, m.currency, rate_for(ctx.budget.rates, m.month)) or Decimal(0))
        >= investments.LARGE_CONTRIBUTION_DOP
    )
    returns = _newest_first(
        m for m in flow if m.amount < 0 and m.ref == categories.INVESTMENT_RETURN
    )
    return _from_moves("investments", [*transfers, *returns], ctx, in_order=True)


def _reserves(ctx: Context) -> Card | None:
    if ctx.budget.reserves:
        return None
    found = budget_view.suggestions(ctx.budget)
    if not found:
        return None
    return Card("reserves", len(found), sum((s.amount for s in found), Decimal(0)))


def _budget(ctx: Context) -> Card | None:
    if ctx.budget.caps:
        return None
    complete = budget_view.complete_months(ctx.budget)
    return Card("budget", len(complete)) if len(complete) >= BUDGET_MONTHS else None


_DETECTORS: Mapping[str, Callable[[Context], Card | None]] = {
    "installments": _installments,
    "recurring": _recurring,
    "shared": _shared,
    "one_off": _one_off,
    "investments": _investments,
    "reserves": _reserves,
    "budget": _budget,
}
