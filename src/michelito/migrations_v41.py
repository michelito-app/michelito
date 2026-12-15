"""Schema 41: transfer vouchers (`alerts` rows that hold a bank transfer voucher) and the
`voucher` proposal kind.

Self-contained like `migrations_v34`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `alerts` gets `direction` (`out` for money that left the account, `in` for money that came in;
  every existing row is `out`), `reference` (the bank's reference of the voucher, unique per
  account), `pair_id` (the alert this one is the other side of) and `excluded_fingerprint` (the
  transaction a voucher was left out of, by its fingerprint).
- `ai_proposals.kind` also allows `voucher`. SQLite cannot widen a CHECK: the table is rebuilt
  with the same rows, ids and indexes, with foreign keys off, which `db` turns off when
  `needs_rebuild` says so.
- `ai_voucher_items`: one item of a `voucher` proposal, a voucher the AI read (`plan`, the JSON
  it gave, already checked), its reason and its outcome.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable

from michelito import migrations_v34

VERSION = 41

KINDS = (*migrations_v34.KINDS, "voucher")
DIRECTIONS = ("out", "in")
REFERENCE_MAX = 40
ITEMS_MAX = 20
PLAN_MAX = 4096
REASON_MAX = 300  # `migrations_v28.REASON_MAX`
KIND_CHECK = "CHECK (kind IN ({}))".format(", ".join(f"'{k}'" for k in KINDS))
_KIND_PATTERN = r"CHECK\s*\(\s*kind\s+IN\s*\([^)]*\)\s*\)"
_MARKER = "'voucher'"
# The tables `apply` may rebuild or that point to the rebuilt one (for `foreign_key_check`).
TOUCHED = (*migrations_v34.TOUCHED, "ai_voucher_items")

_DIRECTION_LIST = ", ".join(f"'{d}'" for d in DIRECTIONS)
# Column -> definition, for `ALTER TABLE alerts ADD COLUMN` (idempotent by `PRAGMA table_info`).
ALERT_COLUMNS = {
    "direction": f"TEXT NOT NULL DEFAULT 'out' CHECK (direction IN ({_DIRECTION_LIST}))",
    "reference": (
        f"TEXT CHECK (reference IS NULL OR length(reference) BETWEEN 1 AND {REFERENCE_MAX})"
    ),
    "pair_id": "INTEGER REFERENCES alerts(id)",
    "excluded_fingerprint": "TEXT CHECK (excluded_fingerprint IS NULL "
    "OR length(excluded_fingerprint) <= 128)",
}
REFERENCE_INDEX = (
    "CREATE UNIQUE INDEX IF NOT EXISTS alerts_reference ON alerts(account_key, reference) "
    "WHERE reference IS NOT NULL"
)

ITEMS = f"""CREATE TABLE IF NOT EXISTS ai_voucher_items (
    id INTEGER PRIMARY KEY,
    proposal_id INTEGER NOT NULL REFERENCES ai_proposals(id) ON DELETE CASCADE,
    reason TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= {REASON_MAX}),
    plan TEXT NOT NULL CHECK (length(plan) BETWEEN 2 AND {PLAN_MAX}),
    status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'applied', 'skipped', 'failed')),
    message TEXT NOT NULL DEFAULT '',
    fingerprint TEXT NOT NULL DEFAULT ''
)"""
ITEMS_INDEX = (
    "CREATE INDEX IF NOT EXISTS ai_voucher_items_proposal ON ai_voucher_items(proposal_id)"
)

RebuildCheck = Callable[[sqlite3.Connection, str, str, str, str], None]


def _table_sql(conn: sqlite3.Connection, table: str) -> str | None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    return None if row is None else str(row[0])


def needs_rebuild(conn: sqlite3.Connection) -> bool:
    """`ai_proposals` exists without `voucher` in its kind CHECK."""
    sql = _table_sql(conn, "ai_proposals")
    return sql is not None and _MARKER not in sql


def apply(conn: sqlite3.Connection, rebuild_check: RebuildCheck) -> list[str]:
    """Bring the alerts and proposals to schema 41 (idempotent; inside the caller's
    transaction). Returns the tables it rebuilt."""
    rebuilt = []
    sql = _table_sql(conn, "ai_proposals")
    if (
        sql is not None
        and _MARKER not in sql
        and re.search(_KIND_PATTERN, sql, flags=re.IGNORECASE) is not None
    ):
        rebuild_check(conn, "ai_proposals", sql, _KIND_PATTERN, KIND_CHECK)
        rebuilt.append("ai_proposals")
    present = {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}
    for column, definition in ALERT_COLUMNS.items():
        if column not in present:
            conn.execute(f"ALTER TABLE alerts ADD COLUMN {column} {definition}")
    conn.execute(REFERENCE_INDEX)
    conn.execute(ITEMS)
    conn.execute(ITEMS_INDEX)
    return rebuilt
