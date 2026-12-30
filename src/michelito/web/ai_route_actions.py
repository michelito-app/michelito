"""Actions made from the app's own write routes (`route_action`): the method, the path and the
model the route already validates with, so an AI is held to exactly what the screens are.

- What identifies something in the path (or a category in the body) is a `Ref`: its id, or its
  name for what an earlier action of the same request creates.
- `clear`: the fields to empty. A route tells "absent" from "null"; the tools' schemas cannot
  say null (Gemini does not take `anyOf`), so an action that may empty a field lists its name.
- The line that tells the AI which fields an action takes is written from the model.
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Annotated, Any, Literal, get_args

from pydantic import BaseModel, Field, create_model, model_validator

from michelito.analysis.ledger_store import fold
from michelito.i18n import t
from michelito.web.ai_action import Action, ActionError, PossibleDuplicate, Runner, Strict, Wait

NAME_MAX = 120
# One segment of a path: with a slash it could reach another route.
Segment = Annotated[str, Field(pattern=r"^[^/?#]{1,200}$")]
MonthKey = Annotated[str, Field(pattern=r"^[1-9]\d{3}-(0[1-9]|1[0-2])$")]
RefName = Annotated[str, Field(min_length=1, max_length=NAME_MAX)]
Before = Callable[[Runner, dict[str, Any]], Awaitable[None]]
After = Callable[[dict[str, Any], Any, bool], None]


@dataclass(frozen=True)
class Ref:
    """`field` (an id) or `by` (a name), looked up in what `path` answers (`rows` inside it)."""

    field: str
    by: str
    path: str
    rows: str = ""  # "": the answer itself is the list
    label: str = "name"
    required: bool = True

    async def find(self, run: Runner, name: str) -> int:
        answer = await run.read(self.path)
        rows = answer[self.rows] if self.rows else answer
        wanted = _same(name)
        found = [row["id"] for row in rows if _same(row[self.label] or "") == wanted]
        if len(found) != 1:
            raise ActionError(t("web.ai.unknown_name", name=name))
        return int(found[0])


def _same(name: str) -> str:
    return fold(" ".join(name.split()))


class _RouteArgs(Strict):
    @model_validator(mode="before")
    @classmethod
    def _cleared(cls, data: Any) -> Any:
        if not isinstance(data, dict) or not isinstance(data.get("clear"), list):
            return data
        cleared = {name: None for name in data["clear"] if isinstance(name, str)}
        both = [name for name in cleared if data.get(name) is not None]
        if both:
            raise ValueError(f"{both[0]}: give a value or clear it, not both")
        return {**data, **cleared}


def _one_of_each(refs: tuple[Ref, ...]) -> Callable[[Any], Any]:
    def check(self: Any) -> Any:
        for ref in refs:
            count = (getattr(self, ref.field) is not None) + (getattr(self, ref.by) is not None)
            if count > 1 or (ref.required and count == 0):
                raise ValueError(f"give {ref.field} or {ref.by}")
        return self

    return check


def _model(
    name: str,
    body: type[BaseModel] | None,
    refs: tuple[Ref, ...],
    path: Mapping[str, Any],
    clear: tuple[str, ...],
    renamed: Mapping[str, str],
    without: frozenset[str],
) -> type[BaseModel]:
    fields: dict[str, Any] = {k: (kind, ...) for k, kind in path.items()}
    for ref in refs:
        fields[ref.field] = (int | None, None)
        fields[ref.by] = (RefName | None, None)
    if clear:
        names = Literal[clear]  # type: ignore[valid-type]
        fields["clear"] = (list[names], Field(default=[], max_length=len(clear)))  # type: ignore[valid-type]
    if body is not None:
        for new, old in renamed.items():
            fields[new] = (body.model_fields[old].annotation, body.model_fields[old])
        without = without | frozenset(renamed.values())
    if without and body is not None:
        kept: dict[str, Any] = {
            k: (f.annotation, f) for k, f in body.model_fields.items() if k not in without
        }
        body = create_model(body.__name__, **kept)
    bases: tuple[type[BaseModel], ...] = (_RouteArgs,) if body is None else (_RouteArgs, body)
    title = "".join(part.capitalize() for part in name.split("_"))
    checks: dict[str, Any] = {"_refs": model_validator(mode="after")(_one_of_each(refs))}
    return create_model(title, __base__=bases, __validators__=checks, **fields)


def _optional(annotation: Any) -> bool:
    return type(None) in get_args(annotation)


def fields_line(
    body: type[BaseModel], refs: Iterable[Ref], clear: tuple[str, ...], hints: Mapping[str, str]
) -> str:
    """Which fields the action takes, for the AI: `?` the optional ones."""
    parts, by_ref = [], {ref.field: ref for ref in refs}
    skipped = {ref.by for ref in refs} | {"clear"}
    for name, info in body.model_fields.items():
        if name in skipped:
            continue
        ref = by_ref.get(name)
        text = name if ref is None else f"{name} or {ref.by}"
        needed = info.is_required() if ref is None else ref.required
        if name in hints:
            text += f" ({hints[name]})"
        parts.append(text + ("" if needed and name not in clear else "?"))
    if clear:
        parts.append(f"clear? ({', '.join(clear)})")
    return ", ".join(parts)


def route_action(
    name: str,
    area: str,
    route: str,
    does: str,
    *,
    body: type[BaseModel] | None = None,
    refs: tuple[Ref, ...] = (),
    path: Mapping[str, Any] | None = None,
    query: tuple[str, ...] = (),
    clear: tuple[str, ...] = (),
    renamed: Mapping[str, str] | None = None,
    without: frozenset[str] = frozenset(),
    hints: Mapping[str, str] | None = None,
    waits: Callable[[Any], Wait | None] = lambda _args: None,
    units: Callable[[Any], int] = lambda _args: 1,
    before: Before | None = None,
    after: After | None = None,
) -> Action:
    """The action that calls `route` ("METHOD /path/{id}") with `body`'s fields.

    `path`: the types of the path's parts that are not a `Ref`; `query`: fields that go in the
    query string; `renamed`: tool field -> body field (every action of a tool shares its
    fields, and `action` is taken); `without`: body fields not offered; `before` sees the final
    values, defaults included (to refuse a likely repeat); `after`, what was given and the
    answer, and whether it is only a rehearsal."""
    method, _, template = route.partition(" ")
    places = re.findall(r"{(\w+)}", template)
    args = _model(name, body, refs, path or {}, clear, renamed or {}, without)
    named = {ref.by for ref in refs} | {"clear"}
    has_body = body is not None

    async def run(runner: Runner, given: Any) -> Any:
        values = given.model_dump(mode="json", exclude_unset=True, exclude=named)
        for ref in refs:
            wanted = getattr(given, ref.by)
            if wanted is not None:
                values[ref.field] = await ref.find(runner, wanted)
        if before is not None:
            await before(runner, {**given.model_dump(mode="json"), **values})
        url = template.format(**{place: values.pop(place) for place in places})
        asked = {q: str(v) for q in query if (v := values.pop(q, None)) is not None}
        sent = {(renamed or {}).get(k, k): v for k, v in values.items()} if has_body else None
        answer = await runner.write(method, url, sent, **asked)
        if after is not None:
            after(given.model_dump(mode="json"), answer, runner.trial)
        return answer

    line = fields_line(args, refs, clear, hints or {})
    use = f"{line}: {does}" if line else does
    return Action(name, area, args, use, run, (route,), waits, units)


def not_there(path: str, rows: str, *same: str) -> Before:
    """Refuse something that is already in what `path` lists: a row with every one of the
    fields `same` equal (texts without accents, case or extra spaces)."""

    async def check(run: Runner, values: dict[str, Any]) -> None:
        if run.not_duplicates:
            return
        answer = await run.read(path)
        for row in answer[rows] if rows else answer:
            if all(_equal(row[name], values.get(name)) for name in same):
                raise PossibleDuplicate(t("web.ai.already_there", name=str(row[same[0]])))

    return check


def _equal(stored: Any, given: Any) -> bool:
    if isinstance(stored, str) and isinstance(given, str):
        return _same(stored) == _same(given)
    return bool(stored == given)


def nothing_skipped(given: dict[str, Any], answer: Any, trial: bool) -> None:
    """A route that skips what does not fit must not look as if it had recorded everything. The
    place in the list, not the fingerprint: what is told to the AI masks long numbers. For real,
    what did fit is saved already, so it only fails when nothing did."""
    skipped = answer.get("skipped") or []
    if skipped and (trial or len(skipped) >= len(set(given["fingerprints"]))):
        first = skipped[0]
        place = given["fingerprints"].index(first["fingerprint"])
        raise ActionError(f"fingerprints[{place}]: {first['message']}")
