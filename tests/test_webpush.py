"""Web Push: payload encryption (RFC 8291), VAPID (RFC 8292), endpoints and sending."""

from __future__ import annotations

import base64
import json

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature

from michelito.hosted import webpush


def b64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


# RFC 8291 §5, "Push Message Encryption Example".
RFC_PLAINTEXT = b"When I grow up, I want to be a watermelon"
RFC_AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
RFC_UA_PUBLIC = (
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
)
RFC_SALT = "DGv6ra1nlYgDCS1FRnbzlw"
RFC_AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
RFC_BODY = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS"
    "6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qu"
    "lcy4a-fN"
)


def test_encryption_matches_the_rfc_8291_example() -> None:
    sender = ec.derive_private_key(int.from_bytes(b64(RFC_AS_PRIVATE), "big"), ec.SECP256R1())
    body = webpush.encrypt(
        RFC_PLAINTEXT, b64(RFC_UA_PUBLIC), b64(RFC_AUTH), salt=b64(RFC_SALT), sender=sender
    )
    assert body == b64(RFC_BODY)


def test_a_fresh_encryption_uses_new_keys_each_time() -> None:
    ua = ec.generate_private_key(ec.SECP256R1())
    public = ua.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    first = webpush.encrypt(b"hola", public, b"0123456789abcdef")
    second = webpush.encrypt(b"hola", public, b"0123456789abcdef")
    assert first != second
    assert first[16:20] == (4096).to_bytes(4, "big")  # record size
    assert first[20] == 65  # the sender's key follows: an uncompressed P-256 point


def test_the_vapid_key_is_derived_from_the_secret_and_stable() -> None:
    first = webpush.vapid_key(b"s" * 32)
    assert webpush.public_key(first) == webpush.public_key(webpush.vapid_key(b"s" * 32))
    assert webpush.public_key(first) != webpush.public_key(webpush.vapid_key(b"t" * 32))
    assert len(b64(webpush.public_key(first))) == 65


def test_the_vapid_header_carries_a_valid_es256_token_for_the_endpoint_origin() -> None:
    key = webpush.vapid_key(b"s" * 32)
    header = webpush.vapid_header(
        key, "https://fcm.googleapis.com/fcm/send/abc", "https://michelito.app", now=1_000
    )
    assert header.startswith("vapid t=")
    token, k = header.removeprefix("vapid t=").split(", k=")
    assert k == webpush.public_key(key)
    head, claims, signature = token.split(".")
    assert json.loads(b64(head)) == {"typ": "JWT", "alg": "ES256"}
    assert json.loads(b64(claims)) == {
        "aud": "https://fcm.googleapis.com",
        "exp": 1_000 + webpush.TOKEN_SECONDS,
        "sub": "https://michelito.app",
    }
    raw = b64(signature)
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    key.public_key().verify(der, f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/QGx",
        "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ],
)
def test_known_push_services_are_accepted(endpoint: str) -> None:
    assert webpush.allowed_endpoint(endpoint)


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/fcm/send/abc",
        "https://evil.example/fcm.googleapis.com",
        "https://fcm.googleapis.com.evil.example/x",
        "https://127.0.0.1/x",
        "https://user:pw" + "@fcm.googleapis.com/x",  # credentials in the URL
        "https://fcm.googleapis.com:8443/x",
        "https://notify.windows.com.evil/x",
        "https://fcm.googleapis.com/" + "a" * 2000,
        "not a url",
    ],
)
def test_anything_else_is_refused(endpoint: str) -> None:
    assert not webpush.allowed_endpoint(endpoint)


def subscription() -> tuple[webpush.Subscription, ec.EllipticCurvePrivateKey]:
    ua = ec.generate_private_key(ec.SECP256R1())
    public = ua.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    sub = webpush.Subscription(
        endpoint="https://fcm.googleapis.com/fcm/send/abc",
        p256dh=base64.urlsafe_b64encode(public).rstrip(b"=").decode(),
        auth=base64.urlsafe_b64encode(b"0123456789abcdef").rstrip(b"=").decode(),
    )
    return sub, ua


class FakeService:
    """A push service: records each POST and answers with `status` (or raises `error`)."""

    def __init__(self, status: int = 201, error: OSError | None = None) -> None:
        self.status, self.error = status, error
        self.seen: list[tuple[str, bytes, dict[str, str]]] = []

    def __call__(self, url: str, body: bytes, headers: dict[str, str]) -> int:
        self.seen.append((url, body, headers))
        if self.error is not None:
            raise self.error
        return self.status


@pytest.mark.parametrize(
    ("status", "outcome"), [(201, "sent"), (404, "gone"), (410, "gone"), (500, "failed")]
)
def test_send_posts_an_encrypted_body_and_reads_the_answer(status: int, outcome: str) -> None:
    service = FakeService(status)
    sub, ua = subscription()
    key = webpush.vapid_key(b"s" * 32)
    assert webpush.send(sub, {"title": "x"}, key, "https://michelito.app", post=service) == outcome
    ((url, body, headers),) = service.seen
    assert url == sub.endpoint
    assert headers["Content-Encoding"] == "aes128gcm"
    assert headers["TTL"] == str(webpush.TTL_SECONDS)
    assert headers["Authorization"].startswith("vapid t=")
    assert b"title" not in body
    assert json.loads(webpush.decrypt(body, ua, b"0123456789abcdef")) == {"title": "x"}


def test_a_network_error_is_a_failure_not_an_exception() -> None:
    sub, _ = subscription()
    service = FakeService(error=OSError("down"))
    key = webpush.vapid_key(b"s" * 32)
    assert webpush.send(sub, {}, key, "https://michelito.app", post=service) == "failed"


def test_send_refuses_an_endpoint_outside_the_known_services() -> None:
    sub, _ = subscription()
    stray = webpush.Subscription("https://evil.example/x", sub.p256dh, sub.auth)
    service = FakeService()
    key = webpush.vapid_key(b"s" * 32)
    assert webpush.send(stray, {}, key, "https://michelito.app", post=service) == "gone"
    assert service.seen == []


def test_a_subscription_with_a_bad_key_is_refused() -> None:
    sub, _ = subscription()
    assert webpush.valid_keys(sub.p256dh, sub.auth)
    assert not webpush.valid_keys("AAAA", sub.auth)
    assert not webpush.valid_keys(sub.p256dh, "short")
    assert not webpush.valid_keys("B" + "A" * 86, sub.auth)  # right length, not a curve point
