"""Signed links in notification emails: one account, one purpose, an expiry, nothing else.

A token is `v1.<payload>.<mac>` (URL-safe base64 without padding). The payload is a small JSON
object: the account's id, the purpose, its target and when it expires. The MAC is HMAC-SHA256
under a key derived from the hosted secret with this module's own label (so a token is never
interchangeable with the code hashes made with the same secret), over the payload **and the
account's random folder name**: a token made for an account that was deleted does not work for
a later account that got its id.

Two purposes, both idempotent (using a link twice changes nothing more):

- `paid`: the person already paid a card's statement (`target`: the card's id in their own
  database; `due`: that statement's due date);
- `off`: stop one kind of notification (`target`: the kind, or `all`).

`verify` answers None for anything that is not a live token of an active account, without
saying why. Nothing here logs or raises with a token in the message.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from michelito.hosted.notify_collect import KINDS
from michelito.hosted.store import Account

VERSION = "v1"
_LABEL = b"michelito notification link v1"
MAX_TOKEN = 400
PAID_DAYS = 10  # a "paid" link lives until this many days after the due date
OFF_DAYS = 60  # a "stop this kind" link
ALL = "all"
DAY = 24 * 3600
Purpose = Literal["paid", "off"]


@dataclass(frozen=True)
class Action:
    account_id: int  # the hosted account (`store.Account.id`)
    purpose: Purpose
    target: str  # paid: the card's id in the account's database; off: the kind or `ALL`
    expires: int  # seconds since the epoch
    due: date | None = None  # paid: the statement's due date


def _key(secret: bytes) -> bytes:
    return hmac.new(secret, _LABEL, hashlib.sha256).digest()


def _encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _decode(text: str) -> bytes | None:
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (ValueError, binascii.Error):
        return None


def _mac(secret: bytes, folder: str, payload: bytes) -> bytes:
    return hmac.new(_key(secret), folder.encode() + b"\0" + payload, hashlib.sha256).digest()


def sign(secret: bytes, account: Account, action: Action) -> str:
    if action.account_id != account.id:
        raise ValueError("the action is for another account")
    fields: dict[str, object] = {
        "a": action.account_id,
        "p": action.purpose,
        "t": action.target,
        "e": action.expires,
    }
    if action.due is not None:
        fields["d"] = action.due.isoformat()
    payload = json.dumps(fields, separators=(",", ":"), sort_keys=True).encode()
    return f"{VERSION}.{_encode(payload)}.{_encode(_mac(secret, account.folder, payload))}"


def _action(payload: bytes) -> Action | None:
    """The action a payload names, only if every field has the expected shape."""
    try:
        found = json.loads(payload)
    except ValueError:
        return None
    if not isinstance(found, dict) or not set(found) <= {"a", "p", "t", "e", "d"}:
        return None
    account_id, purpose, target, expires = (found.get(k) for k in ("a", "p", "t", "e"))
    if type(account_id) is not int or type(expires) is not int or not isinstance(target, str):
        return None
    if account_id <= 0 or expires <= 0:
        return None
    due = None
    if purpose == "paid":
        try:
            due = date.fromisoformat(found.get("d") or "")
        except (TypeError, ValueError):
            return None
        if not (target.isascii() and target.isdigit() and len(target) <= 12):
            return None
    elif purpose == "off":
        if "d" in found or target not in (*KINDS, ALL):
            return None
    else:
        return None
    return Action(account_id, purpose, target, expires, due)


def verify(
    secret: bytes, token: str, now: float, lookup: Callable[[int], Account | None]
) -> tuple[Account, Action] | None:
    """The account and action of a live token; None for anything else."""
    if not isinstance(token, str) or len(token) > MAX_TOKEN or not token.isascii():
        return None
    parts = token.split(".")
    if len(parts) != 3 or parts[0] != VERSION:
        return None
    payload, mac = _decode(parts[1]), _decode(parts[2])
    if payload is None or mac is None:
        return None
    action = _action(payload)
    if action is None:
        return None
    account = lookup(action.account_id)
    # Always compare a MAC, so an unknown account takes as long as a wrong signature.
    folder = account.folder if account is not None else ""
    if not hmac.compare_digest(_mac(secret, folder, payload), mac):
        return None
    if account is None or account.status != "active" or action.expires <= now:
        return None
    return account, action


def paid(account: Account, card_id: int, due: date) -> Action:
    """Its life hangs from the due date, not from when the link was made."""
    end = datetime.combine(due + timedelta(days=PAID_DAYS), time.min, UTC)
    return Action(account.id, "paid", str(card_id), int(end.timestamp()), due)


def off(account: Account, kind: str, now: float) -> Action:
    if kind not in (*KINDS, ALL):
        raise ValueError(f"unknown notification kind: {kind}")
    return Action(account.id, "off", kind, int(now) + OFF_DAYS * DAY)
