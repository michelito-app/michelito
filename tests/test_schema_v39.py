"""Schema 39 (`migrations_v39`): what the person said of a salary deposit (`salary_marks`). A
database at schema 38 migrates forward; a new database has the table. Made-up data."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v39
from michelito.analysis import salary_marks


def _has_table(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'salary_marks'").fetchone()
    return row is not None


def test_a_new_database_has_the_table_with_its_checks(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert _has_table(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 39  # noqa: PLR2004
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO salary_marks VALUES ('fp', 2, '2026-01-01T00:00:00')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO salary_marks VALUES ('', 1, '2026-01-01T00:00:00')")


def test_marks_are_set_changed_and_cleared(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "marks.db")) as conn:
        with conn:
            salary_marks.set_mark(conn, "a", True)
            salary_marks.set_mark(conn, "b", False)
        assert salary_marks.load(conn) == {"a": True, "b": False}
        with conn:
            salary_marks.set_mark(conn, "a", False)
            salary_marks.set_mark(conn, "b", None)
        assert salary_marks.load(conn) == {"a": False}


def test_schema_38_migrates(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    with closing(db.connect(path)) as conn:
        with conn:
            conn.execute("DROP TABLE salary_marks")
        conn.execute("PRAGMA user_version = 38")
    with closing(db.connect(path)) as conn:
        assert _has_table(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        migrations_v39.apply(conn)
        migrations_v39.apply(conn)
        assert _has_table(conn)
