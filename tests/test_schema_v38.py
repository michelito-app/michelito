"""Schema 38 (`migrations_v38`): what the Summary already showed (`home_seen`, `home_visit`). A
database at schema 37 migrates forward; a new database has the tables. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v38

TABLES = {"home_seen", "home_visit"}


def _tables(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    return {row[0] for row in rows} & TABLES


def test_a_new_database_has_the_tables_with_their_checks(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert _tables(conn) == TABLES
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 38  # noqa: PLR2004
        with conn:
            conn.execute("INSERT INTO home_visit (id, seen_at) VALUES (1, '2026-01-01T00:00:00')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO home_visit (id, seen_at) VALUES (2, '2026-01-01T00:00:00')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO home_seen (fingerprint) VALUES ('')")


def test_schema_37_migrates_and_keeps_its_data(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    with closing(db.connect(path)) as conn:
        with conn:
            conn.execute(
                "INSERT INTO categories (name, kind, created_at) "
                "VALUES ('Made up', 'expense', '2026-01-01')"
            )
        for table in TABLES:
            conn.execute(f"DROP TABLE {table}")
        conn.execute("PRAGMA user_version = 37")
    with closing(db.connect(path)) as conn:
        assert _tables(conn) == TABLES
        assert conn.execute("SELECT 1 FROM categories WHERE name = 'Made up'").fetchone()
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        migrations_v38.apply(conn)
        migrations_v38.apply(conn)
        assert _tables(conn) == TABLES
