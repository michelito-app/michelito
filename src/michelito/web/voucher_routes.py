"""Routes of transfer vouchers (`analysis.vouchers`): record, edit and delete a sent or received
bank transfer (or one between the user's own accounts, two linked legs) before its statement
brings it, undo a wrong confirmation, the bank accounts it can be recorded on and the group a
person's transfer likely settles.

- `POST /api/vouchers` → 201 `{"fingerprints": [...]}` (an own transfer: out leg, in leg);
  `PUT /api/vouchers/{fp}` → 200, same body; `DELETE /api/vouchers/{fp}` → 204. Each one is a
  change-log entry (`voucher_add`, `voucher_edit`, `voucher_delete`; target the voucher's
  fingerprint), so it can be undone from the log, and is followed by a reconcile, as every
  provisional write is.
- `POST /api/vouchers/{fp}/unconfirm` → 200, same body ("not this transaction": back to
  provisional, that statement row left apart); logged as `voucher_unconfirm`, then a reconcile
  (another stored row may confirm it).
- `GET /api/vouchers/accounts`: the savings and checking accounts with their currencies.
- `GET /api/vouchers/group-hint?contact_id=&mode=&currency=`: `GroupHintOut` or null.

A broken rule answers 422 with its message; a clash with what is stored, 409 with its message,
`X-Michelito-Error: <code>` and, when there is one, `X-Michelito-Existing: <fingerprint>` (the
voucher with that reference, or the statement row that already has it).
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import date
from typing import Literal

from fastapi import FastAPI, HTTPException, Response

from michelito.analysis import changelog, live_match, vouchers
from michelito.analysis.changelog import Draft as LogDraft
from michelito.analysis.spending import Movement
from michelito.web.voucher_schemas import (
    GroupHintOut,
    VoucherAccountOut,
    VoucherBody,
    VoucherOut,
    VoucherPatchBody,
)

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]

ERROR_HEADER = "X-Michelito-Error"
EXISTING_HEADER = "X-Michelito-Existing"
TARGET_TYPE = "transaction"


def _day(text: str) -> date:
    try:
        return date.fromisoformat(text)
    except ValueError:  # matches the pattern but is no date (2026-02-30)
        raise vouchers.VoucherError("day") from None


def draft_of(body: VoucherBody) -> vouchers.Draft:
    """The body as a draft (`VoucherError("day")` for a day that is no date)."""
    return vouchers.Draft(
        mode=body.mode,
        account=body.account,
        day=_day(body.day),
        amount_cents=body.amount_cents,
        currency=body.currency,
        to_account=body.to_account,
        counterparty=body.counterparty,
        reference=body.reference,
        note=body.note,
        category_id=body.category_id,
        contact_id=body.contact_id,
        group_id=body.group_id,
    )


def _patch(body: VoucherPatchBody) -> vouchers.Patch:
    return vouchers.Patch(
        account=body.account,
        to_account=body.to_account,
        day=None if body.day is None else _day(body.day),
        amount_cents=body.amount_cents,
        currency=body.currency,
        counterparty=body.counterparty,
        reference=body.reference,
    )


def _refusal(error: Exception) -> HTTPException:
    """The HTTP answer of a voucher error (anything else is re-raised by the caller)."""
    if isinstance(error, vouchers.Conflict):
        headers: dict[str, str] = {ERROR_HEADER: error.code}
        if error.existing is not None:
            headers[EXISTING_HEADER] = error.existing
        return HTTPException(409, str(error), headers=headers)
    if isinstance(error, vouchers.Unknown):
        return HTTPException(404, str(error))
    return HTTPException(422, str(error))


def _name(conn: sqlite3.Connection, entry: LogDraft, mark: str) -> None:
    """The log entry's target and subject: the voucher and its counterparty or account."""
    entry.target = mark
    entry.subject = vouchers.subject(conn, mark)
    found = vouchers.find(conn, mark)
    entry.merchant = None if found is None else found.merchant


def register(
    app: FastAPI,
    connection: Connection,
    load_flow: LoadFlow,  # not read yet
    today: Callable[[], date],
) -> None:
    @app.get("/api/vouchers/accounts")
    def get_accounts() -> list[VoucherAccountOut]:
        with connection() as conn:
            found = vouchers.bank_accounts(conn)
        return [
            VoucherAccountOut(key=a.key, label=a.label, kind=a.kind, currencies=list(a.currencies))
            for a in found
        ]

    @app.get("/api/vouchers/group-hint")
    def get_group_hint(
        contact_id: int, mode: Literal["out", "in"], currency: vouchers.Currency
    ) -> GroupHintOut | None:
        with connection() as conn:
            found = vouchers.group_hint(conn, contact_id, mode, currency)
        if found is None:
            return None
        return GroupHintOut(
            group_id=found.group_id,
            name=found.name,
            owed_cents=found.owed_cents,
            currency=found.currency,
        )

    @app.post("/api/vouchers", status_code=201)
    def post_voucher(body: VoucherBody) -> VoucherOut:
        now = changelog.now().isoformat()
        with connection() as conn:
            try:
                draft = draft_of(body)
                with conn:
                    with changelog.track(conn, "voucher_add", TARGET_TYPE, "", "") as entry:
                        made = vouchers.create(conn, draft, today(), now)
                        _name(conn, entry, made[0])
                    live_match.reconcile(conn, now)
            except (vouchers.VoucherError, vouchers.Conflict) as error:
                raise _refusal(error) from None
        return VoucherOut(fingerprints=list(made))

    @app.put("/api/vouchers/{fingerprint}")
    def put_voucher(fingerprint: str, body: VoucherPatchBody) -> VoucherOut:
        now = changelog.now().isoformat()
        with connection() as conn:
            try:
                patch = _patch(body)
                with conn:
                    with changelog.track(
                        conn, "voucher_edit", TARGET_TYPE, fingerprint, fingerprint
                    ) as entry:
                        made = vouchers.update(conn, fingerprint, patch, today(), now)
                        _name(conn, entry, fingerprint)
                    live_match.reconcile(conn, now)
            except (vouchers.VoucherError, vouchers.Conflict, vouchers.Unknown) as error:
                raise _refusal(error) from None
        return VoucherOut(fingerprints=list(made))

    @app.delete("/api/vouchers/{fingerprint}", status_code=204)
    def delete_voucher(fingerprint: str) -> Response:
        now = changelog.now().isoformat()
        with connection() as conn:
            try:
                with conn:
                    with changelog.track(
                        conn, "voucher_delete", TARGET_TYPE, fingerprint, fingerprint
                    ) as entry:
                        _name(conn, entry, fingerprint)
                        vouchers.delete(conn, fingerprint)
                    live_match.reconcile(conn, now)
            except (vouchers.Conflict, vouchers.Unknown) as error:
                raise _refusal(error) from None
        return Response(status_code=204)

    @app.post("/api/vouchers/{fingerprint}/unconfirm")
    def post_unconfirm(fingerprint: str) -> VoucherOut:
        now = changelog.now().isoformat()
        with connection() as conn:
            try:
                with (
                    conn,
                    changelog.track(
                        conn, "voucher_unconfirm", TARGET_TYPE, fingerprint, fingerprint
                    ) as entry,
                ):
                    made = vouchers.unconfirm(conn, fingerprint, now)
                    # Another stored row may be it: taken in the same entry, so the undo
                    # puts the voucher back on the row it had.
                    live_match.confirm_voucher(conn, fingerprint, now)
                    _name(conn, entry, fingerprint)
                with conn:
                    live_match.reconcile(conn, now)
            except (vouchers.Conflict, vouchers.Unknown) as error:
                raise _refusal(error) from None
        return VoucherOut(fingerprints=[made])
