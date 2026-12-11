"""What the Summary opens with: how much room the month has left, the cards about to fall due
and what arrived since the last visit. Pure: the routes (`home_routes`) read the data."""

from __future__ import annotations

from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from michelito.analysis.budget import Totals
from michelito.analysis.rates import Rate, rate_for, to_dop
from michelito.analysis.spending import Movement
from michelito.web.accounts import AccountView
from michelito.web.pace import Pace

Basis = Literal["budget", "usual"]
DUE_AHEAD_DAYS = 14  # a card shows from this many days before its due date
DUE_BEHIND_DAYS = 7  # and stays this many days after it, while nothing says it was paid
_ZERO = Decimal(0)


@dataclass(frozen=True)
class Room:
    """How much the month can still spend to end where its reference ends. One-off expenses
    are left out of both sides, as in the pace."""

    basis: Basis
    # RD$: the sum of the budget's caps, or what is usual for the whole month (the mean whole
    # total of the months the pace averages)
    reference: Decimal
    spent: Decimal  # RD$ so far, measured the way the reference is
    left: Decimal  # reference - spent; negative: already past it
    days_left: int  # days of the month after today
    per_day: Decimal | None  # `left` over the days left; None when there is no room or no day
    set_aside: Decimal  # RD$ of this month's one-off expenses, which the figures leave out


def room(pace: Pace, budget: Totals | None) -> Room | None:
    """The room left in `pace.month`; None when it is not the month in progress or there is
    nothing to measure it against (no budget, and no earlier month wholly on record)."""
    if pace.finished or pace.through_day == 0:
        return None
    if budget is not None and budget.cap > 0:
        basis: Basis = "budget"
        reference, spent = budget.cap, budget.spent
    elif pace.average_whole is not None and pace.average_whole > 0:
        basis = "usual"
        reference, spent = pace.average_whole, pace.current[-1]
    else:
        return None
    left = reference - spent
    days_left = pace.days_in_month - pace.through_day
    return Room(
        basis=basis,
        reference=reference,
        spent=spent,
        left=left,
        days_left=days_left,
        per_day=left / days_left if left > 0 and days_left > 0 else None,
        set_aside=sum((o.amount for o in pace.one_offs), _ZERO),
    )


@dataclass(frozen=True)
class CardDue:
    """A card with a balance to pay whose due date is near, and nothing saying it was paid."""

    key: str
    label: str
    due_date: date
    days_left: int  # negative: the due date passed
    amounts: list[tuple[str, Decimal]]  # closing balance by currency, DOP first
    minimums: list[tuple[str, Decimal]]


def cards_due(
    views: Iterable[AccountView],
    paid_after: Mapping[str, date],
    marked: Collection[tuple[str, date]],
    today: date,
    selected: Collection[str] | None = None,
) -> list[CardDue]:
    """`paid_after`: per card, the day of the latest payment the data shows. `marked`: the
    (card, due date) pairs the person said they already paid. A payment dated after the
    statement's cut-off settles the card for this list (it may have been a partial one: the
    next statement tells, and the Accounts screen shows it)."""
    found = []
    for view in views:
        due = view.to_pay
        if due is None or not view.latest or (selected is not None and view.key not in selected):
            continue
        left = (due.due_date - today).days
        if not -DUE_BEHIND_DAYS <= left <= DUE_AHEAD_DAYS:
            continue
        payment = paid_after.get(view.key)
        if (view.key, due.due_date) in marked or (
            payment is not None and payment > view.latest[0].period_end
        ):
            continue
        found.append(CardDue(view.key, view.label, due.due_date, left, due.amounts, due.minimums))
    return sorted(found, key=lambda card: (card.due_date, card.key))


@dataclass(frozen=True)
class Arrival:
    fingerprint: str
    day: date
    merchant: str
    amount: Decimal  # RD$


@dataclass(frozen=True)
class Since:
    """The expenses the Summary has not shown yet."""

    visited_at: datetime | None  # None: first visit, nothing to compare with
    count: int
    total: Decimal  # RD$
    largest: Arrival | None
    fingerprints: list[str]  # every one, the newest day first


def since(
    movements: Iterable[Movement],
    rates: Mapping[str, Rate],
    seen: Collection[str],
    visited_at: datetime | None,
    selected: Collection[str] | None = None,
) -> Since:
    """Expenses whose fingerprint the Summary has not shown (US$ without a rate is left out, as
    everywhere). Before the first visit there is nothing to call new."""
    if visited_at is None:
        return Since(None, 0, _ZERO, None, [])
    fresh = []
    for move in movements:
        if move.kind != "expense" or move.amount <= 0 or not move.fingerprint:
            continue
        if move.fingerprint in seen or (selected is not None and move.account not in selected):
            continue
        dop = to_dop(move.amount, move.currency, rate_for(rates, move.month))
        if dop is not None:
            fresh.append(Arrival(move.fingerprint, move.day, move.merchant, dop))
    fresh.sort(key=lambda a: (-a.day.toordinal(), a.fingerprint))
    return Since(
        visited_at=visited_at,
        count=len(fresh),
        total=sum((a.amount for a in fresh), _ZERO),
        largest=max(fresh, key=lambda a: (a.amount, a.fingerprint), default=None),
        fingerprints=[a.fingerprint for a in fresh],
    )


def latest_payments(payments: Iterable[tuple[str, date]]) -> dict[str, date]:
    """The latest payment day per card key."""
    found: dict[str, date] = {}
    for key, day in payments:
        found[key] = max(day, found.get(key, day))
    return found


def payments_since(today: date) -> date:
    """How far back a payment can matter: before the oldest statement still in the list."""
    return today - timedelta(days=DUE_BEHIND_DAYS + 62)
