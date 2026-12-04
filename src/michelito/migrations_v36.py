"""Schema 36: an AI proposal's category item can have the scope `brand` (a rule for every branch
of a brand, stored as a category keyword: `web.transactions.apply_edit`).

Self-contained like `migrations_v35`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

SQLite cannot widen a CHECK: `ai_proposal_items` is rebuilt with the same rows, ids and indexes,
with foreign keys off, which `db` turns off when `needs_rebuild` says so.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable

VERSION = 36

SCOPES = ("transaction", "merchant", "brand")
SCOPE_CHECK = "CHECK (scope IN ({}))".format(", ".join(f"'{s}'" for s in SCOPES))
_SCOPE_PATTERN = r"CHECK\s*\(\s*scope\s+IN\s*\([^)]*\)\s*\)"
_MARKER = "'brand'"
# The tables `apply` may rebuild or that point to the rebuilt one (for `foreign_key_check`).
TOUCHED = ("ai_proposals", "ai_proposal_items")

RebuildCheck = Callable[[sqlite3.Connection, str, str, str, str], None]


def _items_sql(conn: sqlite3.Connection) -> str | None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ai_proposal_items'"
    ).fetchone()
    return None if row is None else str(row[0])


def needs_rebuild(conn: sqlite3.Connection) -> bool:
    """`ai_proposal_items` exists without `brand` in its scope CHECK."""
    sql = _items_sql(conn)
    return sql is not None and _MARKER not in sql


def apply(conn: sqlite3.Connection, rebuild_check: RebuildCheck) -> list[str]:
    """Bring the proposal items to schema 36 (idempotent; inside the caller's transaction).
    Returns the tables it rebuilt."""
    if not needs_rebuild(conn):
        return []
    sql = _items_sql(conn)
    assert sql is not None
    rebuild_check(conn, "ai_proposal_items", sql, _SCOPE_PATTERN, SCOPE_CHECK)
    return ["ai_proposal_items"]
