"""The hosted app keeps each request's timings in `<data>/ops/perf.db` (made-up account)."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

from michelito import perf_store
from tests.hosted_helpers import Hosted
from tests.test_hosted_mcp import _connect, _tool, alice, h  # noqa: F401  (fixtures)


def _store(h: Hosted) -> perf_store.PerfStore:  # noqa: F811
    return perf_store.PerfStore(h.data / "ops" / perf_store.FILENAME)


def _since() -> datetime:
    return datetime.now(UTC) - timedelta(days=1)


def test_a_signed_in_request_is_kept_with_a_pseudonym(h: Hosted, alice: TestClient) -> None:  # noqa: F811
    answer = alice.get("/api/months")
    assert answer.status_code == 200
    assert "total;dur=" in answer.headers["Server-Timing"]
    rows = [r for r in _store(h).rows() if r.route == "/api/months"]
    assert len(rows) == 1
    account = h.service.store.account_by_email("alice@example.com")
    assert len(rows[0].account) == 8
    assert str(account.id) != rows[0].account
    assert rows[0].size_mb >= 1
    assert rows[0].parts["db"].n >= 1


def test_a_signed_out_request_has_no_timing_header(h: Hosted) -> None:  # noqa: F811
    answer = h.client().get("/api/months")
    assert answer.status_code == 401
    assert "Server-Timing" not in answer.headers


def test_an_mcp_request_is_named_after_its_tool(h: Hosted, alice: TestClient) -> None:  # noqa: F811
    _, token = _connect(h, alice)
    _tool(h, token, "list_categories")
    routes = [r.route for r in _store(h).report(_since())]
    assert "mcp:list_categories" in routes
    [row] = [r for r in _store(h).rows() if r.route == "mcp:list_categories"]
    assert len(row.account) == 8  # the connector's account, as a pseudonym
    assert "/api/mcp" not in routes  # a tool call is named after its tool, not the endpoint


def test_the_files_are_private(h: Hosted, alice: TestClient) -> None:  # noqa: F811
    alice.get("/api/months")
    path: Path = h.data / "ops" / perf_store.FILENAME
    assert path.stat().st_mode & 0o777 == 0o600


def test_the_server_starts_unmeasured_if_the_file_cannot_be_opened(tmp_path: Path) -> None:
    from tests.hosted_helpers import hosted

    (tmp_path / "hosted" / "ops" / perf_store.FILENAME).mkdir(parents=True)
    server = hosted(tmp_path)
    person = server.sign_in("alice@example.com")
    answer = person.get("/api/months")
    assert "Server-Timing" not in answer.headers
