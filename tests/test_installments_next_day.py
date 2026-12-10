"""The estimated day of a plan's next installment (`GET /api/installments` `next_day`) and the
latest exchange rate (`GET /api/rates/latest`). Synthetic statements only."""

from datetime import date
from pathlib import Path

from fastapi.testclient import TestClient

from michelito.web.app import create_app
from michelito.web.installments import Installment, next_day
from tests.test_web_installments import WRITE, _database, _last

TODAY = date(2026, 4, 30)


def _client(path: Path, today: date = TODAY) -> TestClient:
    return TestClient(create_app(path, today=lambda: today), "http://127.0.0.1")


def _plan(client: TestClient) -> dict:
    created = client.post(
        "/api/installments",
        json={"fingerprint": _last(client)["fingerprint"], "name": "Phone (Store)", "count": 6},
        headers=WRITE,
    )
    assert created.status_code == 201, created.text
    return created.json()


def _parts(*states: str, first: str = "2026-02") -> tuple[Installment, ...]:
    year, month = int(first[:4]), int(first[5:])
    found = []
    for index, state in enumerate(states):
        at = year * 12 + month - 1 + index
        found.append(Installment(index + 1, f"{at // 12}-{at % 12 + 1:02d}", state, None))  # type: ignore[arg-type]
    return tuple(found)


def test_the_next_installment_falls_on_the_day_its_charges_come(tmp_path: Path) -> None:
    client = _client(_database(tmp_path))

    plan = _plan(client)

    assert plan["next_day"] == "2026-05-10"
    assert client.get("/api/installments").json()[0]["next_day"] == "2026-05-10"


def test_a_day_already_past_moves_to_the_next_pending_installment(tmp_path: Path) -> None:
    path = _database(tmp_path)
    _plan(_client(path))

    (plan,) = _client(path, date(2026, 5, 12)).get("/api/installments").json()

    assert plan["next_day"] == "2026-06-10"


def test_a_finished_plan_has_no_next_day(tmp_path: Path) -> None:
    path = _database(tmp_path)
    _plan(_client(path))

    (plan,) = _client(path, date(2026, 8, 1)).get("/api/installments").json()

    assert plan["next_day"] is None


def test_a_plan_with_nothing_charged_has_no_day() -> None:
    assert next_day(_parts("pending", "pending"), [], date(2026, 1, 1)) is None


def test_missing_installments_are_skipped_for_the_pending_one() -> None:
    parts = _parts("paid", "missing", "pending", "pending")

    found = next_day(parts, [date(2026, 2, 14)], date(2026, 3, 20))

    assert found == date(2026, 4, 14)


def test_the_day_is_clamped_to_a_short_month_and_comes_back_after() -> None:
    parts = _parts("paid", "paid", "pending", "pending", first="2025-12")
    charged = [date(2025, 12, 31), date(2026, 1, 31)]

    assert next_day(parts, charged, date(2026, 2, 1)) == date(2026, 2, 28)
    assert next_day(parts, charged, date(2026, 3, 1)) == date(2026, 3, 31)


def test_today_on_the_day_itself_still_counts() -> None:
    parts = _parts("paid", "pending")

    assert next_day(parts, [date(2026, 2, 10)], date(2026, 3, 10)) == date(2026, 3, 10)


def test_the_charges_order_does_not_matter_and_one_charge_is_enough() -> None:
    parts = _parts("paid", "paid", "pending")
    charged = [date(2026, 3, 9), date(2026, 2, 10)]

    assert next_day(parts, charged, date(2026, 4, 1)) == date(2026, 4, 9)
    assert next_day(parts, [date(2026, 2, 17)], date(2026, 4, 1)) == date(2026, 4, 17)


def test_the_latest_rate_is_the_one_of_todays_month_or_the_closest_earlier(
    tmp_path: Path,
) -> None:
    client = _client(_database(tmp_path))
    assert client.get("/api/rates/latest").json() is None

    saved = client.put("/api/rates/2026-03", json={"value": "60.5"}, headers=WRITE)
    assert saved.status_code == 200, saved.text
    client.put("/api/rates/2026-06", json={"value": "61"}, headers=WRITE)

    latest = client.get("/api/rates/latest").json()

    assert latest["value"] == "60.5000"
    assert latest["month_used"] == "2026-03"
    assert latest["source"] == "manual"

    client.put("/api/rates/2026-04", json={"value": "60.75"}, headers=WRITE)
    assert client.get("/api/rates/latest").json()["month_used"] == "2026-04"
