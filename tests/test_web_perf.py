"""The app measures each request when its mode has a recorder (the hosted app does)."""

from __future__ import annotations

import os
import time
from contextlib import closing
from dataclasses import dataclass, replace
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import config, db, perf
from michelito.web.app import create_app, local_mode
from michelito.web.workspace import Workspace
from tests.test_spending import seed
from tests.test_web_proposals import WRITE, _propose


@dataclass(frozen=True)
class Seen:
    route: str
    method: str
    status: int
    total_ms: float
    parts: dict[str, perf.Part]
    database: Path | None


class Fake:
    def __init__(self) -> None:
        self.seen: list[Seen] = []

    def record(  # noqa: PLR0913
        self,
        trace: perf.Trace,
        route: str,
        method: str,
        status: int,
        total_ms: float,
        database: Path | None,
    ) -> None:
        parts = {name: replace(part) for name, part in trace.parts.items()}
        self.seen.append(Seen(trace.label or route, method, status, total_ms, parts, database))


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "michelito.db"
    with closing(db.connect(found)) as conn:
        seed(conn)
    return found


def _client(path: Path, sink: Fake | None) -> TestClient:
    mode = replace(local_mode(Workspace(path, config.Paths(path.parent).holders)), perf=sink)
    app = create_app(path, today=lambda: date(2026, 2, 12), mode=mode)
    return TestClient(app, "http://127.0.0.1")


def test_a_request_is_recorded_with_its_route_template_and_parts(path: Path) -> None:
    sink = Fake()
    answer = _client(path, sink).get("/api/months")
    assert answer.status_code == 200
    [seen] = sink.seen
    assert (seen.route, seen.method, seen.status) == ("/api/months", "GET", 200)
    assert seen.database == path
    assert seen.parts["db"].n >= 1
    assert seen.parts["flow"].n == 1  # the first request loads it
    assert seen.total_ms > 0
    timing = answer.headers["Server-Timing"]
    assert "db;dur=" in timing
    assert "total;dur=" in timing


def test_a_kept_flow_is_not_loaded_again(path: Path) -> None:
    sink = Fake()
    client = _client(path, sink)
    old = time.time() - 60  # a file written just now cannot be told apart yet (`flow_cache`)
    os.utime(path, (old, old))
    client.get("/api/months")
    client.get("/api/months")
    assert sink.seen[1].parts["flow"].n == 0


def test_the_template_hides_the_ids_in_the_path(path: Path) -> None:
    sink = Fake()
    proposal_id, flow = _propose(path)
    _client(path, sink).post(
        f"/api/proposals/{proposal_id}/apply", json={"item_ids": []}, headers=WRITE
    )
    assert sink.seen[0].route == "/api/proposals/{proposal_id}/apply"


def test_internal_calls_add_to_the_request_that_made_them(path: Path) -> None:
    sink = Fake()
    proposal_id, _ = _propose(path)
    client = _client(path, sink)
    items = client.get("/api/proposals").json()[0]["items"]
    sink.seen.clear()
    answer = client.post(
        f"/api/proposals/{proposal_id}/apply",
        json={"item_ids": [i["id"] for i in items]},
        headers=WRITE,
    )
    assert answer.status_code == 200
    [seen] = sink.seen  # the internal calls are not rows of their own
    assert seen.parts["internal"].n >= 1
    assert seen.parts["internal"].ms > 0


def test_a_path_without_a_route_is_not_recorded(path: Path) -> None:
    sink = Fake()
    _client(path, sink).get("/api/no-such-thing")
    assert sink.seen == []


def test_without_a_recorder_nothing_is_measured(path: Path) -> None:
    answer = _client(path, None).get("/api/months")
    assert "Server-Timing" not in answer.headers


def test_a_failing_store_never_breaks_the_answer(path: Path) -> None:
    from michelito.perf_store import PerfStore, Recorder

    class Failing(PerfStore):
        def record(self, request: object) -> None:
            raise RuntimeError("bug in the store")

    sink = Recorder(Failing(path.parent / "perf.db"), secret=b"s" * 32)
    mode = replace(local_mode(Workspace(path, config.Paths(path.parent).holders)), perf=sink)
    app = create_app(path, today=lambda: date(2026, 2, 12), mode=mode)
    assert TestClient(app, "http://127.0.0.1").get("/api/months").status_code == 200


def test_a_request_that_fails_is_recorded_as_a_500(path: Path) -> None:
    def register(app, connection, load_flow) -> None:  # noqa: ANN001, ARG001
        @app.get("/api/boom")
        def boom() -> None:
            raise RuntimeError("made-up failure")

    sink = Fake()
    mode = replace(
        local_mode(Workspace(path, config.Paths(path.parent).holders)), perf=sink, register=register
    )
    app = create_app(path, today=lambda: date(2026, 2, 12), mode=mode)
    client = TestClient(app, "http://127.0.0.1", raise_server_exceptions=False)
    assert client.get("/api/boom").status_code == 500
    assert [(s.route, s.status) for s in sink.seen] == [("/api/boom", 500)]
