"""Signed notification links: one account, one purpose, an expiry; nothing else opens."""

from __future__ import annotations

import base64
import json
from dataclasses import replace
from datetime import date

import pytest

from michelito.hosted import notify_links as links
from michelito.hosted.store import Account

SECRET = b"s" * 32
NOW = 1_800_000_000.0
ACCOUNT = Account(7, "one@example.com", 0, "active", "a" * 32)
DUE = date(2027, 2, 7)


def lookup(account: Account | None = ACCOUNT):
    return lambda account_id: account if account and account.id == account_id else None


def test_a_paid_link_round_trips() -> None:
    token = links.sign(SECRET, ACCOUNT, links.paid(ACCOUNT, 3, DUE))
    account, action = links.verify(SECRET, token, NOW, lookup())
    assert account == ACCOUNT
    assert (action.purpose, action.target, action.due) == ("paid", "3", DUE)
    assert len(token) <= links.MAX_TOKEN


def test_an_off_link_round_trips_and_names_only_known_kinds() -> None:
    token = links.sign(SECRET, ACCOUNT, links.off(ACCOUNT, "review", NOW))
    _, action = links.verify(SECRET, token, NOW, lookup())
    assert (action.purpose, action.target) == ("off", "review")
    with pytest.raises(ValueError, match="unknown"):
        links.off(ACCOUNT, "sessions", NOW)


def test_it_expires() -> None:
    token = links.sign(SECRET, ACCOUNT, links.off(ACCOUNT, "all", NOW))
    assert links.verify(SECRET, token, NOW + links.OFF_DAYS * links.DAY - 1, lookup())
    assert links.verify(SECRET, token, NOW + links.OFF_DAYS * links.DAY, lookup()) is None


def test_another_secret_account_or_folder_does_not_open() -> None:
    token = links.sign(SECRET, ACCOUNT, links.off(ACCOUNT, "all", NOW))
    assert links.verify(b"t" * 32, token, NOW, lookup()) is None
    assert links.verify(SECRET, token, NOW, lookup(None)) is None
    # The id was reused by a new account (another folder): the old link is dead.
    assert links.verify(SECRET, token, NOW, lookup(replace(ACCOUNT, folder="b" * 32))) is None
    assert links.verify(SECRET, token, NOW, lookup(replace(ACCOUNT, status="disabled"))) is None


def _forged(fields: dict) -> str:
    """A payload of our choosing with the MAC of a valid token: never accepted."""
    token = links.sign(SECRET, ACCOUNT, links.off(ACCOUNT, "all", NOW))
    payload = base64.urlsafe_b64encode(json.dumps(fields).encode()).rstrip(b"=").decode()
    return f"v1.{payload}.{token.split('.')[2]}"


def test_a_changed_payload_does_not_open() -> None:
    wanted = {"a": 7, "p": "off", "t": "card_due", "e": int(NOW) + 10**6}
    assert links.verify(SECRET, _forged(wanted), NOW, lookup()) is None


@pytest.mark.parametrize(
    "token",
    ["", "v1", "v1..", "v2.e30.e30", "v1.!!!.???", "x" * 500, "v1.e30.e30", "\u00f1.\u00f1.\u00f1"],
)
def test_garbage_does_not_open(token: str) -> None:
    assert links.verify(SECRET, token, NOW, lookup()) is None


def test_a_signed_payload_of_another_shape_is_still_refused() -> None:
    """Even with a valid MAC, only the two purposes and their exact fields are understood."""
    for fields in (
        {"a": 7, "p": "login", "t": "all", "e": int(NOW) + 10},
        {"a": 7, "p": "off", "t": "sessions", "e": int(NOW) + 10},
        {"a": 7, "p": "paid", "t": "3; DROP", "e": int(NOW) + 10, "d": "2027-02-07"},
        {"a": 7, "p": "paid", "t": "3", "e": int(NOW) + 10},
        {"a": True, "p": "off", "t": "all", "e": int(NOW) + 10},
        {"a": 7, "p": "off", "t": "all", "e": int(NOW) + 10, "x": 1},
    ):
        payload = json.dumps(fields, separators=(",", ":"), sort_keys=True).encode()
        mac = links._mac(SECRET, ACCOUNT.folder, payload)
        token = f"v1.{links._encode(payload)}.{links._encode(mac)}"
        assert links.verify(SECRET, token, NOW, lookup()) is None


def test_the_key_is_not_the_code_hash_key() -> None:
    assert links._key(SECRET) != SECRET
