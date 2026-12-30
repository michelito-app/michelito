"""Schema 44: proposals of the `record` kind, what was recorded directly and settled debts. A
schema 43 database keeps its proposals. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v41, migrations_v44


def _at_schema_43(path: Path) -> None:
    """A database like schema 43 left it: the narrow kind CHECK and none of the new columns."""
    with closing(db.connect(path)) as conn, conn:
        conn.execute(
            "INSERT INTO ai_proposals (id, created_at, source, title, explanation, kind) "
            "VALUES (7, '2026-01-02T10:00:00', 'Claude', 'Old one', '', 'shared')"
        )
        conn.execute(
            "INSERT INTO ai_shared_items (proposal_id, reason, plan) VALUES (7, 'r', '{}')"
        )
    with closing(sqlite3.connect(path)) as raw:
        raw.execute("PRAGMA foreign_keys = OFF")
        raw.execute("DROP TABLE ai_record_items")
        for table, column, _ in migrations_v44.COLUMNS:
            raw.execute(f"ALTER TABLE {table} DROP COLUMN {column}")
        sql = raw.execute("SELECT sql FROM sqlite_master WHERE name = 'ai_proposals'").fetchone()[0]
        old = sql.replace(migrations_v44.KIND_CHECK, migrations_v41.KIND_CHECK)
        assert old != sql
        raw.execute("PRAGMA writable_schema = ON")
        raw.execute("UPDATE sqlite_master SET sql = ? WHERE name = 'ai_proposals'", (old,))
        raw.execute("PRAGMA writable_schema = OFF")
        raw.execute("PRAGMA user_version = 43")
        raw.commit()


def test_schema_43_migrates_and_keeps_its_proposals(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_43(path)
    with closing(sqlite3.connect(path)) as raw, pytest.raises(sqlite3.IntegrityError):
        raw.execute(
            "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
            "VALUES ('2026-01-02', 'Claude', 'x', '', 'record')"
        )
    for _ in range(2):  # and again: idempotent
        with closing(db.connect(path)) as conn:
            row = conn.execute("SELECT title, direct FROM ai_proposals WHERE id = 7").fetchone()
            assert tuple(row) == ("Old one", 0)
            assert conn.execute("SELECT COUNT(*) FROM ai_shared_items").fetchone()[0] == 1
            assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 44
            assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    with closing(db.connect(path)) as conn, conn:
        conn.execute(
            "INSERT INTO ai_proposals (id, created_at, source, title, explanation, kind) "
            "VALUES (8, '2026-01-02', 'Claude', 'x', '', 'record')"
        )
        conn.execute("INSERT INTO ai_record_items (proposal_id, plan) VALUES (8, '{}')")
        conn.execute("DELETE FROM ai_proposals WHERE id = 8")
        assert conn.execute("SELECT COUNT(*) FROM ai_record_items").fetchone()[0] == 0
