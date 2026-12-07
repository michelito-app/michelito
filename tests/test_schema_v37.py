"""Schema 37 (`migrations_v37`): a category's automatic colour (`categories.auto_color`). A database
at schema 36 migrates forward keeping its categories; a new database has it. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v37


def _columns(conn: sqlite3.Connection) -> set[str]:
    return {row[1] for row in conn.execute("PRAGMA table_info(categories)")}


def _at_schema_36(path: Path) -> None:
    """A current database taken back to schema 36, with a coloured user category."""
    with closing(db.connect(path)) as conn:
        with conn:
            conn.execute(
                "INSERT INTO categories (name, kind, color, created_at) "
                "VALUES ('Made up', 'expense', '#112233', '2026-01-01')"
            )
        conn.execute("ALTER TABLE categories DROP COLUMN auto_color")
        conn.execute("PRAGMA user_version = 36")


def test_a_new_database_has_the_column_with_its_check(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert "auto_color" in _columns(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 37  # noqa: PLR2004
        with conn:
            conn.execute("UPDATE categories SET auto_color = '#A3267A' WHERE id = 1")
        for bad in ("red", "#12345", "#12345G", "1234567"):
            with pytest.raises(sqlite3.IntegrityError):
                conn.execute("UPDATE categories SET auto_color = ? WHERE id = 1", (bad,))


def test_schema_36_migrates_and_keeps_its_categories(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_36(path)
    with closing(db.connect(path)) as conn:
        assert "auto_color" in _columns(conn)
        row = conn.execute(
            "SELECT color, auto_color FROM categories WHERE name = 'Made up'"
        ).fetchone()
        assert tuple(row) == ("#112233", None)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        migrations_v37.apply(conn)
        migrations_v37.apply(conn)
        assert "auto_color" in _columns(conn)
