"""What the Summary already showed the person (`migrations_v38`): the fingerprints of the
transactions it showed and when it last showed something new."""

from __future__ import annotations

import sqlite3
from collections.abc import Iterable
from datetime import UTC, datetime


def seen(conn: sqlite3.Connection) -> frozenset[str]:
    return frozenset(row[0] for row in conn.execute("SELECT fingerprint FROM home_seen"))


def visited_at(conn: sqlite3.Connection) -> datetime | None:
    """When something new was last shown; None before the first visit."""
    row = conn.execute("SELECT seen_at FROM home_visit WHERE id = 1").fetchone()
    return None if row is None else datetime.fromisoformat(row[0])


def mark(conn: sqlite3.Connection, fingerprints: Iterable[str], now: datetime | None = None) -> int:
    """Records `fingerprints` as shown and the visit's moment. Returns how many were new to the
    record; a visit that shows nothing new leaves the database untouched (unless it is the first
    one, which starts the record)."""
    known = seen(conn)
    fresh = sorted({f for f in fingerprints if f} - known)
    if not fresh and visited_at(conn) is not None:
        return 0
    # OR IGNORE: two tabs marking the same visit must not fail each other.
    conn.executemany(
        "INSERT OR IGNORE INTO home_seen (fingerprint) VALUES (?)", [(f,) for f in fresh]
    )
    moment = (now or datetime.now(UTC)).isoformat(timespec="seconds")
    conn.execute(
        "INSERT INTO home_visit (id, seen_at) VALUES (1, ?) "
        "ON CONFLICT (id) DO UPDATE SET seen_at = excluded.seen_at",
        (moment,),
    )
    return len(fresh)
