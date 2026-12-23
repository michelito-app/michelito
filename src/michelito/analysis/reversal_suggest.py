""" "Was it reversed?" (`.superpowers/sdd/manual-reversal.md`, decision 4): a provisional charge
followed shortly by another charge of the same merchant with another amount, the way a merchant
reverses a purchase and charges it again corrected (often with no reversal alert).

The earlier one is a provisional the caller passes (undecided: neither kept nor reversed). The
later one is any counted movement of the same account, currency and direction whose merchant
passes `live_near.similar`, dated 0 to `DAYS_AFTER` days after, with a different amount (an
equal one is the duplicate check's, `review`). On the same day, a provisional is "later" only if
its alert arrived after (a higher alert id), so two alerts never ask about each other. Several
later ones: the closest in time wins, then the first loaded.

A merchant charged often (`FREQUENT` charges or more in the `FREQUENT_DAYS` before, a ride app
say) charges several different amounts the same day as a matter of course: it is asked only when
the later amount is almost the same (`ALMOST_EQUAL`), the way a corrected charge looks.

A merchant the user already answered "No, two purchases" about `ANSWERS` times is not asked again:
they buy there often enough. Only the very same merchant counts, not a `similar` one: a loose
match here would hide the question at another store. The answered ones still come out, so an
answer can be taken back (with fewer than `ANSWERS` left, it asks again). A charge that never
reaches the statement is still Unconfirmed.

Only charges: an income, an own transfer or a voucher's movement (`skip`) never asks nor answers,
a "reversal" of those is a different thing.

Pure: the caller builds the Review item and leaves out the reviewed ones ("No, two purchases").
"""

from __future__ import annotations

from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from michelito.analysis import live_near, live_store
from michelito.analysis.spending import Movement

DAYS_AFTER = 2  # the later charge comes at most this many days after (48 h)
FREQUENT = 5  # charges of the merchant in the days before that make it "charged often"
FREQUENT_DAYS = 30
ALMOST_EQUAL = Decimal("0.05")  # at most this share of the larger amount apart
ANSWERS = 2  # "No, two purchases" answers at a merchant that stop the question there


@dataclass(frozen=True)
class Suggestion:
    """The later charge that makes the provisional look reversed (amount in cents, positive)."""

    other_fingerprint: str
    other_day: date
    other_amount_cents: int
    currency: str
    merchant: str


def _signed(move: Movement) -> Decimal:
    """What the statement or alert says (a shared expense counts only part of it)."""
    return move.gross if move.gross is not None else move.amount


def _after(first: Movement, other: Movement) -> bool:
    offset = (other.day - first.day).days
    if offset == 0 and other.provisional:
        first_id = live_store.alert_id(first.fingerprint)
        other_id = live_store.alert_id(other.fingerprint)
        return first_id is not None and other_id is not None and other_id > first_id
    return 0 <= offset <= DAYS_AFTER


def _later(first: Movement, other: Movement) -> bool:
    amount, other_amount = _signed(first), _signed(other)
    return (
        other.fingerprint != first.fingerprint
        and other.kind == "expense"
        and other.account == first.account
        and other.currency == first.currency
        and (amount > 0) == (other_amount > 0)
        and other_amount != 0
        and abs(other_amount) != abs(amount)
        and _after(first, other)
        and live_near.similar(first.description, other.description)
    )


def _often(first: Movement, movements: Sequence[Movement], skip: Collection[str]) -> bool:
    """The merchant charged at least `FREQUENT` times, in `first`'s currency and on any card, in
    the `FREQUENT_DAYS` before `first` (a voucher's movements in `skip` are not charges)."""
    count = 0
    for move in movements:
        offset = (first.day - move.day).days
        if (
            0 < offset <= FREQUENT_DAYS
            and move.kind == "expense"
            and move.currency == first.currency
            and move.fingerprint not in skip
            and _signed(move) > 0
            and live_near.similar(first.description, move.description)
        ):
            count += 1
            if count >= FREQUENT:
                return True
    return False


def _settled(first: Movement, answers: Sequence[Movement]) -> bool:
    """The user already said "two purchases" `ANSWERS` times at `first`'s merchant."""
    merchant = first.merchant.casefold()
    return sum(move.merchant.casefold() == merchant for move in answers) >= ANSWERS


def _almost_equal(first: Movement, other: Movement) -> bool:
    amount, other_amount = abs(_signed(first)), abs(_signed(other))
    return abs(amount - other_amount) <= ALMOST_EQUAL * max(amount, other_amount)


def find(
    provisionals: Iterable[Movement],
    movements: Sequence[Movement],
    skip: Collection[str] = frozenset(),
    answered: Collection[str] = frozenset(),
) -> dict[str, Suggestion]:
    """Earlier provisional's fingerprint -> the later charge (see the module). `provisionals`:
    the undecided provisionals to ask about; `movements`: every counted movement; `skip`: the
    fingerprints that are not charges to reverse (a voucher's movements); `answered`: the ones the
    user already said are two purchases."""
    answers = [m for m in movements if m.fingerprint in answered]
    found: dict[str, Suggestion] = {}
    for first in provisionals:
        if (
            not first.provisional
            or first.kind != "expense"
            or first.fingerprint in skip
            or _signed(first) <= 0
        ):
            continue
        later = [m for m in movements if m.fingerprint not in skip and _later(first, m)]
        if later and _often(first, movements, skip):
            later = [m for m in later if _almost_equal(first, m)]
        if not later or (first.fingerprint not in answered and _settled(first, answers)):
            continue
        best = min(later, key=lambda m: (m.day - first.day).days)
        found[first.fingerprint] = Suggestion(
            other_fingerprint=best.fingerprint,
            other_day=best.day,
            other_amount_cents=int(abs(_signed(best)) * 100),
            currency=best.currency,
            merchant=best.merchant,
        )
    return found
