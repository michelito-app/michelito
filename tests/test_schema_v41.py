"""Schema 41 (`migrations_v41`): voucher columns on `alerts` and proposals of kind `voucher`. A
database at schema 40 migrates forward keeping its alerts and proposals; a new database has it
all. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_live, migrations_v41

NOW = "2026-01-02T10:00:00"
VOUCHER_COLUMNS = {"direction", "reference", "pair_id", "excluded_fingerprint"}


def _alert(conn: sqlite3.Connection, message_id: str, **extra: object) -> None:
    values: dict[str, object] = {
        "message_id": message_id,
        "source": "bank",
        "received_at": NOW,
        "status": "failed",
        "created_at": NOW,
        "updated_at": NOW,
        **extra,
    }
    names = ", ".join(values)
    marks = ", ".join("?" for _ in values)
    conn.execute(f"INSERT INTO alerts ({names}) VALUES ({marks})", tuple(values.values()))  # noqa: S608


def _columns(conn: sqlite3.Connection) -> set[str]:
    return {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}


def _kind_sql(conn: sqlite3.Connection) -> str:
    return str(
        conn.execute("SELECT sql FROM sqlite_master WHERE name = 'ai_proposals'").fetchone()[0]
    )


def _at_schema_40(path: Path) -> None:
    """A current database taken back to schema 40: `alerts` without the voucher columns, the kind
    CHECK without `voucher`, no `ai_voucher_items`. Holds a card alert and a `shared` proposal."""
    with closing(db.connect(path)) as conn:
        conn.execute(
            "INSERT INTO ai_proposals (id, created_at, source, title, explanation, kind) "
            "VALUES (7, ?, 'Claude', 'Old one', '', 'shared')",
            (NOW,),
        )
        conn.execute(
            "INSERT INTO ai_shared_items (proposal_id, reason, plan) VALUES (7, 'r', '{}')"
        )
        conn.commit()  # a PRAGMA foreign_keys inside a transaction does nothing
        old_kind = _kind_sql(conn).replace(", 'voucher'", "")
        conn.execute("PRAGMA foreign_keys = OFF")
        with conn:
            conn.execute("DROP TABLE ai_voucher_items")
            conn.execute("DROP TABLE alerts")
            for statement in migrations_live.SCHEMA:
                conn.execute(statement)
            conn.execute(
                old_kind.replace('"ai_proposals"', "staging", 1).replace(
                    "CREATE TABLE ai_proposals", "CREATE TABLE staging", 1
                )
            )
            conn.execute("INSERT INTO staging SELECT * FROM ai_proposals")
            conn.execute("DROP TABLE ai_proposals")
            conn.execute("ALTER TABLE staging RENAME TO ai_proposals")
            _alert(
                conn,
                "m1",
                status="provisional",
                last4="1234",
                account_key="card-1234",
                day="2026-01-01",
                amount_cents=500,
                currency="DOP",
                merchant="SHOP",
            )
            conn.execute("PRAGMA user_version = 40")
        conn.execute("PRAGMA foreign_keys = ON")


def test_new_database_has_voucher_columns_and_kind(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert _columns(conn) >= VOUCHER_COLUMNS
        assert not migrations_v41.needs_rebuild(conn)
        with pytest.raises(sqlite3.IntegrityError):
            _alert(conn, "bad", direction="sideways")
        conn.execute(
            "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
            "VALUES (?, 'Claude', 'Transfer', '', 'voucher')",
            (NOW,),
        )
        conn.execute("INSERT INTO ai_voucher_items (proposal_id, plan) VALUES (1, '{}')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute(
                "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
                "VALUES (?, 'Claude', 'x', '', 'nope')",
                (NOW,),
            )
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 41  # noqa: PLR2004


def test_existing_alerts_default_to_out(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_40(path)
    with closing(sqlite3.connect(path)) as raw:
        assert not VOUCHER_COLUMNS & _columns(raw)
    with closing(db.connect(path)) as conn:
        assert _columns(conn) >= VOUCHER_COLUMNS
        row = conn.execute("SELECT direction, reference FROM alerts WHERE message_id = 'm1'")
        assert tuple(row.fetchone()) == ("out", None)


def test_reference_is_unique_per_account(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "ref.db")) as conn:
        _alert(conn, "a", account_key="acc-1", reference="TRF-1")
        _alert(conn, "b", account_key="acc-2", reference="TRF-1")
        _alert(conn, "c", account_key="acc-1")
        _alert(conn, "d", account_key="acc-1")  # no reference: any number of them
        with pytest.raises(sqlite3.IntegrityError):
            _alert(conn, "e", account_key="acc-1", reference="TRF-1")
        with pytest.raises(sqlite3.IntegrityError):
            _alert(
                conn, "f", account_key="acc-3", reference="x" * (migrations_v41.REFERENCE_MAX + 1)
            )


def test_schema_40_proposals_survive_the_rebuild(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_40(path)
    with closing(sqlite3.connect(path)) as raw:
        assert "'voucher'" not in _kind_sql(raw)
    with closing(db.connect(path)) as conn:
        assert "'voucher'" in _kind_sql(conn)
        assert conn.execute("SELECT title, kind FROM ai_proposals WHERE id = 7").fetchone()[:] == (
            "Old one",
            "shared",
        )
        assert (
            conn.execute("SELECT count(*) FROM ai_shared_items WHERE proposal_id = 7").fetchone()[0]
            == 1
        )


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        assert migrations_v41.apply(conn, db._rebuild_check) == []  # noqa: SLF001
        assert migrations_v41.apply(conn, db._rebuild_check) == []  # noqa: SLF001
        assert _columns(conn) >= VOUCHER_COLUMNS
