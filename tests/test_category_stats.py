"""How often card categories still need a hand: fixes per month, by the person and by an AI."""

from datetime import UTC, datetime

from michelito.analysis import category_stats
from michelito.analysis.changelog import Entry


def _entry(entry_id: int, at: str, author: str, kind: str, fps: tuple[str, ...]) -> Entry:
    return Entry(
        id=entry_id,
        at=datetime.fromisoformat(at).replace(tzinfo=UTC),
        author=author,
        kind=kind,
        target_type="transaction",
        target=fps[0] if fps else "",
        subject="x",
        merchant=None,
        before_text="",
        after_text="",
        changes=(),
        affected=len(fps),
        fingerprints=fps,
        reason=None,
        undoes=None,
    )


def test_card_fixes_by_month_and_author() -> None:
    entries = [
        _entry(1, "2026-10-03T10:00", "user", "category", ("card1",)),
        _entry(2, "2026-10-04T10:00", "claude", "merchant_rule", ("card2", "bank1")),
        _entry(3, "2026-11-01T10:00", "gemini", "keywords", ("card3",)),
        _entry(4, "2026-11-02T10:00", "claude", "category_batch", ("card1", "card2")),
        _entry(5, "2026-11-03T10:00", "claude", "category", ("bank1",)),  # not a card
        _entry(6, "2026-11-04T10:00", "claude", "note", ("card1",)),  # not a category change
        _entry(7, "2026-11-05T10:00", "user", "category", ("card2",)),  # undone below
    ]

    found = category_stats.card_fixes(entries, frozenset({7}), {"card1", "card2", "card3"})

    assert found == [
        category_stats.MonthFixes("2026-11", by_person=0, by_ai=2),
        category_stats.MonthFixes("2026-10", by_person=1, by_ai=1),
    ]


def test_only_the_newest_months() -> None:
    entries = [
        _entry(i, f"2026-{i:02d}-01T10:00", "user", "category", ("card",)) for i in range(1, 10)
    ]
    found = category_stats.card_fixes(entries, frozenset(), {"card"}, months=3)
    assert [f.month for f in found] == ["2026-09", "2026-08", "2026-07"]
