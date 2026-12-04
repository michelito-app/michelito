"""Schema 35 (`migrations_v35`): the change log allows the author `gemini` and the target
`insight`. A database at schema 34 migrates forward keeping its entries, their rows and their
fingerprints; a new database has it all. Made-up data."""

from __future__ import annotations

import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v35


def _log_sql(conn: sqlite3.Connection) -> str:
    return str(
        conn.execute("SELECT sql FROM sqlite_master WHERE name = 'change_log'").fetchone()[0]
    )


def _entry(conn: sqlite3.Connection, author: str, target_type: str) -> None:
    conn.execute(
        "INSERT INTO change_log (at, author, kind, target_type, target, subject, before_text, "
        "after_text, changes, affected) VALUES ('2026-01-02T10:00:00', ?, 'edit', ?, 't', 's', "
        "'b', 'a', '[]', 1)",
        (author, target_type),
    )


def _at_schema_34(path: Path) -> None:
    """A current database taken back to schema 34, with one entry, its row and fingerprint."""
    with closing(db.connect(path)) as conn:
        _entry(conn, "claude", "merchant")
        conn.execute("INSERT INTO change_log_rows (entry_id, row_key) VALUES (1, 'k')")
        conn.execute("INSERT INTO change_log_fingerprints (entry_id, fingerprint) VALUES (1, 'f')")
        conn.commit()
        old = _log_sql(conn).replace(", 'gemini'", "").replace(", 'insight'", "")
        conn.execute("PRAGMA foreign_keys = OFF")
        with conn:
            conn.execute(re.sub(r'^CREATE TABLE "?change_log"?', "CREATE TABLE staging", old))
            conn.execute("INSERT INTO staging SELECT * FROM change_log")
            conn.execute("DROP TABLE change_log")
            conn.execute("ALTER TABLE staging RENAME TO change_log")
            conn.execute("PRAGMA user_version = 34")
        conn.execute("PRAGMA foreign_keys = ON")


def test_a_new_database_takes_gemini_and_insights(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert not migrations_v35.needs_rebuild(conn)
        _entry(conn, "gemini", "insight")
        with pytest.raises(sqlite3.IntegrityError):
            _entry(conn, "someone", "insight")
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 35


def test_schema_34_migrates_and_keeps_its_entries(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    _at_schema_34(path)
    with closing(sqlite3.connect(path)) as raw, pytest.raises(sqlite3.IntegrityError):
        _entry(raw, "gemini", "merchant")
    with closing(db.connect(path)) as conn:
        assert not migrations_v35.needs_rebuild(conn)
        assert conn.execute("SELECT author FROM change_log WHERE id = 1").fetchone()[0] == "claude"
        assert conn.execute("SELECT COUNT(*) FROM change_log_rows").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM change_log_fingerprints").fetchone()[0] == 1
        _entry(conn, "gemini", "insight")
        conn.commit()
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 35
    with closing(db.connect(path)) as again:  # idempotent
        assert again.execute("SELECT COUNT(*) FROM change_log").fetchone()[0] == 2
