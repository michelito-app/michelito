"""Web Push without a third party: payload encryption (RFC 8291, `aes128gcm`) and VAPID (RFC 8292).

- `encrypt` seals a payload to one browser subscription (its `p256dh` key and `auth` secret)
  with a fresh key pair and salt each time; the push service only ever sees ciphertext.
- `vapid_key` derives the server's identity (a P-256 key) from the hosted `secret.key`, so there
  is no extra secret to keep; `public_key` is what browsers subscribe with.
- `send` POSTs one message and reads the answer: "sent", "gone" (the subscription no longer
  exists: delete it) or "failed" (try again another day).

The endpoint is chosen by the browser, so it is only ever reached on a known push service
(`allowed_endpoint`), over https, without following redirects: the server cannot be pointed at
an arbitrary host. Nothing here logs an endpoint or a payload.
"""

from __future__ import annotations

import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Literal

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

Outcome = Literal["sent", "gone", "failed"]
Post = Callable[[str, bytes, dict[str, str]], int]

RECORD_SIZE = 4096
TTL_SECONDS = 24 * 3600  # a morning notification still worth showing the same day
TOKEN_SECONDS = 12 * 3600  # VAPID tokens may last at most 24 h
TIMEOUT_SECONDS = 10
ENDPOINT_MAX = 1024
AUTH_BYTES = 16
POINT_BYTES = 65
_VAPID_INFO = b"michelito/web-push/vapid"
_P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551

# The browsers' push services: Chrome and Android (FCM), Firefox, Safari and Edge.
_HOSTS = frozenset({"fcm.googleapis.com", "updates.push.services.mozilla.com"})
_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")


@dataclass(frozen=True)
class Subscription:
    """What `PushSubscription.toJSON()` gives: the endpoint and its two keys (base64url)."""

    endpoint: str
    p256dh: str
    auth: str


def b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _point(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def _keys(
    sender: ec.EllipticCurvePrivateKey,
    receiver: bytes,
    auth: bytes,
    salt: bytes,
    sender_point: bytes,
) -> tuple[bytes, bytes]:
    """The content key and nonce of RFC 8291 §3.4 (`receiver`: the browser's point)."""
    browser = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), receiver)
    shared = sender.exchange(ec.ECDH(), browser)
    ikm = _hkdf(auth, shared, b"WebPush: info\x00" + receiver + sender_point, 32)
    return (
        _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16),
        _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12),
    )


def encrypt(
    payload: bytes,
    receiver: bytes,
    auth: bytes,
    *,
    salt: bytes | None = None,
    sender: ec.EllipticCurvePrivateKey | None = None,
) -> bytes:
    """One `aes128gcm` record for the browser whose public point is `receiver`. `salt` and
    `sender` are fresh unless given (the RFC's worked example gives them)."""
    salt = salt if salt is not None else os.urandom(16)
    sender = sender if sender is not None else ec.generate_private_key(ec.SECP256R1())
    sender_point = _point(sender.public_key())
    key, nonce = _keys(sender, receiver, auth, salt, sender_point)
    if len(payload) + 1 + 16 + 86 > RECORD_SIZE:
        raise ValueError("payload too large for one record")
    sealed = AESGCM(key).encrypt(nonce, payload + b"\x02", None)
    return (
        salt + RECORD_SIZE.to_bytes(4, "big") + bytes([len(sender_point)]) + sender_point + sealed
    )


def decrypt(body: bytes, receiver: ec.EllipticCurvePrivateKey, auth: bytes) -> bytes:
    """The browser's side of `encrypt` (used by the tests)."""
    salt, id_len = body[:16], body[20]
    sender_point = body[21 : 21 + id_len]
    shared = receiver.exchange(
        ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender_point)
    )
    ikm = _hkdf(
        auth, shared, b"WebPush: info\x00" + _point(receiver.public_key()) + sender_point, 32
    )
    key = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    plain = AESGCM(key).decrypt(nonce, body[21 + id_len :], None)
    return plain.rstrip(b"\x00")[:-1]


def vapid_key(secret: bytes) -> ec.EllipticCurvePrivateKey:
    """The server's push identity, the same for as long as `secret` stays the same."""
    seed = int.from_bytes(_hkdf(b"", secret, _VAPID_INFO, 32), "big")
    return ec.derive_private_key(seed % (_P256_ORDER - 1) + 1, ec.SECP256R1())


def public_key(key: ec.EllipticCurvePrivateKey) -> str:
    """The `applicationServerKey` browsers subscribe with (base64url, uncompressed point)."""
    return b64encode(_point(key.public_key()))


def vapid_header(key: ec.EllipticCurvePrivateKey, endpoint: str, subject: str, now: float) -> str:
    """`Authorization: vapid t=<ES256 JWT>, k=<public key>` for the endpoint's push service."""
    parts = urllib.parse.urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(now) + TOKEN_SECONDS,
        "sub": subject,
    }
    head = b64encode(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = b64encode(json.dumps(claims, separators=(",", ":")).encode())
    r, s = decode_dss_signature(key.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    signature = b64encode(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={head}.{body}.{signature}, k={public_key(key)}"


def allowed_endpoint(endpoint: str) -> bool:
    """Whether `endpoint` is an https URL on a known push service (default port, no user)."""
    if len(endpoint) > ENDPOINT_MAX:
        return False
    try:
        parts = urllib.parse.urlsplit(endpoint)
        port = parts.port
    except ValueError:
        return False
    host = (parts.hostname or "").lower()
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443):
        return False
    return host in _HOSTS or any(host.endswith(suffix) for suffix in _HOST_SUFFIXES)


def valid_keys(p256dh: str, auth: str) -> bool:
    """Whether the subscription's keys are a P-256 point and a 16-byte secret."""
    try:
        point, secret = b64decode(p256dh), b64decode(auth)
        if len(point) != POINT_BYTES or len(secret) != AUTH_BYTES:
            return False
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    except ValueError:
        return False
    return True


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args: object, **kwargs: object) -> None:
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def post(url: str, body: bytes, headers: dict[str, str]) -> int:
    """POST without following redirects; the status, also for an HTTP error."""
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")  # noqa: S310 (https only: allowed_endpoint)
    try:
        with _OPENER.open(request, timeout=TIMEOUT_SECONDS) as response:
            return int(response.status)
    except urllib.error.HTTPError as error:
        return int(error.code)


def send(
    subscription: Subscription,
    payload: Mapping[str, object],
    key: ec.EllipticCurvePrivateKey,
    subject: str,
    *,
    post: Post = post,
    now: float | None = None,
) -> Outcome:
    """Send one message. An endpoint outside the known services counts as gone (it should not
    have been stored); a network error or any other answer is a failure."""
    if not allowed_endpoint(subscription.endpoint):
        return "gone"
    body = encrypt(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(),
        b64decode(subscription.p256dh),
        b64decode(subscription.auth),
    )
    headers = {
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(TTL_SECONDS),
        "Urgency": "normal",
        "Authorization": vapid_header(
            key, subscription.endpoint, subject, time.time() if now is None else now
        ),
    }
    try:
        status = post(subscription.endpoint, body, headers)
    except OSError:
        return "failed"
    if status in (404, 410):
        return "gone"
    return "sent" if 200 <= status < 300 else "failed"
