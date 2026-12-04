"""What there is to tell an account today: the notification collectors (hosted mode).

Pure rules: each collector takes plain inputs (`hosted.notify_load` reads them from the
account's database) and "today" in the person's zone, and returns `Item`s. An item never carries
an amount or a merchant: a kind, which sentence it is (`what`), an account's label and a date.
Its `key` is what the sent log remembers (`hosted.notify_store`), so the same thing is never
told twice; the collectors themselves know nothing about what was already sent.

- `card_due_items`: a card's latest statement owes something and prints a due date. The `first`
  reminder from `FIRST_DAYS` days before, the `last` one the day before (and on the due day
  itself, in case that run was missed). None once a payment dated after the cut-off is in the
  data or the person said they already paid that statement.
- `statement_items`: a statement arrived, or a forwarded one did not square.
- `review_items`: entries waiting in Review.
- `upcoming_items`: recurring charges, installments and loan payments in the next days.
"""

from __future__ import annotations

import calendar
import hashlib
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

Kind = Literal["card_due", "statement", "review", "upcoming"]
KINDS: tuple[Kind, ...] = ("card_due", "statement", "review", "upcoming")
DEFAULT_ON: frozenset[str] = frozenset({"card_due"})
FIRST_DAYS = 5  # the first card reminder: this many days before the due date
LAST_DAYS = 1  # the last one: the day before
STATEMENT_DAYS = 7  # a statement older than this is no longer news
UPCOMING_DAYS = 3  # how far ahead a payment counts as upcoming
MAX_STEPS = 240  # months stepped at most when estimating a next charge
Source = Literal["recurring", "installment", "loan"]


@dataclass(frozen=True)
class Card:
    """A credit card's latest statement."""

    account_id: int  # `accounts.id` in the account's own database
    label: str
    cut_off: date
    due_date: date | None
    owes: bool  # some currency closed with a balance to pay


@dataclass(frozen=True)
class Payment:
    """A payment to a card that the data shows."""

    account_id: int
    day: date


@dataclass(frozen=True)
class Arrival:
    """A statement that was stored."""

    document_id: int
    label: str
    period_end: date
    day: date  # when it was stored (the person's zone)


@dataclass(frozen=True)
class Failure:
    """A forwarded statement that did not square."""

    ref: str
    day: date


@dataclass(frozen=True)
class Upcoming:
    """A payment expected on `day`. `ref` tells occurrences apart; it is never shown."""

    source: Source
    ref: str
    day: date


@dataclass(frozen=True)
class Item:
    kind: Kind
    key: str  # unique within the kind; what the sent log keeps
    what: str  # which sentence (`hosted.notify_email`)
    label: str = ""
    day: date | None = None
    account_id: int | None = None  # card reminders: the card ("I already paid")


def card_due_items(
    cards: Iterable[Card],
    payments: Iterable[Payment],
    paid: Collection[tuple[int, date]],
    today: date,
) -> list[Item]:
    """`paid`: the (card, due date) pairs the person marked as already paid."""
    seen: dict[int, date] = {}
    for payment in payments:
        seen[payment.account_id] = max(payment.day, seen.get(payment.account_id, payment.day))
    found = []
    for card in cards:
        due = card.due_date
        if due is None or not card.owes or (card.account_id, due) in paid:
            continue
        latest = seen.get(card.account_id)
        if latest is not None and latest > card.cut_off:
            continue
        left = (due - today).days
        if LAST_DAYS < left <= FIRST_DAYS:
            what = "first"
        elif 0 <= left <= LAST_DAYS:
            what = "last"
        else:
            continue
        key = f"{what}:{card.account_id}:{due.isoformat()}"
        found.append(Item("card_due", key, what, card.label, due, card.account_id))
    return sorted(found, key=lambda item: (item.day or today, item.account_id or 0))


def statement_items(
    arrivals: Iterable[Arrival], failures: Iterable[Failure], since: date | None, today: date
) -> list[Item]:
    """`since`: the day the person turned the kind on; nothing older is news to them."""
    oldest = today - timedelta(days=STATEMENT_DAYS)
    start = oldest if since is None else max(since, oldest)
    found = [
        Item("statement", f"arrived:{a.document_id}", "arrived", a.label, a.period_end)
        for a in sorted(arrivals, key=lambda a: (a.day, a.document_id))
        if a.day >= start
    ]
    found += [
        Item("statement", f"failed:{f.ref}", "failed")
        for f in sorted(failures, key=lambda f: (f.day, f.ref))
        if f.day >= start
    ]
    return found


def review_items(keys: Iterable[str]) -> list[Item]:
    """One item per pending Review entry (`keys`: its kind and fingerprint)."""
    return [Item("review", key, "review") for key in dict.fromkeys(keys)]


def upcoming_items(
    entries: Iterable[Upcoming], today: date, days: int = UPCOMING_DAYS
) -> list[Item]:
    limit = today + timedelta(days=days)
    found = []
    for entry in sorted(entries, key=lambda e: (e.day, e.source, e.ref)):
        if today <= entry.day <= limit:
            digest = hashlib.sha256(f"{entry.source}\0{entry.ref}".encode()).hexdigest()[:16]
            key = f"{entry.source}:{digest}:{entry.day.isoformat()}"
            found.append(Item("upcoming", key, entry.source, day=entry.day))
    return found


def _month_end(year: int, month: int) -> int:
    return calendar.monthrange(year, month)[1]


def _typical_day(first_day: date, last_day: date) -> int:
    """The day of the month it usually charges: the last charge's, unless that one fell on the
    end of a short month and the series started on a later day."""
    ends_month = last_day.day == _month_end(last_day.year, last_day.month)
    return first_day.day if ends_month and first_day.day > last_day.day else last_day.day


def next_charge_day(first_day: date, last_day: date, cadence: str, today: date) -> date:
    """The next charge of a recurring series, estimated as the Home screen does: the last one
    plus a month (or a year) on its typical day, as many times as needed not to fall before
    today."""
    day = _typical_day(first_day, last_day)
    step = 12 if cadence == "yearly" else 1
    at = last_day.year * 12 + last_day.month - 1
    candidate = last_day
    for _ in range(MAX_STEPS):
        at += step
        year, month = divmod(at, 12)
        candidate = date(year, month + 1, min(day, _month_end(year, month + 1)))
        if candidate >= today:
            break
    return candidate


def enabled(kind: str, chosen: dict[str, bool]) -> bool:
    """Whether the kind is on: the person's choice, else the default."""
    return chosen.get(kind, kind in DEFAULT_ON)


def by_kind(items: Sequence[Item]) -> dict[str, list[Item]]:
    grouped: dict[str, list[Item]] = {}
    for item in items:
        grouped.setdefault(item.kind, []).append(item)
    return grouped
