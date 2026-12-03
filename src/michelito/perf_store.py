"""The hosted server's request timings: `<data>/ops/perf.db`, one row per request.

`Recorder` turns a finished `perf.Trace` into a row: the route's template (never the path with
its ids, nor the query), the method, the status, the total and each part's time and count, the
account as a pseudonym (8 hex characters of an HMAC keyed with the server's secret) and its
database's size rounded up to a power of two megabytes. A request over `SLOW_MS` is also logged
as a warning. A row that cannot be written is logged and dropped: measuring never breaks a
request.

`PerfStore.report` gives, per route, how many requests, their p50/p95/max and the average of
each part (`michelito perf`). Rows older than `KEEP_DAYS` are pruned (the hosted `Sweeper`).
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import math
import os
import sqlite3
import threading
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from michelito import perf

log = logging.getLogger(__name__)

FILENAME = "perf.db"
KEEP_DAYS = 30
SLOW_MS = 2000
PSEUDONYM_CHARS = 8
_MB = 1024 * 1024
_PSEUDONYM_CONTEXT = b"michelito perf account\x00"

_COLUMNS = [f"{name}_ms REAL NOT NULL, {name}_n INTEGER NOT NULL" for name in perf.PARTS]
_SCHEMA = f"""
CREATE TABLE IF NOT EXISTS requests (
    at TEXT NOT NULL,
    route TEXT NOT NULL,
    method TEXT NOT NULL,
    status INTEGER NOT NULL,
    total_ms REAL NOT NULL,
    {", ".join(_COLUMNS)},
    account TEXT NOT NULL,
    size_mb INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS requests_at ON requests (at);
CREATE INDEX IF NOT EXISTS requests_route ON requests (route, at);
"""


@dataclass(frozen=True)
class Request:
    at: datetime
    route: str
    method: str
    status: int
    total_ms: float
    parts: dict[str, perf.Part]
    account: str  # the pseudonym ("" without a database)
    size_mb: int  # the database's size rounded up to a power of two (0 without one)


@dataclass(frozen=True)
class RouteReport:
    route: str
    count: int
    p50_ms: float
    p95_ms: float
    max_ms: float
    parts: dict[str, tuple[float, float]]  # part: (average ms, average times) per request


class PerfStore:
    """The file, created if missing (the server); `read_only` opens an existing one without
    writing anything to it (`michelito perf`, which may run as another user)."""

    def __init__(self, path: Path, read_only: bool = False) -> None:
        self.path = path
        self._guard = threading.Lock()
        if read_only:
            self._conn = sqlite3.connect(
                f"{path.resolve().as_uri()}?mode=ro", uri=True, check_same_thread=False
            )
            return
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._conn = sqlite3.connect(path, check_same_thread=False)
        path.chmod(0o600)
        with self._guard, self._conn:
            self._conn.execute("PRAGMA journal_mode = WAL")
            # A lost last row after a power cut is fine; an fsync on every request is not.
            self._conn.execute("PRAGMA synchronous = NORMAL")
            self._conn.executescript(_SCHEMA)

    def close(self) -> None:
        with self._guard:
            self._conn.close()

    def record(self, request: Request) -> None:
        values: list[object] = [
            request.at.astimezone(UTC).isoformat(timespec="milliseconds"),
            request.route,
            request.method,
            request.status,
            round(request.total_ms, 1),
        ]
        for name in perf.PARTS:
            part = request.parts[name]
            values += [round(part.ms, 1), part.n]
        values += [request.account, request.size_mb]
        marks = ", ".join("?" * len(values))
        with self._guard, self._conn:
            self._conn.execute(f"INSERT INTO requests VALUES ({marks})", values)

    def prune(self, now: datetime | None = None) -> None:
        """Drop the rows older than `KEEP_DAYS`."""
        cutoff = (now or datetime.now(UTC)) - timedelta(days=KEEP_DAYS)
        with self._guard, self._conn:
            self._conn.execute("DELETE FROM requests WHERE at < ?", (_stamp(cutoff),))

    def rows(self) -> list[Request]:
        with self._guard, closing(self._conn.execute("SELECT * FROM requests ORDER BY at")) as cur:
            return [_request(row) for row in cur.fetchall()]

    def report(self, since: datetime, route: str | None = None) -> list[RouteReport]:
        """Per route since `since` (the slowest p95 first)."""
        query = "SELECT * FROM requests WHERE at >= ?"
        args: list[object] = [_stamp(since)]
        if route is not None:
            query += " AND route = ?"
            args.append(route)
        with self._guard, closing(self._conn.execute(query, args)) as cur:
            found = [_request(row) for row in cur.fetchall()]
        by_route: dict[str, list[Request]] = {}
        for request in found:
            by_route.setdefault(request.route, []).append(request)
        reports = [_summarize(name, requests) for name, requests in by_route.items()]
        return sorted(reports, key=lambda r: (-r.p95_ms, r.route))


class Recorder:
    """`perf.Sink` for the hosted app: rows in a `PerfStore`, slow requests in the log."""

    def __init__(
        self,
        store: PerfStore,
        secret: bytes,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.store = store
        self._key = hmac.new(secret, _PSEUDONYM_CONTEXT, hashlib.sha256).digest()
        self._clock = clock

    def pseudonym(self, database: Path) -> str:
        digest = hmac.new(self._key, str(database).encode(), hashlib.sha256).hexdigest()
        return digest[:PSEUDONYM_CHARS]

    def record(
        self,
        trace: perf.Trace,
        route: str,
        method: str,
        status: int,
        total_ms: float,
        database: Path | None,
    ) -> None:
        try:
            self._record(trace, route, method, status, total_ms, database)
        except Exception:  # measuring never breaks a request
            log.exception("request timing not recorded")

    def _record(
        self,
        trace: perf.Trace,
        route: str,
        method: str,
        status: int,
        total_ms: float,
        database: Path | None,
    ) -> None:
        name = trace.label or route
        request = Request(
            self._clock(),
            name,
            method,
            status,
            total_ms,
            dict(trace.parts),
            self.pseudonym(database) if database is not None else "",
            _size_mb(database),
        )
        if total_ms >= SLOW_MS:
            log.warning("slow request: %s %s %.0f ms (%s)", method, name, total_ms, _shown(trace))
        self.store.record(request)

    def prune(self) -> None:
        try:
            self.store.prune(self._clock())
        except (sqlite3.Error, OSError) as error:
            log.warning("request timings not pruned: %s", error)


def _size_mb(database: Path | None) -> int:
    """The file's size rounded up to a power of two megabytes (0: no database, or unreadable)."""
    if database is None:
        return 0
    try:
        size = os.stat(database).st_size
    except OSError:
        return 0
    megabytes = max(1.0, size / _MB)
    return 2 ** math.ceil(math.log2(megabytes))


def _shown(trace: perf.Trace) -> str:
    return ", ".join(
        f"{name} {part.ms:.0f} ms ×{part.n}" for name, part in trace.parts.items() if part.n
    )


def _stamp(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat(timespec="milliseconds")


def _request(row: tuple[Any, ...]) -> Request:
    at, route, method, status, total = row[:5]
    parts = {
        name: perf.Part(float(row[5 + 2 * index]), int(row[6 + 2 * index]))
        for index, name in enumerate(perf.PARTS)
    }
    account, size = row[5 + 2 * len(perf.PARTS) :]
    return Request(
        datetime.fromisoformat(at),
        route,
        method,
        int(status),
        float(total),
        parts,
        account,
        int(size),
    )


def _percentile(sorted_ms: list[float], share: float) -> float:
    """The nearest-rank percentile of an ascending list."""
    rank = max(1, math.ceil(share * len(sorted_ms)))
    return sorted_ms[rank - 1]


def _summarize(route: str, requests: list[Request]) -> RouteReport:
    totals = sorted(r.total_ms for r in requests)
    count = len(requests)
    parts = {
        name: (
            sum(r.parts[name].ms for r in requests) / count,
            sum(r.parts[name].n for r in requests) / count,
        )
        for name in perf.PARTS
    }
    return RouteReport(
        route,
        count,
        _percentile(totals, 0.5),
        _percentile(totals, 0.95),
        totals[-1],
        parts,
    )
