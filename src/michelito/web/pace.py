"""The month's spending pace: cumulative spending per day against the previous month.

Feeds the Summary's "Month spending" card: the curve of this month (without one-off expenses)
against last month's, the comparison "up to today against last month up to the same day" (and
against the average of the months before), the same comparison per category and the one-off
expenses as dots on the curve. Same expenses and conversion as the Summary (`web.summary`):
calendar month by purchase date, everything in RD$, US$ without a rate left out; transfers,
investments and card payments are not expenses, so they never count here.
"""

from __future__ import annotations

import calendar
import re
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from michelito.analysis.accounts import AccountInfo
from michelito.analysis.rates import Rate, rate_for, to_dop
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web.summary import selection

_ZERO = Decimal(0)
# How many months before `month` "what is usual" averages (the Summary's pace and Reports'
# "average" reference alike): enough that one odd month does not move it much, recent enough to
# reflect how the person lives now.
AVERAGE_MONTHS = 6
# A month whose statements start within this many days of its 1st still counts as whole.
COVERAGE_SLACK_DAYS = 3
# What a month can be compared with besides another month (`YYYY-MM`): the month before, the
# average of the `AVERAGE_MONTHS` before and the same month a year earlier.
PREVIOUS, AVERAGE, LAST_YEAR = "previous", "average", "last_year"
REFERENCE_PATTERN = rf"^({PREVIOUS}|{AVERAGE}|{LAST_YEAR}|[1-9]\d{{3}}-(0[1-9]|1[0-2]))$"
_MONTH = re.compile(r"\d{4}-(0[1-9]|1[0-2])")


@dataclass(frozen=True)
class OneOff:
    """A one-off expense of the month: a dot on the curve that opens the transaction."""

    fingerprint: str
    day: date
    merchant: str
    amount: Decimal  # RD$


@dataclass(frozen=True)
class CategoryPace:
    """A category's spending without one-offs: this month against last month and against what
    is usual, both to the same day."""

    category: str  # display name
    current: Decimal  # RD$, up to `through_day`
    previous_same_day: Decimal  # RD$, last month up to the same day (whole once finished)
    # RD$, the mean of the months the pace averages up to the same day (whole months once
    # finished); None when there is no month to average.
    usual_same_day: Decimal | None = None


@dataclass(frozen=True)
class Pace:
    month: str
    previous_month: str
    # Days of `month` counted: up to today in the current month, all of them in a past month,
    # none in a future one.
    through_day: int
    days_in_month: int
    # Cumulative spending without one-off expenses, one value per day (day 1 first): this
    # month up to `through_day`, last month for all its days.
    current: list[Decimal]
    previous: list[Decimal]
    total_to_date: Decimal  # with one-off expenses and provisional ones, up to `through_day`
    # Last month without one-offs (and with them) up to the same day; once `month` is over, the
    # whole of last month (a finished month is compared month against month).
    previous_same_day: Decimal
    previous_same_day_total: Decimal
    one_offs: list[OneOff]
    finished: bool = False  # every day of `month` has happened
    # Mean spending without one-offs of the months before `month` up to the same day (whole
    # months once `month` is over): at most `AVERAGE_MONTHS`, none from before the first
    # expense on record. None (and zero months) when there is no month to average.
    average_same_day: Decimal | None = None
    average_months: int = 0
    # The same months' mean cumulative spending without one-offs, one value per day of `month`
    # (day 1 first); a shorter month holds its total on the days it lacks. Empty when there is
    # no month to average. Today's point is `average[through_day - 1]`; a month yet to start
    # (`through_day` 0) has no such point, only the whole curve to come.
    average: list[Decimal] = field(default_factory=list)
    # The same months' mean whole total without one-offs (each month all its days, whatever the
    # length of `month`); None when there is no month to average.
    average_whole: Decimal | None = None
    # Every category with spending this month, last month or the usual months, the largest change
    # against what is usual first (against last month when there is no month to average).
    categories: tuple[CategoryPace, ...] = ()
    # Last month is on record from its first days (`_whole`) and has expenses: only then is its
    # total something to measure this month against.
    previous_whole: bool = False


def previous_month(month: str) -> str:
    year, number = (int(part) for part in month.split("-"))
    return f"{year - 1:04d}-12" if number == 1 else f"{year:04d}-{number - 1:02d}"


def days_in(month: str) -> int:
    year, number = (int(part) for part in month.split("-"))
    return calendar.monthrange(year, number)[1]


def through_day(month: str, today: date) -> int:
    """How many days of `month` have happened by `today`."""
    current = f"{today.year:04d}-{today.month:02d}"
    if month < current:
        return days_in(month)
    return today.day if month == current else 0


def build_pace(
    movements: Iterable[Movement],
    accounts: Sequence[AccountInfo],
    rates: Mapping[str, Rate],
    month: str,
    today: date,
    selected: Collection[str] | None = None,
) -> Pace:
    """The pace of `month` up to `today` with the chosen accounts (None: all)."""
    chosen = selection(accounts, selected)
    before = previous_month(month)
    expenses = [
        m
        for m in movements
        if m.kind == "expense" and m.month <= month and (chosen is None or m.account in chosen)
    ]
    earlier = _months_before(month, AVERAGE_MONTHS)
    # What counts, as in the Summary: US$ without a rate is left out before anything else, so
    # a month whose only expenses have no rate is not a month on record.
    kept = _convert(expenses, rates)
    first = min((m.month for m, _ in kept), default=month)
    covered = _covered_from(accounts, chosen, [m for m, _ in kept])
    converted = [item for item in kept if item[0].month in (month, *earlier)]
    now = [(m, dop) for m, dop in converted if m.month == month]
    then = [(m, dop) for m, dop in converted if m.month == before]
    counted = through_day(month, today)
    finished = counted == days_in(month)

    def same_day_of(other: str) -> int:
        return days_in(other) if finished else min(counted, days_in(other))

    same_day = same_day_of(before)
    usual = [other for other in earlier if other >= first and _whole(other, covered)]
    averaged = [
        _up_to([item for item in converted if item[0].month == other], same_day_of(other), True)
        for other in usual
    ]
    curves = [
        _cumulative(
            [item for item in converted if item[0].month == other], days_in(other), regular=True
        )
        for other in usual
    ]
    previous = _cumulative(then, days_in(before), regular=True)
    one_offs = [
        OneOff(m.fingerprint, m.day, m.merchant, dop)
        for m, dop in sorted(now, key=lambda item: (item[0].day, item[0].fingerprint))
        if m.one_off and m.day.day <= counted
    ]
    return Pace(
        month=month,
        previous_month=before,
        through_day=counted,
        days_in_month=days_in(month),
        current=_cumulative(now, counted, regular=True),
        previous=previous,
        total_to_date=_up_to(now, counted),
        previous_same_day=previous[same_day - 1] if same_day else _ZERO,
        previous_same_day_total=_up_to(then, same_day),
        one_offs=one_offs,
        finished=finished,
        average_same_day=sum(averaged, _ZERO) / len(averaged) if averaged else None,
        average_months=len(averaged),
        average=_mean_curve(curves, days_in(month), finished=finished),
        average_whole=sum((c[-1] for c in curves), _ZERO) / len(curves) if curves else None,
        categories=_categories(
            now,
            counted,
            then,
            same_day,
            # Oldest first: a renamed category keeps the newest name it has.
            [
                ([item for item in converted if item[0].month == other], same_day_of(other))
                for other in reversed(usual)
            ],
        ),
        previous_whole=before >= first and _whole(before, covered),
    )


def _mean_curve(curves: Sequence[Sequence[Decimal]], days: int, *, finished: bool) -> list[Decimal]:
    """The day-by-day mean of cumulative curves over `days` days; a curve shorter than that (a
    shorter month) holds its last value. Once the month is over its last day stands for whole
    months, as `average_same_day` does: a longer month counts to its end there."""
    if not curves:
        return []

    def point(curve: Sequence[Decimal], day: int) -> Decimal:
        if finished and day == days - 1:
            return curve[-1]
        return curve[min(day, len(curve) - 1)]

    return [sum((point(c, day) for c in curves), _ZERO) / len(curves) for day in range(days)]


def _covered_from(
    accounts: Sequence[AccountInfo], chosen: Collection[str] | None, expenses: Sequence[Movement]
) -> date | None:
    """Where the chosen accounts' records begin: the earliest statement start among them, or
    the first expense when that is earlier (a card statement's start is only estimated). None
    when no statement says (accounts without statements, such as the cash box, don't count)."""
    starts = [a.since for a in accounts if a.since and (chosen is None or a.key in chosen)]
    if not starts:
        return None
    return min([*starts, *(m.day for m in expenses)])


def _whole(month: str, covered: date | None) -> bool:
    """Whether the statements cover `month` from its first days: a month they start in the
    middle of (a card cut on the 15th) is not on record, so it is no reference."""
    if covered is None:
        return True
    year, number = (int(part) for part in month.split("-"))
    return covered <= date(year, number, 1) + timedelta(days=COVERAGE_SLACK_DAYS)


def _months_before(month: str, count: int) -> list[str]:
    """The `count` months before `month`, the nearest first."""
    found = []
    for _ in range(count):
        month = previous_month(month)
        found.append(month)
    return found


Dated = Sequence[tuple[Movement, Decimal]]


def _by_category(
    sides: Sequence[tuple[Dated, int]],
) -> tuple[dict[str, str], dict[str, list[Decimal]]]:
    """Spending without one-offs per category on each side (a month's expenses and the day it
    counts up to). Grouped by the category's reference (a rename keeps it) and named as on the
    last side that has it."""
    names: dict[str, str] = {}
    totals: dict[str, list[Decimal]] = {}
    for side, (items, day) in enumerate(sides):
        for move, dop in items:
            if move.one_off or move.day.day > day:
                continue
            names[move.ref] = move.category
            totals.setdefault(move.ref, [_ZERO] * len(sides))[side] += dop
    return names, totals


def _categories(
    now: Dated,
    counted: int,
    then: Dated,
    same_day: int,
    usual: Sequence[tuple[Dated, int]],
) -> tuple[CategoryPace, ...]:
    """Both months per category, each up to its day, and the mean of the `usual` months (each up
    to its day); shown with its newest name, the largest change against what is usual first."""
    names, totals = _by_category((*usual, (then, same_day), (now, counted)))
    lines = []
    for ref, sides in totals.items():
        *averaged, previous, current = sides
        mean = sum(averaged, _ZERO) / len(averaged) if averaged else None
        if current or previous or mean:
            lines.append(CategoryPace(names[ref], current, previous, mean))
    lines.sort(key=lambda line: (-abs(line.current - _reference(line)), line.category))
    return tuple(lines)


def _reference(line: CategoryPace) -> Decimal:
    """What a category is compared with: what is usual, or last month when there is no month to
    average (the first months on record)."""
    return line.previous_same_day if line.usual_same_day is None else line.usual_same_day


@dataclass(frozen=True)
class CategoryChange:
    """A category's spending without one-offs in a month and in what it is compared with."""

    category: str  # display name
    current: Decimal  # RD$
    reference: Decimal  # RD$: the reference month, or the mean of the reference months


@dataclass(frozen=True)
class Changes:
    """A month against a reference, to the same day while either is in progress."""

    month: str
    reference: str  # as asked: "previous", "average", "last_year" or a month
    # The months compared with, the nearest first; empty when none of them is on record (the
    # first month, a month yet to come), and then every reference amount is zero.
    reference_months: tuple[str, ...]
    through_day: int  # days of `month` counted
    days_in_month: int
    finished: bool  # whole months are compared
    current: Decimal  # without one-offs
    reference_total: Decimal  # without one-offs; the mean when there are several months
    total: Decimal  # `month` with its one-offs, up to `through_day`
    categories: tuple[CategoryChange, ...]  # the largest change first


def reference_months(month: str, reference: str) -> list[str]:
    """The months `reference` stands for, the nearest first. ValueError when it is neither a
    known word nor another month."""
    if reference == PREVIOUS:
        return [previous_month(month)]
    if reference == AVERAGE:
        return _months_before(month, AVERAGE_MONTHS)
    if reference == LAST_YEAR:
        return [f"{int(month[:4]) - 1:04d}{month[4:]}"]
    if not _MONTH.fullmatch(reference):
        raise ValueError(t("web.report.unknown_reference"))
    if reference == month:
        raise ValueError(t("web.report.own_reference"))
    return [reference]


def month_changes(
    movements: Iterable[Movement],
    accounts: Sequence[AccountInfo],
    rates: Mapping[str, Rate],
    month: str,
    today: date,
    reference: str = PREVIOUS,
    selected: Collection[str] | None = None,
) -> Changes:
    """`month` against `reference` per category, with the rules of `build_pace`: no one-offs,
    RD$, the chosen accounts. While `month` or a reference month is in progress every month
    counts up to that day (a shorter month, all of it); otherwise whole months."""
    wanted = reference_months(month, reference)
    chosen = selection(accounts, selected)
    kept = _convert(
        (m for m in movements if m.kind == "expense" and (chosen is None or m.account in chosen)),
        rates,
    )
    first = min((m.month for m, _ in kept), default=month)
    covered = _covered_from(accounts, chosen, [m for m, _ in kept])
    # A month before the first expense on record, one the statements only partly cover, or one
    # yet to start, is nothing to compare with.
    others = [m for m in wanted if m >= first and _whole(m, covered) and through_day(m, today) > 0]
    started = [through_day(m, today) for m in (month, *others)]
    in_progress = [
        days for m, days in zip((month, *others), started, strict=True) if days < days_in(m)
    ]
    cut = min(in_progress, default=None)

    def side(which: str) -> tuple[Dated, int]:
        days = days_in(which) if cut is None else min(cut, days_in(which))
        return [item for item in kept if item[0].month == which], days

    # Oldest first, so a renamed category shows its newest name.
    ordered = sorted({month, *others})
    sides = [side(which) for which in ordered]
    at = ordered.index(month)
    names, totals = _by_category(sides)
    count = len(others)

    def mean(amounts: Sequence[Decimal]) -> Decimal:
        rest = sum((a for index, a in enumerate(amounts) if index != at), _ZERO)
        return rest / count if count else _ZERO

    lines = [
        CategoryChange(names[ref], amounts[at], mean(amounts))
        for ref, amounts in totals.items()
        if any(amounts)
    ]
    lines.sort(key=lambda line: (-abs(line.current - line.reference), line.category))
    now, counted = sides[at]
    return Changes(
        month=month,
        reference=reference,
        reference_months=tuple(others),
        through_day=counted,
        days_in_month=days_in(month),
        finished=cut is None,
        current=_up_to(now, counted, True),
        reference_total=mean([_up_to(items, days, True) for items, days in sides]),
        total=_up_to(now, counted),
        categories=tuple(lines),
    )


def _convert(
    movements: Iterable[Movement], rates: Mapping[str, Rate]
) -> list[tuple[Movement, Decimal]]:
    found = []
    for move in movements:
        dop = to_dop(move.amount, move.currency, rate_for(rates, move.month))
        if dop is not None:
            found.append((move, dop))
    return found


def _cumulative(
    items: Sequence[tuple[Movement, Decimal]], days: int, *, regular: bool
) -> list[Decimal]:
    per_day = [_ZERO] * days
    for move, dop in items:
        if regular and move.one_off:
            continue
        if move.day.day <= days:
            per_day[move.day.day - 1] += dop
    running, out = _ZERO, []
    for amount in per_day:
        running += amount
        out.append(running)
    return out


def _up_to(items: Sequence[tuple[Movement, Decimal]], day: int, regular: bool = False) -> Decimal:
    """What `items` add up to through `day`; `regular` leaves the one-off expenses out."""
    return sum(
        (dop for move, dop in items if move.day.day <= day and not (regular and move.one_off)),
        _ZERO,
    )
