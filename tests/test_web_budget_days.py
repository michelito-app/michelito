"""`/api/budget` per category: what is left for each day after today (`per_day_cents`) and the
recurring charges still expected this month (`charges_to_go`, the same next-charge estimate as
`/api/recurring` `next_day`). Made-up data: a fictitious card up to February 15, 2026."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.parsers.common import Statement
from michelito.web.app import create_app
from tests.e2e_server import _purchase, _section
from tests.helpers import store

WRITE = {"X-Michelito": "1"}
TODAY = date(2026, 2, 20)  # 8 days of February after today
GYM = "GIMNASIO FICTICIO"  # charged on the 25th: February's is still to come
STREAMING = "STREAMING INVENTADO"  # charged on the 5th: February's already came
GROCERIES = "SUPERMERCADO FICTICIO"


def _rows() -> tuple:
    rows = []
    for month in ("2025-11", "2025-12", "2026-01"):
        rows.append(_purchase(f"{month}-25", GYM, "2500.00", mcc="7997"))
        rows.append(_purchase(f"{month}-05", STREAMING, "600.00", mcc="4899"))
        rows.append(_purchase(f"{month}-03", GROCERIES, "9000.00", mcc="5411"))
    rows.append(_purchase("2026-02-05", STREAMING, "600.00", mcc="4899"))
    rows.append(_purchase("2026-02-03", GROCERIES, "4000.00", mcc="5411"))
    return tuple(rows)


def _app(path: Path, today: date) -> TestClient:
    return TestClient(create_app(path, today=lambda: today), "http://127.0.0.1")


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "michelito.db"
    card = Statement(
        parser="demo",
        institution="ficticio",
        kind="credit_card",
        product="VISA FICTICIA 3131",
        identifier="3131",
        period_end=date(2026, 2, 15),
        due_date=date(2026, 3, 10),
        sections=(_section("DOP", _rows(), "500.00", Decimal("900000.00")),),
    )
    with closing(db.connect(found)) as conn:
        store(conn, card)
    return found


def _category_of(client: TestClient, merchant: str) -> str:
    items = client.get("/api/recurring").json()["items"]
    return next(i["category"] for i in items if i["merchant"] == merchant)


def _cap(client: TestClient, category: str, cents: int) -> None:
    found = next(c["id"] for c in client.get("/api/categories").json() if c["name"] == category)
    assert client.post("/api/budget/activate", headers=WRITE).status_code in (201, 409)
    put = client.put(f"/api/budget/caps/{found}", json={"cap_cents": cents}, headers=WRITE)
    assert put.status_code == 200, put.text


def _line(client: TestClient, category: str, month: str = "2026-02") -> dict:
    lines = client.get("/api/budget", params={"month": month}).json()["lines"]
    return next(line for line in lines if line["category"] == category)


def _groceries(client: TestClient) -> str:
    lines = client.get("/api/budget", params={"month": "2026-02"}).json()["lines"]
    return next(line["category"] for line in lines if line["spent_cents"] == 400_000)


class TestPerDay:
    def test_what_is_left_spread_over_the_days_after_today(self, path: Path) -> None:
        client = _app(path, TODAY)
        groceries = _groceries(client)
        _cap(client, groceries, 1_000_000)
        line = _line(client, groceries)
        assert (line["cap_cents"], line["spent_cents"]) == (1_000_000, 400_000)
        assert line["per_day_cents"] == 75_000  # RD$ 6,000 over 8 days

    def test_none_when_over_without_a_cap_or_on_the_last_day(self, path: Path) -> None:
        client = _app(path, TODAY)
        groceries = _groceries(client)
        _cap(client, groceries, 300_000)
        assert _line(client, groceries)["per_day_cents"] is None  # over
        _cap(client, groceries, 400_000)
        assert _line(client, groceries)["per_day_cents"] is None  # exactly at the cap
        last = _app(path, date(2026, 2, 28))
        _cap(last, groceries, 1_000_000)
        assert _line(last, groceries)["per_day_cents"] is None  # no day after today
        gym = _category_of(client, GYM)
        found = next(c["id"] for c in client.get("/api/categories").json() if c["name"] == gym)
        client.put(f"/api/budget/caps/{found}", json={"cap_cents": None}, headers=WRITE)
        assert (_line(client, gym)["cap_cents"], _line(client, gym)["per_day_cents"]) == (
            None,
            None,
        )

    def test_none_in_a_closed_month(self, path: Path) -> None:
        client = _app(path, TODAY)
        groceries = _groceries(client)
        _cap(client, groceries, 1_000_000)
        assert _line(client, groceries, "2026-01")["per_day_cents"] is None


class TestChargesToGo:
    def test_counts_the_series_whose_next_charge_is_still_this_month(self, path: Path) -> None:
        client = _app(path, TODAY)
        items = client.get("/api/recurring").json()["items"]
        gym = next(i for i in items if i["merchant"] == GYM)
        streaming = next(i for i in items if i["merchant"] == STREAMING)
        assert (gym["next_day"], streaming["next_day"]) == ("2026-02-25", "2026-03-05")
        assert gym["category"] != streaming["category"]
        assert _line(client, gym["category"])["charges_to_go"] == 1
        assert _line(client, streaming["category"])["charges_to_go"] == 0

    def test_nothing_to_go_in_a_closed_month_or_once_it_was_charged(self, path: Path) -> None:
        client = _app(path, TODAY)
        gym = _category_of(client, GYM)
        assert _line(client, gym, "2026-01")["charges_to_go"] == 0
        after = _app(path, date(2026, 2, 26))  # the 25th went by without a charge on record
        assert _line(after, gym)["charges_to_go"] == 0

    def test_a_renamed_category_keeps_its_charges(self, path: Path) -> None:
        """The series is matched to its category by the stable reference, not by the name."""
        client = _app(path, TODAY)
        gym = _category_of(client, GYM)
        found = next(c["id"] for c in client.get("/api/categories").json() if c["name"] == gym)
        renamed = client.patch(
            f"/api/categories/{found}", json={"name": "Made-up Gym"}, headers=WRITE
        )
        assert renamed.status_code == 200, renamed.text
        assert _line(client, "Made-up Gym")["charges_to_go"] == 1
