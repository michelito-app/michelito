"""Schema 35: the change log knows a second AI (`gemini`) and the month readings (`insight`).

Self-contained like `migrations_v34`: `db` calls `apply` as one more step of its migration
transaction and takes `VERSION` as the schema version. Idempotent.

- `change_log.author` also allows `gemini` (a change approved from a Gemini proposal, or a
  reading Gemini saved; see `hosted.connector.provider_of`).
- `change_log.target_type` also allows `insight`: a month reading saved, replaced or deleted is
  recorded, so a replaced one can be brought back with "undo".

SQLite cannot widen a CHECK: the table is rebuilt with the same rows, ids and indexes, with
foreign keys off (its rows and fingerprints point to it with ON DELETE CASCADE), which `db`
turns off when `needs_rebuild` says so.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable

VERSION = 35

AUTHORS = ("user", "claude", "gemini")
TARGETS = ("transaction", "merchant", "category", "link", "cash_box", "recurring", "insight")
AUTHOR_CHECK = "CHECK (author IN ({}))".format(", ".join(f"'{a}'" for a in AUTHORS))
TARGET_CHECK = "CHECK (target_type IN ({}))".format(", ".join(f"'{t}'" for t in TARGETS))
_AUTHOR_PATTERN = r"CHECK\s*\(\s*author\s+IN\s*\([^)]*\)\s*\)"
_TARGET_PATTERN = r"CHECK\s*\(\s*target_type\s+IN\s*\([^)]*\)\s*\)"
_MARKERS = ("'gemini'", "'insight'")
# The tables `apply` may rebuild or that point to the rebuilt one (for `foreign_key_check`).
TOUCHED = ("change_log", "change_log_rows", "change_log_fingerprints")

RebuildCheck = Callable[[sqlite3.Connection, str, str, str, str], None]


def _log_sql(conn: sqlite3.Connection) -> str | None:
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'change_log'"
    ).fetchone()
    return None if row is None else str(row[0])


def needs_rebuild(conn: sqlite3.Connection) -> bool:
    """`change_log` exists without `gemini` or `insight` in its CHECKs."""
    sql = _log_sql(conn)
    return sql is not None and not all(marker in sql for marker in _MARKERS)


def apply(conn: sqlite3.Connection, rebuild_check: RebuildCheck) -> list[str]:
    """Bring the change log to schema 35 (idempotent; inside the caller's transaction). Returns
    the tables it rebuilt."""
    if not needs_rebuild(conn):
        return []
    sql = _log_sql(conn)
    assert sql is not None
    widened, count = re.subn(_AUTHOR_PATTERN, AUTHOR_CHECK, sql, count=1, flags=re.IGNORECASE)
    if count != 1:
        raise sqlite3.OperationalError("the author CHECK to widen was not found in change_log")
    rebuild_check(conn, "change_log", widened, _TARGET_PATTERN, TARGET_CHECK)
    return ["change_log"]
