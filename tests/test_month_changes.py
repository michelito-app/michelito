"""One month against a reference (another month, the average of the six before, the same
month a year earlier), per category and to the same day: `pace.month_changes`."""

import re
from contextlib import closing
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import categories as cat
from michelito.analysis.rates import Rate
from michelito.i18n import t
from michelito.web import pace
from michelito.web.app import create_app
from tests.test_spending import seed
from tests.test_web_pace import CARDS, HISTORY, movement

TODAY = date(2026, 10, 10)


def lines(found: pace.Changes) -> list[tuple[str, Decimal, Decimal]]:
    return [(c.category, c.current, c.reference) for c in found.categories]


def test_previous_matches_the_pace_of_the_summary():
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "previous")
    home = pace.build_pace(HISTORY, CARDS, {}, "2026-10", TODAY)
    assert found.reference_months == ("2026-09",)
    assert (found.through_day, found.days_in_month, found.finished) == (10, 31, False)
    assert found.current == home.current[-1] == Decimal(630)
    assert found.reference_total == home.previous_same_day == Decimal(350)
    assert found.total == home.total_to_date == Decimal(1330)  # with October's one-off
    # Same lines; the Summary orders them against what is usual, so only the contents match.
    assert sorted(lines(found)) == sorted(
        (c.category, c.current, c.previous_same_day) for c in home.categories
    )


def test_another_month_to_the_same_day_without_one_offs():
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "2026-08")
    assert found.reference == "2026-08"
    assert found.reference_months == ("2026-08",)
    # August up to the 10th: Restaurants 600; its one-off of the 10th is left out.
    assert found.reference_total == Decimal(600)
    assert lines(found) == [
        (cat.RESTAURANTS, Decimal(500), Decimal(600)),
        (cat.HEALTH, Decimal(90), Decimal(0)),
        (cat.GROCERIES, Decimal(40), Decimal(0)),
    ]
    assert sum(c.current for c in found.categories) == found.current
    assert sum(c.reference for c in found.categories) == found.reference_total


def test_average_of_the_months_before_per_category():
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "average")
    home = pace.build_pace(HISTORY, CARDS, {}, "2026-10", TODAY)
    # Up to six months back, but nothing is on record before June.
    assert found.reference_months == ("2026-09", "2026-08", "2026-07", "2026-06")
    assert found.reference_total == home.average_same_day == Decimal(2150) / 4
    by_name = {c.category: (c.current, c.reference) for c in found.categories}
    # Restaurants: 200 (September to the 10th) + 600 (August), over four months.
    assert by_name[cat.RESTAURANTS] == (Decimal(500), Decimal(800) / 4)
    assert by_name[cat.GROCERIES] == (Decimal(40), Decimal(1300) / 4)
    assert by_name[cat.TRANSPORT] == (Decimal(0), Decimal(50) / 4)
    assert sum(c.reference for c in found.categories) == found.reference_total


def test_average_counts_only_months_on_record():
    found = pace.month_changes(HISTORY[3:], CARDS, {}, "2026-10", TODAY, "average")
    assert found.reference_months == ("2026-09", "2026-08")
    assert found.reference_total == Decimal(475)


def test_first_month_on_record_has_nothing_to_compare_with():
    for reference in ("previous", "average", "last_year", "2026-05"):
        found = pace.month_changes(HISTORY, CARDS, {}, "2026-06", TODAY, reference)
        assert found.reference_months == (), reference
        assert found.reference_total == Decimal(0)
        assert lines(found) == [(cat.GROCERIES, Decimal(900), Decimal(0))]


def test_a_finished_month_compares_whole_months():
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-09", TODAY, "2026-07")
    assert found.finished
    assert found.through_day == 30
    by_name = {c.category: (c.current, c.reference) for c in found.categories}
    assert by_name[cat.GROCERIES] == (Decimal(100), Decimal(380))  # July's 20th counts
    assert by_name[cat.RESTAURANTS] == (Decimal(600), Decimal(0))


def test_same_month_last_year_across_a_leap_february():
    moves = [
        movement("2027-02-10", "10"),
        movement("2027-02-28", "7"),
        movement("2028-02-12", "30"),
        movement("2028-02-29", "5"),
    ]
    # Leap day in progress: last year's February has 28 days, all of them count.
    leap = pace.month_changes(moves, CARDS, {}, "2028-02", date(2028, 2, 29), "last_year")
    assert leap.reference_months == ("2027-02",)
    assert (leap.through_day, leap.finished) == (29, True)
    assert (leap.current, leap.reference_total) == (Decimal(35), Decimal(17))
    # On the 12th both stop at the 12th.
    early = pace.month_changes(moves, CARDS, {}, "2028-02", date(2028, 2, 12), "last_year")
    assert (early.current, early.reference_total) == (Decimal(30), Decimal(10))
    # The other way round: the 28-day February against the leap one, whole months.
    back = pace.month_changes(moves, CARDS, {}, "2027-02", date(2028, 3, 1), "2028-02")
    assert (back.current, back.reference_total) == (Decimal(17), Decimal(35))


def test_late_in_a_long_month_a_shorter_reference_counts_whole():
    moves = [movement("2026-02-28", "10"), movement("2026-03-30", "5"), movement("2026-03-31", "9")]
    found = pace.month_changes(moves, CARDS, {}, "2026-03", date(2026, 3, 30), "previous")
    assert not found.finished
    assert (found.current, found.reference_total) == (Decimal(5), Decimal(10))


def test_january_looks_back_over_the_year_boundary():
    moves = [
        movement("2025-01-05", "11"),
        movement("2025-10-05", "30"),
        movement("2025-11-05", "60"),
        movement("2025-12-05", "90"),
        movement("2026-01-03", "40"),
    ]
    today = date(2026, 1, 20)
    previous = pace.month_changes(moves, CARDS, {}, "2026-01", today, "previous")
    assert previous.reference_months == ("2025-12",)
    average = pace.month_changes(moves, CARDS, {}, "2026-01", today, "average")
    # Six months back reach July 2025 (January 2025 is on record, so they all count).
    assert average.reference_months == (
        "2025-12",
        "2025-11",
        "2025-10",
        "2025-09",
        "2025-08",
        "2025-07",
    )
    assert average.reference_total == Decimal(180) / 6
    last_year = pace.month_changes(moves, CARDS, {}, "2026-01", today, "last_year")
    assert last_year.reference_months == ("2025-01",)
    assert last_year.reference_total == Decimal(11)


def test_a_reference_in_progress_cuts_a_finished_month_at_the_same_day():
    # September (finished) against October (in progress, the 10th): both up to the 10th.
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-09", TODAY, "2026-10")
    assert not found.finished
    assert found.through_day == 10
    assert (found.current, found.reference_total) == (Decimal(350), Decimal(630))


def test_a_month_yet_to_come_is_no_reference():
    found = pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "2026-11")
    assert found.reference_months == ()


def test_selection_and_usd_conversion():
    moves = [
        *HISTORY,
        movement("2026-09-03", "2", currency="USD"),
        movement("2026-09-04", "999", account="B"),
        movement("2026-08-03", "5", currency="USD"),  # no rate for August: left out
    ]
    rates = {"2026-09": Rate(Decimal(60), "2026-09", "manual")}
    found = pace.month_changes(moves, CARDS, rates, "2026-10", TODAY, "previous", {"A"})
    assert found.reference_total == Decimal(470)  # 350 + US$ 2 at 60, not B's


def test_the_month_cannot_be_its_own_reference():
    with pytest.raises(ValueError, match=re.escape(t("web.report.own_reference"))):
        pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "2026-10")
    with pytest.raises(ValueError):
        pace.month_changes(HISTORY, CARDS, {}, "2026-10", TODAY, "usual")


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
    return TestClient(create_app(path, today=lambda: date(2026, 10, 20)), "http://127.0.0.1")


@pytest.fixture
def covered(tmp_path: Path) -> TestClient:
    """The seed with statements that say they start on November 1st: December is whole."""
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
        conn.execute("UPDATE statements SET period_start = '2025-11-01'")
        conn.commit()
    return TestClient(create_app(path, today=lambda: date(2026, 10, 20)), "http://127.0.0.1")


def test_a_partly_covered_month_is_no_reference_here_or_on_the_summary(client: TestClient) -> None:
    # One statement per card (cut on January 13 and 26): December is only partly there.
    newest = client.get("/api/months").json()[0]["month"]
    body = client.get("/api/reports/changes", params={"month": newest}).json()
    home = client.get("/api/summary/pace", params={"month": newest}).json()
    assert body["reference_months"] == []
    assert home["average_months"] == 0


def test_route_agrees_with_the_pace(covered: TestClient) -> None:
    client = covered
    newest = client.get("/api/months").json()[0]["month"]
    body = client.get("/api/reports/changes", params={"month": newest}).json()
    home = client.get("/api/summary/pace", params={"month": newest}).json()
    assert body["reference"] == "previous"
    assert body["reference_months"] == [home["previous_month"]]
    assert body["today"] == "2026-10-20"
    assert body["current_cents"] == home["current_cents"][-1]
    assert body["reference_cents"] == home["previous_same_day_cents"]
    assert body["total_cents"] == home["total_to_date_cents"]
    assert [
        (c["category"], c["current_cents"], c["reference_cents"]) for c in body["categories"]
    ] == [
        (c["category"], c["current_cents"], c["previous_same_day_cents"])
        for c in home["categories"]
    ]
    average = client.get(
        "/api/reports/changes", params={"month": newest, "reference": "average"}
    ).json()
    assert average["reference_cents"] == home["average_same_day_cents"]
    assert len(average["reference_months"]) == home["average_months"]


def test_route_validates_its_parameters(client: TestClient) -> None:
    get = client.get
    assert get("/api/reports/changes").status_code == 422
    for bad in ("2026-13", "usual", "2026-10"):
        params = {"month": "2026-10", "reference": bad}
        assert get("/api/reports/changes", params=params).status_code == 422, bad
    params = {"month": "2026-10", "accounts": "nope"}
    assert get("/api/reports/changes", params=params).status_code == 422
    assert get("/api/reports/changes", params={"month": "0999-12"}).status_code == 422


def test_demo_charges_the_changes_like_the_pace() -> None:
    from michelito.demo.app import cost_of

    assert cost_of("/api/reports/changes") == cost_of("/api/summary/pace")


def test_the_connector_reads_the_changes() -> None:
    from michelito.hosted import mcp_tools

    tool = next(t for t in mcp_tools.READ_TOOLS if t.name == "get_month_changes")
    assert tool.path == "/api/reports/changes"
    assert tool.required == ("month",)
    assert set(tool.params) == {"month", "reference", "accounts"}
    # The same references the route accepts.
    assert tool.params["reference"]["pattern"] == pace.REFERENCE_PATTERN
