"""The e2e server's live-sync data and test routes (what the Playwright live specs rely on)."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from michelito.web.app import create_app
from tests import e2e_live, e2e_reset
from tests.e2e_server import DEMO_TODAY, build_demo_db

WRITE = {"X-Michelito": "1"}
FEBRUARY = "2026-02"


def _client(tmp_path: Path) -> TestClient:
    path = tmp_path / "live.db"
    build_demo_db(path, live=True)
    app = create_app(path, today=lambda: DEMO_TODAY)
    e2e_reset.register(app, path, lambda target: build_demo_db(target, live=True))
    e2e_live.register(app, path)
    return TestClient(app, "http://127.0.0.1")


def _pending(client: TestClient) -> list[str]:
    params = {"month": FEBRUARY, "provisional": "true"}
    items = client.get("/api/transactions", params=params).json()["items"]
    return sorted(r["merchant"] for r in items)


BAKERY = e2e_live.FIRST_CHARGE[1]


def test_the_statement_confirms_one_and_leaves_one_to_review(tmp_path: Path) -> None:
    client = _client(tmp_path)
    assert _pending(client) == sorted(
        [
            e2e_live.CONFIRMED[1],
            e2e_live.PENDING[1],
            e2e_live.VANISHED[1],
            e2e_live.NEAR[1],
            BAKERY,
            BAKERY,
        ]
    )
    review = client.get("/api/review", params={"month": FEBRUARY}).json()
    assert not [i for i in review if i["kind"] == "unconfirmed"]

    assert client.post("/e2e/live/statement", headers=WRITE).json() == {"status": "parsed"}
    # The ice cream shop's alert is shadowed by its near row (another amount): not pending.
    # The bakery's day is after the statement: both its charges are still pending.
    assert _pending(client) == sorted([e2e_live.PENDING[1], e2e_live.VANISHED[1], BAKERY, BAKERY])
    review = client.get("/api/review", params={"month": FEBRUARY}).json()
    unconfirmed = {i["merchant"]: i["near"] for i in review if i["kind"] == "unconfirmed"}
    assert unconfirmed.keys() == {e2e_live.VANISHED[1], e2e_live.NEAR[1]}
    assert unconfirmed[e2e_live.VANISHED[1]] == []
    [near] = unconfirmed[e2e_live.NEAR[1]]
    assert (near["description"], near["difference_cents"]) == (e2e_live.NEAR_ROW[1], 250_00)

    assert client.post(e2e_reset.RESET_PATH, headers=WRITE).json() == {"status": "ok"}
    assert len(_pending(client)) == len(e2e_live.PROVISIONALS)


def _asked(client: TestClient) -> tuple[str, int, int]:
    review = client.get("/api/review", params={"month": FEBRUARY}).json()
    [asked] = [i for i in review if i["kind"] == "possible_reversal"]
    first = client.get(f"/api/transactions/{asked['fingerprint']}").json()
    other = client.get(f"/api/transactions/{asked['other_fingerprint']}").json()
    return asked["merchant"], first["amount_cents"], other["amount_cents"]


def test_review_asks_whether_the_first_bakery_charge_was_reversed(tmp_path: Path) -> None:
    client = _client(tmp_path)
    assert _asked(client) == (BAKERY, 190_000, 152_000)
    # Also once the statement is in: it does not cover the bakery's day.
    assert client.post("/e2e/live/statement", headers=WRITE).json() == {"status": "parsed"}
    assert _asked(client) == (BAKERY, 190_000, 152_000)
