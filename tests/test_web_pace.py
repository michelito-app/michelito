from contextlib import closing
from dataclasses import replace
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import categories as cat
from michelito.analysis.accounts import AccountInfo
from michelito.analysis.rates import Rate
from michelito.web import pace
from michelito.web.app import create_app
from tests.test_spending import movement as _movement
from tests.test_spending import seed

CARDS = [
    AccountInfo("A", "credit_card", "Card A", date(2026, 10, 31)),
    AccountInfo("B", "credit_card", "Card B", date(2026, 10, 31)),
]


def movement(
    day,
    amount,
    *,
    account="A",
    one_off=False,
    currency="DOP",
    fingerprint="",
    category=cat.GROCERIES,
):
    base = replace(
        _movement(day, amount, category, currency=currency), account=account, one_off=one_off
    )
    return replace(base, fingerprint=fingerprint or f"fp-{day}-{amount}")


MOVES = [
    movement("2026-09-02", "100"),
    movement("2026-09-10", "200"),
    movement("2026-09-10", "1000", one_off=True),
    movement("2026-09-30", "50"),
    movement("2026-10-01", "40"),
    movement("2026-10-05", "60", account="B"),
    movement("2026-10-06", "500", one_off=True, fingerprint="big"),
    movement("2026-10-25", "70"),
]


def test_current_month_counts_up_to_today():
    found = pace.build_pace(MOVES, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert found.through_day == 10
    assert found.days_in_month == 31
    assert found.previous_month == "2026-09"
    assert len(found.current) == 10
    assert found.current[0] == Decimal(40)
    assert found.current[-1] == Decimal(100)  # one-offs left out of the curve
    assert found.total_to_date == Decimal(600)  # with the one-off, without the 25th
    assert len(found.previous) == 30
    assert found.previous[-1] == Decimal(350)
    assert found.previous_same_day == Decimal(300)  # 100 + 200 by the 10th
    assert found.previous_same_day_total == Decimal(1300)
    assert [(o.fingerprint, o.amount) for o in found.one_offs] == [("big", Decimal(500))]


def test_past_month_counts_every_day():
    found = pace.build_pace(MOVES, CARDS, {}, "2026-09", date(2026, 10, 10))
    assert found.finished
    assert found.through_day == 30
    assert found.current[-1] == Decimal(350)
    assert found.total_to_date == Decimal(1350)
    assert found.previous == [Decimal(0)] * 31


def test_future_month_counts_nothing():
    found = pace.build_pace(MOVES, CARDS, {}, "2026-11", date(2026, 10, 10))
    assert found.through_day == 0
    assert found.current == []
    assert found.previous_same_day == Decimal(0)
    assert found.total_to_date == Decimal(0)


def test_same_day_stops_at_the_end_of_a_shorter_month():
    moves = [movement("2026-02-28", "10"), movement("2026-03-31", "5")]
    found = pace.build_pace(moves, CARDS, {}, "2026-03", date(2026, 3, 30))
    assert not found.finished
    assert found.previous_same_day == Decimal(10)


def test_a_finished_month_compares_with_the_whole_previous_month():
    # February (28 days) against January's 31: the 29th to the 31st count too.
    moves = [movement("2026-01-10", "10"), movement("2026-01-31", "7", one_off=True)]
    moves.append(movement("2026-01-30", "5"))
    found = pace.build_pace(moves, CARDS, {}, "2026-02", date(2026, 3, 5))
    assert found.finished
    assert found.previous_same_day == Decimal(15)
    assert found.previous_same_day_total == Decimal(22)


def test_selection_and_usd_conversion():
    moves = [*MOVES, movement("2026-10-03", "2", currency="USD")]
    rates = {"2026-09": Rate(Decimal(60), "2026-09", "manual")}
    found = pace.build_pace(moves, CARDS, rates, "2026-10", date(2026, 10, 10), {"A"})
    assert found.current[-1] == Decimal(160)  # 40 + 120 (US$ 2 at 60), not B's 60


# Four months of history for the averages and the per-category comparison (October in progress).
HISTORY = [
    movement("2026-06-03", "900"),  # the first month on record
    movement("2026-07-04", "300"),
    movement("2026-07-20", "80"),
    movement("2026-08-09", "600", category=cat.RESTAURANTS),
    movement("2026-08-10", "5000", one_off=True),
    movement("2026-09-02", "100"),
    movement("2026-09-08", "200", category=cat.RESTAURANTS),
    movement("2026-09-09", "50", category=cat.TRANSPORT),
    movement("2026-09-10", "1000", category=cat.TRAVEL, one_off=True),
    movement("2026-09-25", "400", category=cat.RESTAURANTS),
    movement("2026-10-01", "40"),
    movement("2026-10-04", "500", category=cat.RESTAURANTS),
    movement("2026-10-06", "700", category=cat.TRAVEL, one_off=True),
    movement("2026-10-07", "90", category=cat.HEALTH),
    movement("2026-10-25", "70"),
    movement("2026-10-09", "8000", category=cat.CARD_PAYMENT),  # not an expense
]


def test_average_of_the_six_months_before_up_to_the_same_day():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-10", date(2026, 10, 10))
    # June 900, July 300, August 600 (its one-off left out), September 350: nothing on record
    # before June, so four of the six months.
    assert found.average_months == 4
    assert found.average_same_day == Decimal(2150) / 4


def test_the_average_reaches_six_months_back_and_no_further():
    moves = [movement("2026-03-03", "7777"), movement("2026-04-03", "60"), *HISTORY]
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10))
    # March is the seventh month back: out. April 60, May nothing, then June to September.
    assert found.average_months == 6
    assert found.average_same_day == Decimal(2210) / 6


def test_the_average_curve_covers_every_day_of_the_month_without_one_offs():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert len(found.average) == 31
    assert found.average[0] == Decimal(0)  # nothing on the 1st in any month
    assert found.average[1] == Decimal(100) / 4  # September's 2nd, of four months
    assert found.average[2] == Decimal(1000) / 4  # and June's 3rd
    assert found.average[9] == found.average_same_day  # today's point is the headline's mean
    # The whole of each month, August's one-off left out: 900 + 380 + 600 + 750.
    assert found.average[-1] == Decimal(2630) / 4


def test_a_shorter_month_holds_its_total_on_the_days_it_lacks():
    moves = [movement("2026-02-28", "90"), movement("2026-03-05", "5")]
    found = pace.build_pace(moves, CARDS, {}, "2026-03", date(2026, 3, 10))
    assert found.average_months == 1
    assert found.average[27:] == [Decimal(90)] * 4


def test_a_finished_month_ends_its_curve_on_whole_months():
    # November (30 days) is over: October's 31st counts on its last day, as in the headline.
    moves = [movement("2026-10-30", "10"), movement("2026-10-31", "5"), movement("2026-11-02", "1")]
    found = pace.build_pace(moves, CARDS, {}, "2026-11", date(2026, 12, 3))
    assert found.finished
    assert found.average[28] == Decimal(0)  # by the 29th October had spent nothing yet
    assert found.average[-1] == found.average_same_day == Decimal(15)


def test_the_curve_meets_the_headline_on_any_day_of_a_month_in_progress():
    # March in progress against a shorter February and longer months: today's point is always
    # the headline's mean, also past February's 28th.
    moves = [movement(f"2026-0{m}-{d:02d}", "7") for m in (1, 2) for d in (3, 27, 28)]
    moves += [
        movement("2026-01-30", "11"),
        movement("2026-01-31", "13"),
        movement("2026-03-01", "1"),
    ]
    for day in (1, 15, 28, 29, 30):
        found = pace.build_pace(moves, CARDS, {}, "2026-03", date(2026, 3, day))
        assert found.average[day - 1] == found.average_same_day, day


def test_no_month_to_average_means_no_curve():
    found = pace.build_pace(HISTORY[10:], CARDS, {}, "2026-10", date(2026, 10, 10))
    assert found.average == []


def test_average_counts_only_months_since_the_first_expense():
    found = pace.build_pace(HISTORY[3:], CARDS, {}, "2026-10", date(2026, 10, 10))
    assert found.average_months == 2  # August and September: nothing on record before
    assert found.average_same_day == Decimal(475)
    first = pace.build_pace(HISTORY[10:], CARDS, {}, "2026-10", date(2026, 10, 10))
    assert first.average_months == 0
    assert first.average_same_day is None


def test_average_of_a_finished_month_uses_whole_months():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-09", date(2026, 10, 10))
    # June 900, July 380, August 600.
    assert found.average_same_day == Decimal(1880) / 3


def test_average_follows_the_selection():
    moves = [*HISTORY, movement("2026-08-02", "999", account="B")]
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10), {"A"})
    assert found.average_same_day == Decimal(2150) / 4


def test_categories_compare_up_to_the_same_day_without_one_offs():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-10", date(2026, 10, 10))
    lines = [(c.category, c.current, c.previous_same_day) for c in found.categories]
    # Travel only has one-offs (left out) and the card payment is no expense; September's
    # Restaurants of the 25th and October's Groceries of the 25th are after the 10th.
    assert sorted(lines) == sorted(
        [
            (cat.RESTAURANTS, Decimal(500), Decimal(200)),
            (cat.HEALTH, Decimal(90), Decimal(0)),
            (cat.GROCERIES, Decimal(40), Decimal(100)),
            (cat.TRANSPORT, Decimal(0), Decimal(50)),
        ]
    )
    assert sum(c.current for c in found.categories) == found.current[-1]
    assert sum(c.previous_same_day for c in found.categories) == found.previous_same_day


def test_categories_carry_what_is_usual_to_the_same_day():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-10", date(2026, 10, 10))
    usual = {c.category: c.usual_same_day for c in found.categories}
    # June to September up to the 10th, one-offs left out, over four months.
    assert usual == {
        cat.GROCERIES: Decimal(900 + 300 + 100) / 4,
        cat.RESTAURANTS: Decimal(600 + 200) / 4,
        cat.TRANSPORT: Decimal(50) / 4,
        cat.HEALTH: Decimal(0),
    }
    assert sum(usual.values()) == found.average_same_day


def test_categories_come_with_the_largest_change_against_what_is_usual_first():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-10", date(2026, 10, 10))
    # Against usual: Restaurants 500 vs 200, Groceries 40 vs 325, Health 90 vs 0, Transport 0
    # vs 12.5 (against last month Health, +90, would come before Groceries, -60).
    assert [c.category for c in found.categories] == [
        cat.RESTAURANTS,
        cat.GROCERIES,
        cat.HEALTH,
        cat.TRANSPORT,
    ]


def test_without_a_month_to_average_the_largest_change_against_last_month_comes_first():
    # The first month on record: nothing to average, so last month (empty) is the reference.
    moves = [
        movement("2026-06-02", "100", category=cat.GROCERIES),
        movement("2026-06-03", "300", category=cat.TRANSPORT),
    ]
    found = pace.build_pace(moves, CARDS, {}, "2026-06", date(2026, 6, 10))
    assert all(c.usual_same_day is None for c in found.categories)
    assert [c.category for c in found.categories] == [cat.TRANSPORT, cat.GROCERIES]


def test_a_category_only_in_usual_months_keeps_its_newest_name():
    older = replace(movement("2026-07-02", "10"), category="Old name", category_key="k")
    newer = replace(movement("2026-08-02", "20"), category="New name", category_key="k")
    moves = [older, newer, movement("2026-10-02", "5")]
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert "New name" in {c.category for c in found.categories}
    assert "Old name" not in {c.category for c in found.categories}


def test_without_a_month_to_average_categories_have_no_usual():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-06", date(2026, 6, 10))
    assert found.categories
    assert all(c.usual_same_day is None for c in found.categories)


def test_categories_of_a_finished_month_are_whole_months():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-09", date(2026, 10, 10))
    by_name = {c.category: (c.current, c.previous_same_day) for c in found.categories}
    assert by_name[cat.RESTAURANTS] == (Decimal(600), Decimal(600))
    assert by_name[cat.GROCERIES] == (Decimal(100), Decimal(0))


def test_categories_are_grouped_by_reference_not_by_name():
    renamed = replace(movement("2026-10-02", "30"), category="Renamed", category_key="groceries")
    old = replace(movement("2026-09-02", "10"), category_key="groceries")
    found = pace.build_pace([old, renamed], CARDS, {}, "2026-10", date(2026, 10, 10))
    assert [(c.category, c.current, c.previous_same_day) for c in found.categories] == [
        ("Renamed", Decimal(30), Decimal(10))
    ]


def test_a_month_whose_only_expense_has_no_rate_is_not_on_record():
    # September's only expense is US$ without a rate: left out like in the Summary, so October
    # is still the first month on record and nothing is averaged.
    moves = [movement("2026-09-05", "20", currency="USD"), movement("2026-10-03", "40")]
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert (found.average_months, found.average_same_day) == (0, None)
    # With a rate it counts.
    rates = {"2026-09": Rate(Decimal(60), "2026-09", "manual")}
    rated = pace.build_pace(moves, CARDS, rates, "2026-10", date(2026, 10, 10))
    assert (rated.average_months, rated.average_same_day) == (1, Decimal(1200))


@pytest.mark.parametrize(
    ("year", "day", "expected"),
    [
        (2026, 29, "110"),  # February 2026 has 28 days: all of it
        (2026, 30, "110"),
        (2026, 31, "110"),  # March is over: month against month
        (2028, 29, "111"),  # leap year: the 29th of February counts on the 29th
        (2028, 30, "111"),
        (2028, 31, "111"),
        (2026, 28, "110"),
        (2026, 27, "10"),
    ],
)
def test_late_march_compares_with_the_whole_of_a_shorter_february(year, day, expected):
    moves = [
        movement(f"{year}-02-10", "10"),
        movement(f"{year}-02-28", "100"),
        movement(f"{year}-03-01", "5"),
    ]
    if year == 2028:
        moves.append(movement("2028-02-29", "1"))
    found = pace.build_pace(moves, CARDS, {}, f"{year}-03", date(year, 3, day))
    assert found.finished is (day == 31)
    assert found.previous_same_day == Decimal(expected)
    assert len(found.previous) == (29 if year == 2028 else 28)


def test_average_clamps_each_month_to_its_own_length():
    # On the 30th of March: February (28 days) whole, January and December up to their 30th.
    moves = [
        movement("2025-12-30", "30"),
        movement("2025-12-31", "1000"),
        movement("2026-01-30", "60"),
        movement("2026-01-31", "1000"),
        movement("2026-02-28", "90"),
        movement("2026-03-02", "5"),
    ]
    found = pace.build_pace(moves, CARDS, {}, "2026-03", date(2026, 3, 30))
    assert found.average_months == 3
    assert found.average_same_day == Decimal(60)


def test_january_averages_the_last_months_of_the_year_before():
    moves = [
        movement("2025-06-05", "999"),  # too far back
        movement("2025-07-05", "0.01"),
        movement("2025-10-05", "30"),
        movement("2025-11-05", "60"),
        movement("2025-12-05", "90"),
        movement("2026-01-03", "7"),
    ]
    found = pace.build_pace(moves, CARDS, {}, "2026-01", date(2026, 1, 10))
    assert found.previous_month == "2025-12"
    assert found.previous_same_day == Decimal(90)
    # July 2025 to December: August and September spent nothing.
    assert found.average_months == 6
    assert found.average_same_day == Decimal("180.01") / 6


def test_categories_convert_us_dollars_and_leave_out_what_has_no_rate():
    moves = [
        movement("2026-09-03", "3", currency="USD", category=cat.SUBSCRIPTIONS),
        movement("2026-10-03", "2", currency="USD", category=cat.SUBSCRIPTIONS),
        movement("2026-10-04", "10"),
    ]
    rates = {"2026-10": Rate(Decimal(60), "2026-10", "manual")}
    found = pace.build_pace(moves, CARDS, rates, "2026-10", date(2026, 10, 10))
    # September has no rate: its US$ 3 is left out, like in the curve.
    assert [(c.category, c.current, c.previous_same_day) for c in found.categories] == [
        (cat.SUBSCRIPTIONS, Decimal(120), Decimal(0)),
        (cat.GROCERIES, Decimal(10), Decimal(0)),
    ]
    assert found.previous_same_day == Decimal(0)


def test_future_month_has_no_categories_and_a_zero_average():
    found = pace.build_pace(HISTORY, CARDS, {}, "2026-11", date(2026, 10, 10))
    assert found.through_day == 0
    assert not found.finished
    assert found.categories == ()
    assert (found.average_months, found.average_same_day) == (5, Decimal(0))


def test_an_empty_previous_month_still_counts_when_older_months_have_data():
    moves = [movement("2026-07-04", "300"), movement("2026-08-05", "600")]
    moves.append(movement("2026-10-02", "40"))
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert found.previous == [Decimal(0)] * 30
    assert found.previous_same_day == Decimal(0)
    # September spent nothing: a real zero in the average, not a missing month.
    assert (found.average_months, found.average_same_day) == (3, Decimal(300))
    assert [(c.category, c.current, c.previous_same_day) for c in found.categories] == [
        (cat.GROCERIES, Decimal(40), Decimal(0))
    ]


def test_a_month_with_only_one_offs_compares_as_zero():
    moves = [
        movement("2026-09-05", "200"),
        movement("2026-10-03", "900", one_off=True, fingerprint="only"),
    ]
    found = pace.build_pace(moves, CARDS, {}, "2026-10", date(2026, 10, 10))
    assert found.current[-1] == Decimal(0)
    assert found.total_to_date == Decimal(900)
    assert found.previous_same_day == Decimal(200)
    assert [o.fingerprint for o in found.one_offs] == ["only"]
    assert [(c.category, c.current, c.previous_same_day) for c in found.categories] == [
        (cat.GROCERIES, Decimal(0), Decimal(200))
    ]


def test_january_compares_with_december():
    assert pace.previous_month("2026-01") == "2025-12"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
    return TestClient(create_app(path, today=lambda: date(2026, 10, 20)), "http://127.0.0.1")


def test_route_matches_the_summary_total(client: TestClient) -> None:
    month = client.get("/api/months").json()[-1]["month"]
    body = client.get("/api/summary/pace", params={"month": month}).json()
    summary = client.get("/api/summary", params={"month": month}).json()
    assert body["today"] == "2026-10-20"
    assert body["through_day"] == body["days_in_month"]
    assert body["total_to_date_cents"] == summary["total_cents"]
    assert body["current_cents"][-1] == summary["regular_total_cents"]
    assert sum(line["current_cents"] for line in body["categories"]) == body["current_cents"][-1]
    assert (
        sum(line["previous_same_day_cents"] for line in body["categories"])
        == (body["previous_same_day_cents"])
    )
    # The oldest month has nothing before it to average. Neither has the newest: the seed has
    # one statement per card (cut on January 13 and 26), so December is only partly there.
    assert (body["average_months"], body["average_same_day_cents"]) == (0, None)
    newest = client.get("/api/months").json()[0]["month"]
    latest = client.get("/api/summary/pace", params={"month": newest}).json()
    assert (latest["average_months"], latest["average_same_day_cents"]) == (0, None)
    assert latest["average_cents"] == []


def test_route_validates_month_and_accounts(client: TestClient) -> None:
    assert client.get("/api/summary/pace", params={"month": "2026-13"}).status_code == 422
    assert client.get("/api/summary/pace").status_code == 422
    response = client.get("/api/summary/pace", params={"month": "2026-10", "accounts": "nope"})
    assert response.status_code == 422


def test_route_rejects_a_year_without_a_previous_month(client: TestClient) -> None:
    for month in ("0000-01", "0001-01", "0999-12"):
        response = client.get("/api/summary/pace", params={"month": month})
        assert response.status_code == 422, month


def test_today_month_without_expenses_is_a_month(tmp_path: Path) -> None:
    """On the 1st (nothing spent yet) the month in progress is listed and has a summary."""
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        seed(conn)
    probe = TestClient(create_app(path, today=lambda: date(2026, 10, 20)), "http://127.0.0.1")
    newest = probe.get("/api/months").json()[0]["month"]
    year, number = (int(part) for part in newest.split("-"))
    first = date(year + number // 12, number % 12 + 1, 1)
    client = TestClient(create_app(path, today=lambda: first), "http://127.0.0.1")
    months = client.get("/api/months").json()
    current = f"{first.year:04d}-{first.month:02d}"
    assert months[0] == {"month": current, "label": months[0]["label"], "partial": True}
    assert months[1]["month"] == newest
    summary = client.get("/api/summary", params={"month": current})
    assert summary.status_code == 200
    assert summary.json()["total_cents"] == 0
    body = client.get("/api/summary/pace", params={"month": current}).json()
    assert body["through_day"] == 1
    assert body["current_cents"] == [0]
    # Two months later the gap is not filled in: only the month right after the newest.
    later = TestClient(
        create_app(path, today=lambda: date(first.year + 1, first.month, 1)), "http://127.0.0.1"
    )
    assert later.get("/api/months").json()[0]["month"] == newest


def test_demo_charges_the_pace_like_the_summary() -> None:
    from michelito.demo.app import cost_of

    assert cost_of("/api/summary/pace") == cost_of("/api/summary") == 3


def test_a_month_the_statements_only_partly_cover_is_not_on_record():
    # One card statement from September 15 to October 14: September is only half there, so
    # October is the first month (nothing to compare with), not «below all of September».
    card = [replace(CARDS[0], since=date(2026, 9, 15))]
    moves = [movement("2026-09-20", "100"), movement("2026-10-05", "300")]
    found = pace.build_pace(moves, card, {}, "2026-10", date(2026, 11, 2))
    assert found.average_months == 0
    # Covered from the first days of September: it counts.
    early = [replace(CARDS[0], since=date(2026, 9, 2))]
    assert pace.build_pace(moves, early, {}, "2026-10", date(2026, 11, 2)).average_months == 1


def test_coverage_follows_the_selection_and_ignores_accounts_without_statements():
    accounts = [
        replace(CARDS[0], since=date(2026, 9, 15)),
        replace(CARDS[1], since=date(2026, 8, 1)),
        AccountInfo("cash", "cash", "Cash", None),
    ]
    moves = [movement("2026-09-20", "100"), movement("2026-10-05", "300")]
    assert pace.build_pace(moves, accounts, {}, "2026-10", date(2026, 11, 2)).average_months == 1
    only_a = pace.build_pace(moves, accounts, {}, "2026-10", date(2026, 11, 2), {"A", "cash"})
    assert only_a.average_months == 0


def test_expenses_from_before_the_estimated_start_count_as_covered():
    # A card statement's start is estimated a month before its cutoff (the 15th); expenses from
    # the 2nd show the account was already on record, so September is whole.
    card = [replace(CARDS[0], since=date(2026, 9, 15))]
    moves = [movement("2026-09-02", "100"), movement("2026-10-05", "300")]
    assert pace.build_pace(moves, card, {}, "2026-10", date(2026, 11, 2)).average_months == 1
