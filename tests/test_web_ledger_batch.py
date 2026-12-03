"""Several shared changes on one group in one go (`web.ledger_batch_routes`): a new group with
its expense and the friend's transfer, additions to an existing group (someone joins), equal and
exact splits, payments both ways, one change in the log with one undo, and the refusals (all or
nothing). Made-up data."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.web.app import create_app
from tests.test_spending import _add_bank_rows, seed

WRITE = {"X-Michelito": "1"}
ROSA_SENT = "TOKE DE ROSA FICTICIA"  # +RD$ 1,000
SUPERMARKET = "SUPERMERCADO FICTICIO"  # RD$ 2,000 on 2025-12-28 (synthetic seed)
TO_ANA = "TRANSFERENCIA A ANA FICTICIA"  # -RD$ 300
URL = "/api/shared/batch"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
        _add_bank_rows(
            conn,
            [
                ("2026-01-20", ROSA_SENT, "credit", "100000"),
                ("2026-01-21", TO_ANA, "debit", "30000"),
            ],
        )
    app = create_app(path, today=lambda: date(2026, 2, 1))
    return TestClient(app, "http://127.0.0.1")


def _fp(client: TestClient, text: str) -> str:
    for month in ("2025-12", "2026-01"):
        items = client.get("/api/transactions", params={"month": month}).json()["items"]
        found = next((i for i in items if i["description"].startswith(text)), None)
        if found is not None:
            return found["fingerprint"]
    raise AssertionError(text)


def _cents(values: list[dict]) -> dict[str, int]:
    return {v["currency"]: v["cents"] for v in values}


def _member(group: dict, name: str) -> dict:
    return next(m for m in group["members"] if m["name"] == name)


def _dinner(client: TestClient, **changes: object) -> dict:
    rosa = {"name": "Rosa Ficticia", "alias": "ROSA FICTICIA"}
    body: dict = {
        "new_group": {"name": "Dinner"},
        "expenses": [{"fingerprint": _fp(client, SUPERMARKET), "split": "equal", "people": [rosa]}],
        "payments": [{"fingerprint": _fp(client, ROSA_SENT), "person": rosa}],
    }
    return {**body, **changes}


def test_a_new_group_with_the_expense_and_the_friends_transfer_is_settled(
    client: TestClient,
) -> None:
    made = client.post(URL, json=_dinner(client), headers=WRITE)
    assert made.status_code == 201, made.text
    group = made.json()
    assert group["name"] == "Dinner"
    assert [m["name"] for m in group["members"]] == ["me", "Rosa Ficticia"]
    assert _cents(_member(group, "Rosa Ficticia")["balance"]) == {}
    entry = next(i for i in group["timeline"] if i["kind"] == "entry")
    assert {s["name"]: s["cents"] for s in entry["splits"]} == {
        "me": 100000,
        "Rosa Ficticia": 100000,
    }
    contacts = client.get("/api/shared/contacts").json()["contacts"]
    rosa = next(c for c in contacts if c["name"] == "Rosa Ficticia")
    assert rosa["aliases"] == ["ROSA FICTICIA"]


def test_it_is_one_change_in_the_log_and_one_undo_takes_it_all_back(client: TestClient) -> None:
    headers = {**WRITE, "X-Michelito-Author": "claude"}
    assert client.post(URL, json=_dinner(client), headers=headers).status_code == 201
    log = client.get("/api/log").json()
    newest = log["items"][0]
    assert newest["author"] == "claude"
    undone = client.post(f"/api/log/{newest['id']}/undo", headers=WRITE)
    assert undone.status_code == 200, undone.text
    assert client.get("/api/shared").json()["groups"] == []


def test_an_existing_group_gets_an_expense_and_someone_joins(client: TestClient) -> None:
    made = client.post(
        "/api/shared/groups", json={"name": "House", "people": [{"name": "Ana"}]}, headers=WRITE
    ).json()
    ana = _member(made, "Ana")["id"]
    body = {
        "group_id": made["id"],
        "expenses": [
            {
                "fingerprint": _fp(client, SUPERMARKET),
                "split": "exact",
                "shares": [
                    {"person": {"contact_id": ana}, "cents": 50000},
                    {"person": {"name": "Rosa Ficticia"}, "cents": 70000},
                ],
                "my_cents": 80000,
            }
        ],
    }
    answer = client.post(URL, json=body, headers=WRITE)
    assert answer.status_code == 201, answer.text
    group = answer.json()
    assert [m["name"] for m in group["members"]] == ["me", "Ana", "Rosa Ficticia"]
    assert _cents(_member(group, "Ana")["balance"]) == {"DOP": 50000}
    assert _cents(_member(group, "Rosa Ficticia")["balance"]) == {"DOP": 70000}


def test_a_payment_the_user_made_settles_what_they_owed(client: TestClient) -> None:
    made = client.post(
        "/api/shared/groups", json={"name": "Trip", "people": [{"name": "Ana"}]}, headers=WRITE
    ).json()
    body = {
        "group_id": made["id"],
        "payments": [{"fingerprint": _fp(client, TO_ANA), "person": {"name": "ana"}}],
    }
    answer = client.post(URL, json=body, headers=WRITE)
    assert answer.status_code == 201, answer.text
    # The user paid Ana RD$300 with nothing owed: Ana now owes it back.
    assert _cents(_member(answer.json(), "Ana")["balance"]) == {"DOP": 30000}


def test_refusals_leave_nothing_behind(client: TestClient) -> None:
    exact_wrong = _dinner(
        client,
        expenses=[
            {
                "fingerprint": _fp(client, SUPERMARKET),
                "split": "exact",
                "shares": [{"person": {"name": "Rosa Ficticia"}, "cents": 100}],
                "my_cents": 100,
            }
        ],
    )
    assert client.post(URL, json=exact_wrong, headers=WRITE).status_code == 422
    # A credit as an expense, an expense as a payment.
    swapped = _dinner(
        client,
        expenses=[{"fingerprint": _fp(client, ROSA_SENT), "split": "equal", "people": []}],
        payments=[],
    )
    assert client.post(URL, json=swapped, headers=WRITE).status_code == 422
    # The same transaction twice.
    twice = _dinner(
        client,
        payments=[
            {"fingerprint": _fp(client, ROSA_SENT), "person": {"name": "Rosa Ficticia"}},
            {"fingerprint": _fp(client, ROSA_SENT), "person": {"name": "Rosa Ficticia"}},
        ],
    )
    assert client.post(URL, json=twice, headers=WRITE).status_code in (409, 422)
    # Nothing was created by any of them.
    assert client.get("/api/shared").json()["groups"] == []
    assert client.get("/api/shared/contacts").json()["contacts"] == [] or all(
        c["is_me"] for c in client.get("/api/shared/contacts").json()["contacts"]
    )


def test_group_rules(client: TestClient) -> None:
    made = client.post("/api/shared/groups", json={"name": "Dinner"}, headers=WRITE).json()
    again = client.post(URL, json=_dinner(client), headers=WRITE)  # same name, active
    assert again.status_code == 409
    assert "Dinner" not in again.json()["detail"] or again.json()["detail"]
    neither = {"payments": _dinner(client)["payments"]}
    assert client.post(URL, json=neither, headers=WRITE).status_code == 422
    both = {**_dinner(client), "group_id": made["id"]}
    assert client.post(URL, json=both, headers=WRITE).status_code == 422
    no_expense = _dinner(client, new_group={"name": "Only a payment"}, expenses=[])
    assert client.post(URL, json=no_expense, headers=WRITE).status_code == 422
    empty = {"group_id": made["id"]}
    assert client.post(URL, json=empty, headers=WRITE).status_code == 422
    client.patch(f"/api/shared/groups/{made['id']}", json={"archived": True}, headers=WRITE)
    archived = {"group_id": made["id"], "payments": _dinner(client)["payments"]}
    assert client.post(URL, json=archived, headers=WRITE).status_code == 409
    missing = {"group_id": 999, "payments": _dinner(client)["payments"]}
    assert client.post(URL, json=missing, headers=WRITE).status_code == 404
    me = {
        "group_id": made["id"],
        "payments": [{"fingerprint": _fp(client, ROSA_SENT), "person": {"name": "me"}}],
    }
    client.patch(f"/api/shared/groups/{made['id']}", json={"archived": False}, headers=WRITE)
    assert client.post(URL, json=me, headers=WRITE).status_code in (409, 422)
