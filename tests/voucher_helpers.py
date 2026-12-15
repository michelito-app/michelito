"""Helpers for the transfer voucher tests: made-up bank accounts (checking and savings), their
statements (balanced, stored through `ingest` so they reconcile) and vouchers.

`insert_voucher` goes through `vouchers.create`: visible at once (`status='provisional'`) and with
`keeps_identity = 1`, so a statement that confirms it hands its identity to the row.
"""

from __future__ import annotations

import sqlite3
import uuid
from collections.abc import Sequence
from datetime import date
from decimal import Decimal
from typing import Literal

from michelito import ingest
from michelito.analysis import changelog, live_store, vouchers
from michelito.parsers.common import Section, Statement, Transaction
from tests.test_ingest import add_document

NOW = "2026-02-20T12:00:00+00:00"
TODAY = date(2026, 2, 20)
CHECKING = "ficticio:checking:777-0"
SAVINGS = "ficticio:savings:888-1"
OPENING = Decimal("100000.00")
BankRow = tuple[str, str, str, str]  # (day, description, amount, direction)


def _transaction(item: BankRow, currency: str) -> Transaction:
    day, description, amount, direction = item
    posted = date.fromisoformat(day)
    return Transaction(
        transacted_on=posted,
        posted_on=posted,
        description=description,
        amount=Decimal(amount),
        direction=direction,
        currency=currency,
        reference=None,
        mcc=None,
        raw_line=f"{day} {description} {amount}",
    )


def _section(currency: str, rows: tuple[Transaction, ...]) -> Section:
    debits = sum((t.amount for t in rows if t.direction == "debit"), Decimal(0))
    credits = sum((t.amount for t in rows if t.direction == "credit"), Decimal(0))
    return Section(
        currency=currency,
        previous_balance=OPENING,
        closing_balance=OPENING + credits - debits,
        minimum_payment=None,
        credit_limit=None,
        printed_debits=debits,
        printed_credits=credits,
        transactions=rows,
    )


def bank_statement(
    kind: str,
    identifier: str,
    period_end: str,
    rows: Sequence[BankRow],
    period_start: str | None = None,
    currency: str = "DOP",
) -> Statement:
    """A balanced made-up bank statement with one section in `currency`."""
    return Statement(
        parser="demo",
        institution="ficticio",
        kind=kind,
        product="CUENTA FICTICIA",
        identifier=identifier,
        period_end=date.fromisoformat(period_end),
        due_date=None,
        sections=(_section(currency, tuple(_transaction(r, currency) for r in rows)),),
        period_start=None if period_start is None else date.fromisoformat(period_start),
    )


def ingest_bank(conn: sqlite3.Connection, statement: Statement) -> str:
    """Store a statement as a document would (validated, then reconciled)."""
    currency = statement.sections[0].currency
    name = f"bank-{statement.period_end.isoformat()}-{statement.identifier}-{currency}.pdf"
    document_id = add_document(conn, name)
    return ingest.ingest_statement(conn, document_id, statement.parser, statement)


def insert_voucher(
    conn: sqlite3.Connection,
    account: str,
    day: str,
    cents: int,
    direction: Literal["out", "in"],
    merchant: str,
    reference: str | None = None,
) -> str:
    """A voucher entered through `vouchers.create` (logged, as the board does); returns its
    fingerprint. Not matched here: a voucher only matches statements stored after it."""
    draft = vouchers.Draft(
        mode=direction,
        account=account,
        day=date.fromisoformat(day),
        amount_cents=cents,
        currency="DOP",
        counterparty=merchant,
        reference=reference,
    )
    with conn, changelog.track(conn, "voucher_add", "transaction", account, merchant) as entry:
        made = vouchers.create(conn, draft, TODAY, NOW)
        entry.target = made[0]
    return made[0]


def insert_raw_voucher(
    conn: sqlite3.Connection, account: str, day: str, cents: int, direction: str, merchant: str
) -> str:
    """A voucher row written directly, past `vouchers.create`'s refusal of one whose row is
    already stored (as it would be entered now: it has seen every stored statement)."""
    with conn:
        cursor = conn.execute(
            "INSERT INTO alerts (message_id, source, parser, received_at, status, account_key, "
            "day, amount_cents, currency, merchant, keeps_identity, direction, after_statement, "
            "created_at, updated_at) "
            "VALUES (?, ?, ?, ?, 'provisional', ?, ?, ?, 'DOP', ?, 1, ?, "
            "(SELECT COALESCE(MAX(id), 0) FROM statements), ?, ?)",
            (
                f"voucher-raw-{uuid.uuid4().hex}",
                live_store.VOUCHER_SOURCE,
                live_store.VOUCHER_SOURCE,
                NOW,
                account,
                day,
                cents,
                merchant,
                direction,
                NOW,
                NOW,
            ),
        )
    return live_store.fingerprint(int(cursor.lastrowid or 0))
