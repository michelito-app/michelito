"""Reports routes: compare months (the grid) and one month against a reference."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query

from michelito.analysis import accounts as account_data
from michelito.analysis import rates
from michelito.web import pace, reports
from michelito.web.report_schemas import ChangesOut, ComparisonOut
from michelito.web.review_routes import Connection, LoadFlow, ParseAccounts

_MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"
# Years from 1000, like the pace: an earlier month has no month before it.
_CHANGES_MONTH = r"^[1-9]\d{3}-(0[1-9]|1[0-2])$"


def register(
    app: FastAPI,
    connection: Connection,
    load_flow: LoadFlow,
    parse_accounts: ParseAccounts,
    today: Callable[[], date],
) -> None:
    @app.get("/api/reports/compare")
    def get_compare(
        first: Annotated[str | None, Query(alias="from", pattern=_MONTH_PATTERN)] = None,
        last: Annotated[str | None, Query(alias="to", pattern=_MONTH_PATTERN)] = None,
        accounts: Annotated[str | None, Query(max_length=2000)] = None,
    ) -> ComparisonOut:
        """Categories x months of the range (by default the 12 most recent with data)."""
        with connection() as conn:
            flow = load_flow(conn)
            infos = account_data.account_infos(conn)
            selected = parse_accounts(accounts, infos)
            try:
                result = reports.compare(
                    flow, infos, rates.load(conn), first=first, last=last, selected=selected
                )
            except ValueError as exc:
                raise HTTPException(422, str(exc)) from None
        return ComparisonOut.of(result)

    @app.get("/api/reports/changes")
    def get_changes(
        month: Annotated[str, Query(pattern=_CHANGES_MONTH)],
        reference: Annotated[str, Query(pattern=pace.REFERENCE_PATTERN)] = pace.PREVIOUS,
        accounts: Annotated[str | None, Query(max_length=2000)] = None,
    ) -> ChangesOut:
        """`month` against `reference` per category, without one-off expenses: the month before
        (`previous`), the average of the three before (`average`), the same month a year
        earlier (`last_year`) or any other month (`YYYY-MM`). To the same day while either
        month is in progress."""
        now = today()
        with connection() as conn:
            movements = load_flow(conn)
            infos = account_data.account_infos(conn)
            selected = parse_accounts(accounts, infos)
            by_month = rates.load(conn)
        try:
            found = pace.month_changes(movements, infos, by_month, month, now, reference, selected)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
        return ChangesOut.of(found, now)
