"""The owner and invitation links in the accounts database (`hosted.store`, migration 12).

- The **owner** is marked by email (`michelito owner`), before or after the account exists; only
  the owner invites from the app.
- An **invitation link** is one per person and single use, and it is not tied to an email: whoever
  opens it gives one, which gets a regular invitation (with the link's expiry and inviter) bound
  to the link. Claiming it again (a typo) replaces that invitation. The link is spent only when
  an account is created through its invitation (`Store.create_account`), never by looking it
  up. Only the keyed hash of its token is stored.
"""

from __future__ import annotations

import sqlite3
from contextlib import AbstractContextManager
from dataclasses import dataclass


@dataclass(frozen=True)
class InvitationLink:
    id: int
    expires_at: int
    created_by: int | None
    invitation_id: int | None


@dataclass(frozen=True)
class Pending:
    """An invitation nobody has used yet: a link (`email` is None until someone claims it) or
    one sent to an email."""

    kind: str  # 'link' or 'email'
    id: int
    email: str | None
    created_at: int
    expires_at: int


class InvitationStore:
    """The owner and invitation-link part of `Store` (it provides `connect`)."""

    def connect(self) -> AbstractContextManager[sqlite3.Connection]:
        raise NotImplementedError

    def mark_owner(self, email: str, now: int) -> None:
        """Mark `email` as the owner (idempotent; the account may not exist yet)."""
        with self.connect() as conn, conn:
            conn.execute(
                "INSERT INTO owners (email, marked_at) VALUES (?, ?) ON CONFLICT(email) DO NOTHING",
                (email.strip().lower(), now),
            )

    def unmark_owner(self, email: str) -> None:
        with self.connect() as conn, conn:
            conn.execute("DELETE FROM owners WHERE email = ?", (email.strip().lower(),))

    def is_owner(self, email: str) -> bool:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM owners WHERE email = ?", (email.strip().lower(),)
            ).fetchone()
        return row is not None

    def create_invitation_link(
        self, token_hash: str, now: int, expires_at: int, created_by: int | None
    ) -> int:
        with self.connect() as conn, conn:
            cursor = conn.execute(
                "INSERT INTO invitation_links (token_hash, created_at, expires_at, created_by) "
                "VALUES (?, ?, ?, ?)",
                (token_hash, now, expires_at, created_by),
            )
        assert cursor.lastrowid is not None
        return cursor.lastrowid

    def invitation_link(self, token_hash: str, now: int) -> InvitationLink | None:
        """The link with that token hash while it can still make an account: unexpired and not
        used (looking it up never spends it)."""
        with self.connect() as conn:
            row = conn.execute(
                "SELECT id, expires_at, created_by, invitation_id FROM invitation_links "
                "WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
                (token_hash, now),
            ).fetchone()
        return InvitationLink(**dict(row)) if row else None

    def claim_link(self, link: InvitationLink, email: str, now: int) -> int:
        """In one transaction: a fresh invitation for `email` with the link's expiry and
        inviter, bound to the link, and the invitation of the link's previous claim (a typo)
        dropped with its codes if still unused. Returns the new invitation's id; `LookupError`
        if the link was used, revoked or claimed again meanwhile."""
        with self.connect() as conn, conn:
            cursor = conn.execute(
                "INSERT INTO invitations (email, created_at, expires_at, invited_by) "
                "VALUES (?, ?, ?, ?)",
                (email, now, link.expires_at, link.created_by),
            )
            invitation_id = cursor.lastrowid
            moved = conn.execute(
                "UPDATE invitation_links SET invitation_id = ? WHERE id = ? "
                "AND invitation_id IS ? AND used_at IS NULL AND expires_at > ?",
                (invitation_id, link.id, link.invitation_id, now),
            )
            if moved.rowcount != 1:
                raise LookupError("the link changed meanwhile")  # rolls the insert back
            if link.invitation_id is not None:
                conn.execute(
                    "DELETE FROM invitations WHERE id = ? AND used_at IS NULL",
                    (link.invitation_id,),
                )
        assert invitation_id is not None
        return invitation_id

    def pending_invitations(self, now: int) -> list[Pending]:
        """Every unused, unexpired invitation, newest first: the links (with the email of their
        last claim, if any) and those sent to an email (not through a link)."""
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT 'link' AS kind, l.id, i.email, l.created_at, l.expires_at "
                "FROM invitation_links l LEFT JOIN invitations i ON i.id = l.invitation_id "
                "WHERE l.used_at IS NULL AND l.expires_at > ? "
                "UNION ALL "
                "SELECT 'email' AS kind, i.id, i.email, i.created_at, i.expires_at "
                "FROM invitations i WHERE i.used_at IS NULL AND i.expires_at > ? "
                "AND NOT EXISTS (SELECT 1 FROM invitation_links l WHERE l.invitation_id = i.id) "
                "ORDER BY created_at DESC, kind, id DESC",
                (now, now),
            ).fetchall()
        return [Pending(**dict(row)) for row in rows]

    def revoke_link(self, link_id: int) -> bool:
        """Delete an unused link and the unused invitation of its claim (its codes go with it);
        False if there is no such link."""
        with self.connect() as conn, conn:
            # One statement: a claim committed meanwhile cannot leave its invitation behind.
            row = conn.execute(
                "DELETE FROM invitation_links WHERE id = ? AND used_at IS NULL "
                "RETURNING invitation_id",
                (link_id,),
            ).fetchone()
            if row is None:
                return False
            if row["invitation_id"] is not None:
                conn.execute(
                    "DELETE FROM invitations WHERE id = ? AND used_at IS NULL",
                    (row["invitation_id"],),
                )
        return True

    def revoke_invitation(self, invitation_id: int) -> bool:
        """Delete an unused invitation sent to an email (its codes go with it); False if there
        is none (a link's claim is revoked with its link)."""
        with self.connect() as conn, conn:
            cursor = conn.execute(
                "DELETE FROM invitations WHERE id = ? AND used_at IS NULL "
                "AND NOT EXISTS (SELECT 1 FROM invitation_links l WHERE l.invitation_id = ?)",
                (invitation_id, invitation_id),
            )
        return cursor.rowcount == 1
