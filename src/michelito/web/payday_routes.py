"""«Es mi salario» in a transaction's sheet: `GET`/`PUT /api/transactions/{fp}/salary`."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from datetime import date

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, StrictBool

from michelito.analysis import changelog, rates, salary_marks
from michelito.analysis.payday import Payday
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import edit_log, transactions
from michelito.web import payday as payday_view
from michelito.web.review_routes import Connection, LoadFlow
from michelito.web.schemas import to_cents


class SalaryBody(BaseModel):
    is_salary: StrictBool | None  # null: back to what Michelito detects


class SalaryOut(BaseModel):
    fingerprint: str
    eligible: bool  # income in «Salario»: only those show the switch
    is_salary: bool  # what the switch shows: in the detected pay, or turned on by hand
    counted: bool  # it is part of the pay Michelito uses (one deposit turned on alone is not:
    # it takes two to make a pay day)
    mark: bool | None  # what the person said; null: the detection decides
    days: list[int]  # the pay's usual day(s) of the month; empty without a pay
    amount_cents: int | None  # the usual pay in RD$; null without a pay


def _out(fingerprint: str, eligible: bool, mark: bool | None, found: Payday | None) -> SalaryOut:
    member = found is not None and fingerprint in found.members
    return SalaryOut(
        fingerprint=fingerprint,
        eligible=eligible,
        is_salary=eligible and (mark is True or (mark is None and member)),
        counted=eligible and member,
        mark=mark,
        days=list(found.days) if found else [],
        amount_cents=to_cents(found.amount) if found else None,
    )


def find(flow: Sequence[Movement], fingerprint: str) -> Movement:
    try:
        return transactions.find(flow, fingerprint)
    except LookupError:
        raise HTTPException(404, t("web.unknown_transaction")) from None


def register(
    app: FastAPI, connection: Connection, load_flow: LoadFlow, today: Callable[[], date]
) -> None:
    def state(conn: sqlite3.Connection, flow: Sequence[Movement], fingerprint: str) -> SalaryOut:
        movement = find(flow, fingerprint)
        marks = salary_marks.load(conn)
        found = payday_view.detect(flow, rates.load(conn), marks, today())
        return _out(fingerprint, payday_view.is_eligible(movement), marks.get(fingerprint), found)

    @app.get("/api/transactions/{fingerprint}/salary")
    def get_salary(fingerprint: str) -> SalaryOut:
        with connection() as conn:
            return state(conn, load_flow(conn), fingerprint)

    @app.put("/api/transactions/{fingerprint}/salary")
    def put_salary(fingerprint: str, body: SalaryBody) -> SalaryOut:
        with connection() as conn:
            flow = load_flow(conn)
            movement = find(flow, fingerprint)
            if not payday_view.is_eligible(movement):
                raise HTTPException(422, t("web.salary.not_eligible"))
            before = state(conn, flow, fingerprint).is_salary
            with (
                conn,
                changelog.track(
                    conn,
                    "salary",
                    "transaction",
                    fingerprint,
                    edit_log.subject(movement),
                    merchant=movement.merchant,
                    fingerprints=[fingerprint],
                ) as draft,
            ):
                salary_marks.set_mark(conn, fingerprint, body.is_salary)
                draft.before = t("web.salary.yes") if before else t("web.salary.no")
                draft.after = (
                    t("web.salary.auto")
                    if body.is_salary is None
                    else t("web.salary.yes")
                    if body.is_salary
                    else t("web.salary.no")
                )
            return state(conn, flow, fingerprint)
