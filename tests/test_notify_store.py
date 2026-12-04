"""The notification state in an account's database: preferences, the sent log, paid marks."""

from __future__ import annotations

from datetime import date

import pytest

from michelito import db
from michelito.hosted import notify_store as store
from michelito.hosted.notify_collect import Item

DAY = date(2026, 2, 2)
ONE = Item("card_due", "first:1:2026-02-07", "first", "VISA ···1234", date(2026, 2, 7), 1)
TWO = Item("review", "one_off:aa", "review")


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    yield connection
    connection.close()


def _tables(conn) -> set[str]:
    rows = conn.execute("SELECT name FROM sqlite_master WHERE name LIKE 'notification_%'")
    return {row[0] for row in rows}


def test_reading_creates_no_table_and_gives_the_defaults(conn) -> None:
    assert store.preferences(conn) == {
        "card_due": True,
        "statement": False,
        "review": False,
        "upcoming": False,
    }
    assert store.paid_marks(conn) == set()
    assert store.pending(conn, [ONE]) == [ONE]
    assert not store.sent_on(conn, DAY)
    assert _tables(conn) == set()


def test_a_preference_is_kept_and_an_unknown_kind_refused(conn) -> None:
    with conn:
        store.set_preference(conn, "card_due", False)
        store.set_preference(conn, "review", True)
    assert store.preferences(conn)["card_due"] is False
    assert store.preferences(conn)["review"] is True
    with pytest.raises(ValueError, match="unknown"):
        store.set_preference(conn, "everything", True)


def test_setting_the_same_value_keeps_when_it_was_turned_on(conn) -> None:
    with conn:
        store.set_preference(conn, "statement", True)
        conn.execute("UPDATE notification_prefs SET updated_at = '2026-01-01T00:00:00+00:00'")
        store.set_preference(conn, "statement", True)
    assert store.chosen(conn)["statement"][1].date() == date(2026, 1, 1)


def test_a_claim_is_taken_once_and_only_one_a_day(conn) -> None:
    assert store.claim(conn, [ONE], DAY) == [ONE]
    assert store.sent_on(conn, DAY)
    # The same day again: nothing, even for a new item.
    assert store.claim(conn, [TWO], DAY) == []
    assert store.pending(conn, [ONE, TWO]) == [TWO]
    # Another day: only what was never delivered.
    assert store.claim(conn, [ONE, TWO], date(2026, 2, 3)) == [TWO]


def test_a_released_claim_can_be_taken_again(conn) -> None:
    store.claim(conn, [ONE], DAY)
    with conn:
        store.release(conn, [ONE], DAY)
    assert not store.sent_on(conn, DAY)
    assert store.claim(conn, [ONE], DAY) == [ONE]


def test_another_channel_has_its_own_deliveries_of_the_same_event(conn) -> None:
    store.claim(conn, [ONE], DAY)
    assert store.claim(conn, [ONE], DAY, channel="push") == [ONE]
    assert conn.execute("SELECT COUNT(*) FROM notification_events").fetchone()[0] == 1


def test_paid_marks(conn) -> None:
    with conn:
        store.mark_paid(conn, 1, date(2026, 2, 7))
        store.mark_paid(conn, 1, date(2026, 2, 7))
    assert store.paid_marks(conn) == {(1, date(2026, 2, 7))}
