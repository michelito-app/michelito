"""The AI connector's tools that record through the app's own actions (`web.ai_actions`): one per
area (`TOOLS`) and `undo_change`; their schemas and argument checks (pure).

Shared's fields are written by hand; the other tools' come from their actions' own models
(`hosted.mcp_schemas`), so a new field of a screen reaches the AI by itself.

What they save is a `record` proposal (`web.ai_records`). It is recorded at once when the person
let this connection record directly and `web.ai_policy` agrees; otherwise it waits in Review.
Names, descriptions and schemas are for the model, in English.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from michelito.hosted import mcp_schemas
from michelito.hosted.mcp_tools import FINGERPRINT, ToolInputError
from michelito.web import ai_actions, ai_debt_actions, ai_plan_actions, ai_shared_actions
from michelito.web.ai_records import ITEMS_MAX, Record

SHARED = "record_shared"
UNDO = "undo_change"

_CENTS: dict[str, Any] = {"type": "integer", "minimum": 0, "description": "Cents."}
_NAME: dict[str, Any] = {"type": "string", "minLength": 1, "maxLength": 80}
_PERSON: dict[str, Any] = {
    "type": "object",
    "description": "{me: true} for the person themself, {contact_id}, or {name} (matched by name "
    "or alias, ignoring accents and case). alias only when creating someone.",
    "properties": {
        "me": {"type": "boolean"},
        "contact_id": {"type": "integer"},
        "name": _NAME,
        "alias": _NAME,
    },
    "additionalProperties": False,
}
_SHARE: dict[str, Any] = {
    "type": "object",
    "properties": {
        "person": _PERSON,
        "cents": _CENTS,
        "parts": {"type": "integer", "minimum": 1, "maximum": 999},
    },
    "required": ["person"],
    "additionalProperties": False,
}
_DAY: dict[str, Any] = {
    "type": "string",
    "pattern": r"^\d{4}-\d{2}-\d{2}$",
    "description": "YYYY-MM-DD",
}
_PEOPLE: dict[str, Any] = {
    "type": "array",
    "maxItems": ai_shared_actions.PEOPLE_MAX,
    "items": _PERSON,
}
_SHARES: dict[str, Any] = {
    "type": "array",
    "maxItems": ai_shared_actions.PEOPLE_MAX,
    "items": _SHARE,
}
_BOOL: dict[str, Any] = {"type": "boolean"}
_ID: dict[str, Any] = {"type": "integer"}

# Every field any Shared action takes; which ones each takes is in the tool's description (and
# checked by the action's own model, `ai_actions.Action.body`).
_SHARED_FIELDS: dict[str, dict[str, Any]] = {
    "group_id": {"type": "integer", "description": "From get_shared_overview."},
    "group": {**_NAME, "description": "Instead of group_id: an active group's exact name."},
    "name": _NAME,
    "alias": _NAME,
    "category_id": {"type": "integer", "description": "From list_categories."},
    "archived": _BOOL,
    "person": _PERSON,
    "into": _PERSON,
    "people": _PEOPLE,
    "shares": _SHARES,
    "split": {"type": "string", "enum": ["equal", "exact", "parts"]},
    "resplit": _BOOL,
    "entry_id": _ID,
    "fingerprint": FINGERPRINT,
    "paid_by": _PERSON,
    "amount_cents": _CENTS,
    "currency": {"type": "string", "enum": ["DOP", "USD"]},
    "day": _DAY,
    "description": {"type": "string", "minLength": 1, "maxLength": 120},
    "direction": {"type": "string", "enum": ["received", "paid"]},
    "sent_cents": _CENTS,
    "covers": _SHARES,
    "payment_id": _ID,
    "payment_ids": {"type": "array", "items": _ID, "minItems": 1, "maxItems": 200},
    "from_person": _PERSON,
    "unlink": _BOOL,
    "accept_difference": _BOOL,
    "dismissed": _BOOL,
    "written_off": _BOOL,
    "settled": _BOOL,
}
_TITLE: dict[str, Any] = {
    "type": "string",
    "minLength": 1,
    "maxLength": 120,
    "description": "What the person asked for, in their language (Spanish).",
}
_EXPLANATION: dict[str, Any] = {"type": "string", "maxLength": 2000}


def _schema(area: str, fields: dict[str, dict[str, Any]]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "title": _TITLE,
            "explanation": _EXPLANATION,
            "actions": {
                "type": "array",
                "minItems": 1,
                "maxItems": ITEMS_MAX,
                "description": "Run in order; a later one can use a group or person an earlier "
                "one creates, by name.",
                "items": {
                    "type": "object",
                    "properties": {
                        "action": {
                            "type": "string",
                            "enum": [a.name for a in ai_actions.in_area(area)],
                        },
                        "reason": {"type": "string", "maxLength": 300},
                        **fields,
                    },
                    "required": ["action"],
                    "additionalProperties": False,
                },
            },
            "not_duplicates": {
                "type": "boolean",
                "description": "Only after the person told you that what looked repeated is not.",
            },
        },
        "required": ["title", "actions"],
        "additionalProperties": False,
    }


_UNDO_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "change_id": {
            "type": "integer",
            "description": "A change's id (change_ids of what you recorded, or get_change_log).",
        },
        "redo": {"type": "boolean", "description": "true: put back a change that was undone."},
        "reason": {"type": "string", "maxLength": 300},
    },
    "required": ["change_id"],
    "additionalProperties": False,
}


def _uses(area: str) -> str:
    return "\n".join(f"- {a.name}: {a.use}" for a in ai_actions.in_area(area))


_HOW = (
    " Everything is tried first: if one action does not fit, nothing is saved and you are "
    "told which and why. The answer says whether it was recorded or waits for the person's "
    "approval. If anything is unclear, ask the person first, one thing at a time. If it answers "
    "possible_duplicate, ask, and send it again with not_duplicates only if they say it is a "
    "different one."
)
_FIELDS = " Actions and their fields ('?': optional):\n"


@dataclass(frozen=True)
class Tool:
    name: str
    area: str
    title: str
    about: str
    fields: dict[str, dict[str, Any]]

    @property
    def description(self) -> str:
        return self.about + _HOW + _FIELDS + _uses(self.area)

    @property
    def schema(self) -> dict[str, Any]:
        return _schema(self.area, self.fields)


def _tool(name: str, area: str, title: str, about: str) -> Tool:
    bodies = [a.body for a in ai_actions.in_area(area)]
    return Tool(name, area, title, about, mcp_schemas.merged(bodies))


TOOLS: Mapping[str, Tool] = {
    tool.name: tool
    for tool in (
        Tool(
            SHARED,
            ai_actions.SHARED,
            "Record in Shared",
            "Record anything of Shared (groups, people, expenses split with others, payments, who "
            "owes whom). Deleting and closing a debt without a payment always wait for approval. "
            "To split several bank expenses at once, propose_shared_changes is shorter. 'group' "
            "below: group_id or group.",
            _SHARED_FIELDS,
        ),
        _tool(
            "record_loans",
            ai_debt_actions.LOANS,
            "Record loans",
            "Record the person's loans: their data, balances, changes of rate or installment, and "
            "which transactions pay them (ids: list_loans).",
        ),
        _tool(
            "record_installments",
            ai_debt_actions.INSTALLMENTS,
            "Record purchases in installments",
            "Record card purchases paid in installments and which charges are theirs (ids: "
            "list_installment_plans).",
        ),
        _tool(
            "record_recurring",
            ai_debt_actions.RECURRING,
            "Record recurring payments",
            "Record which payments repeat (list_recurring), and that a card was already paid.",
        ),
        _tool(
            "record_exchanges",
            ai_debt_actions.EXCHANGES,
            "Record currency exchanges",
            "Record currency exchanges between the person's transactions, and the rate to use for "
            "a month.",
        ),
        _tool(
            "record_cash",
            ai_plan_actions.CASH,
            "Record cash",
            "Record what happens to the person's cash (get_cash_box): withdrawals kept as cash, "
            "deposits made from it, scheduled payments, counting it. New single entries go with "
            "import_cash_entries.",
        ),
        _tool(
            "record_budget",
            ai_plan_actions.BUDGET,
            "Record the budget",
            "Record the monthly budget by category (get_budget) and the reserves for future "
            "expenses (list_reserves).",
        ),
        _tool(
            "record_investments",
            ai_plan_actions.INVESTMENTS,
            "Record investments",
            "Record money the person invested with someone and what came back (ids: "
            "list_investments).",
        ),
        _tool(
            "record_labels",
            ai_plan_actions.LABELS,
            "Record categories and tags",
            "Create and change categories (ids: list_categories) and tags. To change the category "
            "of transactions use propose_transaction_changes instead.",
        ),
        _tool(
            "record_details",
            ai_plan_actions.DETAILS,
            "Record details of a transaction",
            "Record what is known of single transactions: charges the statement has not brought, "
            "transfer vouchers, store receipts, which income is the salary; and delete a month's "
            "reading.",
        ),
    )
}
NAMES = (*TOOLS, UNDO)
UNDO_DESCRIPTION = (
    "Undo a change (or put it back, with redo) by its id. What you recorded directly is undone at "
    "once when you may record directly; undoing what the person did or approved waits for "
    "their approval. Only undo what the person asks you to."
)


def _descriptor(name: str, title: str, text: str, schema: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": name,
        "title": title,
        "description": text,
        "inputSchema": schema,
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": False,
            "openWorldHint": False,
        },
    }


def descriptors() -> list[dict[str, Any]]:
    return [
        *(_descriptor(x.name, x.title, x.description, x.schema) for x in TOOLS.values()),
        _descriptor(UNDO, "Undo a change", UNDO_DESCRIPTION, _UNDO_SCHEMA),
    ]


@dataclass(frozen=True)
class Request:
    title: str
    explanation: str
    records: list[Record]
    not_duplicates: bool = False


def _text(arguments: dict[str, Any], name: str, limit: int, required: bool = False) -> str:
    value = arguments.get(name, "")
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise ToolInputError(f"{name} must be a text of at most {limit} characters")
    return value


def _record(area: str, index: int, given: Any) -> Record:
    where = f"actions[{index}]"
    if not isinstance(given, dict):
        raise ToolInputError(f"{where} must be an object")
    action = ai_actions.BY_NAME.get(str(given.get("action")))
    if action is None or action.area != area:
        raise ToolInputError(f"{where}: unknown action")
    reason = _text(given, "reason", 300)
    fields = {k: v for k, v in given.items() if k not in ("action", "reason")}
    unknown = mcp_schemas.unknown_field(action.body, fields)
    if unknown:
        raise ToolInputError(f"{where}.{unknown[:80]}: unknown field")
    try:
        return Record(action, action.body.model_validate(fields), reason)
    except ValidationError as error:
        first = error.errors()[0]
        path = ".".join(str(p) for p in first.get("loc", ()))
        place = f"{where}.{path}" if path else where
        # The place and kind of the problem and what the action takes, never the value given.
        raise ToolInputError(
            f"{place}: {first.get('msg', 'invalid')}. {action.name} takes: {action.use}"[:600]
        ) from None


def request_of(name: str, arguments: Any) -> Request:
    """The checked arguments (`ToolInputError` if they do not fit)."""
    if not isinstance(arguments, dict):
        raise ToolInputError("arguments must be an object")
    tool = TOOLS.get(name)
    schema = _UNDO_SCHEMA if tool is None else tool.schema
    unknown = sorted(set(arguments) - set(schema["properties"]))
    if unknown:
        raise ToolInputError(f"unknown argument {str(unknown[0])[:60]}")
    if tool is None:
        return _undo_request(arguments)
    raw = arguments.get("actions")
    if not isinstance(raw, list) or not 1 <= len(raw) <= ITEMS_MAX:
        raise ToolInputError(f"actions must have 1 to {ITEMS_MAX} items")
    not_duplicates = arguments.get("not_duplicates", False)
    if not isinstance(not_duplicates, bool):
        raise ToolInputError("not_duplicates must be true or false")
    return Request(
        _text(arguments, "title", 120, required=True),
        _text(arguments, "explanation", 2000),
        [_record(tool.area, i, given) for i, given in enumerate(raw)],
        not_duplicates,
    )


def _undo_request(arguments: dict[str, Any]) -> Request:
    change_id, redo = arguments.get("change_id"), arguments.get("redo", False)
    if isinstance(change_id, bool) or not isinstance(change_id, int):
        raise ToolInputError("change_id must be an integer")
    if not isinstance(redo, bool):
        raise ToolInputError("redo must be true or false")
    action = "redo" if redo else "undo"
    record = _record(
        ai_actions.LOG,
        0,
        {"action": action, "change_id": change_id, "reason": _text(arguments, "reason", 300)},
    )
    return Request("", "", [record])
