"""AI proposals of kind `shared` (schema 34): a group, new or existing, with the user's expenses
to share and the payments people made or got (`web.ledger_batch` says what each may hold).

- `propose`: saves one open proposal only if all its items would apply together, checked by a
  dry run of `ledger_batch.apply` in a savepoint that is rolled back (the refusal names the
  item and carries the ledger's own reason). Nothing in the ledger changes.
- `preview`: what an item would do, from a dry run of that item alone: its group (new or not),
  the people it names (new ones, ones who join), its expenses and payments as Shared shows them
  and each person's balance in the group afterwards; `error` when it no longer applies.

Applying is `web.proposal_routes`: one `POST /api/shared/batch` per ticked item, as `claude`.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, ValidationError

from michelito.analysis.links import LinkError
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.migrations_v28 import REASON_MAX
from michelito.web import ledger_batch, ledger_view, proposals
from michelito.web.ledger_batch import Applied, BatchBody, Conflict
from michelito.web.ledger_routes import load_book
from michelito.web.ledger_schemas import EntryOut, MemberOut, PaymentOut
from michelito.web.proposals import ProposalError

ITEMS_MAX = 20
MESSAGE_MAX = 200


@dataclass(frozen=True)
class SharedChange:
    plan: BatchBody
    reason: str = ""


class SharedPersonOut(BaseModel):
    contact_id: int | None  # None: a new person, created when applied
    name: str
    new: bool
    joins: bool  # not a member of the (existing) group yet


class SharedPreviewOut(BaseModel):
    error: str | None = None  # it no longer applies (and why)
    group_id: int | None = None  # the existing group (None for a new one)
    group_name: str = ""
    new_group: bool = False
    people: list[SharedPersonOut] = []
    entries: list[EntryOut] = []
    payments: list[PaymentOut] = []
    after: list[MemberOut] = []  # each person's balance in the group once applied


class SharedItemOut(BaseModel):
    id: int
    reason: str
    status: str
    message: str
    preview: SharedPreviewOut | None  # only while the proposal is open


def _reason(error: Exception) -> str:
    return str(error)[:MESSAGE_MAX] or type(error).__name__


def _check(
    conn: sqlite3.Connection, flow: Sequence[Movement], changes: Sequence[SharedChange]
) -> None:
    if not 1 <= len(changes) <= ITEMS_MAX:
        raise ProposalError("items", f"between 1 and {ITEMS_MAX}")
    seen: set[str] = set()
    for index, change in enumerate(changes):
        try:
            given = ledger_batch.fingerprints(change.plan)
        except LinkError:
            raise ProposalError("repeated_transaction", f"items[{index}]") from None
        if seen & set(given):
            raise ProposalError("repeated_transaction", f"items[{index}]")
        seen |= set(given)
    with ledger_batch.rolled_back(conn):  # together, in order: as if every item were ticked
        for index, change in enumerate(changes):
            try:
                ledger_batch.apply(conn, flow, change.plan)
            except Conflict as error:
                raise ProposalError(error.code, f"items[{index}]") from None
            except (LinkError, LookupError) as error:
                raise ProposalError("invalid_item", f"items[{index}]: {_reason(error)}") from None


def propose(
    conn: sqlite3.Connection,
    flow: Sequence[Movement],
    source: str,
    title: str,
    explanation: str,
    changes: Sequence[SharedChange],
) -> int:
    """Save one open `shared` proposal (in its own transaction); its id. `ProposalError` if any
    item would not apply, or as `proposals.open_proposal` refuses."""
    if not proposals.plain(title, proposals.TITLE_MAX):
        raise ProposalError("title")
    _check(conn, flow, changes)
    with conn:
        proposal_id = proposals.open_proposal(conn, source, title, explanation, "shared")
        conn.executemany(
            "INSERT INTO ai_shared_items (proposal_id, reason, plan) VALUES (?, ?, ?)",
            [
                (
                    proposal_id,
                    proposals.plain(change.reason, REASON_MAX),
                    change.plan.model_dump_json(exclude_defaults=True),
                )
                for change in changes
            ],
        )
    return proposal_id


def plan_of(item: proposals.SharedItem) -> BatchBody | None:
    """The item's plan (None if it no longer reads, which a saved plan always does)."""
    try:
        return BatchBody.model_validate_json(item.plan)
    except ValidationError:
        return None


def _view(
    conn: sqlite3.Connection,
    flow: Sequence[Movement],
    plan: BatchBody,
    done: Applied,
    today: date,
) -> SharedPreviewOut:
    book = load_book(conn, flow, today)
    group = ledger_view.group_out(book, done.group_id)
    if group is None:  # it was just written: only if the ledger cannot read it back
        return SharedPreviewOut(error=t("web.proposals.failed"))
    linked = set(ledger_batch.fingerprints(plan))

    def ours(row: EntryOut | PaymentOut) -> bool:
        return row.transaction is not None and row.transaction.fingerprint in linked

    contacts = book.ledger.contacts
    return SharedPreviewOut(
        group_id=None if plan.new_group is not None else done.group_id,
        group_name=group.name,
        new_group=plan.new_group is not None,
        people=[
            SharedPersonOut(
                contact_id=None if person in done.created else person,
                name=contacts[person].name,
                new=person in done.created,
                joins=person in done.joined,
            )
            for person in done.people
        ],
        entries=[e for e in group.timeline if isinstance(e, EntryOut) and ours(e)],
        payments=[p for p in group.timeline if isinstance(p, PaymentOut) and ours(p)],
        after=[m for m in group.members if m.id in done.people],
    )


def preview(
    conn: sqlite3.Connection,
    flow: Sequence[Movement],
    item: proposals.SharedItem,
    today: date,
) -> SharedPreviewOut:
    plan = plan_of(item)
    if plan is None:
        return SharedPreviewOut(error=t("web.proposals.failed"))
    try:
        return ledger_batch.dry_run(
            conn, flow, plan, lambda done: _view(conn, flow, plan, done, today)
        )
    except (LinkError, LookupError) as error:
        return SharedPreviewOut(error=_reason(error))
    except sqlite3.OperationalError:  # another writer holds the database: shown, not a 500
        return SharedPreviewOut(error=t("web.proposals.failed"))
