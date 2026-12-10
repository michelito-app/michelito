"""Notification state inside each account's **encrypted** database (hosted mode only).

The tables are created on first use (`ensure`), like the forwarding inbox's (`inbox_store`), so
a database gets them only once something is written and the schema version does not change
(a local one too, when a card is marked as paid on the Summary: `web.home_routes`):

- `notification_prefs`: one row per kind the person changed (absent: the default,
  `notify_collect.DEFAULT_ON`), with when, so a kind turned on today does not announce old news;
- `notification_events`: the notification record, channel-agnostic: a `(kind, item_key)` exists
  once, whatever tells the person about it;
- `notification_deliveries`: one row per event and channel (`email` today; web push later adds
  its own), with the person's local day, which is also how "one email a day" is kept;
- `notification_paid`: "I already paid" for a card's statement, by `(account id, due date)`: a
  new statement has a new due date, so the mark lasts until the next cut-off;
- `notification_channels`: whether a channel is on account-wide (only `email` today; absent:
  on). Push is switched per device, by having a subscription;
- `push_subscriptions`: the devices that receive web push (`hosted.webpush`), each with the
  sign-in session that turned it on: a device whose session ended (sign-out, sign-out
  everywhere, expiry, a suspended account) gets nothing more and is forgotten
  (`keep_live`). At most `SUBSCRIPTIONS_MAX` (the oldest goes first).

Reads never create the tables (a missing table reads as empty). Nothing here commits: the
caller wraps writes in `with conn:`; `claim` opens its own immediate transaction.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta

from michelito.hosted.notify_collect import DEFAULT_ON, KINDS, Item
from michelito.hosted.webpush import Subscription

EMAIL = "email"
PUSH = "push"
CHANNELS = (EMAIL,)
SUBSCRIPTIONS_MAX = 10
KEPT_DAYS = 400  # events older than this are forgotten (their statements are long gone)

SCHEMA = (
    """CREATE TABLE IF NOT EXISTS notification_prefs (
    kind TEXT PRIMARY KEY CHECK (length(kind) BETWEEN 1 AND 40),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_at TEXT NOT NULL
)""",
    """CREATE TABLE IF NOT EXISTS notification_events (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
    item_key TEXT NOT NULL CHECK (length(item_key) BETWEEN 1 AND 200),
    created_at TEXT NOT NULL,
    UNIQUE (kind, item_key)
)""",
    """CREATE TABLE IF NOT EXISTS notification_deliveries (
    event_id INTEGER NOT NULL REFERENCES notification_events(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (length(channel) BETWEEN 1 AND 20),
    day TEXT NOT NULL CHECK (length(day) = 10),
    sent_at TEXT NOT NULL,
    PRIMARY KEY (event_id, channel)
)""",
    "CREATE INDEX IF NOT EXISTS notification_deliveries_day "
    "ON notification_deliveries(channel, day)",
    """CREATE TABLE IF NOT EXISTS notification_paid (
    account_id INTEGER NOT NULL,
    due_date TEXT NOT NULL CHECK (length(due_date) = 10),
    marked_at TEXT NOT NULL,
    PRIMARY KEY (account_id, due_date)
)""",
    """CREATE TABLE IF NOT EXISTS notification_channels (
    channel TEXT PRIMARY KEY CHECK (length(channel) BETWEEN 1 AND 20),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    updated_at TEXT NOT NULL
)""",
    """CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY CHECK (length(endpoint) BETWEEN 1 AND 1024),
    p256dh TEXT NOT NULL CHECK (length(p256dh) BETWEEN 1 AND 100),
    auth TEXT NOT NULL CHECK (length(auth) BETWEEN 1 AND 40),
    session_key TEXT NOT NULL CHECK (length(session_key) BETWEEN 1 AND 60),
    created_at TEXT NOT NULL
)""",
)


def ensure(conn: sqlite3.Connection) -> None:
    for statement in SCHEMA:
        conn.execute(statement)


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _has(conn: sqlite3.Connection, table: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)
    ).fetchone()
    return row is not None


# Preferences.


def chosen(conn: sqlite3.Connection) -> dict[str, tuple[bool, datetime]]:
    """What the person changed: kind -> (enabled, when)."""
    if not _has(conn, "notification_prefs"):
        return {}
    rows = conn.execute("SELECT kind, enabled, updated_at FROM notification_prefs").fetchall()
    return {
        row[0]: (bool(row[1]), datetime.fromisoformat(row[2])) for row in rows if row[0] in KINDS
    }


def preferences(conn: sqlite3.Connection) -> dict[str, bool]:
    """Every kind and whether it is on (the person's choice, else the default)."""
    found = chosen(conn)
    return {kind: found[kind][0] if kind in found else kind in DEFAULT_ON for kind in KINDS}


def set_preference(conn: sqlite3.Connection, kind: str, enabled: bool) -> None:
    """Turn a kind on or off. Setting it to what it already is keeps its date."""
    if kind not in KINDS:
        raise ValueError(f"unknown notification kind: {kind}")
    ensure(conn)
    if preferences(conn)[kind] == enabled and kind in chosen(conn):
        return
    conn.execute(
        "INSERT INTO notification_prefs (kind, enabled, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT (kind) DO UPDATE SET enabled = excluded.enabled, "
        "updated_at = excluded.updated_at",
        (kind, int(enabled), _now()),
    )


# Channels and devices.


def channel_enabled(conn: sqlite3.Connection, channel: str) -> bool:
    """Whether an account-wide channel is on (on unless the person turned it off)."""
    if channel not in CHANNELS or not _has(conn, "notification_channels"):
        return True
    row = conn.execute(
        "SELECT enabled FROM notification_channels WHERE channel = ?", (channel,)
    ).fetchone()
    return row is None or bool(row[0])


def set_channel(conn: sqlite3.Connection, channel: str, enabled: bool) -> None:
    if channel not in CHANNELS:
        raise ValueError(f"unknown notification channel: {channel}")
    ensure(conn)
    conn.execute(
        "INSERT INTO notification_channels (channel, enabled, updated_at) VALUES (?, ?, ?) "
        "ON CONFLICT (channel) DO UPDATE SET enabled = excluded.enabled, "
        "updated_at = excluded.updated_at",
        (channel, int(enabled), _now()),
    )


def subscriptions(conn: sqlite3.Connection) -> list[Subscription]:
    """The devices that receive push, oldest first."""
    if not _has(conn, "push_subscriptions"):
        return []
    rows = conn.execute(
        "SELECT endpoint, p256dh, auth FROM push_subscriptions ORDER BY created_at, endpoint"
    ).fetchall()
    return [Subscription(row[0], row[1], row[2]) for row in rows]


def subscribe(conn: sqlite3.Connection, subscription: Subscription, session_key: str) -> None:
    """Add a device for that session (or renew its keys and session); past
    `SUBSCRIPTIONS_MAX`, the oldest ones go."""
    ensure(conn)
    conn.execute(
        "INSERT INTO push_subscriptions (endpoint, p256dh, auth, session_key, created_at) "
        "VALUES (?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, "
        "auth = excluded.auth, session_key = excluded.session_key",
        (subscription.endpoint, subscription.p256dh, subscription.auth, session_key, _now()),
    )
    conn.execute(
        "DELETE FROM push_subscriptions WHERE endpoint NOT IN (SELECT endpoint FROM "
        "push_subscriptions ORDER BY created_at DESC, endpoint DESC LIMIT ?)",
        (SUBSCRIPTIONS_MAX,),
    )


def keep_live(conn: sqlite3.Connection, live: set[str]) -> list[Subscription]:
    """Forget the devices whose session is not in `live`; the ones left."""
    if not _has(conn, "push_subscriptions"):
        return []
    rows = conn.execute("SELECT endpoint, session_key FROM push_subscriptions").fetchall()
    for endpoint, key in rows:
        if key not in live:
            conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (endpoint,))
    return subscriptions(conn)


def unsubscribe(conn: sqlite3.Connection, endpoint: str) -> bool:
    """Forget a device; whether it was there."""
    if not _has(conn, "push_subscriptions"):
        return False
    cursor = conn.execute("DELETE FROM push_subscriptions WHERE endpoint = ?", (endpoint,))
    return cursor.rowcount > 0


def subscribed(conn: sqlite3.Connection, endpoint: str) -> bool:
    return any(found.endpoint == endpoint for found in subscriptions(conn))


# "I already paid".


def paid_marks(conn: sqlite3.Connection) -> set[tuple[int, date]]:
    if not _has(conn, "notification_paid"):
        return set()
    rows = conn.execute("SELECT account_id, due_date FROM notification_paid").fetchall()
    return {(int(row[0]), date.fromisoformat(row[1])) for row in rows}


def mark_paid(conn: sqlite3.Connection, account_id: int, due: date) -> None:
    ensure(conn)
    conn.execute(
        "INSERT OR IGNORE INTO notification_paid (account_id, due_date, marked_at) "
        "VALUES (?, ?, ?)",
        (account_id, due.isoformat(), _now()),
    )


def unmark_paid(conn: sqlite3.Connection, account_id: int, due: date) -> None:
    if _has(conn, "notification_paid"):
        conn.execute(
            "DELETE FROM notification_paid WHERE account_id = ? AND due_date = ?",
            (account_id, due.isoformat()),
        )


# The sent log.


def delivered(conn: sqlite3.Connection, channel: str = EMAIL) -> set[tuple[str, str]]:
    """The (kind, key) pairs already delivered through `channel`."""
    if not _has(conn, "notification_deliveries"):
        return set()
    rows = conn.execute(
        "SELECT e.kind, e.item_key FROM notification_deliveries d "
        "JOIN notification_events e ON e.id = d.event_id WHERE d.channel = ?",
        (channel,),
    ).fetchall()
    return {(row[0], row[1]) for row in rows}


def sent_on(conn: sqlite3.Connection, day: date, channel: str = EMAIL) -> bool:
    """Whether something already went out through `channel` on that local day."""
    if not _has(conn, "notification_deliveries"):
        return False
    row = conn.execute(
        "SELECT 1 FROM notification_deliveries WHERE channel = ? AND day = ? LIMIT 1",
        (channel, day.isoformat()),
    ).fetchone()
    return row is not None


def pending(conn: sqlite3.Connection, items: Sequence[Item], channel: str = EMAIL) -> list[Item]:
    """The items not delivered through `channel` yet, in their order."""
    done = delivered(conn, channel)
    return [item for item in items if (item.kind, item.key) not in done]


def claim(
    conn: sqlite3.Connection, items: Sequence[Item], day: date, channel: str = EMAIL
) -> list[Item]:
    """Record that these items go out now through `channel`, in one immediate transaction, and
    return the ones this call claimed. Empty when the day already had a delivery or every item
    was taken (another run got there first): then nothing must be sent."""
    ensure(conn)
    now = _now()
    conn.execute("BEGIN IMMEDIATE")
    try:
        if sent_on(conn, day, channel):
            conn.execute("ROLLBACK")
            return []
        taken = []
        for item in items:
            conn.execute(
                "INSERT OR IGNORE INTO notification_events (kind, item_key, created_at) "
                "VALUES (?, ?, ?)",
                (item.kind, item.key, now),
            )
            event_id = conn.execute(
                "SELECT id FROM notification_events WHERE kind = ? AND item_key = ?",
                (item.kind, item.key),
            ).fetchone()[0]
            cursor = conn.execute(
                "INSERT OR IGNORE INTO notification_deliveries (event_id, channel, day, sent_at) "
                "VALUES (?, ?, ?, ?)",
                (event_id, channel, day.isoformat(), now),
            )
            if cursor.rowcount == 1:
                taken.append(item)
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise
    return taken


def release(
    conn: sqlite3.Connection, items: Sequence[Item], day: date, channel: str = EMAIL
) -> None:
    """Undo a claim whose message certainly did not go out, so a later run tries again."""
    for item in items:
        conn.execute(
            "DELETE FROM notification_deliveries WHERE channel = ? AND day = ? AND event_id = "
            "(SELECT id FROM notification_events WHERE kind = ? AND item_key = ?)",
            (channel, day.isoformat(), item.kind, item.key),
        )


def prune(conn: sqlite3.Connection, today: date) -> None:
    """Forget events and paid marks older than `KEPT_DAYS`."""
    if not _has(conn, "notification_events"):
        return
    before = (today - timedelta(days=KEPT_DAYS)).isoformat()
    conn.execute("DELETE FROM notification_events WHERE created_at < ?", (before,))
    conn.execute("DELETE FROM notification_paid WHERE due_date < ?", (before,))
