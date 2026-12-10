"""Schema 39: what the person said of a salary deposit (`salary_marks`).

The pay is detected from the deposits in «Salario» (`analysis.payday`); the person corrects it
with «Es mi salario» in the transaction's sheet. A row says that deposit is (1) or is not (0)
the salary; no row: the detection decides. Kept by fingerprint, apart from `transactions`, so
it survives `parse --retry`, and logged like every other mark (`changelog.TRACKED`).

Self-contained like `migrations_v38`: `db` calls `apply` as one more step of its migration
transaction. Idempotent.
"""

from __future__ import annotations

import sqlite3

VERSION = 39

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS salary_marks (
    fingerprint TEXT PRIMARY KEY CHECK (length(fingerprint) BETWEEN 1 AND 128),
    is_salary INTEGER NOT NULL CHECK (is_salary IN (0, 1)),
    updated_at TEXT NOT NULL
) WITHOUT ROWID""",
)


def apply(conn: sqlite3.Connection) -> None:
    for statement in SCHEMA:
        conn.execute(statement)
