"""Schema 42: the last statement a transfer voucher has seen.

Self-contained like `migrations_v41`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `alerts` gets `after_statement`: the highest `statements.id` stored when the voucher was
  entered. A voucher only matches rows of statements stored after it (`live_match`), whichever
  run reconciles them, so a failed reconcile or an undone delete does not leave it unmatched
  for good. Other alerts keep 0 (it does not apply to them). The vouchers already stored take
  the highest id stored now: every statement row they could have been was refused when they
  were entered (`vouchers` refuses a voucher a stored row would confirm).
"""

from __future__ import annotations

import sqlite3

VERSION = 42

COLUMN = "after_statement"
DEFINITION = "INTEGER NOT NULL DEFAULT 0 CHECK (after_statement >= 0)"
_VOUCHER_SOURCE = "voucher"  # `live_store.VOUCHER_SOURCE`


def apply(conn: sqlite3.Connection) -> None:
    """Bring the alerts to schema 42 (idempotent; inside the caller's transaction)."""
    present = {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}
    if COLUMN in present:
        return
    conn.execute(f"ALTER TABLE alerts ADD COLUMN {COLUMN} {DEFINITION}")
    conn.execute(
        f"UPDATE alerts SET {COLUMN} = (SELECT COALESCE(MAX(id), 0) FROM statements) "  # noqa: S608
        "WHERE source = ?",
        (_VOUCHER_SOURCE,),
    )
