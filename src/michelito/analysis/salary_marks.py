"""«Es mi salario»: what the person said of a salary deposit, by fingerprint (schema 39).

Nothing here commits: the caller wraps the write in `with conn:` (and `changelog.track`).
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime


def load(conn: sqlite3.Connection) -> dict[str, bool]:
    rows = conn.execute("SELECT fingerprint, is_salary FROM salary_marks")
    return {row[0]: bool(row[1]) for row in rows}


def set_mark(conn: sqlite3.Connection, fingerprint: str, is_salary: bool | None) -> None:
    """True or False: the person's word; None: back to the detection."""
    if is_salary is None:
        conn.execute("DELETE FROM salary_marks WHERE fingerprint = ?", (fingerprint,))
        return
    conn.execute(
        "INSERT INTO salary_marks (fingerprint, is_salary, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT(fingerprint) DO UPDATE SET is_salary = excluded.is_salary, "
        "updated_at = excluded.updated_at",
        (fingerprint, int(is_salary), datetime.now(UTC).isoformat(timespec="seconds")),
    )
