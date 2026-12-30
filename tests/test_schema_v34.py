"""Schema 34 (`migrations_v34`): proposals of kind `shared`. A database at schema 33 (the kind
CHECK without `shared`, no `ai_shared_items`) migrates forward keeping its proposals and their
items; a new database has it all. Made-up data."""

from __future__ import annotations

import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v28, migrations_v34


def _kind_sql(conn: sqlite3.Connection) -> str:
    return str(
        conn.execute("SELECT sql FROM sqlite_master WHERE name = 'ai_proposals'").fetchone()[0]
    )


def _at_schema_33(path: Path) -> None:
    """A current database taken back to schema 33, with one proposal and one item."""
    with closing(db.connect(path)) as conn:
        conn.execute(
            "INSERT INTO ai_proposals (id, created_at, source, title, explanation) "
            "VALUES (7, '2026-01-02T10:00:00', 'Claude', 'Old one', '')"
        )
        conn.execute(
            "INSERT INTO ai_proposal_items (proposal_id, kind, fingerprint, category_id, scope, "
            "reason, day, merchant, description, amount_cents, currency, from_category) "
            "VALUES (7, 'category', 'fp1', 3, 'transaction', '', '2026-01-01', 'SHOP', 'SHOP', "
            "100, 'DOP', 'Other')"
        )
        conn.commit()  # a PRAGMA foreign_keys inside a transaction does nothing
        old = _kind_sql(conn).replace(", 'shared'", "")
        conn.execute("PRAGMA foreign_keys = OFF")
        with conn:
            conn.execute("DROP TABLE ai_shared_items")
            conn.execute(re.sub(r'^CREATE TABLE "?ai_proposals"?', "CREATE TABLE staging", old))
            conn.execute("INSERT INTO staging SELECT * FROM ai_proposals")
            conn.execute("DROP TABLE ai_proposals")
            conn.execute("ALTER TABLE staging RENAME TO ai_proposals")
            conn.execute("PRAGMA user_version = 33")
        conn.execute("PRAGMA foreign_keys = ON")


def test_a_new_database_allows_shared_proposals(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert "'shared'" in _kind_sql(conn)
        assert not migrations_v34.needs_rebuild(conn)
        conn.execute(
            "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
            "VALUES ('2026-01-02T10:00:00', 'Claude', 'Dinner', '', 'shared')"
        )
        conn.execute(
            "INSERT INTO ai_shared_items (proposal_id, reason, plan) VALUES (1, 'r', '{}')"
        )
        assert (
            conn.execute("PRAGMA user_version").fetchone()[0]
            == db.SCHEMA_VERSION
            >= migrations_v34.VERSION
        )


def test_schema_33_migrates_and_keeps_its_proposals(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_33(path)
    with closing(sqlite3.connect(path)) as raw:
        assert "'shared'" not in _kind_sql(raw)
        with pytest.raises(sqlite3.IntegrityError):
            raw.execute(
                "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
                "VALUES ('2026-01-02', 'Claude', 'x', '', 'shared')"
            )
    with closing(db.connect(path)) as conn:
        assert "'shared'" in _kind_sql(conn)
        assert conn.execute("SELECT title FROM ai_proposals WHERE id = 7").fetchone()[0] == (
            "Old one"
        )
        assert conn.execute("SELECT COUNT(*) FROM ai_proposal_items").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM ai_shared_items").fetchone()[0] == 0
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 34
    with closing(db.connect(path)) as again:  # idempotent
        assert conn is not again
        assert again.execute("SELECT COUNT(*) FROM ai_proposal_items").fetchone()[0] == 1


def test_a_database_from_before_schema_29_keeps_its_items(tmp_path: Path) -> None:
    """Schema 29 adds `kind` with the narrow CHECK in the same migration: the rebuild must
    still happen with foreign keys off (its items would be cascade-deleted otherwise)."""
    path = tmp_path / "v28.db"
    _at_schema_33(path)
    with closing(sqlite3.connect(path)) as raw:
        columns = [r[1] for r in raw.execute("PRAGMA table_info(ai_proposals)")]
        kept = [c for c in columns if c not in ("kind", "account_key", "direct")]
        v28 = next(t for t in migrations_v28.SCHEMA if "ai_proposals (" in t)
        raw.execute("PRAGMA foreign_keys = OFF")
        with raw:
            raw.execute(v28.replace("IF NOT EXISTS ai_proposals", "staging", 1))
            names = ", ".join(kept)
            raw.execute(f"INSERT INTO staging ({names}) SELECT {names} FROM ai_proposals")
            raw.execute("DROP TABLE ai_proposals")
            raw.execute("ALTER TABLE staging RENAME TO ai_proposals")
            raw.execute("PRAGMA user_version = 28")
        assert "kind" not in [r[1] for r in raw.execute("PRAGMA table_info(ai_proposals)")]
    with closing(db.connect(path)) as conn:
        assert "'shared'" in _kind_sql(conn)
        assert conn.execute("SELECT COUNT(*) FROM ai_proposal_items").fetchone()[0] == 1
