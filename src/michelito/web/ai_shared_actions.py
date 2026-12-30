"""What an AI can record in Shared: groups, people, split expenses, payments and what is owed
(`record_shared`; see `web.ai_action`)."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Annotated, Any, Literal
from urllib.parse import quote

from pydantic import BaseModel, Field, model_validator

from michelito.analysis.ledger_store import fold
from michelito.i18n import t
from michelito.web.ai_action import (
    Action,
    ActionError,
    Fingerprint,
    InGroup,
    NewPerson,
    Person,
    PossibleDuplicate,
    Runner,
    Strict,
    closes_debt,
    deletes,
    near,
)
from michelito.web.ledger_schemas import Cents, Day, Name, ShareCents
from michelito.web.schemas import Currency

SHARED = "shared"
PEOPLE_MAX = 50


Description = Annotated[str, Field(min_length=1, max_length=120)]


class Share(Strict):
    person: Person
    cents: ShareCents | None = None
    parts: Annotated[int, Field(ge=1, le=999)] | None = None


class CreateGroup(Strict):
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


class AddPerson(Strict):
    name: Name
    alias: Name | None = None


class RenamePerson(Strict):
    person: Person
    name: Name


class Alias(Strict):
    person: Person
    alias: Name


class MergePeople(Strict):
    person: Person
    into: Person


class _Split(Strict):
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


class UpdatePayment(Strict):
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


class PaymentCovers(Strict):
    payment_id: int
    covers: list[Share] = Field(max_length=PEOPLE_MAX)


class DismissCover(InGroup):
    payment_ids: list[int] = Field(min_length=1, max_length=200)
    dismissed: bool = True


class DeletePayment(Strict):
    payment_id: int


class WriteOff(InGroup):
    person: Person | None = None  # nobody given: everyone in the group
    written_off: bool = True


class ExchangeLeftover(InGroupPerson):
    settled: bool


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
        deletes,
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
        deletes,
    ),
    Action(
        "merge_people",
        SHARED,
        MergePeople,
        "person (disappears), into (the one that stays): two contacts who are the same person",
        _merge_people,
        (f"POST {_CONTACT}/merge",),
        deletes,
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
        deletes,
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
        deletes,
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
        closes_debt,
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
)
