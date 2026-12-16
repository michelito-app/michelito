"""Routes of live sync: what the user decides about a provisional transaction (from a bank
alert) that did not show up in its statement.

`PUT /api/provisional/{fingerprint}` with `{"decision": "discard" | "keep" | null}`: "Discard"
hides it (it stops counting; the alert stays, never deleted), "Keep" leaves it counted and marks
the review item as reviewed, `null` forgets the decision. Each one is a change-log entry, so it
can be undone from the log. A provisional in a link (a shared group's entry, an exchange, an
investment...) cannot be discarded: 409 until it is taken out of it. A transfer voucher's own
payment in a group is no such link: discarding the voucher removes that payment too (logged in
the same entry, so the undo brings both back), as deleting it does; clearing the Discard or
turning it into Keep brings it back (`vouchers.restore_payment`).

`POST /api/provisional/{fingerprint}/link` with `{"row": "<statement row fingerprint>"}` is
"It is this one" (`live_near.link`): the provisional is confirmed by that near statement row and
keeps its identity (its category, note and links move to the row); its Keep is cleared. One
change-log entry (`provisional_link`), so undo brings the provisional back. 404 if the
fingerprint is not a provisional; 409 if the row is not (or no longer) one of its near rows.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from typing import Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from michelito.analysis import changelog, live_near, live_store, vouchers
from michelito.analysis.spending import Movement
from michelito.i18n import t

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]


class DecisionBody(BaseModel):
    decision: Literal["discard", "keep"] | None


class DecisionOut(BaseModel):
    fingerprint: str
    decision: Literal["discard", "keep"] | None


class LinkBody(BaseModel):
    row: str = Field(min_length=1, max_length=200)  # a near statement row's fingerprint


class LinkOut(BaseModel):
    fingerprint: str  # the provisional, now the row's identity
    row: str


def _label(decision: str | None) -> str:
    if decision == "discard":
        return t("web.provisional.discarded")
    if decision == "keep":
        return t("web.provisional.kept")
    return t("web.provisional.pending")


def _merchant(conn: sqlite3.Connection, fingerprint: str) -> str | None:
    """The alert's merchant, if the fingerprint is an alert that became a transaction."""
    alert_id = live_store.alert_id(fingerprint)
    if alert_id is None:
        return None
    row = conn.execute(
        "SELECT merchant FROM alerts WHERE id = ? AND status = 'provisional'", (alert_id,)
    ).fetchone()
    return None if row is None else str(row[0])


def register(app: FastAPI, connection: Connection, load_flow: LoadFlow) -> None:
    @app.put("/api/provisional/{fingerprint}")
    def put_provisional(fingerprint: str, body: DecisionBody) -> DecisionOut:
        with connection() as conn:
            merchant = _merchant(conn, fingerprint)
            if merchant is None:
                raise HTTPException(404, t("web.provisional.unknown"))
            voucher = vouchers.find(conn, fingerprint) is not None
            discard = body.decision == "discard"
            if discard and (
                vouchers.linked(conn, fingerprint)
                if voucher
                else live_store.is_linked(conn, fingerprint)
            ):
                # A group entry or a link would be left pointing at nothing.
                if live_store.in_cash(conn, fingerprint):
                    raise HTTPException(409, t("web.provisional.in_cash"))
                raise HTTPException(409, t("web.provisional.linked"))
            before = live_store.decisions(conn).get(fingerprint)
            with (
                conn,
                changelog.track(
                    conn,
                    "provisional",
                    "transaction",
                    fingerprint,
                    merchant,
                    before=_label(before),
                    after=_label(body.decision),
                    merchant=merchant,
                    fingerprints=[fingerprint],
                ),
            ):
                if discard and voucher:
                    vouchers.drop_payment(conn, fingerprint)
                elif voucher and before == "discard":
                    vouchers.restore_payment(conn, fingerprint)
                live_store.decide(conn, fingerprint, body.decision, changelog.now().isoformat())
        return DecisionOut(fingerprint=fingerprint, decision=body.decision)

    @app.post("/api/provisional/{fingerprint}/link")
    def post_link(fingerprint: str, body: LinkBody) -> LinkOut:
        with connection() as conn:
            merchant = _merchant(conn, fingerprint)
            if merchant is None:
                raise HTTPException(404, t("web.provisional.unknown"))
            try:
                with (
                    conn,
                    changelog.track(
                        conn,
                        "provisional_link",
                        "transaction",
                        fingerprint,
                        merchant,
                        before=t("web.provisional.pending"),
                        after=t("web.provisional.linked_row"),
                        merchant=merchant,
                        fingerprints=[fingerprint, body.row],
                    ),
                ):
                    live_near.link(conn, fingerprint, body.row, changelog.now().isoformat())
            except live_near.NotNear:
                raise HTTPException(409, t("web.provisional.not_near")) from None
        return LinkOut(fingerprint=fingerprint, row=body.row)
