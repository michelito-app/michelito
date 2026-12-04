"""A purchase alert from a merchant nothing knows yet: "to categorize", completed by the
statement's MCC, instead of "Other"."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db
from michelito.analysis import accounts, categories, corrections, spending
from michelito.web import summary
from tests.live_helpers import alert, known_card


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    with closing(db.connect(tmp_path / "michelito.db")) as connection:
        known_card(connection)
        yield connection


def _movement(conn: sqlite3.Connection, fingerprint: str) -> spending.Movement:
    return next(m for m in spending.load_movements(conn) if m.fingerprint == fingerprint)


def test_an_unknown_merchant_waits_for_its_statement(conn: sqlite3.Connection) -> None:
    unknown = alert(conn, "m1", merchant="COMERCIO NUEVO FICTICIO")
    known = alert(conn, "m2", merchant="UBER *EATS PENDING", amount="300.00")

    waiting = _movement(conn, unknown)
    assert waiting.provisional and waiting.awaiting_statement
    assert waiting.ref == categories.OTHER  # still counted, under the fallback
    assert not _movement(conn, known).awaiting_statement  # a rule already decides it


def test_a_correction_or_a_keyword_ends_the_wait(conn: sqlite3.Connection) -> None:
    fixed = alert(conn, "m1", merchant="COMERCIO NUEVO FICTICIO")
    other = alert(conn, "m2", merchant="FICTOMARCA CENTRO", amount="80.00")
    with conn:
        corrections.set_transaction_category(conn, fixed, categories.HEALTH)
        conn.execute(
            "INSERT INTO category_keywords (category_id, keyword) "
            "SELECT id, 'FICTOMARCA' FROM categories WHERE builtin_key = 'RESTAURANTS'"
        )

    assert not _movement(conn, fixed).awaiting_statement
    assert not _movement(conn, other).awaiting_statement


def test_the_summary_shows_them_on_their_own_line(conn: sqlite3.Connection) -> None:
    waiting = alert(conn, "m1", merchant="COMERCIO NUEVO FICTICIO", amount="700.00")
    month = _movement(conn, waiting).month

    built = summary.build_summary(spending.load_all(conn), accounts.account_infos(conn), {}, month)

    lines = {line.category: line for line in built.categories}
    pending = [line for line in built.categories if line.awaiting_statement]
    assert [line.amount for line in pending] == [700]
    assert categories.OTHER not in lines or lines[categories.OTHER].amount != 700  # noqa: PLR2004
