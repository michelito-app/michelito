"""The day's push notifications: one per kind, from the same sentences as the email.

Data-free like the email (`notify_email`): what a notification says is shown on a lock screen,
so it has no place for an amount or a merchant. A message is a small JSON object the service
worker shows (`frontend/pwa/sw.ts`):

- `tag` is the kind, so today's card reminder replaces yesterday's instead of piling up;
- `url` opens the page the email links to for that kind;
- `actions` carries "I already paid" when the message is about a single card (browsers that show
  notification buttons; iOS shows none and opens `url`).
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date
from typing import Any

from michelito.hosted.notify_collect import Item
from michelito.hosted.notify_email import PAGES, Urls, sections
from michelito.i18n import t

BODY_LINES_MAX = 4  # more than this would be cut by the notification anyway
PAID_ACTION = "paid"
TEST_KIND = "test"


def messages(items: Sequence[Item], today: date, urls: Urls) -> list[dict[str, Any]]:
    """One message per kind present, in `KINDS` order."""
    found = []
    for kind, lines in sections(items, today, urls):
        texts = [line.text for line in lines]
        if len(texts) > BODY_LINES_MAX:
            rest = len(texts) - BODY_LINES_MAX + 1
            texts = [*texts[: BODY_LINES_MAX - 1], t("notify.push.more", count=rest)]
        message: dict[str, Any] = {
            "kind": kind,
            "tag": kind,
            "title": t(f"notify.section.{kind}"),
            "body": "\n".join(texts),
            "url": f"{urls.base}{PAGES[kind]}",
        }
        linked = [line.link for line in lines if line.link is not None]
        if kind == "card_due" and len(lines) == 1 and len(linked) == 1:
            message["actions"] = [
                {"action": PAID_ACTION, "title": t("notify.push.paid"), "url": linked[0][1]}
            ]
        found.append(message)
    return found


def test_message(base: str) -> dict[str, Any]:
    """What the "send a test notification" button sends: no data at all, only that it arrives."""
    return {
        "kind": TEST_KIND,
        "tag": TEST_KIND,
        "title": t("notify.push.test.title"),
        "body": t("notify.push.test.body"),
        "url": f"{base.rstrip('/')}/settings",
    }
