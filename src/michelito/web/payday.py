"""The pay in the Summary and «Es mi salario» in a transaction's sheet (`analysis.payday`).

The pays are the person's income in «Salario», from every account (the salary may land in an
account the Summary's filter leaves out), converted to RD$ with the month's rate; a US$ deposit
with no rate is left out.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from michelito.analysis import categories, payday, rates
from michelito.analysis.payday import Pay, Payday
from michelito.analysis.rates import Rate
from michelito.analysis.spending import Movement
from michelito.web import home


def is_eligible(movement: Movement) -> bool:
    """Only income in «Salario» can be the salary."""
    return movement.ref == categories.SALARY and movement.amount < 0


def pays(flow: Sequence[Movement], by_month: Mapping[str, Rate]) -> list[Pay]:
    found = []
    for movement in flow:
        if not is_eligible(movement):
            continue
        rate = rates.rate_for(by_month, movement.month)
        amount = rates.to_dop(-movement.amount, movement.currency, rate)
        if amount is not None:
            found.append(Pay(movement.fingerprint, movement.day, amount))
    return found


def detect(
    flow: Sequence[Movement], by_month: Mapping[str, Rate], marks: Mapping[str, bool], today: date
) -> Payday | None:
    return payday.detect(pays(flow, by_month), marks, today)


@dataclass(frozen=True)
class NextPay:
    """The next pay as the Summary shows it."""

    found: Payday
    days_until: int  # from today; 0: today is the day; negative: late
    in_month: bool  # it falls in the month on screen, which is the month in progress
    per_day: Decimal | None  # the room left over the days until it; None: not in the month,
    # no room left, or the pay is today


def next_pay(
    found: Payday | None, room: home.Room | None, month: str, today: date
) -> NextPay | None:
    """None without a pay. The per-day figure only when the pay falls in the month in progress
    (a pay next month would divide this month's room by next month's days)."""
    if found is None:
        return None
    days_until = (found.next_day - today).days
    current = f"{today.year:04d}-{today.month:02d}"
    in_month = month == current and found.next_day.isoformat()[:7] == current
    per_day = None
    if in_month and room is not None and room.left > 0 and days_until > 0:
        per_day = room.left / days_until
    return NextPay(found, days_until, in_month, per_day)
