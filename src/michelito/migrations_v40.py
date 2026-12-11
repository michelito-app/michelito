"""Schema 40 (feature discovery): what the person did with each discovery card and section intro.

Self-contained like `migrations_v39`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `discovery_state`: one row per card or intro id (`web.discovery.IDS`) the person has met:
  `seen` (shown, or the intro closed with "Got it"), `opened` ("See") or `dismissed` ("Not
  interested"). No row: never shown. It is screen state, not a change to the person's data, so it
  is not in the change log; the state only moves forward (`analysis.discovery_store`).
"""

from __future__ import annotations

import sqlite3

VERSION = 40

ID_MAX = 40

SCHEMA = (
    f"""CREATE TABLE IF NOT EXISTS discovery_state (
    id TEXT PRIMARY KEY CHECK (length(id) BETWEEN 1 AND {ID_MAX}),
    state TEXT NOT NULL CHECK (state IN ('seen', 'opened', 'dismissed')),
    at TEXT NOT NULL
)""",
)


def apply(conn: sqlite3.Connection) -> None:
    """Create the discovery table (idempotent; inside the caller's transaction)."""
    for statement in SCHEMA:
        conn.execute(statement)
