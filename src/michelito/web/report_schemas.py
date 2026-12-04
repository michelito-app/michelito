"""Reports JSON models (money in integer cents)."""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel

from michelito.analysis.anomalies import Direction
from michelito.web import pace, reports
from michelito.web.schemas import MonthOptionOut, _cents, to_cents


class CellOut(BaseModel):
    amount_cents: int
    habitual_cents: int | None  # None: the month is not compared
    flag: Direction | None
    level: int  # 1 to 3 on a rise; 0 otherwise

    @classmethod
    def of(cls, cell: reports.Cell) -> CellOut:
        return cls(
            amount_cents=to_cents(cell.amount),
            habitual_cents=_cents(cell.habitual),
            flag=cell.flag,
            level=cell.level,
        )


class RowOut(BaseModel):
    key: str
    label: str
    cells: list[CellOut]

    @classmethod
    def of(cls, row: reports.Row) -> RowOut:
        return cls(key=row.key, label=row.label, cells=[CellOut.of(c) for c in row.cells])


class ComparisonOut(BaseModel):
    months: list[MonthOptionOut]  # oldest to newest
    totals: list[RowOut]  # income, expenses, third party, net
    categories: list[RowOut]  # expense categories, by range total
    incomes: list[RowOut]  # income by category (key `income:<name>`), by total

    @classmethod
    def of(cls, result: reports.Comparison) -> ComparisonOut:
        return cls(
            months=[MonthOptionOut.of(m) for m in result.months],
            totals=[RowOut.of(r) for r in result.totals],
            categories=[RowOut.of(r) for r in result.categories],
            incomes=[RowOut.of(r) for r in result.incomes],
        )


class CategoryChangeOut(BaseModel):
    category: str
    current_cents: int  # without one-offs
    reference_cents: int  # the reference month, or the mean of the reference months


class ChangesOut(BaseModel):
    month: str
    reference: str  # as asked: previous, average, last_year or a month
    reference_months: list[str]  # the months compared with; empty: nothing on record
    through_day: int  # days of the month counted
    days_in_month: int
    finished: bool  # whole months are compared (none is in progress)
    today: str  # ISO: the server's today
    current_cents: int  # without one-offs
    reference_cents: int  # without one-offs; the mean of several months
    total_cents: int  # the month with its one-offs, up to `through_day`
    categories: list[CategoryChangeOut]  # the largest change first

    @classmethod
    def of(cls, found: pace.Changes, today: date) -> ChangesOut:
        return cls(
            month=found.month,
            reference=found.reference,
            reference_months=list(found.reference_months),
            through_day=found.through_day,
            days_in_month=found.days_in_month,
            finished=found.finished,
            today=today.isoformat(),
            current_cents=to_cents(found.current),
            reference_cents=to_cents(found.reference_total),
            total_cents=to_cents(found.total),
            categories=[
                CategoryChangeOut(
                    category=c.category,
                    current_cents=to_cents(c.current),
                    reference_cents=to_cents(c.reference),
                )
                for c in found.categories
            ],
        )
