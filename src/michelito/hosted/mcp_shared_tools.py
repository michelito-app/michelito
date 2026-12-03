"""The AI connector's tool for Shared (round B): `propose_shared_changes`, its schema and its
argument checks (pure).

It saves a `shared` proposal for Review (`web.proposals_shared`): a group, new or existing, with
the person's bank expenses to share and the bank transactions that are payments with someone.
Nothing changes until the person approves it, item by item. The name, description and schema
are for the model, in English.
"""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from michelito.hosted.mcp_tools import FINGERPRINT, ToolInputError
from michelito.web.ledger_batch import BatchBody
from michelito.web.proposals_shared import ITEMS_MAX, SharedChange

NAME = "propose_shared_changes"

_PERSON: dict[str, Any] = {
    "type": "object",
    "description": "Someone who is not the person: {contact_id} for someone get_shared_overview "
    "or get_shared_group shows, or {name} (+ alias) for anyone else. A name matches an existing "
    "person by name or alias, ignoring accents and case; otherwise a new person is created when "
    "approved. alias: the name as the bank prints it (e.g. in the transfer), kept so Michelito "
    "recognizes their next transfer.",
    "properties": {
        "contact_id": {"type": "integer"},
        "name": {"type": "string", "minLength": 1, "maxLength": 80},
        "alias": {"type": "string", "minLength": 1, "maxLength": 80},
    },
    "additionalProperties": False,
}
_CENTS: dict[str, Any] = {"type": "integer", "minimum": 0, "description": "Cents."}
_EXPENSE: dict[str, Any] = {
    "type": "object",
    "description": "A debit the person paid, not in any group yet; its amount, date and "
    "description come from the bank.",
    "properties": {
        "fingerprint": FINGERPRINT,
        "split": {
            "type": "string",
            "enum": ["equal", "exact"],
            "description": "equal: among the person and `people`; exact: `shares` plus the "
            "person's own `my_cents`, adding up to the bank's amount.",
        },
        "people": {"type": "array", "maxItems": 50, "items": _PERSON},
        "shares": {
            "type": "array",
            "maxItems": 50,
            "items": {
                "type": "object",
                "properties": {"person": _PERSON, "cents": _CENTS},
                "required": ["person", "cents"],
                "additionalProperties": False,
            },
        },
        "my_cents": _CENTS,
    },
    "required": ["fingerprint"],
    "additionalProperties": False,
}
_PAYMENT: dict[str, Any] = {
    "type": "object",
    "description": "A bank transaction with one person: a credit is them paying the person "
    "(e.g. their share of a dinner, by transfer); a debit is the person paying them.",
    "properties": {"fingerprint": FINGERPRINT, "person": _PERSON},
    "required": ["fingerprint", "person"],
    "additionalProperties": False,
}
_ITEM: dict[str, Any] = {
    "type": "object",
    "description": "One group: group_id OR new_group, with at least one expense or payment "
    "(a new group needs an expense). Applied whole, as one change the person can undo.",
    "properties": {
        "group_id": {"type": "integer", "description": "An active group (get_shared_overview)."},
        "new_group": {
            "type": "object",
            "properties": {
                "name": {"type": "string", "minLength": 1, "maxLength": 80},
                "category_id": {"type": "integer", "description": "From list_categories."},
            },
            "required": ["name"],
            "additionalProperties": False,
        },
        "expenses": {"type": "array", "maxItems": 50, "items": _EXPENSE},
        "payments": {"type": "array", "maxItems": 50, "items": _PAYMENT},
        "reason": {"type": "string", "maxLength": 300},
    },
    "additionalProperties": False,
}
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120,
            "description": "What the person asked for, in their language (Spanish).",
        },
        "explanation": {"type": "string", "maxLength": 2000},
        "items": {"type": "array", "minItems": 1, "maxItems": ITEMS_MAX, "items": _ITEM},
    },
    "required": ["title", "items"],
    "additionalProperties": False,
}
DESCRIPTION = (
    "Propose shared expenses and payments for the person to approve in Michelito's Review: "
    "split their bank expenses with people in a group, and record bank transfers as someone's "
    "payment (or as the person paying someone). Each item is one group, applied whole. Reuse an "
    "active group (group_id from get_shared_overview) for an ongoing arrangement, such as a "
    "shared house; create a new_group for a one-off, such as a dinner or a trip. Name existing "
    "people by contact_id; if you are not sure who someone is, ask the person before "
    "proposing. Fingerprints come from list_transactions. Nothing changes until they approve "
    "it; the answer has the link to give them."
)


def descriptor() -> dict[str, Any]:
    return {
        "name": NAME,
        "title": "Propose shared expenses and payments",
        "description": DESCRIPTION,
        "inputSchema": SCHEMA,
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": False,
            "openWorldHint": False,
        },
    }


def _where(error: ValidationError, index: int) -> str:
    """The first problem's place and kind, never the value given."""
    first = error.errors()[0]
    path = ".".join(str(p) for p in first.get("loc", ()))
    where = f"items[{index}]" + (f".{path}" if path else "")
    return f"{where}: {first.get('msg', 'invalid')}"[:300]


def changes_of(arguments: Any) -> tuple[str, str, list[SharedChange]]:
    """The checked arguments: title, explanation and the items (`ToolInputError` otherwise)."""
    if not isinstance(arguments, dict):
        raise ToolInputError("arguments must be an object")
    unknown = sorted(set(arguments) - set(SCHEMA["properties"]))
    if unknown:
        raise ToolInputError(f"unknown argument {unknown[0]}")
    title, explanation, raw = (
        arguments.get("title"),
        arguments.get("explanation", ""),
        arguments.get("items"),
    )
    if not isinstance(title, str) or not title.strip() or len(title) > 120:
        raise ToolInputError("title must be a short text")
    if not isinstance(explanation, str) or len(explanation) > 2000:
        raise ToolInputError("explanation must be a text of at most 2000 characters")
    if not isinstance(raw, list) or not 1 <= len(raw) <= ITEMS_MAX:
        raise ToolInputError(f"items must have 1 to {ITEMS_MAX} items")
    found = []
    for index, item in enumerate(raw):
        if not isinstance(item, dict):
            raise ToolInputError(f"items[{index}] must be an object")
        reason = item.get("reason", "")
        if not isinstance(reason, str) or len(reason) > 300:
            raise ToolInputError(f"items[{index}].reason must be a short text")
        plan = {k: v for k, v in item.items() if k != "reason"}
        try:
            found.append(SharedChange(BatchBody.model_validate(plan), reason))
        except ValidationError as error:
            raise ToolInputError(_where(error, index)) from None
    return title, explanation, found
