""" "Settle": what the user owes a person in a group stops being owed without a payment
(`POST /api/shared/groups/{id}/settle`). Made-up data."""

from __future__ import annotations

from fastapi.testclient import TestClient

from michelito.i18n import t
from tests.test_web_ledger import (  # noqa: F401 (fixtures)
    ANA_SENT,
    WRITE,
    _cents,
    _entry,
    _group,
    _ids,
    _member,
    _pay,
    _tx,
    client,
    db_path,
)


def _overpaid(client: TestClient) -> tuple[int, int, int]:  # noqa: F811
    """Ana owed RD$ 100.00 and paid RD$ 105.14: the user owes her RD$ 5.14."""
    group = _group(client)
    me, people = _ids(group)
    ana = people["Ana"]
    body = {"amount_cents": 20000, "description": "Dinner", "people": [me, ana]}
    _entry(client, group["id"], {**body, "day": "2026-01-10"})
    paid = _pay(
        client,
        group["id"],
        {"from_contact": ana, "to_contact": me, "amount_cents": 10514, "day": "2026-01-12"},
    )
    assert _cents(_member(paid.json(), "Ana")["balance"]) == {"DOP": -514}
    return group["id"], me, ana


def _settle(client: TestClient, group: int, person: int):  # noqa: ANN202, F811
    return client.post(
        f"/api/shared/groups/{group}/settle", json={"contact_id": person}, headers=WRITE
    )


def test_a_small_overpayment_is_closed_and_can_be_undone(client: TestClient) -> None:  # noqa: F811
    group, _, ana = _overpaid(client)

    done = _settle(client, group, ana)

    assert done.status_code == 200, done.text
    assert _member(done.json(), "Ana")["balance"] == []
    made = next(p for p in done.json()["timeline"] if p.get("settlement"))
    assert (made["amount_cents"], made["currency"], made["from_me"]) == (514, "DOP", True)
    entry = client.get("/api/log").json()["items"][0]
    assert entry["kind"] == "settle"
    assert entry["summary"] == t(
        "analysis.changelog_ledger.settled", name="Ana", group="Trip", amount="RD$ 5.14"
    )
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code == 200
    after = client.get(f"/api/shared/groups/{group}").json()
    assert _cents(_member(after, "Ana")["balance"]) == {"DOP": -514}


def test_what_they_owe_each_other_later_still_counts(client: TestClient) -> None:  # noqa: F811
    group, me, ana = _overpaid(client)
    _settle(client, group, ana)

    body = {"amount_cents": 8000, "description": "Taxi", "people": [me, ana], "paid_by": ana}
    after = _entry(client, group, body)

    assert _cents(_member(after, "Ana")["balance"]) == {"DOP": -4000}


def test_debts_in_two_currencies_close_together(client: TestClient) -> None:  # noqa: F811
    group = _group(client)
    me, people = _ids(group)
    ana = people["Ana"]
    for currency, cents in (("DOP", 90000), ("USD", 5000)):
        body = {"amount_cents": cents, "currency": currency, "description": "Hotel"}
        _entry(client, group["id"], {**body, "paid_by": ana, "people": [me, ana]})

    done = _settle(client, group["id"], ana)

    assert done.status_code == 200, done.text
    assert _member(done.json(), "Ana")["balance"] == []


def test_nothing_owed_or_not_a_member_is_refused(client: TestClient) -> None:  # noqa: F811
    group = _group(client)
    _, people = _ids(group)

    assert _settle(client, group["id"], people["Ana"]).status_code == 422
    assert _settle(client, group["id"], 9999).status_code == 404
    assert _settle(client, 9999, people["Ana"]).status_code == 404


def test_a_settlement_never_links_a_transaction(client: TestClient) -> None:  # noqa: F811
    group, _, ana = _overpaid(client)
    done = _settle(client, group, ana).json()
    made = next(p for p in done["timeline"] if p.get("settlement"))
    debit = _tx(client, "TRANSFERENCIA A ROSA")

    linked = client.patch(
        f"/api/shared/payments/{made['id']}",
        json={"fingerprint": debit["fingerprint"]},
        headers=WRITE,
    )

    assert linked.status_code == 422, linked.text
    assert _tx(client, ANA_SENT)
