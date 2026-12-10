"""The Shared home through the API: how old each person's balance is (`debt_since`, the group it
comes from) and "To confirm"'s deposits that look like a payment (`payments`), confirmed through
the usual payment route or answered "No" in To review. Made-up data."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.web.app import create_app
from tests.test_spending import _add_bank_rows, seed
from tests.test_web_ledger import WRITE, _entry, _group, _ids, _pay

CASH_IN = "DEPOSITO EN EFECTIVO FICTICIO"
TODAY = date(2026, 2, 1)


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
        # RD$ 1,500 in cash on January 25: what Luis owes, to the cent; names nobody.
        _add_bank_rows(conn, [("2026-01-25", CASH_IN, "credit", "150000")])
    return TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")


def _trip(client: TestClient) -> tuple[int, int, dict[str, int]]:
    """ "Beach trip": a RD$ 3,500 dinner on January 10 (Ana owes RD$ 1,000 and Luis RD$ 1,500)
    and a RD$ 900 taxi on January 18 (Ana owes RD$ 450)."""
    group = _group(client, "Beach trip", [{"name": "Ana"}, {"name": "Luis"}])
    me, people = _ids(group)
    dinner = {
        "paid_by": me,
        "amount_cents": 350000,
        "description": "Dinner",
        "day": "2026-01-10",
        "split": "exact",
        "shares": [
            {"contact_id": me, "cents": 100000},
            {"contact_id": people["Ana"], "cents": 100000},
            {"contact_id": people["Luis"], "cents": 150000},
        ],
    }
    _entry(client, group["id"], dinner)
    taxi = {
        "paid_by": me,
        "amount_cents": 90000,
        "description": "Taxi",
        "day": "2026-01-18",
        "people": [me, people["Ana"]],
    }
    _entry(client, group["id"], taxi)
    return group["id"], me, people


def _person(client: TestClient, name: str) -> dict:
    return next(p for p in client.get("/api/shared").json()["people"] if p["name"] == name)


class TestDebtAge:
    def test_each_person_carries_the_day_and_group_of_the_oldest_unsettled_part(
        self, client: TestClient
    ) -> None:
        group, _, _ = _trip(client)
        ana = _person(client, "Ana")
        assert (ana["debt_since"], ana["debt_group_id"], ana["debt_group"]) == (
            "2026-01-10",
            group,
            "Beach trip",
        )

    def test_a_payment_settles_the_oldest_first_so_the_age_moves_to_the_next_entry(
        self, client: TestClient
    ) -> None:
        group, me, people = _trip(client)
        body = {"from_contact": people["Ana"], "to_contact": me, "amount_cents": 100000}
        assert _pay(client, group, {**body, "day": "2026-01-20"}).status_code == 201
        ana = _person(client, "Ana")
        assert ana["balance"] == [{"currency": "DOP", "cents": 45000}]
        assert ana["debt_since"] == "2026-01-18"
        # The person view says the same.
        assert client.get(f"/api/shared/people/{people['Ana']}").json()["debt_since"] == (
            "2026-01-18"
        )

    def test_a_settled_person_has_no_age(self, client: TestClient) -> None:
        group, me, people = _trip(client)
        body = {"from_contact": people["Luis"], "to_contact": me, "amount_cents": 150000}
        assert _pay(client, group, {**body, "day": "2026-01-20"}).status_code == 201
        luis = _person(client, "Luis")
        assert (luis["balance"], luis["debt_since"], luis["debt_group"]) == ([], None, None)

    def test_what_the_user_owes_is_dated_too(self, client: TestClient) -> None:
        group, me, people = _trip(client)
        body = {
            "paid_by": people["Luis"],
            "amount_cents": 600000,
            "description": "Hotel",
            "day": "2026-01-05",
            "people": [me, people["Luis"]],
        }
        _entry(client, group, body)
        luis = _person(client, "Luis")
        assert luis["balance"] == [{"currency": "DOP", "cents": -150000}]
        assert luis["debt_since"] == "2026-01-05"  # what the user owes him, not the dinner

    def test_mixed_directions_follow_the_first_currency_as_the_pill_does(
        self, client: TestClient
    ) -> None:
        """Luis owes RD$ 1,500 (the dinner on January 10) while the user owes him US$ 25 (a
        US$ 50 museum ticket he paid on January 3). The pill reads the DOP side, so the age is
        the dinner's: what he owes, not the older ticket the other way."""
        group, me, people = _trip(client)
        museum = {
            "paid_by": people["Luis"],
            "amount_cents": 5000,
            "currency": "USD",
            "description": "Museum",
            "day": "2026-01-03",
            "people": [me, people["Luis"]],
        }
        _entry(client, group, museum)
        luis = _person(client, "Luis")
        assert luis["balance"] == [
            {"currency": "DOP", "cents": 150000},
            {"currency": "USD", "cents": -2500},
        ]
        assert luis["debt_since"] == "2026-01-10"


class TestPaymentSuggestions:
    def test_a_deposit_of_exactly_luiss_balance_is_proposed_and_one_tap_records_it(
        self, client: TestClient
    ) -> None:
        group, me, people = _trip(client)
        [found] = client.get("/api/shared").json()["payments"]
        assert (found["description"], found["amount_cents"], found["day"]) == (
            CASH_IN,
            -150000,
            "2026-01-25",
        )
        assert (found["contact_id"], found["contact_name"]) == (people["Luis"], "Luis")
        assert (found["group_id"], found["group_name"], found["payment_id"]) == (
            group,
            "Beach trip",
            None,
        )
        # The same deposit is To review's "possible_payment".
        review = client.get("/api/review", params={"month": "2026-01"}).json()
        assert any(
            i["kind"] == "possible_payment" and i["fingerprint"] == found["fingerprint"]
            for i in review
        )
        # "Yes, from Luis": the usual payment route, linked to the deposit.
        body = {
            "from_contact": found["contact_id"],
            "to_contact": me,
            "amount_cents": abs(found["amount_cents"]),
            "currency": found["currency"],
            "day": found["day"],
            "fingerprint": found["fingerprint"],
        }
        assert _pay(client, found["group_id"], body).status_code == 201
        home = client.get("/api/shared").json()
        assert home["payments"] == []
        luis = next(p for p in home["people"] if p["name"] == "Luis")
        assert luis["balance"] == []

    def test_no_in_to_review_keeps_it_off_the_home(self, client: TestClient) -> None:
        _trip(client)
        [found] = client.get("/api/shared").json()["payments"]
        url = f"/api/review/possible_payment/{found['fingerprint']}"
        assert client.put(url, json={"reviewed": True}, headers=WRITE).status_code == 200
        assert client.get("/api/shared").json()["payments"] == []

    def test_nothing_without_groups(self, client: TestClient) -> None:
        assert client.get("/api/shared").json()["payments"] == []
