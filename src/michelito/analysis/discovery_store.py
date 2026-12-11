"""The per-user state of feature discovery cards and section intros (`discovery_state`, schema
40; see `web.discovery` for the ids). The state only moves forward, seen -> opened -> dismissed,
so a device that showed a card late cannot bring back one the person already dismissed; only
`reset` clears it. Nothing commits: the caller wraps it in `with conn:`."""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime
from typing import Literal

State = Literal["seen", "opened", "dismissed"]
STATES: tuple[State, ...] = ("seen", "opened", "dismissed")
_RANK = {state: rank for rank, state in enumerate(STATES)}
GONE: frozenset[str] = frozenset({"opened", "dismissed"})  # a card in these leaves the queue


def load(conn: sqlite3.Connection) -> dict[str, State]:
    rows = conn.execute("SELECT id, state FROM discovery_state ORDER BY id")
    return {str(row[0]): row[1] for row in rows}


def advance(conn: sqlite3.Connection, item_id: str, state: State) -> State:
    """Store `state` unless the stored one is already as far; returns the state that stays."""
    if state not in _RANK:
        raise ValueError(f"unknown discovery state: {state}")
    conn.execute(
        "INSERT INTO discovery_state (id, state, at) VALUES (?, ?, ?) "
        "ON CONFLICT(id) DO UPDATE SET state = excluded.state, at = excluded.at "
        f"WHERE {_rank_sql('excluded.state')} > {_rank_sql('discovery_state.state')}",
        (item_id, state, datetime.now(UTC).isoformat(timespec="seconds")),
    )
    row = conn.execute("SELECT state FROM discovery_state WHERE id = ?", (item_id,)).fetchone()
    return row[0]


def reset(conn: sqlite3.Connection, item_id: str) -> None:
    conn.execute("DELETE FROM discovery_state WHERE id = ?", (item_id,))


def _rank_sql(column: str) -> str:
    cases = " ".join(f"WHEN '{state}' THEN {rank}" for state, rank in _RANK.items())
    return f"(CASE {column} {cases} END)"
