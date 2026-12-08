"""The daily notification digest (`michelito notify-digest`, run by the host's cron).

For every active account: open its database, collect what there is to say (`notify_load`), drop
what was already delivered and, if something is left, send **one** email with all of it
(`notify_email`). Nothing new means no email. The same items go, separately, as web push to the
account's devices (`notify_push`, `webpush`): one notification per kind, with its own sent log
(channel `push`), so a held email never holds a push and the reverse. The email channel can be
turned off; push goes only to devices that subscribed.

- Never twice: the items are **claimed** in the sent log before the email goes out
  (`notify_store.claim`, one immediate transaction that also refuses a second email on the same
  local day). A send that certainly failed releases the claim; a crash in between loses that
  day's email rather than repeat it.
- Limits: at most `max_emails` per run, and never the last `notices.RESERVE` emails of the
  provider's daily quota, which stay for sign-in codes. An account left out keeps its items
  for the next run.
- Push: claimed once per day like the email, then sent to every device; a device the push
  service says is gone is forgotten. If no device got it, the claim is released.
- One account that fails never stops the others. The log gets counts and exception class
  names: never an address, a label, a date of someone's statement or a link.

Review, recurring charges, installments and loans are read through the app's own routes in this
process (`reader`, `web.internal`): an app that serves no network request and gets each
account's workspace from this job.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from contextlib import closing
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import anyio
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.requests import Request

from michelito import db
from michelito.hosted import (
    notify_email,
    notify_links,
    notify_load,
    notify_push,
    notify_store,
    webpush,
)
from michelito.hosted.auth import SignIn
from michelito.hosted.notices import RESERVE
from michelito.hosted.notify_collect import Item
from michelito.hosted.store import Account
from michelito.web import internal
from michelito.web.app import create_app
from michelito.web.workspace import Mode, Resolution, Workspace

log = logging.getLogger(__name__)
MAX_EMAILS = 60  # per run
HOST = "notify.internal"
NOTICE_FRAGMENT = "#notice="
UNSUBSCRIBE_PATH = "/api/notifications/unsubscribe"


@dataclass(frozen=True)
class Outcome:
    accounts: int = 0  # looked at
    sent: int = 0
    held: int = 0  # had something to say, left for the next run (a limit was reached)
    failed: int = 0  # could not be read, or its email could not be sent
    pushed: int = 0  # devices that got today's notifications


class _NoRequests:
    """The reading app serves nobody: a request without the job's workspace gets nothing."""

    async def resolve(self, request: Request) -> Resolution:
        return Resolution(None, refusal=JSONResponse({"detail": "closed"}, status_code=401))

    def has_session(self, request: Request) -> bool:
        return False


def reader(data: Path, today: date) -> FastAPI:
    """The board's API for this job only (never bound to a socket), as of `today`."""
    mode = Mode(name="hosted", provider=_NoRequests(), allowed_hosts=(HOST,), authors=("user",))
    return create_app(data / "unused.db", None, lambda: today, mode=mode)


def api_of(app: FastAPI, workspace: Workspace) -> notify_load.Api:
    def get(path: str) -> Any:
        answer = anyio.run(internal.call, app, workspace, HOST, "GET", path)
        return answer.body if answer.status == 200 else None

    return get


def urls_of(secret: bytes, url: str, account: Account, now: float) -> notify_email.Urls:
    base = url.rstrip("/")

    def paid(item: Item) -> str:
        if item.account_id is None or item.day is None:
            raise ValueError("only a card reminder has a paid link")
        action = notify_links.paid(account, item.account_id, item.day)
        return f"{base}/{NOTICE_FRAGMENT}{notify_links.sign(secret, account, action)}"

    def off(kind: str) -> str:
        token = notify_links.sign(secret, account, notify_links.off(account, kind, now))
        return f"{base}/{NOTICE_FRAGMENT}{token}"

    everything = notify_links.sign(
        secret, account, notify_links.off(account, notify_links.ALL, now)
    )
    return notify_email.Urls(base, paid, off, f"{base}{UNSUBSCRIBE_PATH}?token={everything}")


def _room(service: SignIn) -> bool:
    dispatcher = service.dispatcher
    day = datetime.fromtimestamp(dispatcher.clock(), UTC).date().isoformat()
    return dispatcher.ledger.mail_available(day, max(0, dispatcher.daily_limit - RESERVE))


@dataclass(frozen=True)
class Push:
    """What sending push needs: the server's VAPID key and how to reach a push service."""

    key: ec.EllipticCurvePrivateKey
    post: webpush.Post = webpush.post


def _push(
    conn: Any,
    items: list[Item],
    today: date,
    urls: notify_email.Urls,
    push: Push,
    live: set[str],
) -> int:
    """Send today's push to every device of a live session (`live`); how many got it."""
    with conn:
        devices = notify_store.keep_live(conn, live)
    if not devices:
        return 0
    fresh = notify_store.pending(conn, items, notify_store.PUSH)
    taken = notify_store.claim(conn, fresh, today, notify_store.PUSH) if fresh else []
    if not taken:
        return 0
    messages = notify_push.messages(taken, today, urls)
    arrived: set[str] = set()  # kinds that reached at least one device
    reached = 0
    gone = []
    try:
        for device in devices:
            got = False
            for message in messages:
                try:
                    outcome = webpush.send(device, message, push.key, urls.base, post=push.post)
                except Exception as exc:  # noqa: BLE001 - one device never costs the others
                    log.error("a push could not be sent: %s", type(exc).__name__)
                    outcome = "failed"
                if outcome == "gone":
                    gone.append(device.endpoint)
                    break
                if outcome == "sent":
                    arrived.add(message["kind"])
                    got = True
            reached += got
    finally:
        # Whatever happened: forget the gone devices, and give back every kind no device got,
        # so the next run tries it again.
        with conn:
            for endpoint in gone:
                notify_store.unsubscribe(conn, endpoint)
            unsent = [item for item in taken if item.kind not in arrived]
            notify_store.release(conn, unsent, today, notify_store.PUSH)
    return reached


def _email(
    service: SignIn,
    conn: Any,
    account: Account,
    fresh: list[Item],
    today: date,
    urls: notify_email.Urls,
    may_send: Callable[[], bool],
) -> str:
    """The email part: "nothing", "sent", "held" (a limit) or "failed" (it did not go)."""
    if not fresh:
        return "nothing"
    if not may_send():
        return "held"
    taken = notify_store.claim(conn, fresh, today)
    if not taken:
        return "nothing"
    try:
        went = service.dispatcher.submit(notify_email.build(account.email, taken, today, urls))
    except BaseException:
        with conn:
            notify_store.release(conn, taken, today)
        raise
    if not went:
        with conn:
            notify_store.release(conn, taken, today)
        return "failed"
    return "sent"


def _one(
    service: SignIn,
    secret: bytes,
    url: str,
    app: FastAPI,
    account: Account,
    today: date,
    may_send: Callable[[], bool],
    push: Push | None,
) -> tuple[str, int]:
    """One account: the email's outcome ("nothing", "sent", "held" or "failed") and how many
    devices got push."""
    workspace = service.workspace_of(account)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        wants_email = notify_store.channel_enabled(conn, notify_store.EMAIL) and not (
            notify_store.sent_on(conn, today)
        )
        wants_push = (
            push is not None
            and bool(notify_store.subscriptions(conn))
            and not notify_store.sent_on(conn, today, notify_store.PUSH)
        )
        if not wants_email and not wants_push:
            return "nothing", 0
        items = notify_load.load(conn, api_of(app, workspace), today)
        if not items:
            return "nothing", 0
        urls = urls_of(secret, url, account, service.clock())
        # Push first: it never costs the email its outcome, nor an email error the push.
        reached = 0
        if wants_push and push is not None:
            try:
                live = service.live_sessions(account.id)
                reached = _push(conn, items, today, urls, push, live)
            except Exception as exc:  # noqa: BLE001 - see above
                log.error("an account's push could not be sent: %s", type(exc).__name__)
        status = "nothing"
        if wants_email:
            fresh = notify_store.pending(conn, items)
            status = _email(service, conn, account, fresh, today, urls, may_send)
        with conn:
            notify_store.prune(conn, today)
        return status, reached


def run(
    service: SignIn,
    secret: bytes,
    url: str,
    today: date,
    max_emails: int = MAX_EMAILS,
    post: webpush.Post | None = webpush.post,
) -> Outcome:
    """Send today's digests (the service's dispatcher must send inline, so a failure is known
    before the claim is kept) and push notifications (`post=None`: no push at all)."""
    if service.dispatcher.background:
        raise ValueError("the digest needs a dispatcher that sends inline")
    app = reader(service.root, today)
    counts = {"nothing": 0, "sent": 0, "held": 0, "failed": 0}
    push = Push(webpush.vapid_key(secret), post) if post is not None else None
    pushed = 0

    def may_send() -> bool:
        return counts["sent"] < max_emails and _room(service)

    accounts = service.store.active_accounts()
    for account in accounts:
        try:
            status, reached = _one(service, secret, url, app, account, today, may_send, push)
            counts[status] += 1
            pushed += reached
        except Exception as exc:  # noqa: BLE001 - one account never stops the others
            log.error("an account's notifications could not be prepared: %s", type(exc).__name__)
            counts["failed"] += 1
        finally:
            app.state.flows.clear()
    return Outcome(len(accounts), counts["sent"], counts["held"], counts["failed"], pushed)
