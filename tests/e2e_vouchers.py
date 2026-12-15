"""Transfer vouchers in the e2e test server (`tests.e2e_server`, made-up data only).

Two test-only routes the Playwright vouchers spec calls (`frontend/e2e/vouchers.spec.ts`):

- `POST /e2e/vouchers/proposal`: saves one open `voucher` proposal, as the connector's voucher
  tool would from an image: RD$ 2,500.00 received from Luis into the checking account on February
  19, a payment in his open group (`_link_pending`). Answers `{"proposal_id": id}`.
- `POST /e2e/vouchers/statement`: stores a short made-up checking statement (February 16 to 19)
  through ingestion, with one debit (`CONFIRMED_SENT`), so a voucher sent that day for that
  amount is confirmed by it.

The spec resets the database before each test with the route every e2e server has
(`tests.e2e_reset`). They exist only in this server; the board never has them.
"""

from __future__ import annotations

import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path

from fastapi import FastAPI

from michelito import db
from michelito.analysis import vouchers
from michelito.web import voucher_proposals
from michelito.web.voucher_proposals import VoucherChange
from michelito.web.voucher_schemas import VoucherBody
from tests.voucher_helpers import CHECKING, bank_statement, ingest_bank

PROPOSAL_PATH = "/e2e/vouchers/proposal"
STATEMENT_PATH = "/e2e/vouchers/statement"
SOURCE = "Claude"
PERSON = "Luis"  # the made-up person who owes the user in `tests.e2e_server._link_pending`
REFERENCE = "TRF-5821"
RECEIVED_DAY = "2026-02-19"
RECEIVED_CENTS = 250_000
# spanish-data: begin (made-up proposal text and bank row, upper case like bank text)
TITLE = "Comprobante de Luis"
EXPLANATION = "Lo leí de la imagen que compartiste."
CONFIRMED_SENT = ("2026-02-17", "TRANSFERENCIA A PEDRO FICTICIO", "3000.00", "debit")
# spanish-data: end
STATEMENT_START = "2026-02-16"
STATEMENT_END = "2026-02-19"


def _received_from_luis(conn: sqlite3.Connection) -> VoucherChange:
    found = conn.execute(
        "SELECT id FROM contacts WHERE name = ? AND is_me = 0", (PERSON,)
    ).fetchone()
    if found is None:
        raise LookupError(f"the e2e data has no contact named {PERSON}")
    contact_id = int(found[0])
    hint = vouchers.group_hint(conn, contact_id, "in", "DOP")
    if hint is None:
        raise LookupError(f"{PERSON} owes nothing in the e2e data")
    plan = VoucherBody(
        mode="in",
        account=CHECKING,
        day=RECEIVED_DAY,
        amount_cents=RECEIVED_CENTS,
        currency="DOP",
        counterparty=PERSON,
        reference=REFERENCE,
        contact_id=contact_id,
        group_id=hint.group_id,
    )
    return VoucherChange(plan)


def register(app: FastAPI, path: Path, today: date) -> None:
    """Add both routes; `today` is the server's (proposals are checked against it)."""

    @app.post(PROPOSAL_PATH)
    def post_proposal() -> dict[str, int]:
        with closing(db.connect(path)) as conn:
            change = _received_from_luis(conn)
            proposal_id = voucher_proposals.propose(
                conn, today, SOURCE, TITLE, EXPLANATION, [change]
            )
        return {"proposal_id": proposal_id}

    @app.post(STATEMENT_PATH)
    def post_statement() -> dict[str, str]:
        statement = bank_statement(
            "checking", "777-0", STATEMENT_END, [CONFIRMED_SENT], STATEMENT_START
        )
        with closing(db.connect(path)) as conn:
            return {"status": ingest_bank(conn, statement)}
