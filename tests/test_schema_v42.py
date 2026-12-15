"""Schema 42 (`migrations_v42`): the last statement a transfer voucher has seen. A database at
schema 41 migrates forward: its vouchers take the highest statement id stored, its other alerts
0; a new database has the column. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v42
from tests.voucher_helpers import CHECKING, bank_statement, ingest_bank

NOW = "2026-01-02T10:00:00"


def _alert(conn: sqlite3.Connection, message_id: str, source: str) -> None:
    conn.execute(
        "INSERT INTO alerts (message_id, source, received_at, status, account_key, day, "
        "amount_cents, currency, merchant, created_at, updated_at) "
        "VALUES (?, ?, ?, 'provisional', ?, '2026-01-20', 500, 'DOP', 'ANA FICTICIA', ?, ?)",
        (message_id, source, NOW, CHECKING, NOW, NOW),
    )


def _columns(conn: sqlite3.Connection) -> set[str]:
    return {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}


def _at_schema_41(path: Path) -> int:
    """A current database taken back to schema 41: two statements, a voucher and a bank alert,
    and `alerts` without `after_statement`. Returns the highest statement id."""
    with closing(db.connect(path)) as conn:
        for end in ("2026-01-31", "2026-02-28"):
            statement = bank_statement("checking", "777-0", end, [], end[:8] + "01")
            assert ingest_bank(conn, statement) == "parsed"
        with conn:
            _alert(conn, "v1", "voucher")
            _alert(conn, "b1", "bank")
            conn.execute("ALTER TABLE alerts DROP COLUMN after_statement")
            conn.execute("PRAGMA user_version = 41")
        return int(conn.execute("SELECT MAX(id) FROM statements").fetchone()[0])


def test_new_database_has_the_column(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert migrations_v42.COLUMN in _columns(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 42  # noqa: PLR2004
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO alerts (message_id, source, received_at, status, created_at, "
                "updated_at, after_statement) VALUES ('x', 'bank', ?, 'failed', ?, ?, -1)",
                (NOW, NOW, NOW),
            )


def test_schema_41_vouchers_take_the_last_statement(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    last = _at_schema_41(path)
    with closing(sqlite3.connect(path)) as raw:
        assert migrations_v42.COLUMN not in _columns(raw)
    with closing(db.connect(path)) as conn:
        found = dict(conn.execute("SELECT message_id, after_statement FROM alerts").fetchall())
    assert found == {"v1": last, "b1": 0}
    assert last > 0


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        migrations_v42.apply(conn)
        migrations_v42.apply(conn)
        assert migrations_v42.COLUMN in _columns(conn)
