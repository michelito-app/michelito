"""Schema 32: a loan's fixed charge per installment.

Self-contained like `migrations_v27`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `loans.charge_cents`: what every installment carries that pays neither principal nor
  interest (insurance, a commission). The bank's installment (`loan_installments`) includes it.
"""

from __future__ import annotations

import sqlite3

VERSION = 32

CHARGE_MAX_CENTS = 10**13


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    return any(row[1] == column for row in conn.execute(f"PRAGMA table_info({table})"))


def apply(conn: sqlite3.Connection) -> None:
    if not _has_column(conn, "loans", "charge_cents"):
        conn.execute(
            "ALTER TABLE loans ADD COLUMN charge_cents INTEGER NOT NULL DEFAULT 0 "
            f"CHECK (charge_cents BETWEEN 0 AND {CHARGE_MAX_CENTS})"
        )
