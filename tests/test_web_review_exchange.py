""" "It is a currency exchange" on an unusual income, through the API (demo data, made up).

February's demo has a RD$ 63,700 deposit from a new counterpart on the 12th and a US$ 1,000
transfer out on the 13th: 63.70 per US$, the month's rate.
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito.analysis import categories
from michelito.web.app import create_app
from tests.e2e_server import build_demo_db

WRITE = {"X-Michelito": "1"}
FEBRUARY = "2026-02"
DEPOSIT_CENTS = 6_370_000


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    path = tmp_path / "demo.db"
    build_demo_db(path)
    return TestClient(create_app(path), "http://127.0.0.1")


def _review(client: TestClient) -> dict[str, dict]:
    response = client.get("/api/review", params={"month": FEBRUARY})
    assert response.status_code == 200
    return {item["kind"]: item for item in response.json()}


def _income_cents(client: TestClient) -> int:
    return client.get("/api/summary", params={"month": FEBRUARY}).json()["income_cents"]


def _answer(client: TestClient, fingerprint: str, other: str | None):
    return client.post(
        f"/api/review/unusual_income/{fingerprint}/exchange",
        json={"with_fingerprint": other},
        headers=WRITE,
    )


def _tx(client: TestClient, fingerprint: str) -> dict:
    response = client.get(f"/api/transactions/{fingerprint}")
    assert response.status_code == 200
    return response.json()


def test_the_unusual_income_names_its_pair_and_the_rate(client: TestClient) -> None:
    found = _review(client)
    income, sent = found["unusual_income"], found["large_third_party"]
    pair = income["exchange_with"]
    assert pair["fingerprint"] == sent["fingerprint"]
    assert (pair["day"], pair["amount_cents"], pair["currency"]) == ("2026-02-13", 100000, "USD")
    assert income["exchange_rate"] == "63.7000"
    # Only unusual income carries one: the other kinds keep the field empty.
    assert (sent["exchange_with"], sent["exchange_rate"]) == (None, None)


def test_marking_the_pair_links_both_and_the_income_stops_counting(client: TestClient) -> None:
    before = _income_cents(client)
    found = _review(client)
    income, sent = found["unusual_income"], found["large_third_party"]

    response = _answer(client, income["fingerprint"], sent["fingerprint"])

    assert response.status_code == 200
    body = response.json()
    assert body["fingerprint"] == income["fingerprint"]
    assert isinstance(body["exchange_id"], int) and isinstance(body["log_id"], int)
    linked = _tx(client, income["fingerprint"])
    assert (linked["link"], linked["link_id"], linked["kind"]) == (
        "exchange",
        body["exchange_id"],
        "transfer",
    )
    assert linked["category"] == categories.CURRENCY_EXCHANGE
    # Both legs leave the review list, and the deposit leaves the month's income.
    assert {"unusual_income", "large_third_party"}.isdisjoint(_review(client))
    assert _income_cents(client) == before - DEPOSIT_CENTS


def test_undo_brings_the_income_and_the_item_back(client: TestClient) -> None:
    before = _income_cents(client)
    found = _review(client)
    income, sent = found["unusual_income"], found["large_third_party"]
    log_id = _answer(client, income["fingerprint"], sent["fingerprint"]).json()["log_id"]

    undone = client.post(f"/api/log/{log_id}/undo", headers=WRITE)

    assert undone.status_code == 200
    again = _review(client)
    assert again["unusual_income"]["fingerprint"] == income["fingerprint"]
    assert again["unusual_income"]["exchange_with"]["fingerprint"] == sent["fingerprint"]
    assert _income_cents(client) == before
    assert _tx(client, income["fingerprint"])["link"] == ""


def test_without_a_pair_the_transaction_alone_becomes_an_exchange(client: TestClient) -> None:
    before = _income_cents(client)
    income = _review(client)["unusual_income"]

    response = _answer(client, income["fingerprint"], None)

    assert response.status_code == 200
    body = response.json()
    assert body["exchange_id"] is None and isinstance(body["log_id"], int)
    alone = _tx(client, income["fingerprint"])
    assert (alone["category"], alone["kind"], alone["link"]) == (
        categories.CURRENCY_EXCHANGE,
        "transfer",
        "",
    )
    left = _review(client)
    assert "unusual_income" not in left and "large_third_party" in left  # the other one stays
    assert _income_cents(client) == before - DEPOSIT_CENTS

    assert client.post(f"/api/log/{body['log_id']}/undo", headers=WRITE).status_code == 200
    assert "unusual_income" in _review(client)
    assert _income_cents(client) == before


def test_refusals(client: TestClient) -> None:
    found = _review(client)
    income, sent = found["unusual_income"], found["large_third_party"]
    assert _answer(client, "no-such-transaction", None).status_code == 404
    assert _answer(client, income["fingerprint"], "no-such-transaction").status_code == 404
    # The transfer out is not income; a deposit with itself is not an exchange.
    assert _answer(client, sent["fingerprint"], None).status_code == 422
    assert _answer(client, income["fingerprint"], income["fingerprint"]).status_code == 422
    # Once marked, it no longer counts as income: a second answer is refused.
    assert _answer(client, income["fingerprint"], sent["fingerprint"]).status_code == 200
    assert _answer(client, income["fingerprint"], None).status_code == 422
    # Writes need the header, as everywhere.
    no_header = client.post(f"/api/review/unusual_income/{income['fingerprint']}/exchange", json={})
    assert no_header.status_code == 403
