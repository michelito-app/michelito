"""The notification email: Spanish, grouped, with no place for an amount or a merchant."""

from __future__ import annotations

from datetime import date

import pytest

from michelito.hosted import notify_email
from michelito.hosted.mailer import Email
from michelito.hosted.notify_collect import Item

TODAY = date(2026, 2, 2)  # a Monday
DUE = date(2026, 2, 7)
URLS = notify_email.Urls(
    base="https://app.example.com",
    paid=lambda item: f"https://app.example.com/#notice=paid-{item.account_id}",
    off=lambda kind: f"https://app.example.com/#notice=off-{kind}",
    unsubscribe="https://app.example.com/api/notifications/unsubscribe?token=all",
)
FIRST = Item("card_due", "first:1:2026-02-07", "first", "VISA ···1234", DUE, 1)


def build(*items: Item, today: date = TODAY) -> Email:
    return notify_email.build("one@example.com", items, today, URLS)


def test_one_card_reminder_names_the_card_and_the_day_in_the_subject() -> None:
    email = build(FIRST)
    assert email.subject == "Tu tarjeta VISA ···1234 vence el sábado 7 de febrero"  # spanish-ui
    assert "#notice=paid-1" in email.text and "#notice=paid-1" in email.html
    assert "#notice=off-card_due" in email.text and "/accounts" in email.text
    assert dict(email.headers) == {
        "List-Unsubscribe": "<https://app.example.com/api/notifications/unsubscribe?token=all>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def test_the_last_reminder_says_tomorrow_or_today_and_has_no_paid_link() -> None:
    last = Item("card_due", "last:1:2026-02-07", "last", "VISA ···1234", DUE, 1)
    tomorrow = build(last, today=date(2026, 2, 6))
    assert tomorrow.subject == "Tu tarjeta VISA ···1234 vence mañana"  # spanish-ui
    assert "#notice=paid" not in tomorrow.text and "#notice=paid" not in tomorrow.html
    assert build(last, today=DUE).subject == "Tu tarjeta VISA ···1234 vence hoy"  # spanish-ui


def test_everything_pending_goes_in_one_email_grouped_by_kind() -> None:
    email = build(
        FIRST,
        Item("card_due", "first:2:2026-02-07", "first", "MC ···9999", DUE, 2),
        Item("statement", "arrived:7", "arrived", "VISA ···1234", date(2026, 1, 13)),
        Item("statement", "failed:42", "failed"),
        Item("review", "one_off:aa", "review"),
        Item("review", "one_off:bb", "review"),
        Item("upcoming", "recurring:x:2026-02-04", "recurring", day=date(2026, 2, 4)),
        Item("upcoming", "recurring:y:2026-02-04", "recurring", day=date(2026, 2, 4)),
        Item("upcoming", "loan:z:2026-02-03", "loan", day=date(2026, 2, 3)),
    )
    assert email.subject == "Michelito: tus avisos de hoy"  # spanish-ui
    text = email.text
    statements = text.index("Estados de cuenta")  # spanish-ui
    review = text.index("Por revisar")  # spanish-ui
    assert text.index("Tarjetas") < statements < review
    assert "MC ···9999" in text and "VISA ···1234" in text
    assert "Tienes 2 cosas nuevas por revisar." in text  # spanish-ui
    assert "2 pagos recurrentes el miércoles 4 de febrero." in text  # spanish-ui
    assert "Un pago de préstamo vence el martes 3 de febrero." in text  # spanish-ui
    for kind in ("card_due", "statement", "review", "upcoming"):
        assert f"#notice=off-{kind}" in text and f"#notice=off-{kind}" in email.html
    assert email.html.startswith('<!doctype html><html lang="es">')
    assert "<img" not in email.html and "<script" not in email.html and "style=" not in email.html


def test_a_label_cannot_break_the_subject_or_inject_markup() -> None:
    hostile = Item(
        "card_due",
        "first:1:2026-02-07",
        "first",
        'VISA\r\nBcc: other@example.com <script>alert(1)</script> "x' + "y" * 200,
        DUE,
        1,
    )
    email = build(hostile)
    assert "\n" not in email.subject and "\r" not in email.subject
    assert len(email.subject) < 140
    assert "<" not in email.subject and "@" not in email.subject
    assert "<script" not in email.html and "<script" not in email.text


def test_a_label_cannot_carry_a_link() -> None:
    odd = Item("card_due", "first:1:2026-02-07", "first", "VISA http://x.example/a ···1234", DUE, 1)
    email = build(odd)
    assert "://" not in email.subject and "x.example/a" not in email.text
    assert "···1234" in email.subject


def test_an_email_refuses_a_line_break_in_any_header() -> None:
    with pytest.raises(ValueError, match="line break"):
        Email("one@example.com", "a\nb", "text")
    with pytest.raises(ValueError, match="line break"):
        Email("one@example.com", "a", "text", headers=(("X", "a\r\nBcc: b"),))


def test_no_items_no_email() -> None:
    with pytest.raises(ValueError, match="nothing"):
        build()


def test_many_statements_at_once_collapse_into_one_counted_line() -> None:
    arrived = [
        Item("statement", f"arrived:{n}", "arrived", f"Account {n}", date(2026, 1, 13))
        for n in range(notify_email.STATEMENT_LINES_MAX + 1)
    ]
    email = build(*arrived, Item("statement", "failed:42", "failed"))
    lines = dict(notify_email.sections(arrived, TODAY, URLS))["statement"]
    assert len(lines) == 1
    assert str(notify_email.STATEMENT_LINES_MAX + 1) in lines[0].text
    assert "Account 0" not in email.text
    assert "no cuadró" in email.text  # spanish-ui


def test_a_few_statements_are_still_listed_one_by_one() -> None:
    arrived = [
        Item("statement", f"arrived:{n}", "arrived", f"Account {n}", date(2026, 1, 13))
        for n in range(notify_email.STATEMENT_LINES_MAX)
    ]
    lines = dict(notify_email.sections(arrived, TODAY, URLS))["statement"]
    assert len(lines) == notify_email.STATEMENT_LINES_MAX
