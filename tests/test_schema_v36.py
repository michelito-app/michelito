"""Schema 36 (`migrations_v36`): an AI proposal's category item can have the scope `brand`. A
database at schema 35 migrates forward keeping its proposals and items; a new database has it.
Made-up data."""

from __future__ import annotations

import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v36


def _items_sql(conn: sqlite3.Connection) -> str:
    return str(
        conn.execute("SELECT sql FROM sqlite_master WHERE name = 'ai_proposal_items'").fetchone()[0]
    )


def _proposal(conn: sqlite3.Connection) -> int:
    return int(
        conn.execute(
            "INSERT INTO ai_proposals (created_at, source, title, explanation) "
            "VALUES ('2026-01-02T10:00:00', 'claude', 'Made up', '')"
        ).lastrowid
    )


def _item(conn: sqlite3.Connection, proposal_id: int, scope: str) -> None:
    conn.execute(
        "INSERT INTO ai_proposal_items (proposal_id, kind, fingerprint, category_id, scope, "
        "reason, day, merchant, description, amount_cents, currency, from_category) "
        "VALUES (?, 'category', 'fp', 2, ?, '', '2026-01-02', 'FICTOCAFE MALL', "
        "'FICTOCAFE MALL', 100, 'DOP', 'Other')",
        (proposal_id, scope),
    )


def _at_schema_35(path: Path) -> None:
    """A current database taken back to schema 35, with one proposal and its item."""
    with closing(db.connect(path)) as conn:
        _item(conn, _proposal(conn), "merchant")
        conn.commit()
        old = _items_sql(conn).replace(", 'brand'", "")
        conn.execute("PRAGMA foreign_keys = OFF")
        with conn:
            conn.execute(
                re.sub(
                    r'^CREATE TABLE (IF NOT EXISTS )?"?ai_proposal_items"?', "CREATE TABLE s", old
                )
            )
            conn.execute("INSERT INTO s SELECT * FROM ai_proposal_items")
            conn.execute("DROP TABLE ai_proposal_items")
            conn.execute("ALTER TABLE s RENAME TO ai_proposal_items")
            conn.execute("PRAGMA user_version = 35")
        conn.execute("PRAGMA foreign_keys = ON")


def test_a_new_database_takes_the_brand_scope(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert not migrations_v36.needs_rebuild(conn)
        proposal = _proposal(conn)
        _item(conn, proposal, "brand")
        with pytest.raises(sqlite3.IntegrityError):
            _item(conn, proposal, "everything")
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 36  # noqa: PLR2004


def test_schema_35_migrates_and_keeps_its_items(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_35(path)
    with closing(sqlite3.connect(path)) as raw, pytest.raises(sqlite3.IntegrityError):
        _item(raw, 1, "brand")
    with closing(db.connect(path)) as conn:
        assert not migrations_v36.needs_rebuild(conn)
        assert conn.execute("SELECT scope FROM ai_proposal_items").fetchone()[0] == "merchant"
        _item(conn, 1, "brand")
        conn.commit()
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION
    with closing(db.connect(path)) as again:  # idempotent
        assert again.execute("SELECT COUNT(*) FROM ai_proposal_items").fetchone()[0] == 2  # noqa: PLR2004
