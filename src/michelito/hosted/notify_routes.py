"""Notification routes (hosted mode): the Settings switches and the links in the emails.

- `GET` / `PUT /api/notifications/preferences` (a session): which kinds are on.
- `POST /api/notifications/link/peek` and `POST /api/notifications/link` (no session; the
  signed token of an email link, `hosted.notify_links`): what a link would do, and doing it. The
  email puts the token in the URL fragment, so opening (or prefetching) the link sends nothing
  here: the page asks the person and only then posts the token. Peeking opens no database and
  tells only the purpose and the kind, which the token itself already says.
- `POST /api/notifications/unsubscribe?token=…`: the `List-Unsubscribe` one-click endpoint
  (RFC 8058), for "stop" tokens only; it needs no `X-Michelito` (a mail provider sends it) and
  uses no cookie. A `GET` there changes nothing: it redirects to the page that asks.

Every refusal of a token is the same 400, whatever was wrong with it; the three token routes
share a per-network limit; no database is opened before the token's MAC checks out; and a token
never appears in a log or an error.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable
from contextlib import AbstractContextManager, closing
from dataclasses import dataclass
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse, Response
from pydantic import BaseModel, Field

from michelito import db
from michelito.demo import network
from michelito.hosted import notify_links, notify_store
from michelito.hosted.auth import SignIn
from michelito.hosted.limits import Window
from michelito.hosted.notify_collect import KINDS, Kind
from michelito.hosted.notify_digest import NOTICE_FRAGMENT, UNSUBSCRIBE_PATH
from michelito.hosted.routes import current
from michelito.hosted.store import Account
from michelito.i18n import t

PREFERENCES_PATH = "/api/notifications/preferences"
PEEK_PATH = "/api/notifications/link/peek"
LINK_PATH = "/api/notifications/link"
OPEN_PATHS = (PEEK_PATH, LINK_PATH, UNSUBSCRIBE_PATH)  # a token instead of a session
OPEN_WRITES = (UNSUBSCRIBE_PATH,)  # sent by a mail provider: no `X-Michelito`
_TOKEN = re.compile(rf"[A-Za-z0-9._-]{{1,{notify_links.MAX_TOKEN}}}")
Connect = Callable[[], AbstractContextManager[sqlite3.Connection]]


@dataclass(frozen=True)
class Caps:
    links_per_source: int = 30  # token checks per network in 15 minutes
    changes_per_hour: int = 60  # preference changes per account


@dataclass(frozen=True)
class Hooks:
    service: SignIn
    secret: bytes = b""
    proxies: tuple[network.Network, ...] = ()
    clock: Callable[[], float] | None = None
    caps: Caps = Caps()


class PreferenceOut(BaseModel):
    kind: Kind
    enabled: bool


class PreferenceBody(BaseModel):
    kind: Kind
    enabled: bool


class TokenBody(BaseModel):
    token: str = Field(max_length=notify_links.MAX_TOKEN)


class LinkOut(BaseModel):
    purpose: Literal["paid", "off"]
    kind: Kind | Literal["all"]  # paid: always `card_due`


def register(app: FastAPI, hooks: Hooks, connection: Connect) -> None:
    service = hooks.service
    clock = hooks.clock or service.clock
    checks = Window(hooks.caps.links_per_source, 15 * 60, clock)
    changes = Window(hooks.caps.changes_per_hour, 3600, clock)

    def preferences_out(conn: sqlite3.Connection) -> list[PreferenceOut]:
        found = notify_store.preferences(conn)
        return [PreferenceOut(kind=kind, enabled=found[kind]) for kind in KINDS]

    @app.get(PREFERENCES_PATH)
    def get_preferences(request: Request) -> list[PreferenceOut]:
        current(request)
        with connection() as conn:
            return preferences_out(conn)

    @app.put(PREFERENCES_PATH)
    def put_preference(request: Request, body: PreferenceBody) -> list[PreferenceOut]:
        account_id = current(request).account.id
        if not changes.take([(f"account:{account_id}", 1)]):
            raise HTTPException(429, t("notify.link.rate_limited"))
        with connection() as conn:
            with conn:
                notify_store.set_preference(conn, body.kind, body.enabled)
            return preferences_out(conn)

    def checked(request: Request, token: str) -> tuple[Account, notify_links.Action]:
        """The token's account and action; 429 over the limit, the same 400 for anything
        wrong with it."""
        source = network.quota_keys(network.client_ip(request, hooks.proxies))
        if not checks.take(source):
            raise HTTPException(429, t("notify.link.rate_limited"))
        found = notify_links.verify(hooks.secret, token, clock(), service.store.account_by_id)
        if found is None:
            raise HTTPException(400, t("notify.link.invalid"))
        return found

    def shown(action: notify_links.Action) -> LinkOut:
        if action.purpose == "paid":
            return LinkOut(purpose="paid", kind="card_due")
        return LinkOut(purpose="off", kind=action.target)  # type: ignore[arg-type]

    def apply(account: Account, action: notify_links.Action) -> None:
        """Do what the token says, in its account's database (and nothing else)."""
        workspace = service.workspace_of(account)
        with closing(db.connect(workspace.database, workspace.key)) as conn, conn:
            if action.purpose == "paid" and action.due is not None:
                card = conn.execute(
                    "SELECT 1 FROM accounts WHERE id = ? AND kind = 'credit_card'",
                    (int(action.target),),
                ).fetchone()
                if card is not None:
                    notify_store.mark_paid(conn, int(action.target), action.due)
            elif action.purpose == "off":
                kinds = KINDS if action.target == notify_links.ALL else (action.target,)
                for kind in kinds:
                    notify_store.set_preference(conn, kind, False)

    @app.post(PEEK_PATH)
    def post_peek(request: Request, body: TokenBody) -> LinkOut:
        _, action = checked(request, body.token)
        return shown(action)

    @app.post(LINK_PATH)
    def post_link(request: Request, body: TokenBody) -> LinkOut:
        account, action = checked(request, body.token)
        apply(account, action)
        return shown(action)

    @app.post(UNSUBSCRIBE_PATH)
    def post_unsubscribe(request: Request, token: str = "") -> Response:
        account, action = checked(request, token)
        if action.purpose != "off":  # a "paid" link is not an unsubscribe
            raise HTTPException(400, t("notify.link.invalid"))
        apply(account, action)
        return Response(status_code=204)

    @app.get(UNSUBSCRIBE_PATH)
    def get_unsubscribe(token: str = "") -> RedirectResponse:
        """Someone opened the header's address in a browser: ask them on the page. Nothing is
        checked or changed here."""
        target = f"/{NOTICE_FRAGMENT}{token}" if _TOKEN.fullmatch(token) else "/"
        return RedirectResponse(target, status_code=303)
