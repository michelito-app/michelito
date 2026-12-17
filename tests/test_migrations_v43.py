"""Schema 43 (`migrations_v43`): `alerts.user_reversed` and discards turned into manual voids.
Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v43
from tests.voucher_helpers import CHECKING

NOW = "2026-01-02T10:00:00"


def _alert(
    conn: sqlite3.Connection,
    alert_id: int,
    voided_by: int | None = None,
    status: str = "provisional",
) -> None:
    conn.execute(
        "INSERT INTO alerts (id, message_id, source, received_at, status, account_key, day, "
        "amount_cents, currency, merchant, created_at, updated_at, voided_by, "
        "statement_fingerprint) "
        "VALUES (?, ?, 'bank', ?, ?, ?, '2026-01-20', 500, 'DOP', 'ANA FICTICIA', "
        "?, ?, ?, ?)",
        (
            alert_id,
            f"m{alert_id}",
            NOW,
            status,
            CHECKING,
            NOW,
            NOW,
            voided_by,
            "stmt-1" if status == "confirmed" else None,
        ),
    )


def _decide(conn: sqlite3.Connection, alert_id: int, decision: str) -> None:
    conn.execute(
        "INSERT INTO provisional_decisions (fingerprint, decision, decided_at) VALUES (?, ?, ?)",
        (f"alert-{alert_id}", decision, NOW),
    )


def _at_schema_42(conn: sqlite3.Connection) -> None:
    conn.execute("ALTER TABLE alerts DROP COLUMN user_reversed")


def _reversed(conn: sqlite3.Connection) -> dict[int, int]:
    return dict(conn.execute("SELECT id, user_reversed FROM alerts").fetchall())


def _decisions(conn: sqlite3.Connection) -> dict[str, str]:
    return dict(conn.execute("SELECT fingerprint, decision FROM provisional_decisions").fetchall())


def test_adds_user_reversed_defaulting_to_zero(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "a.db")) as conn:
        with conn:
            _alert(conn, 1)
            _at_schema_42(conn)
        migrations_v43.apply(conn)
        assert _reversed(conn) == {1: 0}
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("UPDATE alerts SET user_reversed = 2")


def test_discards_become_manual_voids(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "b.db")) as conn:
        with conn:
            _alert(conn, 7)
            _alert(conn, 8)
            _alert(conn, 9)
            _alert(conn, 10, voided_by=9)
            _decide(conn, 7, "discard")
            _decide(conn, 8, "keep")
            _decide(conn, 10, "void")
            _at_schema_42(conn)
        migrations_v43.apply(conn)
        assert _decisions(conn) == {"alert-7": "void", "alert-8": "keep", "alert-10": "void"}
        assert _reversed(conn) == {7: 1, 8: 0, 9: 0, 10: 0}


def test_a_discard_on_a_confirmed_alert_is_dropped_not_flagged(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "e.db")) as conn:
        with conn:
            _alert(conn, 7)
            _alert(conn, 8, status="confirmed")
            _decide(conn, 7, "discard")
            _decide(conn, 8, "discard")
            _at_schema_42(conn)
        migrations_v43.apply(conn)
        migrations_v43.apply(conn)
        assert _decisions(conn) == {"alert-7": "void"}
        assert _reversed(conn) == {7: 1, 8: 0}


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "c.db")) as conn:
        with conn:
            _alert(conn, 7)
            _decide(conn, 7, "discard")
            _at_schema_42(conn)
        migrations_v43.apply(conn)
        migrations_v43.apply(conn)
        assert _decisions(conn) == {"alert-7": "void"}
        assert _reversed(conn) == {7: 1}


def test_new_database_is_at_schema_43(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "d.db")) as conn:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        assert version == db.SCHEMA_VERSION
        assert version >= migrations_v43.VERSION
        assert "user_reversed" in {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}
