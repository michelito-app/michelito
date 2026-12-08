"""Notifications end to end in hosted mode: the daily digest, its links and the Settings routes.

Synthetic statements only (`tests/samples.py`: a card cut on 13/01/2026 and due on 07/02/2026);
every email stays in the in-memory mailer.
"""

from __future__ import annotations

import logging
import re
from contextlib import closing
from datetime import UTC, date, datetime
from pathlib import Path

import pytest

from michelito import db
from michelito.hosted import notify_digest, notify_links, notify_store
from michelito.hosted.app import load_secret
from michelito.hosted.mailer import Email, MailError
from tests.hosted_helpers import WRITE, Hosted, hosted
from tests.test_spending import seed

EMAIL = "one@example.com"
OTHER = "two@example.com"
FIVE_BEFORE = date(2026, 2, 2)
DAY_BEFORE = date(2026, 2, 6)
URL = "https://app.example"
PREFS = "/api/notifications/preferences"
_NOTICE = re.compile(r"#notice=([A-Za-z0-9._-]+)")
_UNSUBSCRIBE = re.compile(r"<https://app\.example(/api/notifications/unsubscribe\?token=[^>]+)>")
_LINK = re.compile(r"https?://[^\s\"'<>]+")
_AMOUNT = re.compile(r"\d[\d,]*\.\d{2}")


def has_amount(part: str) -> bool:
    """An amount in the prose; links are left out (a signed token can hold "9.87" by chance)."""
    return bool(_AMOUNT.search(_LINK.sub("", part)))


@pytest.fixture
def h(tmp_path: Path) -> Hosted:
    env = hosted(tmp_path)
    env.clock.now = datetime(2026, 2, 2, 12, tzinfo=UTC).timestamp()
    return env


def account_db(h: Hosted, email: str):  # noqa: ANN201
    account = h.service.store.account_by_email(email)
    workspace = h.service.workspace_of(account)
    return closing(db.connect(workspace.database, workspace.key))


def with_statements(h: Hosted, email: str = EMAIL):  # noqa: ANN201
    client = h.sign_in(email)
    with account_db(h, email) as conn:
        seed(conn)
    return client


def run(h: Hosted, today: date, **options: int) -> notify_digest.Outcome:
    return notify_digest.run(h.service, load_secret(h.data), URL, today, **options)


def digests(h: Hosted, email: str = EMAIL) -> list[Email]:
    return [m for m in h.mailer.sent if m.to == email and m.html]


def tokens(email: Email) -> list[str]:
    return _NOTICE.findall(email.text)


def paid_token(email: Email) -> str:
    line = next(line for line in email.text.splitlines() if "pagaste" in line)  # spanish-ui
    return _NOTICE.search(line).group(1)


def off_token(email: Email) -> str:
    line = next(line for line in email.text.splitlines() if line.startswith("Dejar"))  # spanish-ui
    return _NOTICE.search(line).group(1)


def test_the_first_reminder_goes_once_and_carries_no_amount_or_merchant(h: Hosted) -> None:
    with_statements(h)
    assert run(h, FIVE_BEFORE) == notify_digest.Outcome(accounts=1, sent=1)
    (email,) = digests(h)
    assert email.subject.startswith("Tu tarjeta") and "1234" in email.subject  # spanish-ui
    for part in (email.subject, email.text, email.html):
        assert not has_amount(part)
        assert "RD$" not in part and "US$" not in part
        assert "COLMADO" not in part and "CAFE" not in part  # spanish-data
    # The same day, and the following days: nothing new, no email.
    assert run(h, FIVE_BEFORE).sent == 0
    assert run(h, date(2026, 2, 4)).sent == 0
    assert len(digests(h)) == 1


def test_the_day_before_gets_the_last_reminder(h: Hosted) -> None:
    with_statements(h)
    run(h, FIVE_BEFORE)
    assert run(h, DAY_BEFORE).sent == 1
    assert "mañana" in digests(h)[-1].subject  # spanish-ui
    assert run(h, date(2026, 2, 7)).sent == 0  # the same reminder is never repeated


def test_nothing_to_say_sends_nothing(h: Hosted) -> None:
    with_statements(h)
    h.sign_in(OTHER)  # an account without data
    assert run(h, date(2026, 3, 15)) == notify_digest.Outcome(accounts=2)
    assert digests(h) == [] and digests(h, OTHER) == []


def test_already_paid_from_the_email_silences_the_second_reminder(h: Hosted) -> None:
    with_statements(h)
    run(h, FIVE_BEFORE)
    token = paid_token(digests(h)[0])
    stranger = h.client()  # no session: the link is the proof
    peek = stranger.post("/api/notifications/link/peek", json={"token": token}, headers=WRITE)
    assert peek.json() == {"purpose": "paid", "kind": "card_due"}
    assert run(h, DAY_BEFORE).sent == 1  # peeking changed nothing
    h.mailer.sent.clear()
    with account_db(h, EMAIL) as conn, conn:
        conn.execute("DELETE FROM notification_deliveries")
    done = stranger.post("/api/notifications/link", json={"token": token}, headers=WRITE)
    assert done.status_code == 200 and done.json()["purpose"] == "paid"
    assert run(h, DAY_BEFORE).sent == 0


def test_the_off_link_stops_that_kind_only(h: Hosted) -> None:
    client = with_statements(h)
    client.put(PREFS, json={"kind": "review", "enabled": True}, headers=WRITE)
    run(h, FIVE_BEFORE)
    token = off_token(digests(h)[0])
    answer = h.client().post("/api/notifications/link", json={"token": token}, headers=WRITE)
    assert answer.json() == {"purpose": "off", "kind": "card_due"}
    shown = {p["kind"]: p["enabled"] for p in client.get(PREFS).json()}
    assert shown == {"card_due": False, "statement": False, "review": True, "upcoming": False}
    assert run(h, DAY_BEFORE).sent == 0


def test_one_click_unsubscribe_needs_a_post_and_stops_everything(h: Hosted) -> None:
    client = with_statements(h)
    client.put(PREFS, json={"kind": "review", "enabled": True}, headers=WRITE)
    run(h, FIVE_BEFORE)
    email = digests(h)[0]
    headers = dict(email.headers)
    assert headers["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    path = _UNSUBSCRIBE.fullmatch(headers["List-Unsubscribe"]).group(1)
    provider = h.client()
    # A GET (a link prefetcher, a preview) changes nothing: it only leads to the page that asks.
    opened = provider.get(path, follow_redirects=False)
    assert opened.status_code == 303 and opened.headers["location"].startswith("/#notice=")
    assert client.get(PREFS).json()[0] == {"kind": "card_due", "enabled": True}
    # The provider's POST: no session and no X-Michelito.
    posted = provider.post(path, content="List-Unsubscribe=One-Click")
    assert posted.status_code == 204
    assert all(not p["enabled"] for p in client.get(PREFS).json())


def test_a_paid_link_is_not_an_unsubscribe(h: Hosted) -> None:
    client = with_statements(h)
    run(h, FIVE_BEFORE)
    token = paid_token(digests(h)[0])
    answer = h.client().post(f"/api/notifications/unsubscribe?token={token}")
    assert answer.status_code == 400
    assert client.get(PREFS).json()[0]["enabled"] is True


def test_every_bad_token_gets_the_same_answer(h: Hosted) -> None:
    with_statements(h)
    run(h, FIVE_BEFORE)
    good = off_token(digests(h)[0])
    account = h.service.store.account_by_email(EMAIL)
    ghost = notify_links.sign(
        load_secret(h.data),
        account.__class__(999, "x@example.com", 0, "active", "f" * 32),
        notify_links.Action(999, "off", "all", int(h.clock.now) + 1000),
    )
    client = h.client()
    answers = [
        client.post("/api/notifications/link", json={"token": token}, headers=WRITE)
        for token in ("nonsense", good[:-2] + "AA", ghost, "v1.e30.e30")
    ]
    assert {a.status_code for a in answers} == {400}
    assert len({a.text for a in answers}) == 1
    h.clock.advance(notify_links.OFF_DAYS * notify_links.DAY + 1)
    expired = client.post("/api/notifications/link", json={"token": good}, headers=WRITE)
    assert expired.status_code == 400 and expired.text == answers[0].text


def test_token_checks_are_rate_limited_per_network(h: Hosted) -> None:
    client = h.client()
    codes = [
        client.post("/api/notifications/link/peek", json={"token": "x"}, headers=WRITE).status_code
        for _ in range(31)
    ]
    assert codes[:30] == [400] * 30 and codes[30] == 429


def test_a_link_of_one_account_never_touches_another(h: Hosted) -> None:
    with_statements(h)
    other = with_statements(h, OTHER)
    run(h, FIVE_BEFORE)
    token = off_token(digests(h)[0])
    assert (
        h.client().post("/api/notifications/link", json={"token": token}, headers=WRITE).is_success
    )
    assert other.get(PREFS).json()[0] == {"kind": "card_due", "enabled": True}


def test_preferences_need_a_session_and_default_to_the_card_reminder(h: Hosted) -> None:
    assert h.client().get(PREFS).status_code == 401
    client = h.sign_in(EMAIL)
    assert client.get(PREFS).json() == [
        {"kind": "card_due", "enabled": True},
        {"kind": "statement", "enabled": False},
        {"kind": "review", "enabled": False},
        {"kind": "upcoming", "enabled": False},
    ]
    assert client.put(PREFS, json={"kind": "upcoming", "enabled": True}).status_code == 403
    changed = client.put(PREFS, json={"kind": "upcoming", "enabled": True}, headers=WRITE)
    assert changed.json()[3] == {"kind": "upcoming", "enabled": True}
    unknown = client.put(PREFS, json={"kind": "sessions", "enabled": True}, headers=WRITE)
    assert unknown.status_code == 422


def test_the_opt_in_kinds_read_the_apps_own_routes(h: Hosted) -> None:
    client = with_statements(h)
    for kind in ("statement", "review", "upcoming"):
        client.put(PREFS, json={"kind": kind, "enabled": True}, headers=WRITE)
    with account_db(h, EMAIL) as conn, conn:
        conn.execute("UPDATE documents SET processed_at = '2026-02-02T13:00:00+00:00'")
        # Turned on before those statements arrived (the store stamps the real time).
        conn.execute("UPDATE notification_prefs SET updated_at = '2026-02-01T00:00:00+00:00'")
    account = h.service.store.account_by_email(EMAIL)
    api = notify_digest.api_of(
        notify_digest.reader(h.data, FIVE_BEFORE), h.service.workspace_of(account)
    )
    assert isinstance(api("/api/review/history"), list)
    assert isinstance(api("/api/recurring")["items"], list)
    assert isinstance(api("/api/installments"), list) and isinstance(api("/api/loans"), list)
    assert api("/api/no-such-route") is None
    assert run(h, FIVE_BEFORE).failed == 0
    (email,) = digests(h)
    assert "Estados de cuenta" in email.text and "Tarjetas" in email.text  # spanish-ui
    assert not has_amount(email.text)


def test_a_run_limit_holds_the_email_for_the_next_run(h: Hosted) -> None:
    with_statements(h)
    assert run(h, FIVE_BEFORE, max_emails=0) == notify_digest.Outcome(accounts=1, held=1)
    assert digests(h) == []
    assert run(h, FIVE_BEFORE).sent == 1


def test_the_last_emails_of_the_day_stay_for_sign_in_codes(h: Hosted) -> None:
    with_statements(h)
    h.service.dispatcher.daily_limit = 10  # below the reserve: no room for a digest
    assert run(h, FIVE_BEFORE).held == 1


class _Broken:
    def send(self, email: Email) -> None:
        raise MailError("the provider answered 500")


def test_an_email_that_fails_is_tried_again_and_logs_no_address(
    h: Hosted, caplog: pytest.LogCaptureFixture
) -> None:
    with_statements(h)
    working = h.service.dispatcher.mailer
    h.service.dispatcher.mailer = _Broken()
    with caplog.at_level(logging.DEBUG):
        assert run(h, FIVE_BEFORE) == notify_digest.Outcome(accounts=1, failed=1)
    assert EMAIL not in caplog.text and "1234" not in caplog.text and "notice=" not in caplog.text
    h.service.dispatcher.mailer = working
    assert run(h, FIVE_BEFORE).sent == 1


def test_one_account_that_cannot_be_read_does_not_stop_the_others(
    h: Hosted, caplog: pytest.LogCaptureFixture
) -> None:
    with_statements(h)
    with_statements(h, OTHER)
    broken = h.service.store.account_by_email(EMAIL)
    (h.data / "users" / broken.folder / "michelito.db").write_bytes(b"not a database")
    done = run(h, FIVE_BEFORE)
    assert (done.sent, done.failed) == (1, 1)
    assert len(digests(h, OTHER)) == 1
    assert EMAIL not in caplog.text and OTHER not in caplog.text


def test_the_digest_refuses_a_background_dispatcher(tmp_path: Path) -> None:
    env = hosted(tmp_path, background_mail=True)
    with pytest.raises(ValueError, match="inline"):
        run(env, FIVE_BEFORE)
    env.service.dispatcher.stop()


def test_reading_preferences_creates_no_table(h: Hosted) -> None:
    client = h.sign_in(EMAIL)
    client.get(PREFS)
    with account_db(h, EMAIL) as conn:
        assert notify_store.preferences(conn)["card_due"] is True
        names = conn.execute("SELECT name FROM sqlite_master WHERE name LIKE 'notification_%'")
        assert names.fetchall() == []
