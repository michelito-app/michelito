"""Hosted mode: the board's same FastAPI, with one database per signed-in account.

`create_hosted_app(settings, mailer)` opens the accounts database (`hosted.store`), builds the
sign-in service (`hosted.auth`) and the hosted `Mode` for `create_app`:

- database: **only** the one of the session's account (`HostedProvider`), resolved from the
  `__Host-session` cookie on every request. Without a valid session, `/api/*` answers 401 except
  health, mode and the sign-in routes (`OPEN`), and no database is opened;
- hosts: the public one and loopback; authors: the user and `claude` (what Claude Code applies
  through the API on the person's behalf, so their change log shows it); writes need
  `X-Michelito: 1`;
- bodies up to `max_body`; system routes (sync, Gmail, secrets, file import) answer 403;
- its own routes (`hosted.routes`) and the upload and onboarding ones (`hosted.onboarding_routes`):
  `POST /api/uploads` may carry up to `uploads.body_limit` bytes, and the installed app's share
  target (`/share-target`, which opens no database) needs no `X-Michelito`;
- email forwarding (`hosted.forwarding_routes`): `POST /api/inbound-email` needs no session (it
  is signed by the Email Worker with the inbound secret, `Settings.inbound_secret` /
  `MICHELITO_INBOUND_SECRET_FILE`; without one it answers 404) and may carry up to
  `forwarding.body_limit` bytes;
- Gmail connected read-only (`hosted.mailbox_routes`), only with Google's OAuth client
  (`Settings.google_client` / `MICHELITO_GOOGLE_CLIENT_FILE`; without one Settings does not
  offer it): Google's callback is reachable without a session (it answers with a redirect), and
  connected mailboxes are read every hour (`mailbox_routes.Sweeper`);
- the browser extension that brings Amazon item names (`hosted.extension_routes`): linked
  with a one-time code from Settings, it writes with its own scoped token, without a session;
- notifications (`hosted.notify_routes`): the Settings switches, and the links in the daily
  email (`michelito notify-digest`), which carry a signed token instead of a session;
- the public privacy page (`hosted.privacy`, `/privacy`), which opens no database.

Folder layout (`settings.data`): `accounts.db`, `secret.key` (unless `MICHELITO_HOSTED_SECRET_FILE`
names another file) and `users/<folder>/michelito.db`, one per account, **encrypted** with the
account's data key (`hosted.keys`). The master key that wraps those keys is a file outside this
folder (`Settings.master_key`, `MICHELITO_MASTER_KEY_FILE`): without a usable one the app does
not start (`MasterKeyError`). At start-up it also encrypts batch 1's plain placeholders, refuses
data keys wrapped by another master key and removes the folders of deleted accounts.
"""

from __future__ import annotations

import hmac
import logging
import os
import secrets
import sqlite3
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

import anyio
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from starlette.requests import Request

from michelito import config, perf_store
from michelito.demo import network
from michelito.hosted import (
    connector_routes,
    extension_routes,
    forwarding,
    forwarding_routes,
    holders_files,
    inbox,
    mailbox,
    mailbox_routes,
    mcp_routes,
    notify_routes,
    onboarding_routes,
    ops,
    pdf_worker,
    privacy,
    routes,
)
from michelito.hosted.auth import USERS, Policy, SignIn
from michelito.hosted.connector import CLAUDE_CALLBACKS, Connector
from michelito.hosted.connector import Policy as ConnectorPolicy
from michelito.hosted.extension import Linker
from michelito.hosted.keys import MASTER_FILE_ENV, MasterKeyError, load_master
from michelito.hosted.limits import Caps
from michelito.hosted.mailer import Dispatcher, Mailer
from michelito.hosted.notices import Notices
from michelito.hosted.store import FILENAME, Session, Store
from michelito.i18n import t
from michelito.web.app import create_app
from michelito.web.flow_cache import FlowCache
from michelito.web.workspace import Mode, Resolution, Workspace

LOG = logging.getLogger(__name__)
PRODUCT = "Michelito"
DEFAULT_HOST = "michelito.app"
DEFAULT_DEMO_URL = "https://demo.michelito.app"
LOOPBACK = ("127.0.0.1", "localhost")
BLOCKED = ("/api/sync", "/api/gmail", "/api/secrets", "/api/import", "/api/system")
# Without a session only these answer; any other `/api/*` is 401.
OPEN = frozenset(
    {
        "/api/health",
        "/api/mode",
        "/api/auth/code",
        "/api/auth/verify",
        "/api/auth/link",
        "/api/auth/link/peek",
        "/api/auth/invite",
        "/api/auth/invite/peek",
        forwarding_routes.INBOUND_PATH,  # signed by the Email Worker instead
        mailbox.CALLBACK_PATH,  # Google's redirect: without a session it only redirects back
        *extension_routes.OPEN_PATHS,  # the browser extension: a code or its own token instead
        *notify_routes.OPEN_PATHS,  # links in notification emails: a signed token instead
    }
)
# `__Host-`: the browser keeps it only with `Secure`, `Path=/` and no `Domain`, so no subdomain
# can set or read it. Without `Secure` (tests over http on the machine) the prefix is refused.
SECURE_COOKIE = "__Host-session"
PLAIN_COOKIE = "session"
# The known-device cookie (signed, names nobody): same rules.
SECURE_DEVICE_COOKIE = "__Host-device"
PLAIN_DEVICE_COOKIE = "device"
SECRET_FILE_ENV = "MICHELITO_HOSTED_SECRET_FILE"
SECRET_NAME = "secret.key"


@dataclass(frozen=True)
class Settings:
    """Hosted mode's settings (see `michelito hosted --help`)."""

    data: Path  # accounts.db and the per-account folders (never the real local data folder)
    public_host: str = DEFAULT_HOST
    public_url: str = ""  # the address in the emails; by default https://<public_host>
    demo_url: str = DEFAULT_DEMO_URL  # the "see sample data" link on the signed-out page
    secure_cookie: bool = True  # False only to test over http on the machine
    proxies: tuple[str, ...] = ()  # trusted proxies (IP or network); without them XFF is ignored
    policy: Policy = field(default_factory=Policy)
    caps: Caps = field(default_factory=Caps)
    max_body: int = 64 * 1024
    floor: float = 0.4  # minimum seconds to answer a code request or check
    daily_mail_limit: int = 100  # Resend's free plan: 100 emails a day
    background_mail: bool = True  # send in a thread (False: inline, for tests)
    sweep: bool = True  # drop expired upload jobs and shares every minute (tests: by hand)
    uploads: onboarding_routes.UploadCaps = field(default_factory=onboarding_routes.UploadCaps)
    master_key: Path | None = None  # the master key file (never inside `data`)
    inbound_secret: Path | None = None  # the Email Worker's HMAC secret (else the environment)
    inbound_domain: str = forwarding.DOMAIN  # the forwarding addresses' domain
    inbound_authserv: tuple[str, ...] = inbox.TRUSTED_AUTHSERV  # whose verdict the Worker passes
    forwarding: forwarding_routes.ForwardingCaps = field(
        default_factory=forwarding_routes.ForwardingCaps
    )
    inbox_background: bool = True  # read forwarded PDFs in a thread (tests: inline)
    google_client: Path | None = None  # Google's OAuth client file (else the environment)
    google: mailbox.Google = field(default_factory=mailbox.RealGoogle)  # tests: a fake
    mailbox_background: bool = True  # read connected mailboxes in a thread (tests: inline)
    extension: extension_routes.ExtensionCaps = field(
        default_factory=extension_routes.ExtensionCaps
    )
    connector: connector_routes.ConnectorCaps = field(
        default_factory=connector_routes.ConnectorCaps
    )
    mcp: mcp_routes.McpCaps = field(default_factory=mcp_routes.McpCaps)
    connector_redirects: tuple[str, ...] = CLAUDE_CALLBACKS  # where an OAuth code may go

    @property
    def url(self) -> str:
        return (self.public_url or f"https://{self.public_host}").rstrip("/")

    @property
    def cookie(self) -> str:
        return SECURE_COOKIE if self.secure_cookie else PLAIN_COOKIE

    @property
    def device_cookie(self) -> str:
        return SECURE_DEVICE_COOKIE if self.secure_cookie else PLAIN_DEVICE_COOKIE


def master_key_path(given: str | None = None) -> Path | None:
    """The master key file: the one given, else `MICHELITO_MASTER_KEY_FILE`, else none."""
    text = (given or os.environ.get(MASTER_FILE_ENV, "")).strip()
    return Path(text).expanduser() if text else None


def load_secret(data: Path) -> bytes:
    """The key of the code hashes: the file in `MICHELITO_HOSTED_SECRET_FILE` (a Docker secret)
    or `<data>/secret.key`, created at random (0600) the first time."""
    named = os.environ.get(SECRET_FILE_ENV, "").strip()
    path = Path(named) if named else data / SECRET_NAME
    if not path.exists() and not named:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(secrets.token_bytes(32))
    return path.read_bytes()


@dataclass(frozen=True)
class HostedProvider:
    """Each request's database: the one of its session's account, and nothing else."""

    service: SignIn
    cookie: str
    proxies: tuple[network.Network, ...] = ()
    mcp: mcp_routes.Gate | None = None  # the AI connector: its bearer token, never the cookie

    async def resolve(self, request: Request) -> Resolution:
        path = request.url.path
        network.warn_unconfigured_proxy(request, self.proxies)
        if not path.startswith("/api/") and path != "/api":
            return Resolution(None)
        if path == mcp_routes.MCP_PATH and self.mcp is not None:
            request.state.hosted_session = None
            return await self.mcp.resolve(request)
        token = request.cookies.get(self.cookie)
        found = await anyio.to_thread.run_sync(self._open, token) if token else None
        session, workspace = found or (None, None)
        request.state.hosted_session = session
        if session is None:
            if path in OPEN:
                return Resolution(None)
            return Resolution(
                None, refusal=JSONResponse({"detail": t("hosted.signed_out")}, status_code=401)
            )
        return Resolution(workspace)

    def _open(self, token: str) -> tuple[Session, Workspace] | None:
        """In a thread: the cookie's live session and its account's workspace (key unwrapped)."""
        session = self.service.lookup(token)
        if session is None:
            return None
        return session, self.service.workspace(session)

    def has_session(self, request: Request) -> bool:
        session: Session | None = getattr(request.state, "hosted_session", None)
        return session is not None


def _same_key(master: bytes, secret: bytes) -> bool:
    """Whether the code-hash secret is the master key (raw, or the same hexadecimal text)."""
    if hmac.compare_digest(master, secret):
        return True
    try:
        return hmac.compare_digest(master, bytes.fromhex(secret.strip().decode("ascii")))
    except (UnicodeDecodeError, ValueError):
        return False


class HostedStateError(Exception):
    """The hosted folder is not in a state the server may start on (the message says why)."""


def check_accounts_database(data: Path) -> None:
    """Refuse to create a new, empty accounts database next to existing user folders: that
    would be a lost or replaced `accounts.db`, and every account (and key) would be gone."""
    users = data / USERS
    if (data / FILENAME).exists() or not users.is_dir():
        return
    if any(users.iterdir()):
        raise HostedStateError(
            f"{data / FILENAME} is missing but {users} holds account folders: restore the "
            "accounts database from a backup (a new one would orphan every account)"
        )


def build_service(
    settings: Settings,
    mailer: Mailer,
    clock: Callable[[], float] = time.time,
    with_master: bool = True,
) -> SignIn:
    """The sign-in service over the hosted folder. `with_master`: load the master key (refused
    if missing or unusable); `michelito invite` goes without (it opens no user database)."""
    data = config.ensure_private_dir(settings.data)
    master = load_master(settings.master_key, data) if with_master else None
    check_accounts_database(data)
    secret = load_secret(data)
    if master is not None and _same_key(master.secret, secret):
        raise MasterKeyError("the master key must not be the same as the code-hash secret")
    store = Store(data / FILENAME)
    dispatcher = Dispatcher(
        mailer,
        settings.daily_mail_limit,
        background=settings.background_mail,
        clock=clock,
        ledger=store,  # the day's count is shared with `michelito invite`
    )
    return SignIn(
        store,
        dispatcher,
        secret,
        data,
        settings.url,
        settings.policy,
        settings.caps,
        clock,
        master,
    )


def create_hosted_app(
    settings: Settings,
    mailer: Mailer,
    static_dir: Path | None = None,
    today: Callable[[], date] = config.local_today,
    clock: Callable[[], float] = time.time,
) -> FastAPI:
    service = build_service(settings, mailer, clock)
    data = service.root
    store = service.store
    dispatcher = service.dispatcher
    service.check_keys()  # first: nothing is unwrapped under the wrong master key
    inbound = forwarding.load_secret(settings.inbound_secret)
    if inbound is not None and (
        _same_key(service._require_master().secret, inbound)
        or _same_key(load_secret(data), inbound)
    ):
        raise MasterKeyError("the inbound secret must not be another server key")
    google_client = mailbox.load_client(settings.google_client)  # ClientError: does not start
    service.seal_placeholders()
    holders_files.absorb(store, service._require_master(), data)  # no plaintext holders
    service.remove_deleted()
    store.prune_codes(int(clock()))
    proxies = network.networks(settings.proxies)
    connector = Connector(
        store,
        ConnectorPolicy(settings.connector_redirects, settings.url + mcp_routes.MCP_PATH),
        clock,
    )
    connector.prune()
    mcp_gate = mcp_routes.Gate(service, connector, settings.url, settings.mcp, proxies)
    provider = HostedProvider(service, settings.cookie, proxies, mcp_gate)
    hooks = routes.Hooks(
        service=service,
        cookie=settings.cookie,
        secure_cookie=settings.secure_cookie,
        floor=settings.floor,
        proxies=proxies,
        device_cookie=settings.device_cookie,
    )
    check_demo_url(settings.demo_url)
    gate = onboarding_routes.Hooks(
        store=store, caps=settings.uploads, proxies=proxies, secure_cookie=settings.secure_cookie
    )

    flows = FlowCache()

    def leave(account_id: int) -> None:
        """An account's sessions ended here: drop its upload jobs (with their bytes and the key
        their thread holds), forget that it was past the gate and drop the loaded flows (all of
        them: they are keyed by database, and the others load again on their next request)."""
        gate.jobs.forget(account_id)
        gate.opened.discard(account_id)
        flows.clear()

    hooks = replace(hooks, on_leave=leave)
    pdf_worker.configure(settings.uploads.worker_slots)

    mail = forwarding_routes.Hooks(
        service=service,
        secret=inbound,
        notices=Notices(dispatcher, settings.url),
        domain=settings.inbound_domain,
        trusted=settings.inbound_authserv,
        caps=settings.forwarding,
        limits=settings.uploads.worker,
        background=settings.inbox_background,
        proxies=proxies,
        clock=clock,
    )

    gmail = mailbox_routes.Hooks(
        service=service,
        client=google_client,
        google=settings.google,
        redirect_uri=settings.url + mailbox.CALLBACK_PATH,
        background=settings.mailbox_background,
        clock=clock,
    )

    hooks = replace(hooks, on_delete=gmail.revoke_account)  # even with the feature off now

    browser = extension_routes.Hooks(
        service=service,
        linker=Linker(store, load_secret(data), clock),
        caps=settings.extension,
        proxies=proxies,
    )

    links = connector_routes.Hooks(
        connector=connector,
        url=settings.url,
        resource=settings.url + mcp_routes.MCP_PATH,
        caps=settings.connector,
        proxies=proxies,
    )

    notifications = notify_routes.Hooks(
        service=service, secret=load_secret(data), proxies=proxies, clock=clock, url=settings.url
    )

    recorder = _recorder(data)

    def register(app: FastAPI, connection, load_flow) -> None:  # noqa: ANN001
        routes.register(app, hooks)
        connector_routes.register(app, links)
        mcp_routes.register(app, mcp_gate, connection, load_flow)
        onboarding_routes.register(app, gate, connection, load_flow)
        forwarding_routes.register(app, mail, connection)
        mailbox_routes.register(app, gmail, connection)
        extension_routes.register(app, browser, connection)
        notify_routes.register(app, notifications, connection)
        privacy.register(app, privacy.contact())

    mode = Mode(
        name="hosted",
        provider=provider,
        allowed_hosts=(settings.public_host, *LOOPBACK),
        # `claude` / `gemini` only label the change log entry (what an AI's proposal applies);
        # the session still decides whose data it is.
        authors=("user", "claude", "gemini"),
        blocked=BLOCKED,
        max_body=settings.max_body,
        info={"name": PRODUCT, "demo_url": settings.demo_url},
        register=register,
        landing=privacy.home(),
        body_limits=(
            ("/api/uploads", settings.uploads.body_limit),
            (onboarding_routes.SHARE_PATH, settings.uploads.body_limit),
            (forwarding_routes.INBOUND_PATH, settings.forwarding.body_limit),
            (extension_routes.ORDERS_PATH, extension_routes.BODY_LIMIT),
            (mcp_routes.MCP_PATH, mcp_routes.BODY_LIMIT),
        ),
        # The share target opens no database; the OAuth and MCP endpoints use no cookie (their
        # callers send a token or a code instead), so no other page can write through them.
        open_writes=frozenset(
            {
                onboarding_routes.SHARE_PATH,
                mcp_routes.MCP_PATH,
                *connector_routes.OPEN_WRITES,
                *notify_routes.OPEN_WRITES,  # the one-click unsubscribe a mail provider sends
            }
        ),
        guard=onboarding_routes.gate_guard(gate),
        perf=recorder,
    )
    # The path is never opened: with a mode, every database comes from the provider.
    app = create_app(data / "unused.db", static_dir, today, mode=mode, flows=flows)
    app.state.service = service
    app.state.dispatcher = dispatcher
    app.state.uploads = gate
    app.state.forwarding = mail
    app.state.mailbox = gmail
    if settings.sweep:
        app.state.sweeper = Sweeper(gate, flows, connector, recorder=recorder)
        if gmail.available:
            app.state.mailbox_sweeper = mailbox_routes.Sweeper(gmail)

    @app.middleware("http")
    async def no_store(request: Request, call_next):  # noqa: ANN001, ANN202
        # Every API answer is someone's private data or session state: never cached anywhere.
        response = await call_next(request)
        if request.url.path.startswith("/api"):
            response.headers["Cache-Control"] = "no-store"
        return response

    return app


class Sweeper:
    """Every `every` seconds, drop expired upload jobs and shares (and their bytes), the
    loaded flows nobody used for a while, the request timings past their retention and the AI
    connector's expired requests, codes and idle connections, even when no request comes. A
    daemon thread: it ends with the process."""

    def __init__(
        self,
        gate: onboarding_routes.Hooks,
        flows: FlowCache,
        connector: Connector | None = None,
        every: float = 60.0,
        recorder: perf_store.Recorder | None = None,
    ) -> None:
        self.gate = gate
        self.flows = flows
        self.connector = connector
        self.recorder = recorder
        self.every = every
        self._stop = threading.Event()
        threading.Thread(target=self._run, name="michelito-sweeper", daemon=True).start()

    def _run(self) -> None:
        while not self._stop.wait(self.every):
            self.gate.jobs.prune()
            self.gate.shares.prune()
            self.flows.prune()
            if self.connector is not None:
                try:
                    self.connector.prune()
                except sqlite3.Error as exc:  # the next minute tries again
                    LOG.warning("connector cleanup failed: %s", type(exc).__name__)
            if self.recorder is not None:
                self.recorder.prune()

    def stop(self) -> None:
        self._stop.set()


def _recorder(data: Path) -> perf_store.Recorder | None:
    """Each request's timings (no personal data: `perf_store`), kept on this server only. If the
    file cannot be opened the server still starts, unmeasured."""
    try:
        store = perf_store.PerfStore(data / ops.FOLDER / perf_store.FILENAME)
    except (OSError, sqlite3.Error) as error:
        LOG.warning("request timings off: %s", type(error).__name__)
        return None
    return perf_store.Recorder(store, load_secret(data))


def check_demo_url(url: str) -> None:
    """The "see sample data" link must be https (http only on loopback, for tests). That demo
    must be started with `--return-url` pointing back here, or it shows no way back (the band):
    a deployment pairs them (see the README)."""
    parsed = urlsplit(url)
    loopback = parsed.hostname in ("127.0.0.1", "localhost", "::1")
    if parsed.scheme == "https" and parsed.hostname:
        return
    if parsed.scheme == "http" and loopback:
        return
    raise ValueError("the demo URL must be https (http only on loopback)")
