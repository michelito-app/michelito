"""The connector's `record_` tools beyond Shared: loans, installments, recurring payments,
exchanges, cash, budget, investments, categories, tags and details. Every bank row, person and
amount is made up."""

from __future__ import annotations

import json
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from michelito.analysis import changelog, spending
from michelito.hosted import mcp_record_tool
from michelito.parsers.common import Section, Statement, Transaction
from michelito.web import ai_actions, ai_policy, ai_records
from tests.helpers import store
from tests.hosted_helpers import WRITE, Hosted, hosted
from tests.test_hosted_mcp import ALICE, _connect, _tool
from tests.test_hosted_mcp_record import _database, _refused
from tests.test_spending import seed
from tests.voucher_helpers import insert_voucher

ROWS = (
    ("2026-01-05", "RETIRO CAJERO AUTOMATICO INVENTADO", "5100.00", "debit"),  # spanish-data
    ("2026-01-06", "DEPOSITO EFECTIVO INVENTADO", "3000.00", "credit"),  # spanish-data
    ("2026-01-08", "CUOTA PRESTAMO INVENTADO", "9000.00", "debit"),  # spanish-data
    ("2026-01-09", "TRANSFERENCIA A FONDO INVENTADO", "20000.00", "debit"),  # spanish-data
    ("2026-01-20", "TRANSFERENCIA DE FONDO INVENTADO", "2000.00", "credit"),  # spanish-data
    ("2026-01-10", "CAMBIO INVENTADO", "12000.00", "credit"),  # spanish-data
)
DOLLARS = (("2026-01-10", "ENVIO INVENTADO", "200.00", "debit"),)  # spanish-data


def _statement(identifier: str, currency: str, rows: tuple[tuple[str, ...], ...]) -> Statement:
    made = tuple(
        Transaction(
            date.fromisoformat(day),
            date.fromisoformat(day),
            text,
            Decimal(amount),
            direction,
            currency,
            None,
            None,
            text,
        )
        for day, text, amount, direction in rows
    )
    debits = sum((r.amount for r in made if r.direction == "debit"), Decimal(0))
    credits = sum((r.amount for r in made if r.direction == "credit"), Decimal(0))
    section = Section(
        currency=currency,
        previous_balance=Decimal(90000),
        closing_balance=Decimal(90000) + credits - debits,
        minimum_payment=None,
        credit_limit=None,
        printed_debits=debits,
        printed_credits=credits,
        transactions=made,
    )
    return Statement(
        parser="demo",
        institution="ficticio",
        kind="checking",
        product="Account",
        identifier=identifier,
        period_end=date(2026, 1, 31),
        due_date=None,
        sections=(section,),
    )


@pytest.fixture
def h(tmp_path: Path) -> Hosted:
    return hosted(tmp_path)


@pytest.fixture
def alice(h: Hosted) -> TestClient:
    client = h.sign_in(ALICE)
    with _database(h) as conn:
        seed(conn)
        store(conn, _statement("111-1", "DOP", ROWS))
        store(conn, _statement("222-2", "USD", DOLLARS))
    return client


@pytest.fixture
def direct(h: Hosted, alice: TestClient) -> str:
    return _connect(h, alice, direct=True)[1]


def _fp(h: Hosted, text: str) -> str:
    with _database(h) as conn:
        return next(m.fingerprint for m in spending.load_all(conn) if text in m.description)


def _send(h: Hosted, token: str, tool: str, *actions: dict[str, Any]) -> dict[str, Any]:
    return _tool(h, token, tool, title="Lo de enero", actions=list(actions))


def _done(h: Hosted, token: str, tool: str, *actions: dict[str, Any]) -> list[int]:
    sent = _send(h, token, tool, *actions)
    assert sent["status"] == "recorded", sent
    return list(sent["change_ids"])


def _rows(h: Hosted) -> dict[str, list[tuple[Any, ...]]]:
    """Every row the change log can put back, without its timestamps."""
    found = {}
    with _database(h) as conn:
        for table in changelog.TRACKED:
            columns = [r[1] for r in conn.execute(f"PRAGMA table_info({table})")]
            kept = [c for c in columns if not c.endswith("_at") and c != "auto_color"]
            if kept:
                rows = conn.execute(f"SELECT {', '.join(kept)} FROM {table}").fetchall()
                if rows:
                    found[table] = sorted((tuple(r) for r in rows), key=repr)
    return found


LOAN = {
    "action": "create_loan",
    "name": "Carro inventado",
    "number": "LN-12345",
    "principal_cents": 50_000_000,
    "rate_bp": 1250,
    "term": 48,
    "start_date": "2025-12-08",
}


def _areas(h: Hosted, client: TestClient) -> dict[str, tuple[str, list[dict[str, Any]]]]:
    atm, deposit, pays, invested, returned, sold, dollars = (
        _fp(h, text)
        for text in (
            "CAJERO AUTOMATICO INVENTADO",
            "DEPOSITO EFECTIVO",
            "CUOTA PRESTAMO",
            "A FONDO",
            "DE FONDO",
            "CAMBIO INVENTADO",
            "ENVIO INVENTADO",
        )
    )
    shop, book = _fp(h, "COLMADO INVENTADO"), _fp(h, "TIENDA ONLINE")
    merchant = client.get(f"/api/transactions/{shop}").json()["merchant"]
    return {
        "loans": (
            "record_loans",
            [
                LOAN,
                {
                    "action": "set_loan_balance",
                    "loan": "carro INVENTADO",
                    "day": "2026-01-31",
                    "balance_cents": 49_000_000,
                },
                {
                    "action": "set_loan_rate",
                    "loan": "Carro inventado",
                    "effective": "2026-02-08",
                    "rate_bp": 1300,
                },
                {
                    "action": "set_loan_installment",
                    "loan": "Carro inventado",
                    "effective": "2026-02-08",
                    "installment_cents": 1_400_000,
                },
                {"action": "link_loan_payment", "loan": "Carro inventado", "fingerprint": pays},
                {"action": "update_loan", "loan": "Carro inventado", "name": "Carro"},
            ],
        ),
        "installments": (
            "record_installments",
            [
                {"action": "create_plan", "fingerprint": shop, "name": "Nevera", "count": 6},
                {"action": "update_plan", "plan": "Nevera", "count": 8},
                {"action": "unlink_installment", "plan": "Nevera", "fingerprint": shop},
                {
                    "action": "link_installment",
                    "plan": "Nevera",
                    "fingerprint": shop,
                    "number": 2,
                },
                {
                    "action": "update_plan",
                    "plan": "Nevera",
                    "owner": {"new_person": "Ana"},
                },
            ],
        ),
        "recurring": (
            "record_recurring",
            [
                {
                    "action": "mark_transaction_recurring",
                    "fingerprint": shop,
                    "cadence": "monthly",
                    "group": "utilities",
                },
                {
                    "action": "mark_recurring",
                    "merchant": merchant,
                    "currency": "DOP",
                    "status": "confirmed",
                    "clear": ["group"],
                },
            ],
        ),
        "exchanges": (
            "record_exchanges",
            [
                {
                    "action": "create_exchange",
                    "fingerprints": [sold, dollars],
                    "agreed_rate": 60.5,
                },
                {"action": "set_month_rate", "month": "2026-01", "value": 61.25},
            ],
        ),
        "cash": (
            "record_cash",
            [
                {"action": "withdrawal_to_cash", "fingerprint": atm},
                {"action": "deposit_from_cash", "fingerprint": deposit},
                {
                    "action": "create_schedule",
                    "kind": "payment",
                    "concept": "Jardinero",
                    "amount_cents": 150_000,
                    "currency": "DOP",
                    "frequency": "monthly",
                    "start_day": "2030-02-01",
                },
                {"action": "pause_schedule", "schedule": "jardinero", "paused": True},
                {
                    "action": "reconcile_cash",
                    "counts": [{"currency": "DOP", "amount_cents": 180_000}],
                },
            ],
        ),
        "investments": (
            "record_investments",
            [
                {"action": "create_investment", "fingerprint": invested, "name": "Fondo"},
                {
                    "action": "add_to_investment",
                    "investment": "Fondo",
                    "fingerprint": returned,
                    "role": "return",
                },
                {
                    "action": "set_credit_role",
                    "investment": "Fondo",
                    "fingerprint": returned,
                    "role": "mixed",
                    "capital_cents": 50_000,
                },
                {"action": "update_investment", "investment": "Fondo", "with_whom": "Ana"},
            ],
        ),
        "labels": (
            "record_labels",
            [
                {"action": "create_category", "name": "Mascota", "kind": "expense"},
                {"action": "update_category", "category": "Mascota", "name": "Perro"},
                {"action": "update_category", "category": "Perro", "hidden": True},
                {"action": "create_tag", "name": "Viaje"},
                {"action": "tag_transactions", "tag": "viaje", "fingerprints": [shop, book]},
                {"action": "untag_transactions", "tag": "Viaje", "fingerprints": [book]},
                {"action": "update_tag", "tag": "Viaje", "name": "Playa"},
            ],
        ),
        "details": (
            "record_details",
            [{"action": "dismiss_one_off_suggestion", "fingerprint": shop, "dismissed": True}],
        ),
    }


@pytest.mark.parametrize(
    "area",
    [
        "loans",
        "installments",
        "recurring",
        "exchanges",
        "cash",
        "investments",
        "labels",
        "details",
    ],
)
def test_an_area_is_recorded_directly_and_undone_to_the_row(
    h: Hosted, alice: TestClient, direct: str, area: str
) -> None:
    tool, actions = _areas(h, alice)[area]
    alice.get("/api/cash-box")
    before = _rows(h)

    changes = _done(h, direct, tool, *actions)

    assert len(changes) >= len(actions) and _rows(h) != before
    authors = {e["author"] for e in alice.get("/api/log").json()["items"][: len(changes)]}
    assert authors == {"claude"}
    for change in reversed(changes):
        undone = _tool(h, direct, "undo_change", change_id=change)
        assert undone["status"] == "recorded", (change, undone)
    after = _rows(h)
    if area == "cash":  # the empty cash account itself is made outside the change
        assert len(after.pop("links")) == 1
    assert after == before


def _budget(h: Hosted, alice: TestClient, token: str) -> None:
    sent = _send(h, token, "record_budget", {"action": "activate_budget"})
    assert sent["status"] == "waiting_for_approval" and "many" in sent["why"]
    (proposal,) = alice.get("/api/proposals").json()
    ids = [r["id"] for r in proposal["records"]]
    path = f"/api/proposals/{proposal['id']}/apply"
    assert alice.post(path, json={"item_ids": ids}, headers=WRITE).status_code == 200


def test_the_budget_and_its_reserves(h: Hosted, alice: TestClient, direct: str) -> None:
    _budget(h, alice, direct)
    before = _rows(h)
    category = next(
        c["name"] for c in alice.get("/api/categories").json() if c["kind"] == "expense"
    )
    shop = _fp(h, "COLMADO INVENTADO")

    changes = _done(
        h,
        direct,
        "record_budget",
        {"action": "set_cap", "category": category, "cap_cents": 1_234_500},
        {"action": "set_cap", "category": category, "clear": ["cap_cents"]},
        {
            "action": "create_reserve",
            "name": "Seguro",
            "amount_cents": 1_200_000,
            "category": category,
            "due_month": "2026-06",
            "every_months": 12,
        },
        {"action": "update_reserve", "reserve": "Seguro", "once": True},
        {"action": "cover_with_reserve", "reserve": "Seguro", "fingerprints": [shop]},
        {"action": "uncover_from_reserve", "reserve": "Seguro", "fingerprint": shop},
    )

    (reserve,) = alice.get("/api/reserves").json()["items"]
    assert (reserve["name"], reserve["every_months"]) == ("Seguro", None)
    for change in reversed(changes):
        assert _tool(h, direct, "undo_change", change_id=change)["status"] == "recorded"
    assert _rows(h) == before


def test_what_a_route_skips_is_not_passed_off_as_recorded(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    category = next(c["id"] for c in alice.get("/api/categories").json() if c["kind"] == "expense")
    reserve = {
        "action": "create_reserve",
        "name": "Seguro",
        "amount_cents": 100,
        "category_id": category,
        "due_month": "2026-06",
    }
    shop, income = _fp(h, "COLMADO INVENTADO"), _fp(h, "DEPOSITO EFECTIVO")
    covers = {
        "action": "cover_with_reserve",
        "reserve": "Seguro",
        "fingerprints": [shop, income],
    }
    why = _refused(h, direct, "record_budget", title="x", actions=[reserve, covers])
    assert why.startswith("not saved: actions[1]") and "fingerprints[1]" in why
    assert alice.get("/api/reserves").json()["items"] == []


@pytest.mark.parametrize(
    ("tool", "setup", "action"),
    [
        ("record_loans", LOAN, {"action": "delete_loan", "loan": "Carro inventado"}),
        (
            "record_labels",
            {"action": "create_tag", "name": "Viaje"},
            {"action": "delete_tag", "tag": "Viaje"},
        ),
        (
            "record_labels",
            None,
            {
                "action": "create_category",
                "name": "Mascota",
                "kind": "expense",
                "keywords": ["colmado"],  # spanish-data
            },
        ),
        (
            "record_labels",
            {"action": "create_category", "name": "Mascota", "kind": "expense"},
            {"action": "update_category", "category": "Mascota", "kind": "income"},
        ),
    ],
)
def test_deleting_and_rules_wait_for_the_person(
    h: Hosted,
    alice: TestClient,
    direct: str,
    tool: str,
    setup: dict[str, Any] | None,
    action: dict[str, Any],
) -> None:
    if setup is not None:
        _done(h, direct, tool, setup)
    before = _rows(h)

    sent = _send(h, direct, tool, action)

    assert sent["status"] == "waiting_for_approval" and _rows(h) == before


def test_giving_up_an_investment_or_closing_an_exchange_waits(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    tool, actions = _areas(h, alice)["investments"]
    _done(h, direct, tool, actions[0])
    lost = {"action": "update_investment", "investment": "Fondo", "written_off": True}
    assert _send(h, direct, tool, lost)["status"] == "waiting_for_approval"

    tool, actions = _areas(h, alice)["exchanges"]
    _done(h, direct, tool, actions[0])
    fingerprint = actions[0]["fingerprints"][0]
    found = alice.get(f"/api/transactions/{fingerprint}").json()["exchange"]["id"]
    closed = {"action": "update_exchange", "exchange_id": found, "closed": True}
    assert _send(h, direct, tool, closed)["status"] == "waiting_for_approval"


def test_the_same_loan_twice_asks_first(h: Hosted, alice: TestClient, direct: str) -> None:
    _done(h, direct, "record_loans", LOAN)
    again = {**LOAN, "number": "LN-54321"}
    why = _refused(h, direct, "record_loans", title="x", actions=[again])
    assert "possible_duplicate" in why


def test_a_paid_card_is_logged_and_undone(h: Hosted, alice: TestClient, direct: str) -> None:
    # The first mark creates its table: the log must take that too.
    with _database(h) as conn:
        assert not conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name = 'notification_paid'"
        ).fetchone()
    accounts = alice.get("/api/accounts").json()
    card = next(a for a in accounts if a.get("to_pay"))
    paid = {
        "action": "mark_card_paid",
        "key": card["key"],
        "due_date": card["to_pay"]["due_date"],
        "paid": True,
    }
    (change,) = _done(h, direct, "record_recurring", paid)
    with _database(h) as conn:
        assert conn.execute("SELECT COUNT(*) FROM notification_paid").fetchone()[0] == 1
    entry = alice.get("/api/log").json()["items"][0]
    assert (entry["kind"], entry["after"]["text"]) == ("card_paid", "ya pagada")  # spanish-ui

    assert _tool(h, direct, "undo_change", change_id=change)["status"] == "recorded"
    with _database(h) as conn:
        assert conn.execute("SELECT COUNT(*) FROM notification_paid").fetchone()[0] == 0


@pytest.mark.parametrize(
    ("tool", "action", "says"),
    [
        ("record_loans", {"action": "delete_loan"}, "loan_id or loan"),
        ("record_loans", {"action": "delete_loan", "loan_id": 1, "loan": "x"}, "loan_id or loan"),
        ("record_loans", {"action": "delete_loan", "loan": "No existe"}, "No existe"),
        ("record_loans", {**LOAN, "colour": "red"}, "colour"),
        (
            "record_installments",
            {"action": "update_plan", "plan_id": 1, "owner": {"persona": "Ana"}},
            "owner.persona",
        ),
        ("record_budget", {"action": "create_loan"}, "unknown action"),
        ("record_recurring", {"action": "mark_recurring", "clear": ["merchant"]}, "clear"),
        (
            "record_details",
            {"action": "set_salary", "fingerprint": "abc/recurring", "is_salary": True},
            "fingerprint",
        ),
        (
            "record_exchanges",
            {
                "action": "update_exchange",
                "exchange_id": 1,
                "agreed_rate": 60,
                "clear": ["agreed_rate"],
            },
            "not both",
        ),
    ],
)
def test_what_does_not_fit_is_refused(
    h: Hosted, direct: str, tool: str, action: dict[str, Any], says: str
) -> None:
    assert says in _refused(h, direct, tool, title="x", actions=[action])


def test_an_action_checks_with_its_routes_own_model(h: Hosted) -> None:
    """A field added to a screen's body reaches the AI by itself."""
    app: Any = h.client().app
    while not hasattr(app, "routes"):
        app = app.app
    bodies: dict[str, Any] = {}

    def walk(routes: list[Any]) -> None:
        for route in routes:
            nested = getattr(route, "original_router", None)
            if nested is not None:
                walk(nested.routes)
            field = getattr(route, "body_field", None)
            for method in getattr(route, "methods", None) or ():
                bodies[f"{method} {route.path}"] = field and field.field_info.annotation

    walk(app.routes)
    not_offered = {"color", "action"}  # looks only; and what a tool calls `answer`
    for area in {t.area for t in mcp_record_tool.TOOLS.values()} - {ai_actions.SHARED}:
        for action in ai_actions.in_area(area):
            body = bodies[action.routes[0]]
            if body is not None:
                missing = set(body.model_fields) - set(action.body.model_fields)
                assert missing <= not_offered, (action.name, missing)


def _plan_of(h: Hosted, token: str, person: str) -> str:
    shop = _fp(h, "COLMADO INVENTADO")
    _done(
        h,
        token,
        "record_installments",
        {
            "action": "create_plan",
            "fingerprint": shop,
            "name": "Nevera",
            "count": 6,
            "new_person": person,
        },
    )
    return shop


def test_taking_an_installment_from_someone_waits_and_says_so(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    shop = _plan_of(h, direct, "Ana")
    before = _rows(h)
    for action in (
        {"action": "update_plan", "plan": "Nevera", "owner": {}},
        {"action": "update_plan", "plan": "Nevera", "owner": {"new_person": "Bruno"}},
        {"action": "unlink_installment", "plan": "Nevera", "fingerprint": shop},
    ):
        assert _send(h, direct, "record_installments", action)["status"] == "waiting_for_approval"
    assert _rows(h) == before
    shown = [
        (c["before"]["text"], c["after"]["text"])
        for proposal in alice.get("/api/proposals").json()
        for record in proposal["records"]
        for c in record["changes"]
    ]
    assert any("Ana" in was and "Bruno" in now for was, now in shown), shown


def test_undoing_a_plan_moved_to_a_new_person_keeps_the_plan(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _plan_of(h, direct, "Ana")
    before = _rows(h)
    (plan,) = alice.get("/api/installments").json()
    moved = alice.patch(
        f"/api/installments/{plan['id']}",
        json={"owner": {"new_person": "Bruno"}},
        headers=WRITE,
    )
    assert moved.status_code == 200, moved.text
    change = alice.get("/api/log").json()["items"][0]["id"]
    assert alice.post(f"/api/log/{change}/undo", headers=WRITE).status_code == 200
    assert _rows(h) == before


def test_clearing_a_loan_installment_waits(h: Hosted, alice: TestClient, direct: str) -> None:
    _done(h, direct, "record_loans", {**LOAN, "installment_cents": 1_300_000})
    cleared = {
        "action": "update_loan",
        "loan": "Carro inventado",
        "clear": ["installment_cents"],
    }
    assert _send(h, direct, "record_loans", cleared)["status"] == "waiting_for_approval"


def test_the_limit_counts_what_an_action_touches_not_what_it_says(
    h: Hosted, alice: TestClient, direct: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ai_policy, "LIMIT", 2)
    monkeypatch.setattr(ai_records, "_weight", lambda _e: {"removes": False, "records": 3})
    assert _send(h, direct, "record_loans", LOAN)["status"] == "waiting_for_approval"


def test_approving_a_category_kind_also_shows_its_new_name(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _done(
        h,
        direct,
        "record_labels",
        {"action": "create_category", "name": "Mascota", "kind": "expense"},
    )
    both = {"action": "update_category", "category": "Mascota", "name": "Perro", "kind": "income"}
    assert _send(h, direct, "record_labels", both)["status"] == "waiting_for_approval"
    proposal = next(p for p in alice.get("/api/proposals").json() if p["status"] == "open")
    (change,) = proposal["records"][0]["changes"]
    assert "Mascota" in change["before"]["text"] and "Perro" in change["after"]["text"]


def test_a_schedule_from_long_ago_is_a_large_batch(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    schedule = {
        "action": "create_schedule",
        "kind": "payment",
        "concept": "Jardinero",
        "amount_cents": 150_000,
        "currency": "DOP",
        "frequency": "monthly",
        "start_day": "2020-01-01",
    }
    sent = _send(h, direct, "record_cash", schedule)
    assert sent["status"] == "waiting_for_approval" and "more than" in sent["why"]


def test_an_account_is_named_as_the_ai_sees_it(h: Hosted, alice: TestClient, direct: str) -> None:
    number = "98" * 5  # made up, and long enough to be masked
    long = f"ficticio:checking:{number}"
    with _database(h) as conn:
        store(conn, _statement(number, "DOP", ROWS[:1]))
    shown = {a["key"] for a in _tool(h, direct, "list_accounts")["data"]}
    assert long not in shown
    masked = next(k for k in shown if k.endswith(number[-4:]))
    with _database(h) as conn:
        voucher = insert_voucher(
            conn, "ficticio:checking:111-1", "2026-02-10", 70_000, "out", "Ana Inventada"
        )
    edit = {"action": "update_voucher", "fingerprint": voucher, "account": masked}
    _done(h, direct, "record_details", edit)
    with _database(h) as conn:
        assert conn.execute("SELECT account_key FROM alerts").fetchone()[0] == long
    edit["account"] = "ficticio:checking:none"
    assert "unknown account" in _refused(h, direct, "record_details", title="x", actions=[edit])


def test_the_ai_reads_the_tags_it_uses(h: Hosted, alice: TestClient, direct: str) -> None:
    _done(h, direct, "record_labels", {"action": "create_tag", "name": "Viaje"})
    assert "Viaje" in json.dumps(_tool(h, direct, "list_tags"))


def test_skipping_a_scheduled_payment_waits_only_if_it_was_recorded(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    month = date.today().replace(day=1).isoformat()
    schedule = {
        "action": "create_schedule",
        "kind": "payment",
        "concept": "Jardinero",
        "amount_cents": 150_000,
        "currency": "DOP",
        "frequency": "monthly",
        "start_day": month,
    }
    _done(h, direct, "record_cash", schedule)
    with _database(h) as conn:
        entry = conn.execute("SELECT id FROM cash_entries WHERE status = 'pending'").fetchone()[0]
    skip = {"action": "answer_scheduled", "entry_id": entry, "answer": "skip"}
    (skipped,) = _done(h, direct, "record_cash", skip)
    _tool(h, direct, "undo_change", change_id=skipped)

    _done(h, direct, "record_cash", {**skip, "answer": "confirm"})
    assert _send(h, direct, "record_cash", skip)["status"] == "waiting_for_approval"
