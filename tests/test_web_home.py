"""What the Summary opens with (`web.home`, `web.home_routes`): the room left in the month, the
cards about to fall due and what arrived since the last visit. Made-up data."""

from __future__ import annotations

from contextlib import closing
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import home_store, spending
from michelito.analysis.accounts import AccountInfo
from michelito.analysis.budget import Totals
from michelito.web import accounts, home, pace
from michelito.web.app import create_app
from tests.test_spending import movement, seed
from tests.test_web_accounts import add_payment, add_statement

WRITE = {"X-Michelito": "1"}
CARDS = [AccountInfo("card", "credit_card", "Made-up card", ["DOP"], since=date(2026, 1, 1))]


def spent(day: str, amount: str, fingerprint: str = "", one_off: bool = False):
    from dataclasses import replace

    return replace(movement(day, amount), account="card", fingerprint=fingerprint, one_off=one_off)


def built(moves, today: date) -> pace.Pace:
    return pace.build_pace(moves, CARDS, {}, f"{today.year:04d}-{today.month:02d}", today)


# Room.


def test_room_measures_against_what_is_usual_without_one_offs() -> None:
    moves = [
        spent("2026-09-05", "1000"),
        spent("2026-09-25", "500"),
        spent("2026-10-03", "600"),
        spent("2026-10-08", "4000", one_off=True),
    ]
    found = home.room(built(moves, date(2026, 10, 21)), None)
    assert found is not None
    # One month to average: what is usual is September's whole total.
    assert (found.basis, found.reference, found.spent) == ("usual", 1500, 600)
    assert (found.left, found.days_left, found.per_day) == (900, 10, Decimal(90))
    assert found.set_aside == 4000  # noqa: PLR2004


def test_room_is_the_mean_of_the_months_before_as_the_chart_ends() -> None:
    moves = [
        spent("2026-07-05", "900"),
        spent("2026-08-05", "1200"),
        spent("2026-09-05", "600"),
        spent("2026-10-03", "500"),
    ]
    month = built(moves, date(2026, 10, 21))
    found = home.room(month, None)
    assert found is not None
    assert (found.basis, found.reference, found.spent) == ("usual", 900, 500)
    assert found.reference == month.average[-1]  # where the dashed line ends in a long month


def test_room_in_a_short_month_counts_the_usual_months_whole() -> None:
    # February has 28 days; January's spending on the 30th still belongs to a usual month.
    moves = [spent("2026-01-05", "600"), spent("2026-01-30", "400"), spent("2026-02-03", "300")]
    found = home.room(built(moves, date(2026, 2, 10)), None)
    assert found is not None
    assert (found.basis, found.reference, found.left) == ("usual", 1000, 700)


def test_room_prefers_the_budget_when_one_is_set() -> None:
    moves = [spent("2026-09-05", "1000"), spent("2026-10-03", "600")]
    budget = Totals(cap=Decimal(2000), spent=Decimal(450), over_count=0, over=Decimal(0))
    found = home.room(built(moves, date(2026, 10, 21)), budget)
    assert found is not None
    assert (found.basis, found.reference, found.spent, found.left) == ("budget", 2000, 450, 1550)


def test_room_past_the_reference_is_negative_with_no_daily_amount() -> None:
    moves = [spent("2026-09-05", "1000"), spent("2026-10-03", "1300")]
    found = home.room(built(moves, date(2026, 10, 21)), None)
    assert found is not None
    assert (found.left, found.per_day) == (-300, None)


def test_room_on_the_last_day_has_no_daily_amount() -> None:
    moves = [spent("2026-09-05", "1000"), spent("2026-10-03", "600")]
    found = home.room(built(moves, date(2026, 10, 30)), None)
    assert found is not None and (found.days_left, found.per_day) == (1, Decimal(400))
    last = home.room(built(moves, date(2026, 10, 31)), None)
    assert last is None  # the month is over: it is compared whole, there is no room to speak of


def test_no_room_without_a_reference() -> None:
    first_month = [spent("2026-10-03", "600")]
    assert home.room(built(first_month, date(2026, 10, 21)), None) is None
    empty_budget = Totals(Decimal(0), Decimal(0), 0, Decimal(0))
    assert home.room(built(first_month, date(2026, 10, 21)), empty_budget) is None
    # Last month is only partly on record (the statements start in its middle).
    late = [AccountInfo("card", "credit_card", "Made-up card", ["DOP"], since=date(2026, 9, 15))]
    moves = [spent("2026-09-20", "1000"), spent("2026-10-03", "600")]
    partly = pace.build_pace(moves, late, {}, "2026-10", date(2026, 10, 21))
    assert home.room(partly, None) is None


def test_no_room_for_a_past_or_future_month() -> None:
    moves = [spent("2026-08-05", "1000"), spent("2026-09-03", "600")]
    past = pace.build_pace(moves, CARDS, {}, "2026-09", date(2026, 10, 21))
    future = pace.build_pace(moves, CARDS, {}, "2026-11", date(2026, 10, 21))
    assert home.room(past, None) is None and home.room(future, None) is None


# Since the last visit.

VISIT = datetime(2026, 10, 20, 12, 0, tzinfo=UTC)


def test_since_counts_the_expenses_not_shown_yet() -> None:
    moves = [
        spent("2026-10-01", "100", "old"),
        spent("2026-10-19", "250", "b"),
        spent("2026-10-20", "1800", "a"),
        spent("2026-10-20", "-90", "refund"),
    ]
    found = home.since(moves, {}, {"old"}, VISIT)
    assert (found.count, found.total, found.fingerprints) == (2, 2050, ["a", "b"])
    assert found.largest is not None and found.largest.fingerprint == "a"
    assert found.visited_at == VISIT


def test_since_before_the_first_visit_calls_nothing_new() -> None:
    found = home.since([spent("2026-10-19", "250", "b")], {}, set(), None)
    assert (found.visited_at, found.count, found.largest, found.fingerprints) == (None, 0, None, [])


def test_since_keeps_to_the_chosen_accounts_and_skips_usd_without_a_rate() -> None:
    from dataclasses import replace

    moves = [
        spent("2026-10-19", "250", "mine"),
        replace(spent("2026-10-19", "70", "other"), account="another"),
        replace(spent("2026-10-19", "12", "usd"), currency="USD"),
    ]
    found = home.since(moves, {}, set(), VISIT, {"card"})
    assert found.fingerprints == ["mine"]


# Cards about to fall due.

TODAY = date(2026, 2, 1)


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    seed(connection)
    yield connection
    connection.close()


def _card_key(conn) -> str:
    return conn.execute("SELECT key FROM accounts WHERE kind = 'credit_card'").fetchone()[0]


def _due(conn, today=TODAY, paid_after=None, marked=(), selected=None):
    views = accounts.account_views(conn, today)
    return home.cards_due(views, paid_after or {}, set(marked), today, selected)


def test_a_card_with_a_balance_shows_from_two_weeks_before_to_a_week_after(conn) -> None:
    key = _card_key(conn)
    add_statement(conn, key, "2026-01-28", closing=120000, due="2026-02-10", minimum=6000)
    (card,) = [c for c in _due(conn) if c.key == key]
    assert (card.due_date, card.days_left) == (date(2026, 2, 10), 9)
    assert card.amounts == [("DOP", Decimal(1200))] and card.minimums == [("DOP", Decimal(60))]
    assert [c.key for c in _due(conn, date(2026, 1, 26))] == []  # 15 days before
    overdue = [c for c in _due(conn, date(2026, 2, 17)) if c.key == key]
    assert [c.days_left for c in overdue] == [-7]
    assert [c for c in _due(conn, date(2026, 2, 18)) if c.key == key] == []


def test_a_paid_or_marked_card_leaves_the_list(conn) -> None:
    key = _card_key(conn)
    add_statement(conn, key, "2026-01-28", closing=120000, due="2026-02-10")
    before_cut = {key: date(2026, 1, 20)}
    assert [c.key for c in _due(conn, paid_after=before_cut)] == [key]
    assert _due(conn, paid_after={key: date(2026, 1, 30)}) == []
    assert _due(conn, marked={(key, date(2026, 2, 10))}) == []
    assert [c.key for c in _due(conn, marked={(key, date(2026, 1, 10))})] == [key]
    assert _due(conn, selected={"another"}) == []


def test_latest_payments_keeps_the_newest_day_per_card() -> None:
    days = [("a", date(2026, 1, 5)), ("a", date(2026, 1, 9)), ("b", date(2026, 1, 2))]
    assert home.latest_payments(days) == {"a": date(2026, 1, 9), "b": date(2026, 1, 2)}


# The store.


def test_marking_records_the_visit_and_leaves_a_quiet_one_alone(conn) -> None:
    assert home_store.visited_at(conn) is None and home_store.seen(conn) == frozenset()
    with conn:
        assert home_store.mark(conn, [], VISIT) == 0  # the first visit starts the record
    assert home_store.visited_at(conn) == VISIT
    later = datetime(2026, 10, 22, 9, 0, tzinfo=UTC)
    with conn:
        assert home_store.mark(conn, [], later) == 0
    assert home_store.visited_at(conn) == VISIT
    with conn:
        assert home_store.mark(conn, ["a", "b", "a", ""], later) == 2  # noqa: PLR2004
        assert home_store.mark(conn, ["a"], later) == 0
    assert home_store.seen(conn) == {"a", "b"} and home_store.visited_at(conn) == later


# The routes.


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "michelito.db"
    with closing(db.connect(found)) as connection:
        seed(connection)
    return found


def _client(path: Path, today: date) -> TestClient:
    return TestClient(create_app(path, today=lambda: today), "http://127.0.0.1")


def test_home_tells_new_expenses_apart_once_the_visit_is_marked(path: Path) -> None:
    client = _client(path, TODAY)
    first = client.get("/api/today").json()
    assert first["today"] == "2026-02-01" and first["month"] == "2026-02"
    assert first["since"] == {
        "visited_at": None,
        "count": 0,
        "total_cents": 0,
        "largest": None,
        "fingerprints": [],
    }
    assert client.post("/api/today/seen", json={}).status_code == 403  # no write header
    marked = client.post("/api/today/seen", json={}, headers=WRITE).json()["marked"]
    assert marked > 0
    seen = client.get("/api/today").json()["since"]
    assert seen["visited_at"] is not None and seen["count"] == 0
    # Something the Summary has not shown: one fingerprint taken back off the record.
    with closing(db.connect(path)) as connection, connection:
        gone = next(
            m.fingerprint
            for m in spending.load_movements(connection)
            if m.kind == "expense" and m.amount > 0 and m.currency == "DOP"
        )
        connection.execute("DELETE FROM home_seen WHERE fingerprint = ?", (gone,))
    fresh = client.get("/api/today").json()["since"]
    assert (fresh["count"], fresh["fingerprints"]) == (1, [gone])
    assert fresh["largest"]["fingerprint"] == gone
    assert fresh["total_cents"] == fresh["largest"]["amount_cents"] > 0
    body = {"fingerprints": [gone, "not-on-record"]}
    assert client.post("/api/today/seen", json=body, headers=WRITE).json() == {"marked": 1}
    assert client.get("/api/today").json()["since"]["count"] == 0


def test_home_lists_a_card_until_it_is_paid_or_marked(path: Path) -> None:
    with closing(db.connect(path)) as connection:
        key = _card_key(connection)
        statement = add_statement(
            connection, key, "2026-01-28", closing=120000, due="2026-02-10", minimum=6000
        )
    client = _client(path, TODAY)
    (card,) = [c for c in client.get("/api/today").json()["cards_due"] if c["key"] == key]
    assert card["due_date"] == "2026-02-10" and card["days_left"] == 9  # noqa: PLR2004
    assert card["amounts"] == [{"currency": "DOP", "cents": 120000}]
    assert card["minimums"] == [{"currency": "DOP", "cents": 6000}]

    url = f"/api/today/cards/{key}/paid"
    paid = {"due_date": "2026-02-10", "paid": True}
    assert client.put(url, json=paid).status_code == 403
    assert client.put(url, json=paid, headers=WRITE).json() == {"key": key, **paid}
    assert [c for c in client.get("/api/today").json()["cards_due"] if c["key"] == key] == []
    undone = {"due_date": "2026-02-10", "paid": False}
    assert client.put(url, json=undone, headers=WRITE).status_code == 200  # noqa: PLR2004
    assert [c["key"] for c in client.get("/api/today").json()["cards_due"]] == [key]
    wrong_day = {"due_date": "2026-03-10", "paid": True}
    assert client.put(url, json=wrong_day, headers=WRITE).status_code == 409  # noqa: PLR2004
    assert client.put("/api/today/cards/nope/paid", json=paid, headers=WRITE).status_code == 404  # noqa: PLR2004

    # A payment the data shows, dated after the cut-off, settles it too.
    with closing(db.connect(path)) as connection:
        add_payment(connection, statement, 120000, on="2026-01-30")
    assert [c for c in client.get("/api/today").json()["cards_due"] if c["key"] == key] == []


def test_home_room_follows_the_month_in_progress(path: Path) -> None:
    client = _client(path, TODAY)
    months = [m["month"] for m in client.get("/api/months").json()]
    past = client.get("/api/today", params={"month": months[-1]}).json()
    assert past["room"] is None and past["month"] == months[-1]
    assert client.get("/api/today", params={"month": "2026-13"}).status_code == 422  # noqa: PLR2004
    assert client.get("/api/today", params={"accounts": "nope"}).status_code == 422  # noqa: PLR2004


def test_home_room_uses_the_budget_only_without_an_account_filter(path: Path) -> None:
    # A day inside the newest month on record, so it is the month in progress.
    with closing(db.connect(path)) as connection:
        newest = max(m.day for m in spending.load_movements(connection))
        keys = [row[0] for row in connection.execute("SELECT key FROM accounts")]
    client = _client(path, newest.replace(day=min(newest.day, 20)))
    assert client.post("/api/budget/activate", headers=WRITE).status_code == 201  # noqa: PLR2004
    home_now = client.get("/api/today").json()
    room = home_now["room"]
    budget = client.get("/api/budget", params={"month": home_now["month"]}).json()
    if budget["cap_cents"] > 0:
        assert (room["basis"], room["reference_cents"], room["spent_cents"]) == (
            "budget",
            budget["cap_cents"],
            budget["spent_cents"],
        )
    filtered = client.get("/api/today", params={"accounts": keys[0]}).json()["room"]
    assert filtered is None or filtered["basis"] == "usual"


def test_an_empty_list_on_the_first_visit_starts_the_record_with_everything(path: Path) -> None:
    client = _client(path, TODAY)
    marked = client.post("/api/today/seen", json={"fingerprints": []}, headers=WRITE).json()
    assert marked["marked"] > 0
    assert client.get("/api/today").json()["since"]["count"] == 0
    too_many = {"fingerprints": ["x"] * 501}
    assert client.post("/api/today/seen", json=too_many, headers=WRITE).status_code == 422  # noqa: PLR2004
