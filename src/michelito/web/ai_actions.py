"""What an AI can record with one tool per area: each action is one of the app's own writes.

An action has a strict schema (`Action.body`) and runs through the app's routes
(`web.internal`), so it keeps every check, view and change-log entry they have. People and
groups may be named (`Person`, `InGroup`): they are looked up when it runs, so one request can
create a group and then use it. `Runner` is where it runs: the real database, or a throwaway
copy (`web.ai_records.rehearse`) to know beforehand whether everything fits and what it does.

`Action.waits`: why it always waits for the person in Review, even for an AI allowed to record
directly (`web.ai_policy`): it deletes, or it closes a debt without a payment. It is decided
here, from the checked arguments; the AI has no say.

`Action.routes`: the write routes it covers. `tests/test_ai_parity.py` holds that every write of
the app is covered by an action or a tool, excluded on purpose, or listed for a later stage.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass, field
from datetime import date
from typing import Annotated, Any, Literal
from urllib.parse import quote

from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.types import ASGIApp

from michelito.analysis.ledger_store import fold
from michelito.i18n import t
from michelito.web import internal
from michelito.web.ledger_schemas import Cents, Day, Name, ShareCents
from michelito.web.schemas import Currency
from michelito.web.workspace import Workspace

SHARED = "shared"
LOG = "log"
DUPLICATE_DAYS = 3  # the same amount this close in the group may be the same expense or payment
PEOPLE_MAX = 50

DELETES = "deletes"
CLOSES_DEBT = "closes_debt"
Wait = Literal["deletes", "closes_debt"]

Description = Annotated[str, Field(min_length=1, max_length=120)]
Fingerprint = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class ActionError(Exception):
    """The action does not fit what is stored; the text says why (for the AI and the person)."""


class PossibleDuplicate(ActionError):
    """Something very alike is already in the group: the AI must ask the person first."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelled field is refused, never dropped


class Person(_Strict):
    """`{"me": true}` (the user), `{"contact_id": 3}` or `{"name": "Ana"}`."""

    me: Literal[True] | None = None
    contact_id: int | None = None
    name: Name | None = None

    @model_validator(mode="after")
    def _one(self) -> Person:
        if sum(v is not None for v in (self.me, self.contact_id, self.name)) != 1:
            raise ValueError("give one of me, contact_id or name")
        return self


class NewPerson(_Strict):
    """Someone else, existing or new. `alias`: their name as the bank prints it."""

    contact_id: int | None = None
    name: Name | None = None
    alias: Name | None = None

    @model_validator(mode="after")
    def _one(self) -> NewPerson:
        if (self.contact_id is None) == (self.name is None):
            raise ValueError("give contact_id or name")
        return self


class InGroup(_Strict):
    group_id: int | None = None
    group: Name | None = None  # an active group's exact name

    @model_validator(mode="after")
    def _one_group(self) -> InGroup:
        if (self.group_id is None) == (self.group is None):
            raise ValueError("give group_id or group")
        return self


class Share(_Strict):
    person: Person
    cents: ShareCents | None = None
    parts: Annotated[int, Field(ge=1, le=999)] | None = None


class CreateGroup(_Strict):
    name: Name
    people: list[NewPerson] = Field(min_length=1, max_length=PEOPLE_MAX)
    category_id: int | None = None


class UpdateGroup(InGroup):
    name: Name | None = None
    archived: bool | None = None
    category_id: int | None = None

    @model_validator(mode="after")
    def _something(self) -> UpdateGroup:
        if self.name is None and self.archived is None and self.category_id is None:
            raise ValueError("give name, archived or category_id")
        return self


class AddMember(InGroup):
    person: NewPerson


class InGroupPerson(InGroup):
    person: Person


class RemoveMember(InGroupPerson):
    resplit: bool = False


class AddPerson(_Strict):
    name: Name
    alias: Name | None = None


class RenamePerson(_Strict):
    person: Person
    name: Name


class Alias(_Strict):
    person: Person
    alias: Name


class MergePeople(_Strict):
    person: Person
    into: Person


class _Split(_Strict):
    split: Literal["equal", "exact", "parts"] | None = None
    people: list[Person] | None = Field(default=None, max_length=PEOPLE_MAX)
    shares: list[Share] | None = Field(default=None, max_length=PEOPLE_MAX)

    @model_validator(mode="after")
    def _fields_of_its_split(self) -> _Split:
        if self.people is not None and self.shares is not None:
            raise ValueError("people is for an equal split, shares for an exact or parts one")
        if self.split == "equal" and self.shares is not None:
            raise ValueError("an equal split takes people")
        if self.split in ("exact", "parts") and self.shares is None:
            raise ValueError("an exact or parts split takes shares")
        if self.split is None and self.shares is not None:
            raise ValueError("shares needs split: exact or parts")
        for share in self.shares or []:
            if (share.cents if self.split == "exact" else share.parts) is None:
                raise ValueError("each share needs cents (exact) or parts (parts)")
        return self


class AddExpense(InGroup, _Split):
    fingerprint: Fingerprint | None = None
    paid_by: Person | None = None
    amount_cents: Cents | None = None
    currency: Currency = "DOP"
    day: Day | None = None
    description: Description | None = None
    category_id: int | None = None

    @model_validator(mode="after")
    def _complete(self) -> AddExpense:
        if self.people is None and self.shares is None:
            raise ValueError("say who shares it: people, or shares")
        if self.fingerprint is not None:
            if self.amount_cents is not None or self.day is not None or self.paid_by is not None:
                raise ValueError("with a fingerprint, amount, day and payer come from the bank")
        elif self.amount_cents is None or self.day is None or self.description is None:
            raise ValueError("without a fingerprint, give amount_cents, day and description")
        return self


class UpdateExpense(InGroup, _Split):
    entry_id: int
    paid_by: Person | None = None
    amount_cents: Cents | None = None
    currency: Currency | None = None
    day: Day | None = None
    description: Description | None = None
    category_id: int | None = None


class DeleteExpense(InGroup):
    entry_id: int


class AddPayment(InGroupPerson):
    direction: Literal["received", "paid"]
    amount_cents: Cents
    currency: Currency = "DOP"
    day: Day
    sent_cents: Cents | None = None
    fingerprint: Fingerprint | None = None
    covers: list[Share] | None = Field(default=None, max_length=PEOPLE_MAX)


class UpdatePayment(_Strict):
    payment_id: int
    from_person: Person | None = None
    fingerprint: Fingerprint | None = None
    unlink: bool = False
    accept_difference: bool | None = None

    @model_validator(mode="after")
    def _something(self) -> UpdatePayment:
        if (
            self.from_person is None
            and self.fingerprint is None
            and not self.unlink
            and self.accept_difference is None
        ):
            raise ValueError("give from_person, fingerprint, unlink or accept_difference")
        return self


class PaymentCovers(_Strict):
    payment_id: int
    covers: list[Share] = Field(max_length=PEOPLE_MAX)


class DismissCover(InGroup):
    payment_ids: list[int] = Field(min_length=1, max_length=200)
    dismissed: bool = True


class DeletePayment(_Strict):
    payment_id: int


class WriteOff(InGroup):
    person: Person | None = None  # nobody given: everyone in the group
    written_off: bool = True


class ExchangeLeftover(InGroupPerson):
    settled: bool


class LogChange(_Strict):
    change_id: int


@dataclass
class Runner:
    """Runs actions as `author` on one database, through the app's routes."""

    app: ASGIApp
    workspace: Workspace
    host: str
    author: str
    not_duplicates: bool = False  # the person said that what looks repeated is not
    # What was read since the last write: resolving three names must not load the ledger thrice.
    # Not an argument, so `replace` (the rehearsal's copy) starts with its own.
    _seen: dict[str, Any] = field(default_factory=dict, init=False, repr=False, compare=False)

    async def read(self, path: str) -> Any:
        if path not in self._seen:
            answer = await internal.call(self.app, self.workspace, self.host, "GET", path)
            self._seen[path] = _body(answer)
        return self._seen[path]

    async def write(self, method: str, path: str, body: Any = None, **query: str) -> Any:
        self._seen.clear()
        answer = await internal.call(
            self.app, self.workspace, self.host, method, path, query, body, self.author
        )
        return _body(answer)

    async def person(self, given: Person) -> int:
        contacts = (await self.read("/api/shared/contacts"))["contacts"]
        if given.me:
            found = [c["id"] for c in contacts if c["is_me"]]
        elif given.contact_id is not None:
            found = [c["id"] for c in contacts if c["id"] == given.contact_id]
        else:
            wanted = fold(" ".join((given.name or "").split()))
            others = [c for c in contacts if not c["is_me"]]
            found = [c["id"] for c in others if fold(c["name"]) == wanted] or [
                c["id"] for c in others if wanted in {fold(a) for a in c["aliases"]}
            ]
        if len(found) != 1:
            who = given.name or given.contact_id or "me"
            raise ActionError(t("web.ai.unknown_person", who=who))
        return int(found[0])

    async def people(self, given: list[Person]) -> list[int]:
        return [await self.person(p) for p in given]

    async def group(self, given: InGroup) -> dict[str, Any]:
        group_id = given.group_id
        if group_id is None:
            wanted = fold(" ".join((given.group or "").split()))
            home = await self.read("/api/shared")
            found = [
                g["id"] for g in home["groups"] if not g["archived"] and fold(g["name"]) == wanted
            ]
            if len(found) != 1:
                raise ActionError(t("web.ai.unknown_group_name", name=given.group))
            group_id = found[0]
        return await self.read(f"/api/shared/groups/{group_id}")


def _body(answer: internal.Answer) -> Any:
    if 200 <= answer.status < 300:
        return answer.body
    detail = answer.body.get("detail") if isinstance(answer.body, dict) else None
    raise ActionError(detail if isinstance(detail, str) else t("web.proposals.failed"))


Run = Callable[[Runner, Any], Awaitable[Any]]


@dataclass(frozen=True)
class Action:
    name: str
    area: str
    body: type[BaseModel]
    use: str  # one line for the AI
    run: Run
    routes: tuple[str, ...]
    waits: Callable[[Any], Wait | None] = field(default=lambda _args: None)
    # How many changes it counts as (`ai_policy.LIMIT`): one, unless it takes a list of records.
    units: Callable[[Any], int] = field(default=lambda _args: 1)


def _given(args: BaseModel, *names: str) -> dict[str, Any]:
    """The fields that were given, as the route takes them."""
    return {n: getattr(args, n) for n in names if getattr(args, n) is not None}


async def _create_group(run: Runner, args: CreateGroup) -> Any:
    wanted = fold(" ".join(args.name.split()))
    home = await run.read("/api/shared")
    if any(not g["archived"] and fold(g["name"]) == wanted for g in home["groups"]):
        raise ActionError(t("web.ledger_batch.group_exists"))
    body = args.model_dump(exclude_none=True)
    return await run.write("POST", "/api/shared/groups", body)


async def _update_group(run: Runner, args: UpdateGroup) -> Any:
    group = await run.group(args)
    body = _given(args, "name", "archived", "category_id")
    return await run.write("PATCH", f"/api/shared/groups/{group['id']}", body)


async def _add_member(run: Runner, args: AddMember) -> Any:
    group = await run.group(args)
    body = args.person.model_dump(exclude_none=True)
    return await run.write("POST", f"/api/shared/groups/{group['id']}/members", body)


async def _remove_member(run: Runner, args: RemoveMember) -> Any:
    group = await run.group(args)
    path = f"/api/shared/groups/{group['id']}/members/{await run.person(args.person)}"
    return await run.write("DELETE", path, resplit="true" if args.resplit else "false")


async def _add_person(run: Runner, args: AddPerson) -> Any:
    return await run.write("POST", "/api/shared/contacts", args.model_dump(exclude_none=True))


async def _rename_person(run: Runner, args: RenamePerson) -> Any:
    path = f"/api/shared/contacts/{await run.person(args.person)}"
    return await run.write("PATCH", path, {"name": args.name})


async def _add_alias(run: Runner, args: Alias) -> Any:
    path = f"/api/shared/contacts/{await run.person(args.person)}/aliases"
    return await run.write("POST", path, {"alias": args.alias})


async def _remove_alias(run: Runner, args: Alias) -> Any:
    path = f"/api/shared/contacts/{await run.person(args.person)}/aliases/{args.alias}"
    return await run.write("DELETE", path)


async def _merge_people(run: Runner, args: MergePeople) -> Any:
    path = f"/api/shared/contacts/{await run.person(args.person)}/merge"
    return await run.write("POST", path, {"into": await run.person(args.into)})


async def _split_body(run: Runner, args: _Split) -> dict[str, Any]:
    if args.shares is not None:
        name = "shares" if args.split == "exact" else "parts"
        unit = "cents" if args.split == "exact" else "parts"
        given = [
            {"contact_id": await run.person(s.person), unit: getattr(s, unit)} for s in args.shares
        ]
        return {"split": args.split, name: given}
    return {"split": "equal", "people": await run.people(args.people or [])}


def near(day: str, other: str) -> bool:
    gap = date.fromisoformat(day) - date.fromisoformat(other)
    return abs(gap.days) <= DUPLICATE_DAYS


def _refuse_duplicate(run: Runner, group: Mapping[str, Any], kind: str, new: dict) -> None:
    """Refuse what the group already seems to have: the same kind, amount and ends within
    `DUPLICATE_DAYS`. Nothing to check once the person said it is not repeated."""
    if run.not_duplicates:
        return
    for row in group["timeline"]:
        if row["kind"] != kind or not near(row["day"], new["day"]):
            continue
        if all(row[name] == value for name, value in new.items() if name != "day"):
            what = row.get("description") or t("web.ai.a_payment")
            raise PossibleDuplicate(
                t("web.ai.possible_duplicate", what=what, day=row["day"], group=group["name"])
            )


async def _add_expense(run: Runner, args: AddExpense) -> Any:
    group = await run.group(args)
    body = {
        **_given(args, "fingerprint", "amount_cents", "day", "description", "category_id"),
        **await _split_body(run, args),
    }
    if args.fingerprint is None:
        body["currency"] = args.currency
        body["paid_by"] = await run.person(args.paid_by or Person(me=True))
        same = {n: body[n] for n in ("day", "amount_cents", "currency", "paid_by")}
    else:  # the same charge may already be there, written by hand
        charge = await run.read(f"/api/transactions/{quote(args.fingerprint, safe='')}")
        same = {
            "day": charge["day"],
            "amount_cents": abs(charge["amount_cents"]),
            "currency": charge["currency"],
            "paid_by": await run.person(Person(me=True)),
        }
    _refuse_duplicate(run, group, "entry", same)
    return await run.write("POST", f"/api/shared/groups/{group['id']}/entries", body)


def _kept_split(entry: Mapping[str, Any], changed: bool) -> dict[str, Any]:
    """The stored split, for an edit that does not say another one."""
    splits = entry["splits"]
    if entry["split"] == "equal":
        return {"split": "equal", "people": [s["contact_id"] for s in splits]}
    if entry["split"] == "parts":
        given = [{"contact_id": s["contact_id"], "parts": s["parts"]} for s in splits]
        return {"split": "parts", "parts": given}
    if changed:
        raise ActionError(t("web.ai.new_amount_needs_shares"))
    given = [{"contact_id": s["contact_id"], "cents": s["cents"]} for s in splits]
    return {"split": "exact", "shares": given}


async def _update_expense(run: Runner, args: UpdateExpense) -> Any:
    group = await run.group(args)
    entry = next(
        (r for r in group["timeline"] if r["kind"] == "entry" and r["id"] == args.entry_id), None
    )
    if entry is None:
        raise ActionError(t("web.ai.unknown_expense", id=args.entry_id, group=group["name"]))
    from_bank = (args.amount_cents, args.currency, args.day, args.paid_by)
    if entry["transaction"] is not None and any(v is not None for v in from_bank):
        raise ActionError(t("web.ai.bank_expense"))
    body = {n: entry[n] for n in ("amount_cents", "currency", "day", "description", "paid_by")}
    if entry["category_id"] is not None:
        body["category_id"] = entry["category_id"]
    body |= _given(args, "amount_cents", "currency", "day", "description", "category_id")
    if args.paid_by is not None:
        body["paid_by"] = await run.person(args.paid_by)
    if args.people is not None or args.shares is not None:
        body |= await _split_body(run, args)
    elif args.split == "equal":  # among the same people
        body |= {"split": "equal", "people": [s["contact_id"] for s in entry["splits"]]}
    else:
        body |= _kept_split(entry, body["amount_cents"] != entry["amount_cents"])
    return await run.write("PUT", f"/api/shared/entries/{args.entry_id}", body)


async def _delete_expense(run: Runner, args: DeleteExpense) -> Any:
    group = await run.group(args)
    if not any(r["kind"] == "entry" and r["id"] == args.entry_id for r in group["timeline"]):
        raise ActionError(t("web.ai.unknown_expense", id=args.entry_id, group=group["name"]))
    return await run.write("DELETE", f"/api/shared/entries/{args.entry_id}")


async def _covers(run: Runner, given: list[Share]) -> list[dict[str, int]]:
    found = []
    for share in given:
        if share.cents is None:
            raise ActionError(t("web.ai.covers_need_cents"))
        found.append({"contact_id": await run.person(share.person), "cents": share.cents})
    return found


async def _add_payment(run: Runner, args: AddPayment) -> Any:
    group = await run.group(args)
    person, me = await run.person(args.person), await run.person(Person(me=True))
    received = args.direction == "received"
    body = {
        "from_contact": person if received else me,
        "to_contact": me if received else person,
        **_given(args, "amount_cents", "currency", "day", "sent_cents", "fingerprint"),
    }
    if args.covers:
        body["allocations"] = await _covers(run, args.covers)
    same = {n: body[n] for n in ("day", "amount_cents", "currency", "from_contact", "to_contact")}
    _refuse_duplicate(run, group, "payment", same)
    return await run.write("POST", f"/api/shared/groups/{group['id']}/payments", body)


async def _update_payment(run: Runner, args: UpdatePayment) -> Any:
    body = _given(args, "fingerprint")
    if args.unlink:
        body["unlink"] = True
    if args.accept_difference is not None:
        body["accepted"] = args.accept_difference
    if args.from_person is not None:
        body["from_contact"] = await run.person(args.from_person)
    return await run.write("PATCH", f"/api/shared/payments/{args.payment_id}", body)


async def _payment_covers(run: Runner, args: PaymentCovers) -> Any:
    path = f"/api/shared/payments/{args.payment_id}/allocations"
    return await run.write("PUT", path, {"allocations": await _covers(run, args.covers)})


async def _dismiss_cover(run: Runner, args: DismissCover) -> Any:
    group = await run.group(args)
    path = f"/api/shared/groups/{group['id']}/cover-dismissed"
    return await run.write("PUT", path, _given(args, "payment_ids", "dismissed"))


async def _delete_payment(run: Runner, args: DeletePayment) -> Any:
    return await run.write("DELETE", f"/api/shared/payments/{args.payment_id}")


async def _write_off(run: Runner, args: WriteOff) -> Any:
    group = await run.group(args)
    body: dict[str, Any] = {"written_off": args.written_off}
    if args.person is not None:
        body["contact_id"] = await run.person(args.person)
    return await run.write("POST", f"/api/shared/groups/{group['id']}/write-off", body)


async def _settle(run: Runner, args: InGroupPerson) -> Any:
    group = await run.group(args)
    body = {"contact_id": await run.person(args.person)}
    return await run.write("POST", f"/api/shared/groups/{group['id']}/settle", body)


async def _exchange_leftover(run: Runner, args: ExchangeLeftover) -> Any:
    group = await run.group(args)
    body = {"contact_id": await run.person(args.person), "settled": args.settled}
    return await run.write("POST", f"/api/shared/groups/{group['id']}/exchange-leftover", body)


async def _undo(run: Runner, args: LogChange) -> Any:
    return await run.write("POST", f"/api/log/{args.change_id}/undo")


async def _redo(run: Runner, args: LogChange) -> Any:
    return await run.write("POST", f"/api/log/{args.change_id}/redo")


def _deletes(_args: Any) -> Wait:
    return "deletes"


def _closes_debt(_args: Any) -> Wait:
    return "closes_debt"


_GROUP = "/api/shared/groups/{group_id}"
_CONTACT = "/api/shared/contacts/{contact_id}"
_PAYMENT = "/api/shared/payments/{payment_id}"

ACTIONS: tuple[Action, ...] = (
    Action(
        "create_group",
        SHARED,
        CreateGroup,
        "name, people [{name, alias?} or {contact_id}] (not the person), category_id?",
        _create_group,
        ("POST /api/shared/groups",),
    ),
    Action(
        "update_group",
        SHARED,
        UpdateGroup,
        "group, and name?, archived?, category_id?",
        _update_group,
        (f"PATCH {_GROUP}",),
    ),
    Action(
        "add_member",
        SHARED,
        AddMember,
        "group, person {name, alias?} or {contact_id}",
        _add_member,
        (f"POST {_GROUP}/members",),
    ),
    Action(
        "remove_member",
        SHARED,
        RemoveMember,
        "group, person, resplit? (true: also take them out of the expenses they share)",
        _remove_member,
        (f"DELETE {_GROUP}/members/{{contact_id}}",),
        _deletes,
    ),
    Action(
        "add_person",
        SHARED,
        AddPerson,
        "name, alias? (as the bank prints it)",
        _add_person,
        ("POST /api/shared/contacts",),
    ),
    Action(
        "rename_person",
        SHARED,
        RenamePerson,
        "person, name",
        _rename_person,
        (f"PATCH {_CONTACT}",),
    ),
    Action(
        "add_alias",
        SHARED,
        Alias,
        "person, alias",
        _add_alias,
        (f"POST {_CONTACT}/aliases",),
    ),
    Action(
        "remove_alias",
        SHARED,
        Alias,
        "person, alias",
        _remove_alias,
        (f"DELETE {_CONTACT}/aliases/{{alias}}",),
        _deletes,
    ),
    Action(
        "merge_people",
        SHARED,
        MergePeople,
        "person (disappears), into (the one that stays): two contacts who are the same person",
        _merge_people,
        (f"POST {_CONTACT}/merge",),
        _deletes,
    ),
    Action(
        "add_expense",
        SHARED,
        AddExpense,
        "group; fingerprint (a debit of the person's bank) OR amount_cents, currency, day, "
        "description, paid_by? (default: the person); people (equal split; include {me: true} "
        "if the person shares it) OR split exact|parts with shares; category_id?",
        _add_expense,
        (f"POST {_GROUP}/entries",),
    ),
    Action(
        "update_expense",
        SHARED,
        UpdateExpense,
        "group, entry_id, and what changes: description, category_id, people or split + shares; "
        "without a bank transaction also amount_cents, currency, day, paid_by",
        _update_expense,
        ("PUT /api/shared/entries/{entry_id}",),
    ),
    Action(
        "delete_expense",
        SHARED,
        DeleteExpense,
        "group, entry_id",
        _delete_expense,
        ("DELETE /api/shared/entries/{entry_id}",),
        _deletes,
    ),
    Action(
        "add_payment",
        SHARED,
        AddPayment,
        "group, person, direction received|paid, amount_cents, currency, day, fingerprint? (its "
        "bank transaction), sent_cents? (if what was sent differs), covers? [{person, cents}] "
        "adding up to the amount, when a payment received is also for others",
        _add_payment,
        (f"POST {_GROUP}/payments",),
    ),
    Action(
        "update_payment",
        SHARED,
        UpdatePayment,
        "payment_id, and from_person? (who sent it), fingerprint? (link its bank transaction), "
        "unlink?, accept_difference? (true: the missing part is not owed)",
        _update_payment,
        (f"PATCH {_PAYMENT}",),
        lambda args: "closes_debt" if args.accept_difference else None,
    ),
    Action(
        "set_payment_covers",
        SHARED,
        PaymentCovers,
        "payment_id, covers [{person, cents}]: who a payment received is for (empty: only the "
        "payer)",
        _payment_covers,
        (f"PUT {_PAYMENT}/allocations", f"PUT {_GROUP}/cover"),
    ),
    Action(
        "dismiss_cover_suggestion",
        SHARED,
        DismissCover,
        "group, payment_ids, dismissed?: those payments were not for anyone else",
        _dismiss_cover,
        (f"PUT {_GROUP}/cover-dismissed", f"PUT {_PAYMENT}/cover-dismissed"),
        units=lambda args: len(args.payment_ids),
    ),
    Action(
        "delete_payment",
        SHARED,
        DeletePayment,
        "payment_id",
        _delete_payment,
        (f"DELETE {_PAYMENT}",),
        _deletes,
    ),
    Action(
        "write_off",
        SHARED,
        WriteOff,
        "group, person? (nobody: everyone), written_off? (default true): they will not pay the "
        "person back",
        _write_off,
        (f"POST {_GROUP}/write-off",),
        lambda args: "closes_debt" if args.written_off else None,
    ),
    Action(
        "settle",
        SHARED,
        InGroupPerson,
        "group, person: close what the person owes them there without a payment (e.g. a small "
        "overpayment)",
        _settle,
        (f"POST {_GROUP}/settle",),
        _closes_debt,
    ),
    Action(
        "set_exchange_leftover",
        SHARED,
        ExchangeLeftover,
        "group, person, settled: whether cents left by currency conversion count as settled",
        _exchange_leftover,
        (f"POST {_GROUP}/exchange-leftover",),
        lambda args: "closes_debt" if args.settled else None,
    ),
    Action("undo", LOG, LogChange, "change_id", _undo, ("POST /api/log/{entry_id}/undo",)),
    Action("redo", LOG, LogChange, "change_id", _redo, ("POST /api/log/{entry_id}/redo",)),
)
BY_NAME: Mapping[str, Action] = {a.name: a for a in ACTIONS}


def in_area(area: str) -> tuple[Action, ...]:
    return tuple(a for a in ACTIONS if a.area == area)
