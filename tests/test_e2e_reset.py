"""The e2e server's reset route (what each Playwright spec file starts with)."""

from __future__ import annotations

import threading
import time
from pathlib import Path

from fastapi.testclient import TestClient

from michelito.web.app import create_app
from tests import e2e_reset
from tests.e2e_server import DEMO_TODAY, build_demo_db

WRITE = {"X-Michelito": "1"}
JANUARY = "2026-01"


def _items(client: TestClient) -> list[dict[str, object]]:
    response = client.get("/api/transactions", params={"month": JANUARY})
    assert response.status_code == 200
    items: list[dict[str, object]] = response.json()["items"]
    return items


def _count(client: TestClient) -> int:
    return len(_items(client))


def test_the_reset_undoes_what_a_spec_wrote(tmp_path: Path) -> None:
    path = tmp_path / "e2e.db"
    build_demo_db(path)
    app = create_app(path, today=lambda: DEMO_TODAY)
    e2e_reset.register(app, path, build_demo_db)
    client = TestClient(app, "http://127.0.0.1")
    fingerprint = _items(client)[0]["fingerprint"]
    note = {"note": "Made-up note"}
    assert client.patch(f"/api/transactions/{fingerprint}", json=note, headers=WRITE).is_success
    assert _items(client)[0]["note"] == "Made-up note"

    assert client.post(e2e_reset.RESET_PATH, headers=WRITE).json() == {"status": "ok"}

    assert _items(client)[0]["fingerprint"] == fingerprint
    assert not _items(client)[0]["note"]


def test_a_request_during_a_reset_waits_for_the_rebuilt_database(tmp_path: Path) -> None:
    path = tmp_path / "e2e.db"
    build_demo_db(path)
    app = create_app(path, today=lambda: DEMO_TODAY)
    started = threading.Event()

    def slow_build(target: Path) -> None:
        started.set()
        time.sleep(0.5)  # the old file is gone while this runs
        build_demo_db(target)

    e2e_reset.register(app, path, slow_build)
    client = TestClient(app, "http://127.0.0.1")
    expected = _count(client)
    reset = threading.Thread(target=lambda: client.post(e2e_reset.RESET_PATH, headers=WRITE))
    reset.start()
    assert started.wait(5)
    response = client.get("/api/transactions", params={"month": JANUARY})
    reset.join()
    assert response.status_code == 200
    assert len(response.json()["items"]) == expected
