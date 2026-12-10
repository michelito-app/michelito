"""Hosted mode: the owner and invitation links (one per person, single use, not tied to an email,
spent only when the account is created) and the pending invitations. Synthetic addresses only."""

from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito.hosted.store import Store
from tests.hosted_helpers import WRITE, Hosted, hosted

OWNER = "owner@example.com"
ALICE = "alice@example.com"
BOB = "bob@example.com"
TYPO = "alcie@example.com"
DAY = 24 * 3600


def _owner(h: Hosted) -> TestClient:
    h.service.store.mark_owner(OWNER, int(h.clock.now))
    return h.sign_in(OWNER)


def _new_link(client: TestClient) -> str:
    answer = client.post("/api/invitations/links", headers=WRITE)
    assert answer.status_code == 201, answer.text
    url = answer.json()["url"]
    assert url.startswith("https://app.example/#invite=")
    return url.split("#invite=", 1)[1]


def _peek(client: TestClient, token: str) -> int:
    return client.post("/api/auth/invite/peek", json={"token": token}, headers=WRITE).status_code


def _claim(client: TestClient, token: str, email: str) -> int:
    answer = client.post("/api/auth/invite", json={"token": token, "email": email}, headers=WRITE)
    return answer.status_code


def _verify(client: TestClient, email: str, code: str) -> int:
    answer = client.post("/api/auth/verify", json={"email": email, "code": code}, headers=WRITE)
    return answer.status_code


def _pending(client: TestClient) -> list[dict[str, object]]:
    answer = client.get("/api/invitations")
    assert answer.status_code == 200, answer.text
    return answer.json()


# The owner.


def test_the_owner_mark_is_by_email_before_or_after_the_account(tmp_path: Path) -> None:
    store = Store(tmp_path / "accounts.db")
    assert not store.is_owner(OWNER)
    store.mark_owner(" Owner@Example.com ", 100)
    store.mark_owner(OWNER, 200)  # idempotent
    assert store.is_owner(OWNER)
    store.unmark_owner(OWNER)
    assert not store.is_owner(OWNER)


def test_me_says_whether_the_account_is_the_owner(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    alice = h.sign_in(ALICE)
    assert alice.get("/api/auth/me").json()["owner"] is False
    owner = _owner(h)  # marked before the account exists
    assert owner.get("/api/auth/me").json()["owner"] is True
    h.service.store.mark_owner(ALICE, int(h.clock.now))  # and after
    assert alice.get("/api/auth/me").json()["owner"] is True


def test_deleting_the_owners_account_drops_the_mark(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    assert owner.delete("/api/account", headers=WRITE).status_code == 204
    assert not h.service.store.is_owner(OWNER)


def test_only_the_owner_invites(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    alice = h.sign_in(ALICE)
    assert alice.post("/api/invitations/links", headers=WRITE).status_code == 403
    assert alice.get("/api/invitations").status_code == 403
    assert alice.delete("/api/invitations/link/1", headers=WRITE).status_code == 403
    assert alice.delete("/api/invitations/email/1", headers=WRITE).status_code == 403
    answer = alice.post("/api/invitations", json={"email": BOB}, headers=WRITE)
    assert answer.status_code == 403
    assert h.service.store.open_invitation(BOB, int(h.clock.now)) is None
    anonymous = h.client()
    assert anonymous.post("/api/invitations/links", headers=WRITE).status_code == 401
    assert anonymous.get("/api/invitations").status_code == 401


def test_the_owner_invites_by_email_and_learns_about_members(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    assert owner.post("/api/invitations", json={"email": BOB}, headers=WRITE).status_code == 202
    assert _verify(h.client(), BOB, h.last_code(BOB)) == 204
    again = owner.post("/api/invitations", json={"email": BOB}, headers=WRITE)
    assert again.status_code == 409
    bad = owner.post("/api/invitations", json={"email": "not an email"}, headers=WRITE)
    assert bad.status_code == 422


# Links.


def test_a_link_creates_one_account_for_whoever_opens_it(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    guest = h.client()
    assert _peek(guest, token) == 204
    assert _claim(guest, token, ALICE) == 202
    (email,) = [m for m in h.mailer.sent if m.to == ALICE]
    assert email.subject == "Te invitaron a Michelito"  # spanish-ui
    assert _verify(guest, ALICE, h.last_code(ALICE)) == 204
    assert guest.get("/api/auth/me").json()["email"] == ALICE
    account = h.service.store.account_by_email(ALICE)
    owner_account = h.service.store.account_by_email(OWNER)
    assert account is not None and owner_account is not None
    with sqlite3.connect(h.data / "accounts.db") as conn:
        invited_by = conn.execute(
            "SELECT invited_by FROM invitations WHERE email = ?", (ALICE,)
        ).fetchone()[0]
    assert invited_by == owner_account.id
    # Spent: nobody else gets an account out of it.
    other = h.client()
    assert _peek(other, token) == 400
    assert _claim(other, token, BOB) == 400
    assert h.service.store.account_by_email(BOB) is None


def test_opening_a_link_never_spends_it(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    for _ in range(5):  # preview bots, the person opening it twice
        assert _peek(h.client(), token) == 204
    assert h.client().get("/").status_code in (200, 404)  # the fragment never reaches the server
    assert _claim(h.client(), token, ALICE) == 202
    assert _verify(h.client(), ALICE, h.last_code(ALICE)) == 204


def test_only_the_tokens_keyed_hash_is_stored(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    h.service.store._flush()
    for path in h.data.rglob("accounts.db*"):
        assert token.encode() not in path.read_bytes()


def test_claiming_again_corrects_a_typo(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    guest = h.client()
    assert _claim(guest, token, TYPO) == 202
    typo_code = h.last_code(TYPO)
    assert _claim(guest, token, ALICE) == 202
    assert _verify(h.client(), TYPO, typo_code) == 400  # the first claim is gone
    assert h.service.store.open_invitation(TYPO, int(h.clock.now)) is None
    assert _verify(guest, ALICE, h.last_code(ALICE)) == 204
    assert h.service.store.account_by_email(TYPO) is None


def test_a_member_who_opens_a_link_gets_a_sign_in_code_and_the_link_stays(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    h.sign_in(ALICE)
    sent = len(h.mailer.sent)
    guest = h.client()
    member = guest.post("/api/auth/invite", json={"token": token, "email": ALICE}, headers=WRITE)
    h.clock.advance(1)
    newcomer = guest.post("/api/auth/invite", json={"token": token, "email": BOB}, headers=WRITE)
    # The same answer: whether an email has an account is never revealed.
    assert (member.status_code, member.json()) == (newcomer.status_code, newcomer.json())
    assert member.status_code == 202
    assert len(h.mailer.sent) == sent + 2
    assert h.mailer.sent[-2].to == ALICE
    assert h.mailer.sent[-2].subject == "Tu código para entrar a Michelito"  # spanish-ui
    assert _verify(h.client(), ALICE, h.last_code(ALICE)) == 204
    assert _peek(h.client(), token) == 204  # a member spends nothing
    assert _verify(guest, BOB, h.last_code(BOB)) == 204


def test_a_link_expires_after_the_invitation_ttl(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    token = _new_link(owner)
    claimed = _new_link(owner)
    assert _claim(h.client(), claimed, BOB) == 202
    code = h.last_code(BOB)
    h.clock.advance(7 * DAY + 1)
    assert _peek(h.client(), token) == 400
    assert _claim(h.client(), token, ALICE) == 400
    assert _verify(h.client(), BOB, code) == 400
    assert h.service.store.account_by_email(BOB) is None
    assert _pending(owner) == []


def test_a_wrong_or_malformed_token_is_a_dead_link(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    _owner(h)
    client = h.client()
    assert _peek(client, "x" * 43) == 400
    assert _claim(client, "x" * 43, ALICE) == 400
    assert _peek(client, "x" * 200) == 422
    assert _claim(client, "x" * 43, "not an email") == 422
    assert h.mailer.sent[-1].to == OWNER  # nothing went to ALICE


def test_claims_need_the_write_header(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    answer = h.client().post("/api/auth/invite", json={"token": token, "email": ALICE})
    assert answer.status_code == 403
    assert not [m for m in h.mailer.sent if m.to == ALICE]


def test_deleting_the_account_does_not_bring_the_link_back(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    guest = h.client()
    assert _claim(guest, token, ALICE) == 202
    assert _verify(guest, ALICE, h.last_code(ALICE)) == 204
    assert guest.delete("/api/account", headers=WRITE).status_code == 204
    assert _peek(h.client(), token) == 400
    assert _claim(h.client(), token, ALICE) == 400


def test_claims_are_rate_limited_per_email(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    statuses = [_claim(h.client(), token, ALICE) for _ in range(4)]
    assert statuses == [202, 202, 202, 429]


def test_no_claim_when_no_email_can_go_out(tmp_path: Path) -> None:
    h = hosted(tmp_path, daily_mail_limit=1)
    owner = _owner(h)  # its invitation used the day's only email
    token = _new_link(owner)
    assert _claim(h.client(), token, ALICE) == 503
    assert _peek(h.client(), token) == 204


# Pending invitations and revoking.


def test_the_pending_list_has_links_and_email_invitations(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    _new_link(owner)
    h.clock.advance(1)
    claimed = _new_link(owner)
    h.clock.advance(1)
    used = _new_link(owner)
    assert _claim(h.client(), claimed, BOB) == 202
    guest = h.client()
    assert _claim(guest, used, "carol@example.com") == 202
    assert _verify(guest, "carol@example.com", h.last_code("carol@example.com")) == 204
    h.clock.advance(1)
    assert owner.post("/api/invitations", json={"email": ALICE}, headers=WRITE).status_code == 202
    items = _pending(owner)
    assert [(item["kind"], item["email"]) for item in items] == [
        ("email", ALICE),
        ("link", BOB),
        ("link", None),
    ]
    for item in items:
        assert set(item) == {"kind", "id", "email", "created_at", "expires_at"}
        assert str(item["expires_at"]).endswith("Z")


def test_revoking_a_link_kills_it_and_its_claimed_code(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    token = _new_link(owner)
    guest = h.client()
    assert _claim(guest, token, ALICE) == 202
    code = h.last_code(ALICE)
    (item,) = _pending(owner)
    path = f"/api/invitations/link/{item['id']}"
    assert owner.delete(path, headers=WRITE).status_code == 204
    assert owner.delete(path, headers=WRITE).status_code == 404
    assert _peek(guest, token) == 400
    assert _verify(guest, ALICE, code) == 400
    assert h.service.store.account_by_email(ALICE) is None
    assert _pending(owner) == []


def test_revoking_an_email_invitation(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    assert owner.post("/api/invitations", json={"email": ALICE}, headers=WRITE).status_code == 202
    code = h.last_code(ALICE)
    (item,) = _pending(owner)
    assert owner.delete(f"/api/invitations/email/{item['id']}", headers=WRITE).status_code == 204
    assert _verify(h.client(), ALICE, code) == 400
    assert h.service.store.account_by_email(ALICE) is None
    assert owner.delete("/api/invitations/other/1", headers=WRITE).status_code == 404


def test_a_used_invitation_cannot_be_revoked(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    with sqlite3.connect(h.data / "accounts.db") as conn:
        (owner_invitation,) = conn.execute("SELECT id FROM invitations").fetchone()
    path = f"/api/invitations/email/{owner_invitation}"
    assert owner.delete(path, headers=WRITE).status_code == 404


def test_expired_links_are_pruned(tmp_path: Path) -> None:
    store = Store(tmp_path / "accounts.db")
    store.create_invitation_link("a" * 64, 100, 200, None)
    store.create_invitation_link("b" * 64, 100, 10 * DAY, None)
    store.prune_codes(200 + DAY)
    with sqlite3.connect(tmp_path / "accounts.db") as conn:
        assert conn.execute("SELECT count(*) FROM invitation_links").fetchone()[0] == 1


@pytest.mark.parametrize("kind", ["link", "email"])
def test_revoking_needs_the_write_header(tmp_path: Path, kind: str) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    assert owner.delete(f"/api/invitations/{kind}/1").status_code == 403
    assert owner.post("/api/invitations/links").status_code == 403


def test_claiming_the_same_email_again_at_once_keeps_its_code(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    token = _new_link(_owner(h))
    guest = h.client()
    assert _claim(guest, token, ALICE) == 202
    code = h.last_code(ALICE)
    assert _claim(guest, token, ALICE) == 202  # the code from moments ago is in the inbox
    assert len([m for m in h.mailer.sent if m.to == ALICE]) == 1
    assert _verify(guest, ALICE, code) == 204


def test_a_link_claimed_for_someone_who_joins_another_way_is_spent(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    token = _new_link(owner)
    assert _claim(h.client(), token, ALICE) == 202
    h.clock.advance(61)
    assert owner.post("/api/invitations", json={"email": ALICE}, headers=WRITE).status_code == 202
    assert _verify(h.client(), ALICE, h.last_code(ALICE)) == 204
    assert _peek(h.client(), token) == 400
    assert _claim(h.client(), token, BOB) == 400
    assert _pending(owner) == []


def test_the_invitation_email_rounds_the_days_left_up(tmp_path: Path) -> None:
    h = hosted(tmp_path)
    owner = _owner(h)
    fresh, late = _new_link(owner), _new_link(owner)
    h.clock.advance(60)  # opened a minute later: still seven days, not six
    assert _claim(h.client(), fresh, ALICE) == 202
    (email,) = [m for m in h.mailer.sent if m.to == ALICE]
    assert "vence en 7 días" in email.text  # spanish-ui
    h.clock.advance(6 * DAY + 3600)  # under a day left
    assert _claim(h.client(), late, BOB) == 202
    (email,) = [m for m in h.mailer.sent if m.to == BOB]
    assert "vence en 1 día" in email.text  # spanish-ui
