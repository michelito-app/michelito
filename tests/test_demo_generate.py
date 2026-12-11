"""The demo generator: it goes through the real validation and fills every screen."""

from __future__ import annotations

import re
import sqlite3
from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.demo import generate, sample
from michelito.demo import movements as mv
from michelito.parsers.common import validate_statement
from michelito.web.app import create_app
from tests.demo_helpers import TODAY, _restore_providers  # noqa: F401
from tests.test_check_private import check


@pytest.fixture
def template(tmp_path: Path) -> generate.Template:
    generate.use_demo_providers()
    return generate.build_template(tmp_path / "template", TODAY)


@pytest.fixture
def api(template: generate.Template) -> TestClient:
    app = create_app(template.database, holders_path=template.holders, today=lambda: TODAY)
    return TestClient(app, base_url="http://127.0.0.1")


def test_every_generated_statement_balances() -> None:
    found = generate.statements(TODAY)
    assert len(found) > 60
    assert all(validate_statement(s) == () for s in found)


def test_template_goes_through_ingest(template: generate.Template) -> None:
    with closing(sqlite3.connect(template.database)) as conn:
        statuses = dict(conn.execute("SELECT status, COUNT(*) FROM documents GROUP BY status"))
        sources = {row[0] for row in conn.execute("SELECT DISTINCT source FROM documents")}
        count = conn.execute("SELECT COUNT(*) FROM transactions").fetchone()[0]
    assert set(statuses) == {"parsed"}
    assert sources == {"generated"}
    assert count > 500
    assert template.holders.read_text(encoding="utf-8").strip().endswith(mv.PERSONA)
    assert template.seconds < 10


def test_window_is_24_months_ending_this_month(api: TestClient) -> None:
    months = [m["month"] for m in api.get("/api/months").json()]
    assert len(months) == 24
    assert max(months) == TODAY.strftime("%Y-%m")
    assert min(months) == "2024-12"


def test_generation_is_deterministic(tmp_path: Path) -> None:
    first = [s.sections for s in generate.statements(TODAY)]
    assert first == [s.sections for s in generate.statements(TODAY)]


@pytest.mark.parametrize(
    "path",
    [
        "/api/summary",
        "/api/transactions",
        "/api/pending",
        "/api/shared",
        "/api/investments",
        "/api/recurring",
        "/api/accounts",
        "/api/categories",
        "/api/cash-box",
        "/api/reports/compare",
        "/api/budget",
        "/api/review/history",
    ],
)
def test_every_screen_has_data(api: TestClient, path: str) -> None:
    answer = api.get(path)
    assert answer.status_code == 200, answer.text
    assert answer.json()


def test_screens_show_the_stories(api: TestClient) -> None:
    assert api.get("/api/pending").json()["owed_to_me"]
    assert api.get("/api/investments").json()["active_count"] == 1
    providers_ = {i["name"] for i in api.get("/api/recurring").json()["items"]}
    # spanish-data: begin (the demo's made-up providers)
    assert {"Telefónica Ficticia", "Eléctrica Ficticia", "STREAMING FICTICIO"} <= providers_
    # spanish-data: end
    cash = api.get("/api/cash-box").json()
    assert cash["exists"] and cash["lines"]
    # The cash account: concepts, a weekly payment with its last occurrence still to confirm.
    assert {line["concept"] for line in cash["lines"]} >= {generate.CASH_WEEKLY[0]}
    assert [s["frequency"] for s in cash["schedules"]] == ["weekly"]
    assert len(cash["occurrences"]) >= 1
    assert cash["activated_on"] is not None
    review = api.get("/api/review", params={"month": "2026-10"}).json()
    assert {"duplicate", "unusual_income", "large_third_party"} <= {r["kind"] for r in review}
    accounts = api.get("/api/accounts").json()
    assert {"DOP", "USD"} <= set(accounts[0]["currencies"])


def test_shared_has_people_expenses_paid_by_others_and_both_kinds_of_payments(
    api: TestClient,
) -> None:
    home = api.get("/api/shared").json()
    assert len(home["groups"]) == 2 and len(home["people"]) == 3
    trip = next(g for g in home["groups"] if len(g["people"]) == 2)
    group = api.get(f"/api/shared/groups/{trip['id']}").json()
    entries = [i for i in group["timeline"] if i["kind"] == "entry"]
    payments = [i for i in group["timeline"] if i["kind"] == "payment"]
    assert any(not e["paid_by_me"] for e in entries)  # paid by others
    assert any(e["transaction"] for e in entries)  # the user's dinner, linked
    assert {p["transaction"] is None for p in payments} == {True, False}  # unlinked and linked
    review = api.get("/api/review", params={"month": "2026-10"}).json()
    assert "possible_payment" in {r["kind"] for r in review}  # the friend's transfer
    group_moves = [
        i
        for i in api.get("/api/transactions", params={"month": "2026-10"}).json()["items"]
        if i["link"] == "group"
    ]
    assert len(group_moves) == 2  # the user's share of the hotel and the car


def test_budget_and_reserves_start_off_with_suggestions(api: TestClient) -> None:
    assert api.get("/api/budget").json()["active"] is False
    reserves = api.get("/api/reserves").json()
    assert reserves["items"] == []
    names = [s["name"] for s in reserves["suggestions"]]
    assert "Diciembre: Supermercado" in names  # spanish-ui (Christmas)
    assert "MARBETE FICTICIO" in names  # a yearly recurring charge


def test_the_demo_fires_the_discovery_cards_of_unused_features(api: TestClient) -> None:
    """Shared and investments are already in use in the demo (groups, an investment), so their
    cards stay away: those two features are taught by their section intros."""
    cards = {c["id"]: c for c in api.get("/api/discovery").json()["cards"]}
    assert list(cards) == ["installments", "recurring", "one_off", "reserves", "budget"]
    items = {
        i["fingerprint"]: i
        for month in mv.window(TODAY)
        for i in api.get("/api/transactions", params={"month": f"{month:%Y-%m}"}).json()["items"]
    }
    assert items[cards["one_off"]["target"]]["description"] == mv.RECENT_ONE_OFF
    assert items[cards["installments"]["target"]]["description"].startswith(mv.INSTALLMENT)


def test_sample_statement_is_the_next_cut(template: generate.Template) -> None:
    with closing(db.connect(template.database)) as conn:
        first = sample.import_next(conn, TODAY)
        second = sample.import_next(conn, TODAY)
    assert first.balanced and first.transactions > 10
    assert first.period_end.isoformat() == "2026-12-10"
    assert second.period_end.isoformat() == "2027-01-10"
    assert first.months == ["2026-11", "2026-12"]


# What would give away real data: long digit runs, email addresses, user paths.
_SUSPECT = re.compile(r"\d{11,}|@|/home/|/Users/")


def test_nothing_looks_real(template: generate.Template) -> None:
    with closing(sqlite3.connect(template.database)) as conn:
        texts = [row[0] for row in conn.execute("SELECT description FROM transactions")]
        identifiers = {row[0] for row in conn.execute("SELECT key FROM accounts")}
    assert texts and not [t for t in texts if _SUSPECT.search(t)]
    invented = ("FICTICI", "INVENTAD", "SU PAGO GRACIAS", "P2P", "TELFIC", "MARBETE", "PAGO TARJ")
    # Made-up account keys contain one of these Spanish words.
    assert all(any(word in text for word in invented) for text in texts)
    assert all(
        "ficticio" in key or "inventado" in key or "manual" in key for key in identifiers
    )  # spanish-data
    # The same check that runs over the repository, now over the generated data.
    with closing(sqlite3.connect(template.database)) as conn:
        dump = "\n".join(
            " ".join(str(value) for value in row)
            for row in conn.execute(
                "SELECT description, raw_line FROM transactions UNION ALL "
                "SELECT name, key FROM accounts UNION ALL SELECT filename, path FROM documents"
            )
        )
    assert not list(check.scan_text("template", dump))


def test_the_current_month_has_provisional_purchases(api: TestClient) -> None:
    month = TODAY.strftime("%Y-%m")
    rows = api.get("/api/transactions", params={"month": month, "provisional": "true"}).json()
    merchants = {r["merchant"] for r in rows["items"]}
    expected = {m for back, m, _ in generate.PROVISIONALS if TODAY.day > back}
    assert merchants == expected and merchants
    summary = api.get("/api/summary", params={"month": month}).json()
    assert summary["provisional_cents"] > 0
    review = api.get("/api/review", params={"month": month}).json()
    assert not [i for i in review if i["kind"] == "unconfirmed"]


def test_the_template_comes_with_the_used_categories_coloured(
    template: generate.Template, api: TestClient
) -> None:
    """Pre-assigned, so a visitor's first read writes nothing; ten different colours for the
    demo's most used categories."""
    with closing(sqlite3.connect(template.database)) as conn:
        stored = dict(conn.execute("SELECT id, auto_color FROM categories"))
    assert sum(color is not None for color in stored.values()) >= 10
    served = {c["id"]: c["auto_color"] for c in api.get("/api/categories").json()}
    assert served == stored
    coloured = [color for color in stored.values() if color is not None]
    assert len(set(coloured)) == min(len(coloured), 10)
