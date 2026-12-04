"""The notification collectors: pure rules over plain inputs (made-up cards and dates)."""

from __future__ import annotations

from datetime import date, timedelta

import pytest

from michelito.hosted import notify_collect as collect
from michelito.hosted.notify_collect import Arrival, Card, Failure, Payment, Upcoming

TODAY = date(2026, 2, 2)
CUT = date(2026, 1, 13)


def card(account_id: int = 1, due: date | None = TODAY + timedelta(days=5), **changes) -> Card:
    fields = {"label": f"VISA ···{1230 + account_id}", "cut_off": CUT, "owes": True} | changes
    return Card(account_id=account_id, due_date=due, **fields)


def due_items(cards, payments=(), paid=(), today=TODAY):
    return collect.card_due_items(cards, payments, paid, today)


def test_five_days_before_is_the_first_reminder() -> None:
    (item,) = due_items([card()])
    assert (item.kind, item.what, item.day, item.account_id) == (
        "card_due",
        "first",
        TODAY + timedelta(days=5),
        1,
    )
    assert item.key == f"first:1:{(TODAY + timedelta(days=5)).isoformat()}"


@pytest.mark.parametrize(("days", "what"), [(6, None), (5, "first"), (2, "first"), (1, "last")])
def test_which_reminder_by_days_left(days: int, what: str | None) -> None:
    found = due_items([card(due=TODAY + timedelta(days=days))])
    assert [item.what for item in found] == ([what] if what else [])


def test_the_due_day_itself_still_gets_the_last_reminder_and_a_past_one_nothing() -> None:
    assert [i.what for i in due_items([card(due=TODAY)])] == ["last"]
    assert due_items([card(due=TODAY - timedelta(days=1))]) == []


def test_the_two_reminders_of_one_statement_have_different_keys() -> None:
    due = TODAY + timedelta(days=5)
    (first,) = due_items([card(due=due)])
    (last,) = due_items([card(due=due)], today=due - timedelta(days=1))
    assert first.key != last.key
    assert first.what == "first" and last.what == "last"


def test_a_payment_after_the_cut_off_silences_the_card() -> None:
    cards = [card(due=TODAY + timedelta(days=1))]
    assert due_items(cards, [Payment(1, CUT + timedelta(days=3))]) == []
    # One dated on or before the cut-off belongs to the statement itself: it does not count.
    assert len(due_items(cards, [Payment(1, CUT)])) == 1
    # Another card's payment says nothing about this one.
    assert len(due_items(cards, [Payment(2, CUT + timedelta(days=3))])) == 1


def test_already_paid_silences_only_that_statement() -> None:
    due = TODAY + timedelta(days=1)
    assert due_items([card(due=due)], paid=[(1, due)]) == []
    # The next statement has another due date: the mark no longer applies.
    later = card(due=due + timedelta(days=30), cut_off=CUT + timedelta(days=30))
    assert len(due_items([later], paid=[(1, due)], today=due + timedelta(days=29))) == 1


def test_a_statement_without_a_due_date_or_with_nothing_owed_says_nothing() -> None:
    assert due_items([card(due=None)]) == []
    assert due_items([card(owes=False)]) == []


def test_two_cards_due_the_same_day_give_two_items_in_a_stable_order() -> None:
    found = due_items([card(2), card(1)])
    assert [item.account_id for item in found] == [1, 2]
    assert len({item.key for item in found}) == 2


def test_statement_items_only_since_the_kind_was_turned_on_and_within_a_week() -> None:
    arrivals = [
        Arrival(7, "VISA ···1234", date(2026, 1, 13), TODAY - timedelta(days=1)),
        Arrival(5, "VISA ···1234", date(2025, 12, 13), TODAY - timedelta(days=20)),
    ]
    failures = [Failure("42", TODAY), Failure("41", TODAY - timedelta(days=3))]
    found = collect.statement_items(arrivals, failures, TODAY - timedelta(days=2), TODAY)
    assert [(i.what, i.key) for i in found] == [("arrived", "arrived:7"), ("failed", "failed:42")]
    assert found[0].label == "VISA ···1234" and found[0].day == date(2026, 1, 13)
    # Never turned on in the database (no date): only the week's window applies.
    assert len(collect.statement_items(arrivals, failures, None, TODAY)) == 3


def test_review_items_one_per_pending_entry() -> None:
    found = collect.review_items(["one_off:aa", "one_off:aa", "price_up:bb"])
    assert [(i.kind, i.key) for i in found] == [("review", "one_off:aa"), ("review", "price_up:bb")]


def test_upcoming_items_only_within_the_lead_days() -> None:
    entries = [
        Upcoming("recurring", "r1", TODAY + timedelta(days=3)),
        Upcoming("loan", "7", TODAY),
        Upcoming("installment", "2", TODAY + timedelta(days=4)),
        Upcoming("recurring", "r2", TODAY - timedelta(days=1)),
    ]
    found = collect.upcoming_items(entries, TODAY)
    assert [(i.what, i.day) for i in found] == [
        ("loan", TODAY),
        ("recurring", TODAY + timedelta(days=3)),
    ]
    # The key names the occurrence, never the series' name.
    assert all("r1" not in item.key for item in found)
    assert len({item.key for item in found}) == 2


@pytest.mark.parametrize(
    ("first", "last", "cadence", "today", "expected"),
    [
        ("2025-11-05", "2026-01-05", "monthly", "2026-02-02", "2026-02-05"),
        ("2025-11-05", "2026-01-05", "monthly", "2026-02-06", "2026-03-05"),
        # A charge on the 31st that fell on February's last day goes back to the 31st.
        ("2025-12-31", "2026-02-28", "monthly", "2026-03-01", "2026-03-31"),
        ("2025-03-10", "2025-03-10", "yearly", "2026-02-02", "2026-03-10"),
    ],
)
def test_next_charge_day(first: str, last: str, cadence: str, today: str, expected: str) -> None:
    found = collect.next_charge_day(
        date.fromisoformat(first), date.fromisoformat(last), cadence, date.fromisoformat(today)
    )
    assert found == date.fromisoformat(expected)


def test_nothing_to_say() -> None:
    assert due_items([]) == []
    assert collect.statement_items([], [], None, TODAY) == []
    assert collect.review_items([]) == []
    assert collect.upcoming_items([], TODAY) == []
