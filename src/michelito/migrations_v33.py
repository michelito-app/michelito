"""Schema 33: an AI proposal's item can change more than the category.

Self-contained like `migrations_v32`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

New columns of `ai_proposal_items` (nullable, so no rebuild; schema 28's items read as before):

- `sets_category`: 0 when the item leaves the category alone (its `category_id` is then 0).
- `note`: the note it sets (`''` clears it; NULL leaves it), and `old_note`, the transaction's
  note when it was proposed (what Review shows struck through).
- `one_off`: the one-off flag it sets (NULL leaves it).
- `review_kind`: the review kind it marks as reviewed (NULL: none).
"""

from __future__ import annotations

import sqlite3

VERSION = 33

NOTE_MAX = 500  # `analysis.corrections.NOTE_MAX`
REVIEW_KIND_MAX = 40

COLUMNS = (
    ("sets_category", "INTEGER NOT NULL DEFAULT 1 CHECK (sets_category IN (0, 1))"),
    ("note", f"TEXT CHECK (note IS NULL OR length(note) <= {NOTE_MAX})"),
    ("old_note", f"TEXT NOT NULL DEFAULT '' CHECK (length(old_note) <= {NOTE_MAX})"),
    ("one_off", "INTEGER CHECK (one_off IS NULL OR one_off IN (0, 1))"),
    (
        "review_kind",
        f"TEXT CHECK (review_kind IS NULL OR length(review_kind) BETWEEN 1 AND {REVIEW_KIND_MAX})",
    ),
)


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    return any(row[1] == column for row in conn.execute(f"PRAGMA table_info({table})"))


def apply(conn: sqlite3.Connection) -> None:
    for name, definition in COLUMNS:
        if not _has_column(conn, "ai_proposal_items", name):
            conn.execute(f"ALTER TABLE ai_proposal_items ADD COLUMN {name} {definition}")
