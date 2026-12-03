"""Schema 34: an AI proposal can share expenses and record payments (`web.proposals_shared`).

Self-contained like `migrations_v21`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `ai_proposals.kind` also allows `shared`. SQLite cannot widen a CHECK: the table is rebuilt
  with the same rows, ids and indexes, with foreign keys off (its items, rows and statements
  point to it with ON DELETE CASCADE), which `db` turns off when `needs_rebuild` says so.
- `ai_shared_items`: one item of a `shared` proposal, a group with its expenses and payments
  (`plan`, the JSON the AI gave, already checked), its reason and its outcome.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable

VERSION = 34

KINDS = ("category", "statement", "provisional", "cash", "shared")
PLAN_MAX = 64 * 1024
REASON_MAX = 300  # `migrations_v28.REASON_MAX`
KIND_CHECK = "CHECK (kind IN ({}))".format(", ".join(f"'{k}'" for k in KINDS))
_KIND_PATTERN = r"CHECK\s*\(\s*kind\s+IN\s*\([^)]*\)\s*\)"
_MARKER = "'shared'"
# The tables `apply` may rebuild or that point to the rebuilt one (for `foreign_key_check`).
TOUCHED = ("ai_proposals", "ai_proposal_items", "ai_import_rows", "ai_import_statements")

ITEMS = f"""CREATE TABLE IF NOT EXISTS ai_shared_items (
    id INTEGER PRIMARY KEY,
    proposal_id INTEGER NOT NULL REFERENCES ai_proposals(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= {REASON_MAX}),
    plan TEXT NOT NULL CHECK (length(plan) BETWEEN 2 AND {PLAN_MAX}),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'applied', 'skipped', 'failed')),
    message TEXT NOT NULL DEFAULT ''
)"""
INDEX = "CREATE INDEX IF NOT EXISTS ai_shared_items_proposal ON ai_shared_items(proposal_id)"

RebuildCheck = Callable[[sqlite3.Connection, str, str, str, str], None]


def _table_sql(conn: sqlite3.Connection, table: str) -> str | None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    return None if row is None else str(row[0])


def _kind_sql(conn: sqlite3.Connection) -> str | None:
    """`ai_proposals`' CREATE statement when it has the `kind` column (schema 29 on)."""
    sql = _table_sql(conn, "ai_proposals")
    if sql is None or re.search(_KIND_PATTERN, sql, flags=re.IGNORECASE) is None:
        return None
    return sql


def needs_rebuild(conn: sqlite3.Connection) -> bool:
    """`ai_proposals` exists without `shared` in its kind CHECK. Also before schema 29 (no
    `kind` yet): schema 29 adds it with the narrow CHECK in the same migration, and the rebuild
    must then run with foreign keys off too, or dropping the table would delete its items."""
    sql = _table_sql(conn, "ai_proposals")
    return sql is not None and _MARKER not in sql


def apply(conn: sqlite3.Connection, rebuild_check: RebuildCheck) -> list[str]:
    """Bring the proposals to schema 34 (idempotent; inside the caller's transaction). Returns
    the tables it rebuilt."""
    rebuilt = []
    sql = _kind_sql(conn)
    if sql is not None and _MARKER not in sql:
        rebuild_check(conn, "ai_proposals", sql, _KIND_PATTERN, KIND_CHECK)
        rebuilt.append("ai_proposals")
    conn.execute(ITEMS)
    conn.execute(INDEX)
    return rebuilt
