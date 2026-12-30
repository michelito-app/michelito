"""What every action an AI can record is made of (`web.ai_actions` lists them): its declaration
(`Action`), where it runs (`Runner`), why it may wait and how it says it does not fit.

An action has a strict schema (`Action.body`) and runs through the app's routes
(`web.internal`), so it keeps every check, view and change-log entry they have. People and
groups may be named (`Person`, `InGroup`): they are looked up when it runs, so one request can
create a group and then use it. `Runner` is where it runs: the real database, or a throwaway
copy (`web.ai_records.rehearse`) to know beforehand whether everything fits and what it does.

`Action.waits`: why it always waits for the person in Review, even for an AI allowed to record
directly (`web.ai_policy`). It is decided here, from the checked arguments; the AI has no say.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import date
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from starlette.types import ASGIApp

from michelito.analysis.ledger_store import fold
from michelito.i18n import t
from michelito.web import internal
from michelito.web.ledger_schemas import Name
from michelito.web.workspace import Workspace

DUPLICATE_DAYS = 3  # the same amount this close in the group may be the same expense or payment

Wait = Literal["deletes", "closes_debt", "rules"]
Fingerprint = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class ActionError(Exception):
    """The action does not fit what is stored; the text says why (for the AI and the person)."""


class PossibleDuplicate(ActionError):
    """Something very alike is already in the group: the AI must ask the person first."""


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")  # a misspelled field is refused, never dropped


class Person(Strict):
    """`{"me": true}` (the user), `{"contact_id": 3}` or `{"name": "Ana"}`."""

    me: Literal[True] | None = None
    contact_id: int | None = None
    name: Name | None = None

    @model_validator(mode="after")
    def _one(self) -> Person:
        if sum(v is not None for v in (self.me, self.contact_id, self.name)) != 1:
            raise ValueError("give one of me, contact_id or name")
        return self


class NewPerson(Strict):
    """Someone else, existing or new. `alias`: their name as the bank prints it."""

    contact_id: int | None = None
    name: Name | None = None
    alias: Name | None = None

    @model_validator(mode="after")
    def _one(self) -> NewPerson:
        if (self.contact_id is None) == (self.name is None):
            raise ValueError("give contact_id or name")
        return self


class InGroup(Strict):
    group_id: int | None = None
    group: Name | None = None  # an active group's exact name

    @model_validator(mode="after")
    def _one_group(self) -> InGroup:
        if (self.group_id is None) == (self.group is None):
            raise ValueError("give group_id or group")
        return self


@dataclass
class Runner:
    """Runs actions as `author` on one database, through the app's routes."""

    app: ASGIApp
    workspace: Workspace
    host: str
    author: str
    not_duplicates: bool = False  # the person said that what looks repeated is not
    trial: bool = False  # on a throwaway copy, to find out whether everything fits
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


def near(day: str, other: str) -> bool:
    gap = date.fromisoformat(day) - date.fromisoformat(other)
    return abs(gap.days) <= DUPLICATE_DAYS


def deletes(_args: Any) -> Wait:
    return "deletes"


def closes_debt(_args: Any) -> Wait:
    return "closes_debt"


def rules(_args: Any) -> Wait:
    return "rules"
