"""Schema 43: a provisional charge the user marked as reversed.

Self-contained like `migrations_v42`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `alerts` gets `user_reversed` (0 or 1): the user said the charge was reversed by hand. A
  reversal the bank reported keeps `voided_by` set and stays 0 here.
- The user's old "Discard" decisions on still-provisional alerts become manual voids: the
  decision turns into `void` and the alert is marked `user_reversed`. A discard left on an alert
  that is no longer provisional (e.g. confirmed) was already answered: its decision row is
  deleted and `user_reversed` stays 0, so it never resurfaces as a reversal. "Keep" decisions
  and bank voids are untouched.
- `review_marks` also accepts `possible_reversal` ("No, two purchases" on "Was it reversed?"):
  `db` widens that CHECK with the others it widens (`_WIDENED_CHECKS`), not here.
"""

from __future__ import annotations

import sqlite3

VERSION = 43

COLUMN = "user_reversed"
DEFINITION = "INTEGER NOT NULL DEFAULT 0 CHECK (user_reversed IN (0, 1))"
_FINGERPRINT_PREFIX = "alert-"


def apply(conn: sqlite3.Connection) -> None:
    """Bring the alerts to schema 43 (idempotent; inside the caller's transaction)."""
    present = {row[1] for row in conn.execute("PRAGMA table_info(alerts)")}
    if COLUMN not in present:
        conn.execute(f"ALTER TABLE alerts ADD COLUMN {COLUMN} {DEFINITION}")
    # The alerts first: once the decisions turn into `void` the discards are no longer found.
    conn.execute(
        f"UPDATE alerts SET {COLUMN} = 1 WHERE status = 'provisional' AND id IN ("  # noqa: S608
        "SELECT CAST(substr(fingerprint, ?) AS INTEGER) FROM provisional_decisions "
        "WHERE decision = 'discard' AND fingerprint LIKE ? || '%')",
        (len(_FINGERPRINT_PREFIX) + 1, _FINGERPRINT_PREFIX),
    )
    conn.execute(
        "UPDATE provisional_decisions SET decision = 'void' WHERE decision = 'discard' "
        "AND fingerprint LIKE ? || '%' AND CAST(substr(fingerprint, ?) AS INTEGER) IN "
        "(SELECT id FROM alerts WHERE status = 'provisional')",
        (_FINGERPRINT_PREFIX, len(_FINGERPRINT_PREFIX) + 1),
    )
    conn.execute("DELETE FROM provisional_decisions WHERE decision = 'discard'")
