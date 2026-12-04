"""The daily notification email: Spanish, plain text plus a small HTML part, **data-free**.

`build` turns the day's items into one `Email`. Nothing here has a place for an amount or a
merchant: an item gives a sentence (`what`), an account's label and a date, and Review and
upcoming payments are only counted. The label comes from bank data, so it is cleaned (no control
characters, a bounded length) before it reaches the subject, and escaped in the HTML.

The HTML is semantic and self-contained (headings, lists, links with their own text; no images,
no styles from elsewhere, nothing that loads): it reads the same in a screen reader, and there
is nothing to track. Every email names how to stop each kind it carries, and its
`List-Unsubscribe` headers stop all of them in one click (RFC 8058).
"""

from __future__ import annotations

import html
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date

from michelito.hosted.mailer import Email
from michelito.hosted.notify_collect import KINDS, Item, by_kind
from michelito.i18n import t

LABEL_MAX = 60
# More statements than this in one digest (an import or a reprocess): one counted line instead.
STATEMENT_LINES_MAX = 5
_LABEL_MARKS = frozenset(" ·•*.-_()&'")
PAGES = {
    "card_due": "/accounts",
    "statement": "/accounts",
    "review": "/review",
    "upcoming": "/recurring",
}
SETTINGS_PAGE = "/settings"


@dataclass(frozen=True)
class Urls:
    """The addresses an email needs. `paid(item)`: the "I already paid" link of a card
    reminder; `off(kind)`: the link that stops a kind; `unsubscribe`: the one-click endpoint
    (`List-Unsubscribe`)."""

    base: str  # the app's public address, without a final slash
    paid: Callable[[Item], str]
    off: Callable[[str], str]
    unsubscribe: str


@dataclass(frozen=True)
class Line:
    text: str
    link: tuple[str, str] | None = None  # (text, url) of an action under the line


def clean(label: str) -> str:
    """A label fit for a subject: letters, digits and a little punctuation, on one line, not too
    long. Anything else (control characters, what a link or an address needs) becomes a space, so
    text that came from a statement cannot put a link or an instruction in the email."""
    kept = "".join(ch if ch.isalnum() or ch in _LABEL_MARKS else " " for ch in label)
    return " ".join(kept.split())[:LABEL_MAX]


def day_text(day: date) -> str:
    return t(
        "notify.date",
        weekday=t(f"notify.weekday.{day.weekday()}"),
        day=day.day,
        month=t(f"notify.month.{day.month}"),
    )


def _card_key(item: Item, today: date) -> str:
    if item.what == "first" or item.day is None:
        return "first"
    return "today" if item.day <= today else "tomorrow"


def _card_lines(items: Sequence[Item], today: date, urls: Urls) -> list[Line]:
    lines = []
    for item in items:
        label = clean(item.label)
        text = t(
            f"notify.card.{_card_key(item, today)}",
            label=label,
            day=day_text(item.day or today),
        )
        link = None
        if item.what == "first":
            link = (t("notify.card.paid_link", label=label), urls.paid(item))
        lines.append(Line(text, link))
    return lines


def _statement_lines(items: Sequence[Item], today: date) -> list[Line]:
    arrived = [item for item in items if item.what != "failed"]
    failed = [Line(t("notify.statement.failed")) for item in items if item.what == "failed"]
    if len(arrived) > STATEMENT_LINES_MAX:
        return [Line(t("notify.statement.arrived_many", count=len(arrived))), *failed]
    lines = []
    for item in arrived:
        label = clean(item.label)
        key = "notify.statement.arrived" if label else "notify.statement.arrived_plain"
        lines.append(Line(t(key, label=label, day=day_text(item.day or today))))
    return [*lines, *failed]


def _counted(key: str, count: int, **params: object) -> str:
    return t(f"{key}.one" if count == 1 else f"{key}.many", count=count, **params)


def _upcoming_lines(items: Sequence[Item], today: date) -> list[Line]:
    counts: dict[tuple[date, str], int] = {}
    for item in items:
        place = (item.day or today, item.what)
        counts[place] = counts.get(place, 0) + 1
    return [
        Line(_counted(f"notify.upcoming.{what}", count, day=day_text(day)))
        for (day, what), count in sorted(counts.items())
    ]


def sections(items: Sequence[Item], today: date, urls: Urls) -> list[tuple[str, list[Line]]]:
    """The email's sections, in `KINDS` order: (kind, its lines)."""
    grouped = by_kind(items)
    found: list[tuple[str, list[Line]]] = []
    for kind in KINDS:
        mine = grouped.get(kind, [])
        if not mine:
            continue
        if kind == "card_due":
            lines = _card_lines(mine, today, urls)
        elif kind == "statement":
            lines = _statement_lines(mine, today)
        elif kind == "review":
            lines = [Line(_counted("notify.review", len(mine)))]
        else:
            lines = _upcoming_lines(mine, today)
        found.append((kind, lines))
    return found


def subject(items: Sequence[Item], today: date) -> str:
    """One card reminder alone names the card; anything else gets the general subject."""
    if len(items) == 1 and items[0].kind == "card_due":
        item = items[0]
        return t(
            f"notify.subject.{_card_key(item, today)}",
            label=clean(item.label),
            day=day_text(item.day or today),
        )
    return t("notify.subject.many")


def _text(parts: list[tuple[str, list[Line]]], urls: Urls) -> str:
    out = [t("notify.greeting"), ""]
    for kind, lines in parts:
        out.append(t(f"notify.section.{kind}"))
        for line in lines:
            out.append(f"- {line.text}")
            if line.link is not None:
                out.append("  " + t("notify.card.paid_text", url=line.link[1]))
        out.append(
            t("notify.open_text", label=t(f"notify.open.{kind}"), url=urls.base + PAGES[kind])
        )
        out.append("")
    out.append(t("notify.no_amounts"))
    out.append("")
    for kind, _ in parts:
        out.append(t("notify.off_text", kind=t(f"notify.kind.{kind}"), url=urls.off(kind)))
    out.append(t("notify.settings_text", url=urls.base + SETTINGS_PAGE))
    return "\n".join(out) + "\n"


def _a(text: str, url: str) -> str:
    return f'<a href="{html.escape(url, quote=True)}">{html.escape(text)}</a>'


def _html(parts: list[tuple[str, list[Line]]], urls: Urls) -> str:
    out = [
        '<!doctype html><html lang="es"><head><meta charset="utf-8">',
        f"<title>{html.escape(t('notify.title'))}</title></head><body>",
        f"<h1>{html.escape(t('notify.title'))}</h1>",
        f"<p>{html.escape(t('notify.greeting'))}</p>",
    ]
    for kind, lines in parts:
        out.append(f"<h2>{html.escape(t(f'notify.section.{kind}'))}</h2><ul>")
        for line in lines:
            action = f"<br>{_a(*line.link)}" if line.link is not None else ""
            out.append(f"<li>{html.escape(line.text)}{action}</li>")
        out.append(f"</ul><p>{_a(t(f'notify.open.{kind}'), urls.base + PAGES[kind])}</p>")
    out.append(f"<hr><p>{html.escape(t('notify.no_amounts'))}</p><ul>")
    for kind, _ in parts:
        out.append(
            f"<li>{_a(t('notify.off_link', kind=t(f'notify.kind.{kind}')), urls.off(kind))}</li>"
        )
    out.append(f"<li>{_a(t('notify.settings_link'), urls.base + SETTINGS_PAGE)}</li>")
    out.append("</ul></body></html>")
    return "".join(out)


def build(to: str, items: Sequence[Item], today: date, urls: Urls) -> Email:
    """The day's email for these items (at least one)."""
    if not items:
        raise ValueError("nothing to say: no email")
    parts = sections(items, today, urls)
    return Email(
        to,
        subject(items, today),
        _text(parts, urls),
        _html(parts, urls),
        (
            ("List-Unsubscribe", f"<{urls.unsubscribe}>"),
            ("List-Unsubscribe-Post", "List-Unsubscribe=One-Click"),
        ),
    )
