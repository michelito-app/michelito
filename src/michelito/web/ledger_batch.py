"""Several shared changes on one group at once (`POST /api/shared/batch`, and an AI proposal of
kind `shared` once approved: `web.proposals_shared`).

A batch is a new group (`new_group`) or an existing one (`group_id`), with the user's bank
expenses to share and bank transactions that are payments with one person each:

- **People** are a contact (`contact_id`, plus an `alias` to add) or a name (+ `alias`, as the
  bank prints it), matched like the app does (`ledger_store.find_contact`: name or alias,
  ignoring accents and case); no match is a new person. The user is never one of them.
- **Expenses**: a debit the user paid, in no group; amount, date and description from the bank.
  `equal` among the user and `people`; `exact`: each person's cents and the user's own
  (`my_cents`), adding up to the bank's amount.
- **Payments**: a credit is the person paying the user; a debit, the user paying them. The
  amount is the bank's; checked like "Record payment" (`links.check_payment_tx`).
- **Groups**: a new one needs an expense and a name no active group has (`Conflict`); an
  existing one must not be archived (`Conflict`). People who are not members join it.

`apply` writes it all with `ledger_store` and returns what it did; it never commits (the route
wraps it in one change of the log; `dry_run` runs it in a savepoint that is rolled back).
"""

from __future__ import annotations

import sqlite3
import sys
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from michelito.analysis import accounts as account_data
from michelito.analysis import ledger, ledger_store, links, shared
from michelito.analysis.links import AlreadyLinked, LinkError
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import links as links_view
from michelito.web.ledger_schemas import Name, NewPerson, ShareCents

ITEMS_MAX = 50
Fingerprint = Annotated[str, Field(min_length=1, max_length=200)]


class Conflict(AlreadyLinked):
    """The ledger no longer allows it (a group archived, a name taken): answered as 409, like
    a transaction that is already linked. `code`: which (`group_exists`, `archived_group`)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


_STRICT = ConfigDict(extra="forbid")  # a misspelled field is refused, never silently dropped


class PersonIn(NewPerson):
    model_config = _STRICT


class ShareIn(BaseModel):
    model_config = _STRICT
    person: PersonIn
    cents: ShareCents


class ExpenseIn(BaseModel):
    model_config = _STRICT
    fingerprint: Fingerprint
    split: Literal["equal", "exact"] = "equal"
    people: list[PersonIn] = Field(default_factory=list, max_length=ITEMS_MAX)  # equal
    shares: list[ShareIn] = Field(default_factory=list, max_length=ITEMS_MAX)  # exact
    my_cents: ShareCents = 0  # exact: the user's own part

    @model_validator(mode="after")
    def _fields_of_its_split(self) -> ExpenseIn:
        if self.split == "equal" and (self.shares or self.my_cents):
            raise ValueError("shares and my_cents are for an exact split")
        if self.split == "exact" and self.people:
            raise ValueError("people is for an equal split")
        return self


class PaymentIn(BaseModel):
    model_config = _STRICT
    fingerprint: Fingerprint
    person: PersonIn


class NewGroupIn(BaseModel):
    model_config = _STRICT
    name: Name
    category_id: int | None = None


class BatchBody(BaseModel):
    model_config = _STRICT
    group_id: int | None = None
    new_group: NewGroupIn | None = None
    expenses: list[ExpenseIn] = Field(default_factory=list, max_length=ITEMS_MAX)
    payments: list[PaymentIn] = Field(default_factory=list, max_length=ITEMS_MAX)

    @model_validator(mode="after")
    def _one_group_and_something_to_do(self) -> BatchBody:
        if (self.group_id is None) == (self.new_group is None):
            raise ValueError("give group_id or new_group, not both")
        if not self.expenses and not self.payments:
            raise ValueError("give at least one expense or payment")
        if self.new_group is not None and not self.expenses:
            raise ValueError("a new group needs an expense")
        return self


@dataclass(frozen=True)
class Applied:
    """What a batch did: its group, the people it names (in order), those it created and those
    who joined the group."""

    group_id: int
    people: tuple[int, ...]
    created: tuple[int, ...]
    joined: tuple[int, ...]


def person_id(conn: sqlite3.Connection, person: NewPerson) -> int:
    """The contact of `person` (an existing one, its alias added; or by name, else new)."""
    if person.contact_id is not None:
        if (
            conn.execute("SELECT 1 FROM contacts WHERE id = ?", (person.contact_id,)).fetchone()
            is None
        ):
            raise LookupError(t("analysis.ledger.unknown_contact", id=person.contact_id))
        if person.alias:
            ledger_store.add_alias(conn, person.contact_id, person.alias)
        return person.contact_id
    if not person.name:
        raise LinkError(t("analysis.ledger.name_required"))
    return ledger_store.contact_for(conn, person.name, person.alias)


def check_payment(conn: sqlite3.Connection, move: Movement) -> bool:
    """`move` can be a payment with someone; True if it is one the user received."""
    received = move.amount < 0
    infos = account_data.account_infos(conn)
    banks = {a.key for a in infos if a.kind in account_data.BANK_KINDS}
    links_view.check_payment_tx(links.load(conn), move, received, banks)
    return received


class _People:
    """Resolves people once each, remembering who was created and who joined the group."""

    def __init__(self, conn: sqlite3.Connection, group: int, me: int, existing: bool) -> None:
        self.conn, self.group, self.me, self.existing = conn, group, me, existing
        self.members = {
            int(r[0])
            for r in conn.execute(
                "SELECT contact_id FROM ledger_members WHERE group_id = ?", (group,)
            )
        }
        self.named: list[int] = []
        self.created: list[int] = []
        self.joined: list[int] = []
        me_name = conn.execute("SELECT name FROM contacts WHERE id = ?", (me,)).fetchone()
        self.me_name = shared.fold(str(me_name[0])) if me_name else ""

    def __call__(self, person: NewPerson) -> int:
        named = person.name if person.contact_id is None else None
        if named is not None and shared.fold(" ".join(named.split())) == self.me_name:
            raise LinkError(t("web.ledger_batch.not_me"))
        known = {int(r[0]) for r in self.conn.execute("SELECT id FROM contacts")}
        found = person_id(self.conn, person)
        if found == self.me:
            raise LinkError(t("web.ledger_batch.not_me"))
        if found not in self.named:
            self.named.append(found)
        if found not in known and found not in self.created:
            self.created.append(found)
        if found not in self.members:
            ledger_store.add_member(self.conn, self.group, found)
            self.members.add(found)
            if self.existing and found not in self.created:
                self.joined.append(found)
        return found


def _group(conn: sqlite3.Connection, body: BatchBody, me: int) -> tuple[int, bool]:
    """The batch's group (created if new) and whether it existed."""
    if body.new_group is not None:
        folded = shared.fold(" ".join(body.new_group.name.split()))
        for row in conn.execute("SELECT name FROM ledger_groups WHERE archived = 0"):
            if shared.fold(str(row[0])) == folded:
                raise Conflict("group_exists", t("web.ledger_batch.group_exists"))
        made = ledger_store.create_group(conn, body.new_group.name, [], body.new_group.category_id)
        return made, False
    row = conn.execute(
        "SELECT archived FROM ledger_groups WHERE id = ?", (body.group_id,)
    ).fetchone()
    if row is None:
        raise LookupError(t("web.unknown_group"))
    if row[0]:
        raise Conflict("archived_group", t("web.ledger_batch.archived"))
    return int(body.group_id or 0), True


def _find(flow: Sequence[Movement], fingerprint: str) -> Movement:
    move = next((m for m in flow if m.fingerprint == fingerprint), None)
    if move is None:
        raise LookupError(t("web.unknown_transaction"))
    return move


def _splits(
    expense: ExpenseIn, amount: Decimal, me: int, people: Callable[[NewPerson], int]
) -> tuple[ledger.Split, ...]:
    if expense.split == "equal":
        others = [people(p) for p in expense.people]
        return ledger_store.build_splits(amount, me, "equal", list(dict.fromkeys([me, *others])))
    shares: dict[int, Decimal] = {me: Decimal(expense.my_cents) / 100}
    for share in expense.shares:
        found = people(share.person)
        if found in shares:
            raise LinkError(t("web.ledger_batch.person_twice"))
        shares[found] = Decimal(share.cents) / 100
    return ledger_store.build_splits(amount, me, "exact", shares=shares)


def apply(conn: sqlite3.Connection, flow: Sequence[Movement], body: BatchBody) -> Applied:
    """Write the batch (no commit). `LinkError`, `Conflict` or `LookupError` if any of it
    cannot be done: the caller rolls everything back."""
    me = ledger_store.ensure_me(conn)
    group, existing = _group(conn, body, me)
    people = _People(conn, group, me, existing)
    category = conn.execute(
        "SELECT category_id FROM ledger_groups WHERE id = ?", (group,)
    ).fetchone()[0]
    for expense in body.expenses:
        move = _find(flow, expense.fingerprint)
        links_view.check_shareable(links.load(conn), move)
        amount = shared.gross(move)
        ledger_store.add_entry(
            conn,
            group,
            paid_by=me,
            amount=amount,
            currency=move.currency,
            day=move.day,
            description=(move.merchant or move.description)[: ledger_store.DESCRIPTION_MAX],
            splits=_splits(expense, amount, me, people),
            mode=expense.split,
            category_id=category,
            fingerprint=move.fingerprint,
        )
    for payment in body.payments:
        move = _find(flow, payment.fingerprint)
        received = check_payment(conn, move)
        other = people(payment.person)
        ledger_store.add_payment(
            conn,
            group,
            from_contact=other if received else me,
            to_contact=me if received else other,
            amount=abs(move.amount),
            currency=move.currency,
            day=move.day,
            fingerprint=move.fingerprint,
        )
    return Applied(group, tuple(people.named), tuple(people.created), tuple(people.joined))


def fingerprints(body: BatchBody) -> list[str]:
    """Every transaction the batch links (`LinkError` if one is there twice)."""
    given = [e.fingerprint for e in body.expenses] + [p.fingerprint for p in body.payments]
    if len(set(given)) != len(given):
        raise LinkError(t("web.ledger_credit.repeated"))
    return given


@contextmanager
def rolled_back(conn: sqlite3.Connection) -> Iterator[None]:
    """A savepoint undone on the way out, whatever happens inside (for dry runs)."""
    conn.execute("SAVEPOINT ledger_batch_dry_run")
    try:
        yield
    finally:
        # SQLite may already have rolled the whole transaction back (a full disk, an I/O
        # error): then there is no savepoint left, and the error raised inside is the one to see.
        if conn.in_transaction:
            try:
                conn.execute("ROLLBACK TO ledger_batch_dry_run")
                conn.execute("RELEASE ledger_batch_dry_run")
            except sqlite3.OperationalError:
                if sys.exc_info()[0] is None:
                    raise


def dry_run[T](
    conn: sqlite3.Connection,
    flow: Sequence[Movement],
    body: BatchBody,
    then: Callable[[Applied], T],
) -> T:
    """`then` on the ledger as `body` would leave it; nothing stays written."""
    with rolled_back(conn):
        fingerprints(body)
        return then(apply(conn, flow, body))
