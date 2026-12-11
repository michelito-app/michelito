"""Feature discovery through the API: the cards a newcomer's data fires, in priority order; each
card goes away once the person uses its feature; and the per-user state of cards and intros.
Made-up data only (`tests.discovery_data`)."""

from __future__ import annotations

from contextlib import closing
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import discovery_store
from michelito.web import discovery
from michelito.web.app import create_app
from tests import discovery_data as data
from tests.e2e_server import build_newcomer_db
from tests.ledger_helpers import share

WRITE = {"X-Michelito": "1"}


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "michelito.db"
    with closing(db.connect(found)) as conn:
        data.fill(conn)
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: data.TODAY), "http://127.0.0.1")


def _cards(client: TestClient) -> dict[str, dict]:
    response = client.get("/api/discovery")
    assert response.status_code == 200
    return {card["id"]: card for card in response.json()["cards"]}


def _fp(client: TestClient, description: str) -> str:
    items = client.get("/api/transactions", params={"month": "2026-01"}).json()["items"]
    return next(i["fingerprint"] for i in items if i["description"] == description)


def test_a_newcomer_fires_every_card_in_priority_order(client: TestClient) -> None:
    body = client.get("/api/discovery").json()
    assert [c["id"] for c in body["cards"]] == list(discovery.CARDS)
    assert body["states"] == {}


def test_each_card_carries_a_fact_and_where_see_lands(client: TestClient) -> None:
    cards = _cards(client)
    assert cards["installments"]["count"] == 3
    assert cards["installments"]["target"] == _fp(client, data.INSTALLMENT)
    # Groceries, streaming, the monthly installment and the yearly December fair: what the
    # Recurring screen lists too.
    assert cards["recurring"]["count"] == 4
    assert cards["recurring"]["target"]  # the biggest active series
    assert cards["shared"]["target"] == _fp(client, data.DINNER)
    assert cards["one_off"]["target"] == _fp(client, data.BIG_ONE_OFF)
    assert cards["one_off"]["amount_dop_cents"] == 4_500_000
    # The large transfer to a third party and the yield; never the card payment. "See" lands on
    # the transfer (an investment starts from a contribution).
    assert cards["investments"]["count"] == 2
    assert cards["investments"]["amount_dop_cents"] == 6_180_000
    assert cards["investments"]["target"] == _fp(client, data.BIG_TRANSFER)
    assert cards["reserves"]["count"] >= 1
    assert cards["budget"]["count"] == data.MONTH_COUNT


def test_opened_and_dismissed_leave_the_queue_seen_does_not(client: TestClient) -> None:
    assert client.put("/api/discovery/installments", json={"state": "seen"}).status_code == 403
    for item, state in (("installments", "seen"), ("recurring", "opened"), ("shared", "dismissed")):
        response = client.put(f"/api/discovery/{item}", json={"state": state}, headers=WRITE)
        assert response.status_code == 200
        assert response.json() == {"id": item, "state": state}
    body = client.get("/api/discovery").json()
    assert [c["id"] for c in body["cards"]][:2] == ["installments", "one_off"]
    assert body["states"] == {"installments": "seen", "recurring": "opened", "shared": "dismissed"}


def test_intros_have_state_too_and_unknown_ids_are_refused(client: TestClient) -> None:
    response = client.put("/api/discovery/intro:summary", json={"state": "seen"}, headers=WRITE)
    assert response.status_code == 200
    assert client.get("/api/discovery").json()["states"] == {"intro:summary": "seen"}
    unknown = client.put("/api/discovery/intro:settings", json={"state": "seen"}, headers=WRITE)
    assert unknown.status_code == 404
    bad = client.put("/api/discovery/budget", json={"state": "maybe"}, headers=WRITE)
    assert bad.status_code == 422


def test_the_state_only_moves_forward_until_reset(client: TestClient) -> None:
    client.put("/api/discovery/budget", json={"state": "dismissed"}, headers=WRITE)
    # Another device that showed the card later must not bring it back.
    late = client.put("/api/discovery/budget", json={"state": "seen"}, headers=WRITE)
    assert late.json() == {"id": "budget", "state": "dismissed"}
    assert "budget" not in _cards(client)
    assert client.delete("/api/discovery/budget").status_code == 403
    assert client.delete("/api/discovery/budget", headers=WRITE).status_code == 204
    assert "budget" in _cards(client)
    assert client.get("/api/discovery").json()["states"] == {}


def test_repeating_a_state_is_harmless_and_opened_can_still_be_dismissed(
    client: TestClient,
) -> None:
    for state in ("seen", "seen", "opened", "dismissed", "dismissed"):
        kept = client.put("/api/discovery/budget", json={"state": state}, headers=WRITE)
        assert kept.json() == {"id": "budget", "state": state}
    assert client.delete("/api/discovery/intro:settings", headers=WRITE).status_code == 404


def test_with_every_card_gone_the_queue_is_empty(client: TestClient) -> None:
    for card_id in discovery.CARDS:
        client.put(f"/api/discovery/{card_id}", json={"state": "dismissed"}, headers=WRITE)
    body = client.get("/api/discovery").json()
    assert body["cards"] == []
    assert len(body["states"]) == len(discovery.CARDS)
    assert discovery.all_gone(body["states"])
    assert not discovery.all_gone({})


def test_a_card_goes_away_once_the_feature_is_used(client: TestClient, path: Path) -> None:
    dinner = _fp(client, data.DINNER)
    big = _fp(client, data.BIG_ONE_OFF)
    with closing(db.connect(path)) as conn, conn:
        share(conn, dinner, Decimal("4000.00"), people=2, with_whom="Ana")
    marked = client.patch(f"/api/transactions/{big}", json={"one_off": True}, headers=WRITE)
    assert marked.is_success
    activated = client.post("/api/budget/activate", headers=WRITE)
    assert activated.is_success
    cards = _cards(client)
    assert {"shared", "one_off", "budget"}.isdisjoint(cards)
    assert {"installments", "recurring", "investments", "reserves"} <= set(cards)


def test_store_ids_cover_cards_and_the_thirteen_intros() -> None:
    assert len(discovery.INTROS) == 13
    assert set(discovery.IDS) == set(discovery.CARDS) | set(discovery.INTROS)
    assert discovery_store.STATES == ("seen", "opened", "dismissed")


def test_the_e2e_newcomer_server_fires_every_card(tmp_path: Path) -> None:
    found = tmp_path / "newcomer.db"
    build_newcomer_db(found)
    served = TestClient(create_app(found, today=lambda: data.TODAY), "http://127.0.0.1")
    assert [c["id"] for c in served.get("/api/discovery").json()["cards"]] == list(discovery.CARDS)
