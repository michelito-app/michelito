"""Schema 38: what the Summary already showed (`home_seen`, `home_visit`).

"Since your last visit" on the Summary is the set of transactions the person has not been shown
there yet. `home_seen` keeps the fingerprints that were shown and `home_visit` the moment of the
last time something new was shown (one row). Transactions carry no arrival time of their own, and
a statement that is read again keeps its fingerprints, so a set of fingerprints stays right where
a timestamp would not. No row in `home_visit`: the person has not opened the Summary yet, so there
is nothing to compare with.

Self-contained like `migrations_v37`: `db` calls `apply` as one more step of its migration
transaction. Idempotent.
"""

from __future__ import annotations

import sqlite3

VERSION = 38

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS home_seen (
    fingerprint TEXT PRIMARY KEY CHECK (length(fingerprint) BETWEEN 1 AND 128)
) WITHOUT ROWID""",
    """CREATE TABLE IF NOT EXISTS home_visit (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    seen_at TEXT NOT NULL
)""",
)


def apply(conn: sqlite3.Connection) -> None:
    for statement in SCHEMA:
        conn.execute(statement)
