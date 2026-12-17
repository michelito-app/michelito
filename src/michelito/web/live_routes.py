"""Routes of live sync: what the user decides about a provisional transaction (from a bank
alert or a transfer voucher).

`PUT /api/provisional/{fingerprint}` with `{"decision": "reverse" | "keep" | null}`: "Reversed"
stores a manual void (`'void'` with `alerts.user_reversed = 1`): it stops counting (the alert
stays, never deleted) and `live_match` still looks for it in the statement. "Keep" leaves it
counted and marks the review item as reviewed; `null` forgets the decision. `"discard"` (an older
page's "Discard") is taken as `"reverse"`, and the answer says `"reverse"`. Each one is a
change-log entry (the decision and the flag), so it can be undone from the log. A provisional in
a link (a shared group's entry, an exchange, an investment...) cannot be reversed: 409 until it
is taken out of it. A transfer voucher's own payment in a group is no such link: reversing the
voucher removes that payment too (logged in the same entry, so the undo brings both back), as
deleting it does; clearing the reverse or turning it into Keep brings it back
(`vouchers.restore_payment`).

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
    # "discard": what pages before "Reversed" send; it means "reverse".
    decision: Literal["reverse", "keep", "discard"] | None


Answer = Literal["reverse", "keep"] | None


class DecisionOut(BaseModel):
    fingerprint: str
    decision: Answer


class LinkBody(BaseModel):
    row: str = Field(min_length=1, max_length=200)  # a near statement row's fingerprint


class LinkOut(BaseModel):
    fingerprint: str  # the provisional, now the row's identity
    row: str


def _label(decision: str | None, user_reversed: bool = True) -> str:
    """The log's text for a stored decision (`user_reversed`: a `'void'` is the user's)."""
    if decision == "void":
        return t("web.provisional.reversed" if user_reversed else "web.provisional.voided")
    if decision == "discard":
        return t("web.provisional.discarded")
    if decision == "keep":
        return t("web.provisional.kept")
    return t("web.provisional.pending")


def _stored(body: DecisionBody) -> live_store.Decision | None:
    """What the body's decision is stored as: "Reversed" (and an old "discard") is a void."""
    if body.decision in ("reverse", "discard"):
        return "void"
    return "keep" if body.decision == "keep" else None


def _user_reversed(conn: sqlite3.Connection, fingerprint: str) -> bool:
    row = conn.execute(
        "SELECT user_reversed FROM alerts WHERE id = ?", (live_store.alert_id(fingerprint),)
    ).fetchone()
    return row is not None and bool(row[0])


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
            decision = _stored(body)
            reverse = decision == "void"
            if reverse and (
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
                    before=_label(before, _user_reversed(conn, fingerprint)),
                    after=_label(decision),
                    merchant=merchant,
                    fingerprints=[fingerprint],
                ),
            ):
                if reverse and voucher:
                    vouchers.drop_payment(conn, fingerprint)
                elif voucher and before in ("discard", "void"):
                    vouchers.restore_payment(conn, fingerprint)
                now = changelog.now().isoformat()
                live_store.decide(conn, fingerprint, decision, now, by_user=True)
        answer: Answer = "reverse" if reverse else "keep" if decision == "keep" else None
        return DecisionOut(fingerprint=fingerprint, decision=answer)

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
