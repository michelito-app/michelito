"""Web push in hosted mode: the Settings routes, the daily run's push and the test notification.

Synthetic statements only (`tests/samples.py`); push services are faked (`FakeService`): nothing
leaves the process. The devices' keys are made here, so each payload can be decrypted and read.
"""

from __future__ import annotations

import json
from contextlib import closing
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from michelito import db
from michelito.hosted import notify_digest, notify_store, webpush
from michelito.hosted.app import load_secret
from michelito.hosted.notify_collect import Item
from tests.hosted_helpers import WRITE, Hosted, hosted
from tests.test_spending import seed

EMAIL = "one@example.com"
URL = "https://app.example"
FIVE_BEFORE = date(2026, 2, 2)
AUTH = b"0123456789abcdef"
PUSH = "/api/notifications/push"
SUBSCRIPTIONS = "/api/notifications/push/subscriptions"
TEST = "/api/notifications/push/test"
EMAIL_CHANNEL = "/api/notifications/channels/email"


class FakeService:
    def __init__(self, status: int = 201) -> None:
        self.status = status
        self.seen: list[tuple[str, bytes]] = []

    def __call__(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        self.seen.append((url, body))
        return self.status


class Device:
    def __init__(self, name: str) -> None:
        self.key = ec.generate_private_key(ec.SECP256R1())
        point = self.key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
        )
        self.endpoint = f"https://fcm.googleapis.com/fcm/send/{name}"
        self.body = {
            "endpoint": self.endpoint,
            "keys": {"p256dh": webpush.b64encode(point), "auth": webpush.b64encode(AUTH)},
        }

    def read(self, service: FakeService) -> list[dict]:
        return [
            json.loads(webpush.decrypt(body, self.key, AUTH))
            for url, body in service.seen
            if url == self.endpoint
        ]


@pytest.fixture
def h(tmp_path: Path) -> Hosted:
    env = hosted(tmp_path)
    env.clock.now = datetime(2026, 2, 2, 12, tzinfo=UTC).timestamp()
    return env


def account_db(h: Hosted):  # noqa: ANN201
    account = h.service.store.account_by_email(EMAIL)
    workspace = h.service.workspace_of(account)
    return closing(db.connect(workspace.database, workspace.key))


def signed_in_with_statements(h: Hosted):  # noqa: ANN201
    client = h.sign_in(EMAIL)
    with account_db(h) as conn:
        seed(conn)
    return client


def run(h: Hosted, service: FakeService, today: date = FIVE_BEFORE) -> notify_digest.Outcome:
    return notify_digest.run(h.service, load_secret(h.data), URL, today, post=service)


# Routes.


def test_settings_get_the_public_key_and_the_email_channel(h: Hosted) -> None:
    client = h.sign_in(EMAIL)
    got = client.get(PUSH).json()
    assert got == {
        "public_key": webpush.public_key(webpush.vapid_key(load_secret(h.data))),
        "email": True,
    }
    assert (
        client.put(EMAIL_CHANNEL, json={"enabled": False}, headers=WRITE).json()["email"] is False
    )
    assert client.get(PUSH).json()["email"] is False


def test_a_device_subscribes_and_unsubscribes(h: Hosted) -> None:
    client = h.sign_in(EMAIL)
    device = Device("a")
    assert client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE).status_code == 204
    with account_db(h) as conn:
        assert [d.endpoint for d in notify_store.subscriptions(conn)] == [device.endpoint]
    deleted = client.request(
        "DELETE", SUBSCRIPTIONS, json={"endpoint": device.endpoint}, headers=WRITE
    )
    assert deleted.status_code == 204
    with account_db(h) as conn:
        assert notify_store.subscriptions(conn) == []


@pytest.mark.parametrize(
    "change",
    [
        {"endpoint": "https://evil.example/push"},
        {"endpoint": "http://fcm.googleapis.com/fcm/send/a"},
        {"keys": {"p256dh": "AAAA", "auth": webpush.b64encode(AUTH)}},
    ],
)
def test_a_strange_subscription_is_refused(h: Hosted, change: dict) -> None:
    client = h.sign_in(EMAIL)
    body = {**Device("a").body, **change}
    assert client.post(SUBSCRIPTIONS, json=body, headers=WRITE).status_code == 422
    with account_db(h) as conn:
        assert notify_store.subscriptions(conn) == []


def test_routes_need_a_session_and_writes_the_header(h: Hosted) -> None:
    anonymous = h.client()
    assert anonymous.get(PUSH).status_code == 401
    client = h.sign_in(EMAIL)
    assert client.post(SUBSCRIPTIONS, json=Device("a").body).status_code == 403


def test_the_test_notification_reaches_only_this_accounts_device(
    h: Hosted, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = FakeService()
    monkeypatch.setattr(webpush, "post", service)
    client = h.sign_in(EMAIL)
    device = Device("a")
    client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE)
    assert client.post(TEST, json={"endpoint": device.endpoint}, headers=WRITE).status_code == 204
    (message,) = device.read(service)
    assert message["kind"] == "test" and message["url"].endswith("/settings")
    other = h.sign_in("two@example.com")
    assert other.post(TEST, json={"endpoint": device.endpoint}, headers=WRITE).status_code == 404


def test_a_gone_device_is_forgotten_when_tested(h: Hosted, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(webpush, "post", FakeService(410))
    client = h.sign_in(EMAIL)
    device = Device("a")
    client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE)
    assert client.post(TEST, json={"endpoint": device.endpoint}, headers=WRITE).status_code == 410
    with account_db(h) as conn:
        assert notify_store.subscriptions(conn) == []


# The daily run.


def test_every_device_gets_one_notification_per_kind_without_amounts(h: Hosted) -> None:
    client = signed_in_with_statements(h)
    phone, laptop = Device("phone"), Device("laptop")
    for device in (phone, laptop):
        client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE)
    service = FakeService()
    outcome = run(h, service)
    assert outcome.sent == 1 and outcome.pushed == 2
    for device in (phone, laptop):
        (message,) = device.read(service)
        assert message["tag"] == "card_due"
        assert "1234" in message["body"]
        assert message["url"] == f"{URL}/accounts"
        assert "RD$" not in json.dumps(message) and "US$" not in json.dumps(message)
        (action,) = message["actions"]
        assert action["action"] == "paid" and "#notice=" in action["url"]
    # The same day again: nothing new for either channel.
    assert run(h, service).pushed == 0
    assert len(service.seen) == 2


def test_push_goes_even_when_the_email_channel_is_off(h: Hosted) -> None:
    client = signed_in_with_statements(h)
    client.put(EMAIL_CHANNEL, json={"enabled": False}, headers=WRITE)
    device = Device("a")
    client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE)
    service = FakeService()
    outcome = run(h, service)
    assert outcome.sent == 0 and outcome.pushed == 1
    assert [m for m in h.mailer.sent if m.to == EMAIL and m.html] == []


def test_without_devices_nothing_is_pushed_and_the_email_still_goes(h: Hosted) -> None:
    signed_in_with_statements(h)
    service = FakeService()
    outcome = run(h, service)
    assert outcome.sent == 1 and outcome.pushed == 0 and service.seen == []


def test_a_gone_device_is_forgotten_and_a_failed_push_is_tried_again(h: Hosted) -> None:
    client = signed_in_with_statements(h)
    device = Device("a")
    client.post(SUBSCRIPTIONS, json=device.body, headers=WRITE)
    assert run(h, FakeService(500)).pushed == 0
    with account_db(h) as conn:  # released: the next run tries again
        assert notify_store.subscriptions(conn) != []
        assert not notify_store.sent_on(conn, FIVE_BEFORE, notify_store.PUSH)
    assert run(h, FakeService(410)).pushed == 0
    with account_db(h) as conn:
        assert notify_store.subscriptions(conn) == []


def test_a_device_limit_keeps_the_newest(h: Hosted) -> None:
    h.sign_in(EMAIL)
    with account_db(h) as conn, conn:
        for n in range(notify_store.SUBSCRIPTIONS_MAX + 2):
            notify_store.subscribe(
                conn, webpush.Subscription(f"https://fcm.googleapis.com/x/{n}", "k", "a"), "1:1"
            )
            conn.execute(
                "UPDATE push_subscriptions SET created_at = ? WHERE endpoint = ?",
                (f"2026-01-{n + 1:02d}T00:00:00+00:00", f"https://fcm.googleapis.com/x/{n}"),
            )
        notify_store.subscribe(
            conn, webpush.Subscription("https://fcm.googleapis.com/x/new", "k", "a"), "1:1"
        )
        kept = [d.endpoint for d in notify_store.subscriptions(conn)]
    assert len(kept) == notify_store.SUBSCRIPTIONS_MAX
    assert "https://fcm.googleapis.com/x/0" not in kept
    assert "https://fcm.googleapis.com/x/new" in kept


def test_a_device_whose_session_ended_gets_nothing_and_is_forgotten(h: Hosted) -> None:
    client = signed_in_with_statements(h)
    kept = h.sign_in(EMAIL)  # another device of the same account, still signed in
    gone, staying = Device("gone"), Device("staying")
    client.post(SUBSCRIPTIONS, json=gone.body, headers=WRITE)
    kept.post(SUBSCRIPTIONS, json=staying.body, headers=WRITE)
    assert client.post("/api/auth/sign-out", headers=WRITE).status_code in (200, 204)
    service = FakeService()
    assert run(h, service).pushed == 1
    assert gone.read(service) == [] and len(staying.read(service)) == 1
    with account_db(h) as conn:
        assert [d.endpoint for d in notify_store.subscriptions(conn)] == [staying.endpoint]


def test_a_reused_session_id_does_not_revive_an_old_device(h: Hosted) -> None:
    h.sign_in(EMAIL)
    old = webpush.Subscription("https://fcm.googleapis.com/x/old", "k", "a")
    with account_db(h) as conn, conn:
        notify_store.subscribe(conn, old, "7:1000")  # session 7, created at 1000, now gone
        # A new session got id 7 again (SQLite may reuse a deleted row's id), created later.
        assert notify_store.keep_live(conn, {"7:2000"}) == []


def test_an_unexpected_error_while_sending_gives_the_day_back(h: Hosted) -> None:
    client = signed_in_with_statements(h)
    client.post(SUBSCRIPTIONS, json=Device("a").body, headers=WRITE)

    def broken(url: str, body: bytes, headers: dict[str, str]) -> int:
        raise RuntimeError("a malformed answer")

    assert run(h, broken).pushed == 0  # type: ignore[arg-type]
    with account_db(h) as conn:
        assert not notify_store.sent_on(conn, FIVE_BEFORE, notify_store.PUSH)
    assert run(h, FakeService()).pushed == 1  # the same day, it goes after all


def test_a_kind_no_device_got_is_given_back_while_the_others_stay_sent(h: Hosted) -> None:
    h.sign_in(EMAIL)
    device = Device("a")
    review = Item(kind="review", key="r1", what="")
    upcoming = Item(kind="upcoming", key="u1", what="recurring", day=date(2026, 2, 4))
    calls = []

    def first_fails(url: str, body: bytes, headers: dict[str, str]) -> int:
        calls.append(url)
        return 500 if len(calls) == 1 else 201  # review goes first (KINDS order), then upcoming

    account = h.service.store.account_by_email(EMAIL)
    urls = notify_digest.urls_of(load_secret(h.data), URL, account, h.clock.now)
    push = notify_digest.Push(webpush.vapid_key(b"s" * 32), first_fails)
    with account_db(h) as conn:
        with conn:
            sub = webpush.Subscription(device.endpoint, *device.body["keys"].values())
            notify_store.subscribe(conn, sub, "1:1")
        reached = notify_digest._push(conn, [review, upcoming], FIVE_BEFORE, urls, push, {"1:1"})
        assert reached == 1
        left = notify_store.pending(conn, [review, upcoming], notify_store.PUSH)
    assert left == [review]
