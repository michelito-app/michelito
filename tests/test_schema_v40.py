"""Schema 40 (`migrations_v40`): what the person did with each discovery card and section intro
(`discovery_state`). A database at schema 39 migrates forward; a new database has the table."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from michelito import db, migrations_v40
from michelito.analysis import discovery_store


def _has_table(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'discovery_state'").fetchone()
    return row is not None


def test_a_new_database_has_the_table_with_its_checks(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "new.db")) as conn:
        assert _has_table(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION >= 40  # noqa: PLR2004
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO discovery_state VALUES ('budget', 'gone', '2026-01-01')")
        with pytest.raises(sqlite3.IntegrityError):
            conn.execute("INSERT INTO discovery_state VALUES ('', 'seen', '2026-01-01')")


def test_the_state_only_moves_forward(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "state.db")) as conn:
        with conn:
            discovery_store.advance(conn, "budget", "dismissed")
            assert discovery_store.advance(conn, "budget", "seen") == "dismissed"
        assert discovery_store.load(conn) == {"budget": "dismissed"}


def test_schema_39_migrates(tmp_path: Path) -> None:
    path = tmp_path / "old.db"
    with closing(db.connect(path)) as conn:
        with conn:
            conn.execute("DROP TABLE discovery_state")
        conn.execute("PRAGMA user_version = 39")
    with closing(db.connect(path)) as conn:
        assert _has_table(conn)
        assert conn.execute("PRAGMA user_version").fetchone()[0] == db.SCHEMA_VERSION


def test_apply_is_idempotent(tmp_path: Path) -> None:
    with closing(db.connect(tmp_path / "again.db")) as conn:
        migrations_v40.apply(conn)
        migrations_v40.apply(conn)
        assert _has_table(conn)
