"""What the notification job reads from an account: the synthetic statements of
`tests/samples.py` (a Popular card cut on 13/01/2026 and due on 07/02/2026, a BHD card cut on
26/01/2026 and due on 20/02/2026, and a savings account)."""

from __future__ import annotations

from datetime import date

import pytest

from michelito import db
from michelito.hosted import inbox_store, notify_load, notify_store
from tests.test_spending import seed

DUE = date(2026, 2, 7)
FIVE_BEFORE = date(2026, 2, 2)
DAY_BEFORE = date(2026, 2, 6)
ONLY_CARDS = {"card_due": True}


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    seed(connection)
    yield connection
    connection.close()


def no_api(path: str):
    raise AssertionError(f"no route should be read: {path}")


def due(conn, today: date):
    return notify_load.load(conn, no_api, today, ONLY_CARDS)


def card_id(conn, institution: str = "popular") -> int:
    row = conn.execute(
        "SELECT id FROM accounts WHERE kind = 'credit_card' AND institution = ?", (institution,)
    ).fetchone()
    return int(row[0])


def add_row(conn, account_kind: str, description: str, direction: str, on: str) -> None:
    with conn:
        conn.execute(
            "INSERT INTO transactions (statement_id, sequence, transacted_on, description, "
            "amount_cents, direction, currency, raw_line) SELECT s.id, 9000 + "
            "(SELECT COUNT(*) FROM transactions), ?, ?, 100, ?, 'DOP', 'x' FROM statements s "
            "JOIN accounts a ON a.id = s.account_id WHERE a.kind = ? LIMIT 1",
            (on, description, direction, account_kind),
        )


def test_due_in_five_days_is_the_first_reminder(conn) -> None:
    (item,) = due(conn, FIVE_BEFORE)
    assert (item.what, item.day, item.account_id) == ("first", DUE, card_id(conn))
    assert item.label.endswith("1234")


def test_due_tomorrow_is_the_last_reminder(conn) -> None:
    (item,) = due(conn, DAY_BEFORE)
    assert item.what == "last"


def test_a_bank_debit_that_pays_the_card_after_its_cut_off_silences_it(conn) -> None:
    add_row(conn, "savings", "PAGO TC 1234", "debit", "2026-01-20")  # spanish-data
    assert due(conn, DAY_BEFORE) == []


def test_a_bank_debit_for_another_card_or_before_the_cut_off_does_not(conn) -> None:
    add_row(conn, "savings", "PAGO TC 5678", "debit", "2026-01-20")  # spanish-data
    add_row(conn, "savings", "PAGO TC 1234", "debit", "2026-01-10")  # spanish-data
    assert len(due(conn, DAY_BEFORE)) == 1


def test_the_cards_own_payment_row_after_the_cut_off_silences_it(conn) -> None:
    add_row(conn, "credit_card", "SU PAGO GRACIAS", "credit", "2026-01-20")  # spanish-data
    assert [item.account_id for item in due(conn, DAY_BEFORE)] != [card_id(conn)]


def test_already_paid_silences_the_card(conn) -> None:
    with conn:
        notify_store.mark_paid(conn, card_id(conn), DUE)
    assert due(conn, DAY_BEFORE) == []


def test_a_statement_without_a_due_date_says_nothing(conn) -> None:
    with conn:
        conn.execute("UPDATE statements SET due_date = NULL WHERE account_id = ?", (card_id(conn),))
    assert due(conn, FIVE_BEFORE) == []


def test_two_cards_due_the_same_day(conn) -> None:
    with conn:
        conn.execute(
            "UPDATE statements SET due_date = ? WHERE account_id = ?",
            (DUE.isoformat(), card_id(conn, "bhd")),
        )
    found = due(conn, FIVE_BEFORE)
    assert sorted(item.account_id for item in found) == sorted(
        [card_id(conn), card_id(conn, "bhd")]
    )


def test_nothing_to_say(conn) -> None:
    assert due(conn, date(2026, 1, 20)) == []
    assert due(conn, date(2026, 3, 15)) == []


def test_a_kind_that_is_off_reads_nothing(conn) -> None:
    assert notify_load.load(conn, no_api, FIVE_BEFORE, {"card_due": False}) == []
    # The defaults: only the card reminder.
    assert [i.kind for i in notify_load.load(conn, no_api, FIVE_BEFORE)] == ["card_due"]


def test_a_statement_that_arrived_and_one_that_did_not_square(conn) -> None:
    today = date(2026, 2, 2)
    with conn:
        conn.execute("UPDATE documents SET processed_at = '2026-01-01T12:00:00+00:00'")
        conn.execute(
            "UPDATE documents SET processed_at = '2026-02-01T15:00:00+00:00' WHERE id = "
            "(SELECT document_id FROM statements WHERE account_id = ? LIMIT 1)",
            (card_id(conn),),
        )
        inbox_store.ensure(conn)
        inbox_store.add_event(conn, "statement", "invalid", "popular")
        inbox_store.add_event(conn, "statement", "squared", "popular")
        conn.execute("UPDATE inbox_events SET at = '2026-02-02T13:00:00+00:00'")
    found = notify_load.load(conn, no_api, today, {"statement": True})
    assert [item.what for item in found] == ["arrived", "failed"]
    assert found[0].label.endswith("1234") and found[0].day == date(2026, 1, 13)


def test_a_timestamp_late_in_the_utc_day_is_still_the_local_day_before(conn) -> None:
    assert notify_load._local_day("2026-02-02T02:30:00+00:00") == date(2026, 2, 1)


def test_review_and_upcoming_come_from_the_apps_routes(conn) -> None:
    today = date(2026, 2, 2)
    answers = {
        "/api/review/history": [
            {"kind": "one_off", "fingerprint": "aa", "reviewed": False},
            {"kind": "one_off", "fingerprint": "bb", "reviewed": True},
        ],
        "/api/recurring": {
            "items": [
                {
                    "merchant": "STREAMING INVENTADO",  # spanish-data
                    "currency": "USD",
                    "status": "active",
                    "cadence": "monthly",
                    "first_day": "2025-11-04",
                    "last_day": "2026-01-04",
                },
                {
                    "merchant": "GYM",
                    "currency": "DOP",
                    "status": "inactive",
                    "cadence": "monthly",
                    "first_day": "2025-01-03",
                    "last_day": "2025-06-03",
                },
            ]
        },
        "/api/installments": [
            {
                "id": 4,
                "installments": [
                    {"number": 1, "month": "2026-01", "state": "paid", "fingerprint": "f1"},
                    {"number": 2, "month": "2026-02", "state": "pending", "fingerprint": None},
                ],
            }
        ],
        "/api/transactions/f1": {"day": "2026-01-05"},
        "/api/loans": [{"id": 9, "next_due": "2026-02-03"}, {"id": 10, "next_due": None}],
    }
    found = notify_load.load(conn, answers.get, today, {"review": True, "upcoming": True})
    assert [(i.kind, i.what, i.day) for i in found] == [
        ("review", "review", None),
        ("upcoming", "loan", date(2026, 2, 3)),
        ("upcoming", "recurring", date(2026, 2, 4)),
        ("upcoming", "installment", date(2026, 2, 5)),
    ]
    assert all("INVENTADO" not in item.key for item in found)  # spanish-data


def test_a_route_that_fails_only_silences_its_kind(conn) -> None:
    found = notify_load.load(
        conn, lambda path: None, FIVE_BEFORE, {"review": True, "upcoming": True}
    )
    assert found == []
