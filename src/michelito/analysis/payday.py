"""The person's pay: a series of salary deposits on a similar day with a similar amount.

A salary is not just any income booked as «Salario»: crypto sales or a bonus can land there too.
The series is what arrives on about the same day of the month (within `DAY_SPREAD` days) for
about the same amount (within `AMOUNT_SPREAD`), at least `MIN_PAYS` times in the last
`WINDOW_DAYS` days. One series is a monthly pay; two are a pay twice a month (the 15th and the
30th). The person corrects it by hand (`salary_marks`): a deposit turned off never counts, one
turned on always does (whatever its amount), and two of them are already a series.

The next pay is the first expected day that none of its own pays has settled yet (a pay
`PAID_WINDOW` days around it: one that came early). An expected day up to `PAID_WINDOW` days
past still counts: the pay is late (`next_day` before today). Days of the month go round (a pay
on the 30th that once came on the 1st is the same pay), and a day past a month's end falls on
its last day. Pure logic: amounts already in RD$.
"""

from __future__ import annotations

import calendar
import statistics
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

DAY_SPREAD = 3  # days around the usual pay day that still count as it
AMOUNT_SPREAD = Decimal("0.2")  # share of the usual amount a pay may differ by
MIN_PAYS = 3  # pays that make a series
MIN_MARKED = 2  # pays turned on by hand that make a series on their own
WINDOW_DAYS = 200  # how far back the pays are looked at (about six months)
PAID_WINDOW = 5  # a pay this many days around an expected day settles it
MAX_SERIES = 2  # monthly, or twice a month
MONTHS_AHEAD = 3  # expected days looked at after today's month
MONTH_DAYS = 31  # days of the month go round: the 30th and the 1st are neighbours


@dataclass(frozen=True)
class Pay:
    """An income in «Salario», in RD$ (positive)."""

    fingerprint: str
    day: date
    amount: Decimal


@dataclass(frozen=True)
class Payday:
    days: tuple[int, ...]  # the usual day(s) of the month, in order
    amount: Decimal  # the usual pay (median), in RD$
    next_day: date
    last_day: date | None  # the latest pay received (the start of the current stretch)
    members: frozenset[str]  # fingerprints of the pays that make the series


def detect(pays: Sequence[Pay], marks: Mapping[str, bool], today: date) -> Payday | None:
    """The pay of `pays` (income in «Salario»); None without a series. `marks`: what the person
    said of a deposit (True: it is the salary; False: it is not)."""
    since = today - timedelta(days=WINDOW_DAYS)
    recent = [p for p in pays if since <= p.day <= today and marks.get(p.fingerprint) is not False]
    found = [s for group in _by_day(recent) for s in _series(group, marks)]
    slots = _slots(found)
    upcoming = []
    for slot in slots:
        own = [p for s in slot for p in s]
        expected = _next_day(_usual_day(slot[0]), own, today)
        if expected is not None:
            upcoming.append((expected, slot))
    if not upcoming:
        return None
    next_day, coming = min(upcoming, key=lambda pair: pair[0])
    members = [p for slot in slots for s in slot for p in s]
    return Payday(
        days=tuple(sorted(_usual_day(slot[0]) for slot in slots)),
        amount=sum((_median(s) for s in coming), Decimal(0)),
        next_day=next_day,
        last_day=max(p.day for p in members),
        members=frozenset(p.fingerprint for p in members),
    )


def _slots(found: Sequence[list[Pay]]) -> list[list[list[Pay]]]:
    """The series by pay day, biggest first: series a few days apart (a peso pay on the 29th
    and a dollar transfer on the 30th) arrive together and make one pay day; at most
    `MAX_SERIES` days."""
    slots: list[list[list[Pay]]] = []
    # Biggest first; on a tie, the larger pay (the main one) gives the day.
    for series in sorted(found, key=lambda s: (len(s), _median(s)), reverse=True):
        day = _usual_day(series)
        same = next((s for s in slots if _gap(_usual_day(s[0]), day) <= DAY_SPREAD), None)
        if same is not None:
            same.append(series)
        elif len(slots) < MAX_SERIES:
            slots.append([series])
    return slots


def _by_day(pays: Sequence[Pay]) -> list[list[Pay]]:
    """Pays grouped by day of the month: each group gathers the pays within `DAY_SPREAD` days of
    the busiest day left (so a stray deposit a few days off never splits a series)."""
    left = list(pays)
    groups: list[list[Pay]] = []
    while left:
        center = _busiest(left)
        group = [p for p in left if _gap(p.day.day, center) <= DAY_SPREAD]
        groups.append(group)
        left = _without(left, group)
    return groups


def _busiest(pays: Sequence[Pay]) -> int:
    """The day with the most pays near it, then the closest ones."""
    return max(range(1, MONTH_DAYS + 1), key=lambda day: _weight(pays, day))


def _weight(pays: Sequence[Pay], day: int) -> tuple[int, int]:
    near = [_gap(p.day.day, day) for p in pays if _gap(p.day.day, day) <= DAY_SPREAD]
    return len(near), -sum(near)


def _gap(one: int, other: int) -> int:
    """Days between two days of the month, going round (the 30th and the 1st: 2)."""
    apart = abs(one - other)
    return min(apart, MONTH_DAYS - apart)


def _offset(day: int, center: int) -> int:
    """`day` relative to `center`, going round: -15 to 15."""
    ahead = (day - center) % MONTH_DAYS
    return ahead - MONTH_DAYS if ahead > MONTH_DAYS // 2 else ahead


def _without(pays: Sequence[Pay], taken: Sequence[Pay]) -> list[Pay]:
    gone = {id(p) for p in taken}
    return [p for p in pays if id(p) not in gone]


def _median(pays: Sequence[Pay]) -> Decimal:
    return Decimal(statistics.median(p.amount for p in pays))


def _usual_day(pays: Sequence[Pay]) -> int:
    """The median day of the month, going round (30, 31, 1 and 2: the 31st)."""
    center = _busiest(pays)
    middle = Decimal(statistics.median(_offset(p.day.day, center) for p in pays))
    shift = int(middle.to_integral_value(rounding=ROUND_HALF_UP))
    return (center + shift - 1) % MONTH_DAYS + 1


def _series(group: Sequence[Pay], marks: Mapping[str, bool]) -> list[list[Pay]]:
    """The group's series: runs of pays with about the same amount (within `AMOUNT_SPREAD`),
    biggest first, each with at least `MIN_PAYS`. The pays turned on by hand join the biggest
    whatever their amount, and `MIN_MARKED` of them make a series on their own."""
    marked = [p for p in group if marks.get(p.fingerprint) is True]
    left = _without(group, marked)
    found: list[list[Pay]] = []
    if not left and len(marked) >= MIN_MARKED:
        return [marked]
    first = True
    while left:  # each run holds at least its anchor, so this ends
        run = _same_amount(left)
        left = _without(left, run)
        if first and marked:
            enough = len(run) + len(marked) >= MIN_PAYS or len(marked) >= MIN_MARKED
            run = [*run, *marked]
        else:
            enough = len(run) >= MIN_PAYS
        first = False
        if enough:
            found.append(run)
    return found


def _same_amount(pays: Sequence[Pay]) -> list[Pay]:
    """The biggest run of pays within `AMOUNT_SPREAD` of one of them (the newest on a tie)."""
    anchor = max(pays, key=lambda one: (len(_near(pays, one.amount)), one.day))
    return _near(pays, anchor.amount)


def _near(pays: Sequence[Pay], amount: Decimal) -> list[Pay]:
    return [p for p in pays if abs(p.amount - amount) <= amount * AMOUNT_SPREAD]


def _next_day(day: int, own: Sequence[Pay], today: date) -> date | None:
    """The first expected `day` from `PAID_WINDOW` days ago that none of `own` settled."""
    since = today - timedelta(days=PAID_WINDOW)
    for expected in _expected(day, since):
        if expected < since:
            continue
        if not any(abs((p.day - expected).days) <= PAID_WINDOW for p in own):
            return expected
    return None


def _expected(day: int, since: date) -> list[date]:
    found = []
    year, month = since.year, since.month
    for _ in range(MONTHS_AHEAD + 2):
        found.append(date(year, month, min(day, calendar.monthrange(year, month)[1])))
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return found
