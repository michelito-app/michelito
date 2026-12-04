"""The daily notification digest (`michelito notify-digest`, run by the host's cron).

For every active account: open its database, collect what there is to say (`notify_load`), drop
what was already delivered and, if something is left, send **one** email with all of it
(`notify_email`). Nothing new means no email.

- Never twice: the items are **claimed** in the sent log before the email goes out
  (`notify_store.claim`, one immediate transaction that also refuses a second email on the same
  local day). A send that certainly failed releases the claim; a crash in between loses that
  day's email rather than repeat it.
- Limits: at most `max_emails` per run, and never the last `notices.RESERVE` emails of the
  provider's daily quota, which stay for sign-in codes. An account left out keeps its items
  for the next run.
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
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.requests import Request

from michelito import db
from michelito.hosted import notify_email, notify_links, notify_load, notify_store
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


def _one(
    service: SignIn,
    secret: bytes,
    url: str,
    app: FastAPI,
    account: Account,
    today: date,
    may_send: Callable[[], bool],
) -> str:
    """One account: "nothing", "sent", "held" (a limit) or "failed" (the email did not go)."""
    workspace = service.workspace_of(account)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        if notify_store.sent_on(conn, today):
            return "nothing"
        fresh = notify_store.pending(conn, notify_load.load(conn, api_of(app, workspace), today))
        if not fresh:
            return "nothing"
        if not may_send():
            return "held"
        taken = notify_store.claim(conn, fresh, today)
        if not taken:
            return "nothing"
        try:
            urls = urls_of(secret, url, account, service.clock())
            went = service.dispatcher.submit(notify_email.build(account.email, taken, today, urls))
        except BaseException:
            with conn:
                notify_store.release(conn, taken, today)
            raise
        if not went:
            with conn:
                notify_store.release(conn, taken, today)
            return "failed"
        with conn:
            notify_store.prune(conn, today)
        return "sent"


def run(
    service: SignIn, secret: bytes, url: str, today: date, max_emails: int = MAX_EMAILS
) -> Outcome:
    """Send today's digests (the service's dispatcher must send inline, so a failure is known
    before the claim is kept)."""
    if service.dispatcher.background:
        raise ValueError("the digest needs a dispatcher that sends inline")
    app = reader(service.root, today)
    counts = {"nothing": 0, "sent": 0, "held": 0, "failed": 0}

    def may_send() -> bool:
        return counts["sent"] < max_emails and _room(service)

    accounts = service.store.active_accounts()
    for account in accounts:
        try:
            counts[_one(service, secret, url, app, account, today, may_send)] += 1
        except Exception as exc:  # noqa: BLE001 - one account never stops the others
            log.error("an account's notifications could not be prepared: %s", type(exc).__name__)
            counts["failed"] += 1
        finally:
            app.state.flows.clear()
    return Outcome(len(accounts), counts["sent"], counts["held"], counts["failed"])
