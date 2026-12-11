"""Late statements (`inbox.overdue`) and the printouts that prove an account stood still."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import closing
from datetime import date, timedelta
from decimal import Decimal

import pytest

from michelito import db
from michelito.hosted import inbox
from michelito.parsers import popular_account, popular_web
from michelito.parsers.common import DEBIT, Section, Statement, Transaction
from tests.test_ingest import add_document

# spanish-data: begin
PRODUCT = "Cuenta corriente"
# spanish-data: end
CLOSINGS = (date(2026, 1, 7), date(2026, 2, 7), date(2026, 3, 10))  # 31 days apart
LAST = CLOSINGS[-1]
BALANCE = Decimal("1500.00")


def _movement(day: date, amount: str, balance: Decimal) -> Transaction:
    return Transaction(
        transacted_on=day,
        posted_on=day,
        description="RETIRO",  # spanish-data
        amount=Decimal(amount),
        direction=DEBIT,
        currency="DOP",
        reference=None,
        mcc=None,
        raw_line="x",
        balance=balance,
    )


def _statement(parser: str, start: date, end: date, opening: Decimal, rows: tuple) -> Statement:
    closing_balance = rows[-1].balance if rows else opening
    section = Section(
        currency="DOP",
        previous_balance=opening,
        closing_balance=closing_balance,
        minimum_payment=None,
        credit_limit=None,
        printed_debits=sum((row.amount for row in rows), Decimal(0)),
        printed_credits=Decimal(0),
        transactions=rows,
    )
    return Statement(
        parser=parser,
        institution="popular",
        kind="checking",
        product=PRODUCT,
        identifier="123456789",
        period_end=end,
        due_date=None,
        sections=(section,),
        period_start=start,
    )


def _store(conn, name: str, statement: Statement) -> None:
    with conn:
        db.store_statement(conn, add_document(conn, name), statement)


def _printout(start: date, opening: Decimal) -> Statement:
    rows = (_movement(start, "250.00", opening - Decimal("250.00")),)
    return _statement(popular_web.NAME, start, start + timedelta(days=9), opening, rows)


@pytest.fixture
def conn() -> Iterator:
    with closing(db.connect(":memory:")) as connection:
        previous = CLOSINGS[0] - timedelta(days=31)
        for number, end in enumerate(CLOSINGS):
            statement = _statement(
                popular_account.NAME, previous + timedelta(days=1), end, BALANCE, ()
            )
            _store(connection, f"official-{number}.pdf", statement)
            previous = end
        yield connection


def _late(conn, today: date) -> list[date]:
    return [item.expected for item in inbox.overdue(conn, today)]


def test_an_account_without_a_new_statement_is_late(conn) -> None:
    assert _late(conn, LAST + timedelta(days=60)) != []


def test_a_printout_that_opens_at_the_last_closing_balance_moves_the_wait(conn) -> None:
    first_movement = date(2026, 11, 4)
    _store(conn, "printout.pdf", _printout(first_movement, BALANCE))

    assert _late(conn, first_movement + timedelta(days=10)) == []
    # Quiet until the day before its first movement: the next closing is due a usual gap later,
    # and it arrives with the account's usual delay (7 days: January's came on the 14th).
    expected = first_movement - timedelta(days=1) + timedelta(days=31)
    arrives = expected + timedelta(days=7)
    assert _late(conn, arrives + timedelta(days=inbox.OVERDUE_TOLERANCE)) == []
    assert _late(conn, arrives + timedelta(days=inbox.OVERDUE_TOLERANCE + 1)) == [expected]


def test_a_printout_that_opens_at_another_balance_proves_nothing(conn) -> None:
    _store(conn, "printout.pdf", _printout(date(2026, 11, 4), BALANCE - Decimal("1.00")))

    assert _late(conn, date(2026, 11, 14)) == [LAST + timedelta(days=31)]


def test_a_printout_that_starts_before_the_last_closing_proves_nothing(conn) -> None:
    _store(conn, "printout.pdf", _printout(LAST - timedelta(days=5), BALANCE))

    assert _late(conn, LAST + timedelta(days=60)) == [LAST + timedelta(days=31)]


def _official(conn, name: str, start: date, end: date, received: str) -> None:
    statement = _statement(popular_account.NAME, start, end, BALANCE, ())
    with conn:
        db.store_statement(conn, add_document(conn, name, received), statement)


def _source(conn, name: str, source: str) -> None:
    with conn:
        conn.execute("UPDATE documents SET source = ? WHERE filename = ?", (source, name))


def test_the_wait_adds_how_long_statements_usually_take_to_arrive() -> None:
    with closing(db.connect(":memory:")) as conn:
        # Three closings a month apart, each arriving 9, 11 and 10 days later: 10 is usual.
        for number, (end, received) in enumerate(
            (
                (date(2026, 1, 7), "2026-01-16T10:00:00+00:00"),
                (date(2026, 2, 7), "2026-02-18T10:00:00+00:00"),
                (date(2026, 3, 10), "2026-03-20T10:00:00+00:00"),
            )
        ):
            _official(conn, f"s{number}.pdf", end - timedelta(days=30), end, received)
        [late] = inbox.overdue(conn, date(2026, 5, 1))
        assert late.expected == LAST + timedelta(days=31)
        assert late.arrives == late.expected + timedelta(days=10)
        edge = late.arrives + timedelta(days=inbox.OVERDUE_TOLERANCE)
        assert inbox.overdue(conn, edge) == []


def test_an_account_only_ever_uploaded_is_never_late_but_is_due_by_hand(conn) -> None:
    for number in range(len(CLOSINGS)):
        _source(conn, f"official-{number}.pdf", "uploaded")
    today = LAST + timedelta(days=60)

    assert inbox.overdue(conn, today) == []
    [due] = inbox.by_hand(conn, today)
    assert due.closes == LAST + timedelta(days=31)
    # Before its next closing there is nothing new to upload.
    assert inbox.by_hand(conn, LAST + timedelta(days=31)) == []


def test_one_statement_by_email_makes_the_account_wait_for_email(conn) -> None:
    for number in range(len(CLOSINGS) - 1):
        _source(conn, f"official-{number}.pdf", "imported")

    assert _late(conn, LAST + timedelta(days=60)) != []
    assert inbox.by_hand(conn, LAST + timedelta(days=60)) == []
