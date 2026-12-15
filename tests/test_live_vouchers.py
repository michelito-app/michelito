"""Transfer vouchers: provisionals on a bank account, matched against bank statement rows in
both directions (a sent transfer against a debit, a received one against a credit).

Made-up data only: a checking account known from a January statement.
"""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta
from decimal import Decimal

import pytest

from michelito import db
from michelito.analysis import corrections, live_match, live_store, spending
from michelito.hosted import inbox, inbox_store
from tests.live_helpers import alert, known_card, status
from tests.voucher_helpers import (
    CHECKING,
    NOW,
    bank_statement,
    ingest_bank,
    insert_raw_voucher,
    insert_voucher,
)

DAY = "2026-02-10"
CENTS = 250000
AMOUNT = "2500.00"


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    january = bank_statement(
        "checking",
        "777-0",
        "2026-01-31",
        [("2026-01-12", "PAGO FICTICIO", "100.00", "debit")],
        "2026-01-01",
    )
    assert ingest_bank(connection, january) == "parsed"
    yield connection
    connection.close()


def _february(conn: sqlite3.Connection, *rows: tuple[str, str, str, str], end: str = "2026-02-28"):
    statement = bank_statement("checking", "777-0", end, list(rows), "2026-02-01")
    assert ingest_bank(conn, statement) == "parsed"


def _row_fingerprint(conn: sqlite3.Connection, description: str) -> str:
    found = [
        fp for row, fp in spending.bank_fingerprints(conn) if row["description"] == description
    ]
    assert len(found) == 1
    return found[0]


def _movements(conn: sqlite3.Connection) -> dict[str, spending.Movement]:
    return {m.fingerprint: m for m in spending.load_all(conn, ())}


def test_in_voucher_confirms_against_a_credit_and_keeps_identity(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    with conn:
        corrections.set_note(conn, mark, "cena")  # spanish-data
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert status(conn, mark) == "confirmed"
    moved = _movements(conn)
    assert moved[mark].amount == Decimal("-2500.00")
    assert not moved[mark].provisional
    assert moved[mark].note == "cena"  # spanish-data
    assert moved[mark].description == "TRANSF DE ANA FICTICIA"


def test_in_voucher_never_matches_a_debit(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    _february(conn, ("2026-02-12", "TRANSF A ANA FICTICIA", AMOUNT, "debit"))
    assert status(conn, mark) == "provisional"


def test_out_voucher_confirms_against_a_debit(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "out", "ANA FICTICIA")
    _february(
        conn,
        ("2026-02-11", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"),
        ("2026-02-12", "TRANSF A ANA FICTICIA", AMOUNT, "debit"),
    )
    assert status(conn, mark) == "confirmed"
    moved = _movements(conn)
    assert moved[mark].amount == Decimal("2500.00")
    assert moved[mark].description == "TRANSF A ANA FICTICIA"


@pytest.mark.parametrize(("offset", "matched"), [(-2, False), (-1, True), (5, True), (6, False)])
def test_window_is_one_day_before_to_five_after(conn, offset: int, matched: bool) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "out", "ANA FICTICIA")
    day = (date.fromisoformat(DAY) + timedelta(days=offset)).isoformat()
    _february(conn, (day, "TRANSF A ANA FICTICIA", AMOUNT, "debit"))
    assert status(conn, mark) == ("confirmed" if matched else "provisional")


def test_two_same_amount_vouchers_one_row(conn) -> None:
    ana = insert_voucher(conn, CHECKING, "2026-02-11", CENTS, "in", "ANA FICTICIA")
    # Luis's is dated on the row's day: the counterparty decides before the date.
    luis = insert_voucher(conn, CHECKING, "2026-02-12", CENTS, "in", "LUIS INVENTADO")
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert status(conn, ana) == "confirmed"
    assert status(conn, luis) == "provisional"


def test_voucher_ignores_rows_stored_earlier(conn) -> None:
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    mark = insert_raw_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    with conn:
        live_match.reconcile(conn, NOW)
    assert status(conn, mark) == "provisional"


def test_failed_reconcile_confirms_on_the_next_sync(conn, monkeypatch) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    with conn:
        corrections.set_note(conn, mark, "cena")  # spanish-data

    def broken(*_args: object, **_kwargs: object) -> None:
        raise sqlite3.OperationalError("database is locked")

    with monkeypatch.context() as patched:
        patched.setattr(live_match, "reconcile", broken)
        _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert status(conn, mark) == "provisional"
    with conn:  # the next sync: no statement is new
        live_match.reconcile(conn, NOW)
    assert status(conn, mark) == "confirmed"
    moved = _movements(conn)
    assert moved[mark].note == "cena"  # spanish-data
    assert moved[mark].description == "TRANSF DE ANA FICTICIA"
    assert len([m for m in moved.values() if m.description == "TRANSF DE ANA FICTICIA"]) == 1


def _failed_february(conn: sqlite3.Connection, monkeypatch, *rows: tuple[str, str, str, str]):
    """The February statement stored while its reconcile fails (the next sync retries)."""

    def broken(*_args: object, **_kwargs: object) -> None:
        raise sqlite3.OperationalError("database is locked")

    with monkeypatch.context() as patched:
        patched.setattr(live_match, "reconcile", broken)
        _february(conn, *rows)


def test_retry_never_hands_a_noted_row_to_a_voucher(conn, monkeypatch) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    _failed_february(conn, monkeypatch, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    row = _row_fingerprint(conn, "TRANSF DE ANA FICTICIA")
    with conn:  # the user wrote on the row while it stood on its own
        corrections.set_note(conn, row, "regalo")  # spanish-data
    with conn:
        live_match.reconcile(conn, NOW)
    # Counted twice, in sight: the voucher waits and Review asks whether it was reversed.
    assert status(conn, mark) == "provisional"
    moved = _movements(conn)
    assert moved[row].note == "regalo"  # spanish-data
    assert mark in live_store.unmatched(conn)


def test_retry_hands_a_row_without_user_state_to_the_voucher(conn, monkeypatch) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    _failed_february(conn, monkeypatch, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    with conn:
        live_match.reconcile(conn, NOW)
    assert status(conn, mark) == "confirmed"
    assert mark in _movements(conn)


def test_a_withdrawn_statement_frees_its_id_for_the_voucher(conn) -> None:
    _february(conn, ("2026-02-03", "PAGO FICTICIO", "10.00", "debit"), end="2026-02-05")
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    newest = int(conn.execute("SELECT MAX(id) FROM statements").fetchone()[0])
    inbox_store.ensure(conn)
    with conn:
        inbox_store.add_approval(conn, "statement", "bank-2026-02-05-777-0-DOP.pdf", "ficticio.do")
    approval = inbox_store.approvals(conn)[0]
    assert inbox.take_back(conn, approval.id, NOW)
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert int(conn.execute("SELECT MAX(id) FROM statements").fetchone()[0]) == newest
    assert status(conn, mark) == "confirmed"


def test_excluded_row_is_skipped(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    excluded = corrections.fingerprint(
        CHECKING, date(2026, 2, 12), "TRANSF DE ANA FICTICIA", CENTS, "credit", "DOP", 0
    )
    with conn:
        conn.execute(
            "UPDATE alerts SET excluded_fingerprint = ? WHERE id = ?",
            (excluded, live_store.alert_id(mark)),
        )
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert _row_fingerprint(conn, "TRANSF DE ANA FICTICIA") == excluded
    assert status(conn, mark) == "provisional"


def test_in_voucher_counts_as_income_while_provisional(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    moved = _movements(conn)[mark]
    assert moved.provisional
    assert moved.amount == Decimal("-2500.00")
    assert moved.kind == "income"


def test_card_alert_never_matches_a_bank_row(conn) -> None:
    known_card(conn)
    mark = alert(conn, "a1", amount="2,500.00", day="10/02/2026", merchant="COMERCIO FICTICIO")
    assert status(conn, mark) == "provisional"
    _february(conn, ("2026-02-11", "COMERCIO FICTICIO", AMOUNT, "debit"))
    assert status(conn, mark) == "provisional"
    claimed = conn.execute(
        "SELECT COUNT(*) FROM alerts WHERE statement_fingerprint IS NOT NULL"
    ).fetchone()[0]
    assert claimed == 0


def test_ai_bank_provisional_now_confirms(conn) -> None:
    with conn:
        cursor = conn.execute(
            "INSERT INTO alerts (message_id, source, parser, received_at, status, bank_status, "
            "account_key, day, amount_cents, currency, merchant, created_at, updated_at) "
            "VALUES ('ai-1-1', 'ai', 'ai', ?, 'provisional', 'approved', ?, ?, ?, 'DOP', "
            "'ANA FICTICIA', ?, ?)",
            (NOW, CHECKING, DAY, CENTS, NOW, NOW),
        )
    mark = live_store.fingerprint(int(cursor.lastrowid or 0))
    _february(conn, ("2026-02-12", "TRANSF A ANA FICTICIA", AMOUNT, "debit"))
    assert status(conn, mark) == "confirmed"
    keeps = conn.execute(
        "SELECT keeps_identity FROM alerts WHERE id = ?", (live_store.alert_id(mark),)
    ).fetchone()[0]
    assert keeps == 1
    assert mark in _movements(conn)


def test_unmatched_raises_for_a_voucher(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "out", "ANA FICTICIA")
    _february(conn, ("2026-02-13", "PAGO FICTICIO", "10.00", "debit"), end="2026-02-15")
    assert status(conn, mark) == "provisional"
    assert live_store.unmatched(conn) == {mark: date(2026, 2, 15)}


def _open(conn: sqlite3.Connection, mark: str) -> live_match.Open:
    return live_match.Open(
        id=live_store.alert_id(mark) or 0,
        account=CHECKING,
        day=date.fromisoformat(DAY),
        amount_cents=CENTS,
        currency="DOP",
        merchant="ANA FICTICIA",
        last4=None,
        direction="in",
        voucher=True,
    )


def test_stored_match_finds_the_row(conn) -> None:
    _february(
        conn,
        ("2026-02-12", "TRANSF A ANA FICTICIA", AMOUNT, "debit"),
        ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"),
    )
    mark = insert_raw_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    row = _row_fingerprint(conn, "TRANSF DE ANA FICTICIA")
    assert live_match.stored_match(conn, _open(conn, mark)) == row


def test_stored_match_skips_missing_and_claimed_rows(conn) -> None:
    mark = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    assert live_match.stored_match(conn, _open(conn, mark)) is None
    _february(conn, ("2026-02-12", "TRANSF DE ANA FICTICIA", AMOUNT, "credit"))
    assert status(conn, mark) == "confirmed"
    # The row is this voucher's now: another one like it finds nothing.
    other = insert_voucher(conn, CHECKING, DAY, CENTS, "in", "ANA FICTICIA")
    assert live_match.stored_match(conn, _open(conn, other)) is None
