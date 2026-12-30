"""Schema 44: what an AI may record directly, and a debt settled without a payment.

Self-contained like `migrations_v41`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `ai_proposals.kind` also allows `record`: actions of the app applied through its own routes
  (`web.ai_actions`). SQLite cannot widen a CHECK: the table is rebuilt with the same rows, ids
  and indexes, with foreign keys off, which `db` turns off when `needs_rebuild` says so.
- `ai_record_items`: one action of a `record` proposal (`plan`, the checked JSON), what it does
  (`preview`, from the rehearsal), its reason and its outcome.
- `ai_proposals.direct`: how many changes it counted as when it was recorded directly, without
  waiting in Review (0: it waited for the person, like every earlier one).
- `change_log.proposal_id`: the proposal a change came from (NULL: none, or from before).
- `ledger_payments.settlement`: 1 for a debt of the user closed without paying ("Settle"): no
  money moved, so it never links a transaction.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable

from michelito import migrations_v41

VERSION = 44

KINDS = (*migrations_v41.KINDS, "record")
PLAN_MAX = 16_384
PREVIEW_MAX = 65_536
REASON_MAX = migrations_v41.REASON_MAX
KIND_CHECK = "CHECK (kind IN ({}))".format(", ".join(f"'{k}'" for k in KINDS))
_KIND_PATTERN = r"CHECK\s*\(\s*kind\s+IN\s*\([^)]*\)\s*\)"
_MARKER = "'record'"
# The tables `apply` may rebuild or that point to the rebuilt one (for `foreign_key_check`).
TOUCHED = (*migrations_v41.TOUCHED, "ai_record_items")

# (table, column, definition), for `ALTER TABLE ... ADD COLUMN`.
COLUMNS = (
    ("ai_proposals", "direct", "INTEGER NOT NULL DEFAULT 0 CHECK (direct >= 0)"),
    ("change_log", "proposal_id", "INTEGER"),
    ("ledger_payments", "settlement", "INTEGER NOT NULL DEFAULT 0 CHECK (settlement IN (0, 1))"),
)

ITEMS = f"""CREATE TABLE IF NOT EXISTS ai_record_items (
    id INTEGER PRIMARY KEY,
    proposal_id INTEGER NOT NULL REFERENCES ai_proposals(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= {REASON_MAX}),
    plan TEXT NOT NULL CHECK (length(plan) BETWEEN 2 AND {PLAN_MAX}),
    preview TEXT NOT NULL DEFAULT '[]' CHECK (length(preview) <= {PREVIEW_MAX}),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'applied', 'skipped', 'failed')),
    message TEXT NOT NULL DEFAULT ''
)"""
ITEMS_INDEX = "CREATE INDEX IF NOT EXISTS ai_record_items_proposal ON ai_record_items(proposal_id)"

RebuildCheck = Callable[[sqlite3.Connection, str, str, str, str], None]


def _table_sql(conn: sqlite3.Connection, table: str) -> str | None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    return None if row is None else str(row[0])


def needs_rebuild(conn: sqlite3.Connection) -> bool:
    """`ai_proposals` exists without `record` in its kind CHECK."""
    sql = _table_sql(conn, "ai_proposals")
    return sql is not None and _MARKER not in sql


def apply(conn: sqlite3.Connection, rebuild_check: RebuildCheck) -> list[str]:
    """Bring the database to schema 44 (idempotent; inside the caller's transaction). Returns
    the tables it rebuilt."""
    rebuilt = []
    sql = _table_sql(conn, "ai_proposals")
    if (
        sql is not None
        and _MARKER not in sql
        and re.search(_KIND_PATTERN, sql, flags=re.IGNORECASE) is not None
    ):
        rebuild_check(conn, "ai_proposals", sql, _KIND_PATTERN, KIND_CHECK)
        rebuilt.append("ai_proposals")
    for table, column, definition in COLUMNS:
        present = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
        if column not in present:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    conn.execute(ITEMS)
    conn.execute(ITEMS_INDEX)
    return rebuilt
