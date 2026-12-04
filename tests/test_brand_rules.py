"""A rule for a whole brand: every branch that starts with the same distinctive word."""

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import categories
from michelito.web.app import create_app
from tests.test_spending import seed

WRITE = {"X-Michelito": "1"}
BRANCHES = ("FICTOCAFE MALL SANTO DOMINGO", "FICTOCAFE AEROPUERTO PUNTA CANA")


@pytest.mark.parametrize(
    ("merchant", "brand"),
    [
        ("FICTOCAFE MALL", "FICTOCAFE"),
        ("INVENTOMART", "INVENTOMART"),
        ("SUPERMERCADO INVENTADO", None),  # a generic word, not a brand
        ("FARMACIA INVENTADA", None),
        ("FARM INVENTADA", None),
        ("PAYPAL FICTICIO", None),  # a payment processor in front of the merchant
        ("ABC TIENDA", None),  # too short to be distinctive
        ("CASA123 FICTICIA", None),  # not only letters
        ("UBER VIAJES", None),  # already grouped by an alias: "UBER" would take Uber Eats too
        ("AMAZON", None),
        ("UBER TRIP", None),  # its word would also take the "UBER EATS" alias
        ("WAL MART", None),
        ("FERRETERIA INVENTADA", None),
        ("CLINICA INVENTADA", None),
        ("NUEVA TIENDA FICTICIA", None),
        ("MB A", None),
        ("", None),
    ],
)
def test_brand_word(merchant: str, brand: str | None) -> None:
    assert categories.brand_word(merchant) == brand


@pytest.fixture
def db_path(tmp_path: Path) -> Path:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
        statement_id = conn.execute(
            "SELECT s.id FROM statements s JOIN accounts a ON a.id = s.account_id "
            "WHERE a.kind = 'credit_card' ORDER BY s.id LIMIT 1"
        ).fetchone()[0]
        day = conn.execute(
            "SELECT MAX(transacted_on) FROM transactions WHERE statement_id = ?", (statement_id,)
        ).fetchone()[0]
        with conn:
            for offset, description in enumerate(BRANCHES):
                conn.execute(
                    "INSERT INTO transactions (statement_id, sequence, transacted_on, description,"
                    " amount_cents, direction, currency, mcc, raw_line) "
                    "VALUES (?, ?, ?, ?, 25000, 'debit', 'DOP', '5411', 'x')",
                    (statement_id, 9000 + offset, day, description),
                )
    return path


@pytest.fixture
def client(db_path: Path) -> TestClient:
    return TestClient(create_app(db_path, today=lambda: date(2026, 10, 20)), "http://127.0.0.1")


def _rows(client: TestClient) -> list[dict]:
    months = [m["month"] for m in client.get("/api/months").json()]
    params = {"from": months[-1], "to": months[0], "limit": 500}
    return client.get("/api/transactions", params=params).json()["items"]


def _branches(client: TestClient) -> list[dict]:
    return [r for r in _rows(client) if r["description"] in BRANCHES]


def _category_id(client: TestClient, name: str) -> int:
    return next(c["id"] for c in client.get("/api/categories").json() if c["name"] == name)


def test_rows_say_which_brand_they_belong_to(client: TestClient) -> None:
    rows = _rows(client)
    assert {r["brand"] for r in _branches(client)} == {"FICTOCAFE"}
    bank = [r for r in rows if "credit_card" not in r["account"]]
    assert bank and all(r["brand"] is None for r in bank)


def test_brand_scope_moves_every_branch_and_is_a_keyword(client: TestClient) -> None:
    first, second = _branches(client)
    assert first["category"] == second["category"] == categories.GROCERIES
    restaurants = _category_id(client, categories.RESTAURANTS)

    response = client.patch(
        f"/api/transactions/{first['fingerprint']}",
        json={"category_id": restaurants, "scope": "brand"},
        headers=WRITE,
    )

    assert response.status_code == 200, response.text
    assert {r["category"] for r in _branches(client)} == {categories.RESTAURANTS}
    found = next(c for c in client.get("/api/categories").json() if c["id"] == restaurants)
    assert "FICTOCAFE" in found["keywords"]
    entry = client.get("/api/log").json()["items"][0]
    assert entry["kind"] == "keywords"
    assert set(entry["fingerprints"]) >= {first["fingerprint"], second["fingerprint"]}

    undone = client.post(f"/api/log/{entry['id']}/undo", headers=WRITE)
    assert undone.status_code == 200, undone.text
    assert {r["category"] for r in _branches(client)} == {categories.GROCERIES}


def test_brand_scope_replaces_the_branch_rule_and_moves_the_word(client: TestClient) -> None:
    first, _ = _branches(client)
    health = _category_id(client, categories.HEALTH)
    restaurants = _category_id(client, categories.RESTAURANTS)
    client.patch(
        f"/api/transactions/{first['fingerprint']}",
        json={"category_id": health, "scope": "merchant"},
        headers=WRITE,
    )
    client.patch(
        f"/api/transactions/{first['fingerprint']}",
        json={"category_id": health, "scope": "brand"},
        headers=WRITE,
    )

    client.patch(
        f"/api/transactions/{first['fingerprint']}",
        json={"category_id": restaurants, "scope": "brand"},
        headers=WRITE,
    )

    assert {r["category"] for r in _branches(client)} == {categories.RESTAURANTS}
    words = {c["id"]: c["keywords"] for c in client.get("/api/categories").json()}
    assert "FICTOCAFE" in words[restaurants]
    assert "FICTOCAFE" not in words[health]


def test_brand_scope_needs_a_distinctive_card_merchant(client: TestClient) -> None:
    rows = _rows(client)
    bank = next(r for r in rows if "credit_card" not in r["account"])
    generic = next(r for r in rows if r["brand"] is None and "credit_card" in r["account"])
    restaurants = _category_id(client, categories.RESTAURANTS)
    for row in (bank, generic):
        response = client.patch(
            f"/api/transactions/{row['fingerprint']}",
            json={"category_id": restaurants, "scope": "brand"},
            headers=WRITE,
        )
        assert response.status_code == 422


def test_two_branches_fixed_by_hand_propose_the_brand_in_review(client: TestClient) -> None:
    first, second = _branches(client)
    restaurants = _category_id(client, categories.RESTAURANTS)
    for row in (first, second):
        client.patch(
            f"/api/transactions/{row['fingerprint']}",
            json={"category_id": restaurants},
            headers=WRITE,
        )

    items = client.get("/api/review", params={"month": first["day"][:7]}).json()
    rules = [i for i in items if i["kind"] == "possible_rule"]

    assert [(i["brand"], i["category_id"]) for i in rules] == [("FICTOCAFE", restaurants)]
    assert "FICTOCAFE" in rules[0]["reason"]

    dismissed = client.put(
        f"/api/review/possible_rule/{rules[0]['fingerprint']}",
        json={"reviewed": True},
        headers=WRITE,
    )
    assert dismissed.status_code == 200, dismissed.text
    again = client.get("/api/review", params={"month": first["day"][:7]}).json()
    assert [i for i in again if i["kind"] == "possible_rule" and not i["reviewed"]] == []
