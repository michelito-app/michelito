"""`michelito perf`: the hosted server's timings per route, from `ops/perf.db`."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from michelito import cli, perf
from michelito.perf_store import FILENAME, PerfStore, Request


def _seed(data: Path) -> None:
    store = PerfStore(data / "ops" / FILENAME)
    now = datetime.now(UTC)
    for total in (100.0, 300.0):
        parts = {name: perf.Part() for name in perf.PARTS}
        parts["flow"] = perf.Part(total / 2, 1)
        store.record(Request(now, "/api/summary", "GET", 200, total, parts, "ab12cd34", 4))
    parts = {name: perf.Part() for name in perf.PARTS}
    parts["internal"] = perf.Part(4000.0, 5)
    store.record(
        Request(now, "/api/proposals/{proposal_id}/apply", "POST", 200, 4500.0, parts, "", 4)
    )
    store.close()


def test_the_report_shows_each_route_slowest_first(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _seed(tmp_path)
    assert cli.main(["perf", "--data", str(tmp_path)]) == 0
    out = capsys.readouterr().out
    apply = out.index("/api/proposals/{proposal_id}/apply")
    assert apply < out.index("/api/summary")
    assert "internal 4000 ms ×5.0" in out


def test_the_report_can_be_json_and_one_route(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _seed(tmp_path)
    assert cli.main(["perf", "--data", str(tmp_path), "--route", "/api/summary", "--json"]) == 0
    [row] = json.loads(capsys.readouterr().out)
    assert row["route"] == "/api/summary"
    assert (row["count"], row["p50_ms"], row["max_ms"]) == (2, 100.0, 300.0)
    assert row["parts"]["flow"] == {"ms": 100.0, "n": 1.0}


def test_without_timings_it_says_so_and_creates_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert cli.main(["perf", "--data", str(tmp_path)]) == 0
    assert "No request timings" in capsys.readouterr().out
    assert not (tmp_path / "ops" / FILENAME).exists()
