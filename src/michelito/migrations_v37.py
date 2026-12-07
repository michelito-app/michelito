"""Schema 37: a category's automatic colour (`categories.auto_color`).

The server stores the palette colour it hands a used expense category on its first use
(`analysis.category_colors`), so the category keeps it on every screen. The user's `color` wins
while set; clearing it brings the automatic one back. NULL: none handed out yet.

Self-contained like `migrations_v33`: `db` calls `apply` as one more step of its migration
transaction. It runs early (right after the system categories are seeded): `catalog.load` reads
the column and later steps load the movements. Idempotent. The column's CHECK only references
the new column, so `ALTER TABLE ADD COLUMN` can carry it (no rebuild).
"""

from __future__ import annotations

import sqlite3

VERSION = 37

COLUMN = "auto_color"
# Same as `categories.color` (`db.SCHEMA`): NULL or "#RRGGBB".
DEFINITION = (
    "TEXT CHECK (auto_color IS NULL OR (length(auto_color) = 7 AND auto_color GLOB '#*' "
    "AND NOT substr(auto_color, 2) GLOB '*[^0-9A-Fa-f]*'))"
)


def _has_column(conn: sqlite3.Connection) -> bool:
    return any(row[1] == COLUMN for row in conn.execute("PRAGMA table_info(categories)"))


def apply(conn: sqlite3.Connection) -> None:
    if not _has_column(conn):
        conn.execute(f"ALTER TABLE categories ADD COLUMN {COLUMN} {DEFINITION}")
