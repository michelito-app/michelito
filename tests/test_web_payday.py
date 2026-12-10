"""The pay in the Summary and «Es mi salario» (`web.payday`, `web.payday_routes`), over the
made-up demo database: two «Salario» deposits on the 15th, too few for a series on their own."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito.analysis.payday import Payday
from michelito.web import home, payday
from michelito.web.app import create_app
from tests.e2e_server import DEMO_TODAY, build_demo_db

WRITE = {"X-Michelito": "1"}


@pytest.fixture(scope="module")
def database(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("payday") / "michelito.db"
    build_demo_db(path)
    return path


@pytest.fixture
def client(database: Path, tmp_path: Path) -> TestClient:
    copy = tmp_path / "michelito.db"
    copy.write_bytes(database.read_bytes())
    return TestClient(create_app(copy, today=lambda: DEMO_TODAY), "http://127.0.0.1")


def _income(client: TestClient, category: str) -> list[str]:
    found = []
    for month in ("2025-12", "2026-01", "2026-02"):
        items = client.get("/api/transactions", params={"month": month}).json()["items"]
        found += [
            r["fingerprint"] for r in items if r["kind"] == "income" and r["category"] == category
        ]
    return found


def test_a_salary_deposit_shows_the_switch_and_other_income_does_not(client: TestClient) -> None:
    salary = _income(client, "Salario")
    assert len(salary) == 2  # noqa: PLR2004
    state = client.get(f"/api/transactions/{salary[0]}/salary").json()
    assert (state["eligible"], state["is_salary"], state["mark"], state["days"]) == (
        True,
        False,
        None,
        [],
    )
    other = _income(client, "Otros ingresos")[0]  # spanish-data
    assert client.get(f"/api/transactions/{other}/salary").json()["eligible"] is False
    refused = client.put(
        f"/api/transactions/{other}/salary", json={"is_salary": True}, headers=WRITE
    )
    assert refused.status_code == 422  # noqa: PLR2004
    assert client.get("/api/transactions/nope/salary").status_code == 404  # noqa: PLR2004


def test_turning_two_deposits_on_makes_the_pay_and_undo_takes_it_back(client: TestClient) -> None:
    assert client.get("/api/today").json()["payday"] is None
    salary = _income(client, "Salario")
    one = client.put(
        f"/api/transactions/{salary[0]}/salary", json={"is_salary": True}, headers=WRITE
    )
    assert (one.json()["is_salary"], one.json()["counted"]) == (
        True,
        False,
    )  # one alone is not a pay
    for fingerprint in salary:
        answer = client.put(
            f"/api/transactions/{fingerprint}/salary", json={"is_salary": True}, headers=WRITE
        )
        assert answer.status_code == 200  # noqa: PLR2004
    state = answer.json()
    assert (state["is_salary"], state["counted"], state["mark"], state["days"]) == (
        True,
        True,
        True,
        [15],
    )

    pay = client.get("/api/today").json()["payday"]
    assert (pay["next_day"], pay["days_until"]) == ("2026-02-15", -5)  # February's is late
    assert pay["last_day"] == "2026-01-15"
    assert pay["amount_cents"] == 8_500_000  # noqa: PLR2004
    assert (pay["in_month"], pay["per_day_cents"]) == (True, None)  # late: no per day

    log = client.get("/api/log").json()["items"]
    entry = next(e for e in log if e["kind"] == "salary")  # the newest: the second deposit
    assert (entry["before"]["text"], entry["after"]["text"]) == (
        "no es mi salario",
        "es mi salario",
    )  # spanish-data
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code == 200  # noqa: PLR2004
    assert client.get("/api/today").json()["payday"] is None


def test_the_writes_need_the_header(client: TestClient) -> None:
    salary = _income(client, "Salario")[0]
    answer = client.put(f"/api/transactions/{salary}/salary", json={"is_salary": True})
    assert answer.status_code == 403  # noqa: PLR2004


def _pay(next_day: str) -> Payday:
    return Payday((25,), Decimal(78000), date.fromisoformat(next_day), None, frozenset())


def _room(left: str) -> home.Room:
    return home.Room("last_month", Decimal(50000), Decimal(0), Decimal(left), 18, None, Decimal(0))


def test_per_day_until_the_pay_only_within_the_month_in_progress() -> None:
    today = date(2026, 2, 10)
    found = payday.next_pay(_pay("2026-02-25"), _room("18450"), "2026-02", today)
    assert found is not None
    assert (found.days_until, found.in_month, found.per_day) == (15, True, Decimal(1230))
    later = payday.next_pay(_pay("2026-03-05"), _room("18450"), "2026-02", today)
    assert later is not None and (later.in_month, later.per_day) == (False, None)
    past = payday.next_pay(_pay("2026-02-25"), _room("18450"), "2026-01", today)
    assert past is not None and (past.in_month, past.per_day) == (False, None)
    over = payday.next_pay(_pay("2026-02-25"), _room("-300"), "2026-02", today)
    assert over is not None and over.per_day is None
    on_the_day = payday.next_pay(_pay("2026-02-10"), _room("18450"), "2026-02", today)
    assert on_the_day is not None and (on_the_day.days_until, on_the_day.per_day) == (0, None)
    assert payday.next_pay(None, _room("18450"), "2026-02", today) is None
