"""`ops/perf.db`: one row per request, pruned after the retention, reported per route."""

from __future__ import annotations

import logging
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from michelito import perf, perf_store
from michelito.perf_store import PerfStore, Recorder, Request

NOW = datetime(2026, 3, 10, 12, 0, tzinfo=UTC)


def _parts(**ms: float) -> dict[str, perf.Part]:
    return {name: perf.Part(ms.get(name, 0.0), 1 if name in ms else 0) for name in perf.PARTS}


def _request(route: str, total_ms: float, at: datetime = NOW, **ms: float) -> Request:
    return Request(at, route, "GET", 200, total_ms, _parts(**ms), "ab12cd34", 4)


def test_a_request_is_kept_and_reported_per_route(tmp_path: Path) -> None:
    store = PerfStore(tmp_path / "ops" / "perf.db")
    for total in (100, 200, 300, 400, 1000):
        store.record(_request("/api/summary", total, flow=total / 2))
    store.record(_request("/api/proposals/{proposal_id}/apply", 5000, internal=4000))

    rows = store.report(since=NOW - timedelta(days=1))

    assert [r.route for r in rows] == ["/api/proposals/{proposal_id}/apply", "/api/summary"]
    summary = rows[1]
    assert (summary.count, summary.p50_ms, summary.max_ms) == (5, 300, 1000)
    assert summary.p95_ms == 1000
    assert summary.parts["flow"] == (200.0, 1.0)  # average ms, average times
    assert rows[0].parts["internal"] == (4000.0, 1.0)


def test_the_report_can_look_at_one_route(tmp_path: Path) -> None:
    store = PerfStore(tmp_path / "perf.db")
    store.record(_request("/api/summary", 100))
    store.record(_request("/api/months", 50))
    rows = store.report(since=NOW - timedelta(days=1), route="/api/months")
    assert [r.route for r in rows] == ["/api/months"]


def test_rows_older_than_the_retention_are_pruned(tmp_path: Path) -> None:
    store = PerfStore(tmp_path / "perf.db")
    store.record(_request("/api/summary", 100, at=NOW - timedelta(days=31)))
    store.record(_request("/api/summary", 100, at=NOW - timedelta(days=1)))
    store.prune(now=NOW)
    assert store.report(since=NOW - timedelta(days=90))[0].count == 1


def test_the_file_is_private(tmp_path: Path) -> None:
    path = tmp_path / "ops" / "perf.db"
    PerfStore(path)
    assert path.stat().st_mode & 0o777 == 0o600
    assert path.parent.stat().st_mode & 0o777 == 0o700


def test_the_recorder_keeps_only_a_pseudonym_and_a_rounded_size(tmp_path: Path) -> None:
    database = tmp_path / "accounts" / "7" / "michelito.db"
    database.parent.mkdir(parents=True)
    database.write_bytes(b"x" * (3 * 1024 * 1024))
    store = PerfStore(tmp_path / "perf.db")
    recorder = Recorder(store, secret=b"s" * 32, clock=lambda: NOW)

    with perf.tracing() as trace:
        pass
    recorder.record(trace, "/api/summary", "GET", 200, 12.0, database)

    row = store.rows()[0]
    assert len(row.account) == 8
    assert str(database) not in repr(row)
    assert row.size_mb == 4  # 3 MB rounded up to a power of two
    other = Recorder(store, secret=b"t" * 32, clock=lambda: NOW)
    assert other.pseudonym(database) != recorder.pseudonym(database)  # keyed, not a plain hash


def test_a_request_without_a_database_has_no_account(tmp_path: Path) -> None:
    store = PerfStore(tmp_path / "perf.db")
    with perf.tracing() as trace:
        pass
    Recorder(store, secret=b"s" * 32, clock=lambda: NOW).record(
        trace, "/api/auth/start", "POST", 200, 5.0, None
    )
    row = store.rows()[0]
    assert (row.account, row.size_mb) == ("", 0)


def test_a_slow_request_is_also_logged(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    store = PerfStore(tmp_path / "perf.db")
    recorder = Recorder(store, secret=b"s" * 32, clock=lambda: NOW)
    with perf.tracing() as trace:
        pass
    with caplog.at_level(logging.WARNING, logger=perf_store.__name__):
        recorder.record(trace, "/api/summary", "GET", 200, 100.0, None)
        recorder.record(trace, "/api/proposals/{proposal_id}/apply", "POST", 200, 2500.0, None)
    slow = [r.getMessage() for r in caplog.records]
    assert len(slow) == 1
    assert "/api/proposals/{proposal_id}/apply" in slow[0]
    assert "2500" in slow[0]


def test_a_failure_to_record_never_breaks_the_request(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    class Broken(PerfStore):
        def record(self, request: Request) -> None:
            raise sqlite3.OperationalError("disk I/O error")

    recorder = Recorder(Broken(tmp_path / "perf.db"), secret=b"s" * 32, clock=lambda: NOW)
    with perf.tracing() as trace:
        pass
    with caplog.at_level(logging.WARNING, logger=perf_store.__name__):
        recorder.record(trace, "/api/summary", "GET", 200, 1.0, None)
    assert any("not recorded" in r.getMessage() for r in caplog.records)
