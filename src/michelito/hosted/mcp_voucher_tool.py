"""The AI connector's tool for transfer vouchers: `import_transfer_vouchers`, its schema and its
argument checks (pure).

The AI reads the voucher image the person shares in the chat and sends only its fields: no
argument takes an image or a file, so the image never reaches Michelito. It saves a `voucher`
proposal for Review (`web.voucher_proposals`); nothing is recorded until the person approves it.
The name, description and schema are for the model, in English.
"""

from __future__ import annotations

from typing import Any

from pydantic import ValidationError

from michelito.analysis.corrections import NOTE_MAX
from michelito.analysis.vouchers import COUNTERPARTY_MAX, CURRENCIES
from michelito.hosted.mcp_tools import ToolInputError
from michelito.migrations_v28 import REASON_MAX
from michelito.migrations_v41 import ITEMS_MAX
from michelito.web.voucher_proposals import VoucherChange
from michelito.web.voucher_schemas import DAY_PATTERN, KEY_MAX, REFERENCE_TYPED_MAX, VoucherBody

NAME = "import_transfer_vouchers"
TITLE_MAX = 120
EXPLANATION_MAX = 2000

_ACCOUNT: dict[str, Any] = {
    "type": "string",
    "minLength": 1,
    "maxLength": KEY_MAX,
    "description": "A savings or checking account key from list_accounts.",
}
_VOUCHER: dict[str, Any] = {
    "type": "object",
    "description": "One transfer voucher, as its image shows it.",
    "properties": {
        "mode": {
            "type": "string",
            "enum": ["out", "in", "own"],
            "description": "out: the person sent it; in: the person received it; own: between "
            "two of the person's own accounts (account -> to_account).",
        },
        "account": {
            **_ACCOUNT,
            "description": "The person's account it left (out, own) or reached (in): a savings "
            "or checking key from list_accounts.",
        },
        "to_account": {**_ACCOUNT, "description": "Only for own: the account it went into."},
        "day": {"type": "string", "pattern": DAY_PATTERN, "description": "YYYY-MM-DD"},
        "amount_cents": {
            "type": "integer",
            "minimum": 1,
            "description": "Cents, always positive (RD$ 1,200.50 is 120050).",
        },
        "currency": {"type": "string", "enum": list(CURRENCIES)},
        "counterparty": {
            "type": "string",
            "maxLength": COUNTERPARTY_MAX,
            "description": "Who sent or got it, as the voucher names them (not for own).",
        },
        "reference": {
            "type": "string",
            "maxLength": REFERENCE_TYPED_MAX,
            "description": "The bank's reference or confirmation number, if it shows one.",
        },
        "concept": {
            "type": "string",
            "maxLength": NOTE_MAX,
            "description": "The voucher's concept or the person's note, if any.",
        },
        "contact_id": {
            "type": "integer",
            "description": "The person it was from or for (get_shared_overview), with group_id.",
        },
        "group_id": {
            "type": "integer",
            "description": "The open group it settles (get_shared_overview): it is also that "
            "person's payment there.",
        },
        "reason": {"type": "string", "maxLength": REASON_MAX},
    },
    "required": ["mode", "account", "day", "amount_cents", "currency"],
    "additionalProperties": False,
}
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": TITLE_MAX,
            "description": "What the person asked for, in their language (Spanish).",
        },
        "explanation": {"type": "string", "maxLength": EXPLANATION_MAX},
        "vouchers": {"type": "array", "minItems": 1, "maxItems": ITEMS_MAX, "items": _VOUCHER},
    },
    "required": ["title", "vouchers"],
    "additionalProperties": False,
}
DESCRIPTION = (
    "Propose bank transfer vouchers for the person to approve in Michelito's Review: read the "
    "voucher image they share in the chat (a transfer they sent, received or made between "
    "their own accounts) and send its fields. Never send the image itself. Use a savings or "
    "checking account key from list_accounts. Ask the person who it is from or for when the "
    "voucher does not say; when they name someone with an open group in get_shared_overview, "
    "pass that contact_id and group_id so it also counts as that person's payment. Approved, "
    "each one counts at once as a transfer to confirm, and its statement confirms it later. "
    "Nothing is recorded until they approve it; the answer has the link to give them."
)


def descriptor() -> dict[str, Any]:
    return {
        "name": NAME,
        "title": "Import transfer vouchers",
        "description": DESCRIPTION,
        "inputSchema": SCHEMA,
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": False,
            "openWorldHint": False,
        },
    }


def _plan(item: dict[str, Any]) -> dict[str, Any]:
    """The voucher route's body of a tool item: `concept` is the note; no reason."""
    plan = {k: v for k, v in item.items() if k not in ("concept", "reason")}
    if "concept" in item:
        plan["note"] = item["concept"]
    return plan


def _where(error: ValidationError, index: int) -> str:
    """The first problem's place and kind, never the value given."""
    first = error.errors()[0]
    path = ".".join(str(p) for p in first.get("loc", ()))
    where = f"vouchers[{index}]" + (f".{path}" if path else "")
    return f"{where}: {first.get('msg', 'invalid')}"[:300]


def _voucher(raw: Any, index: int) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ToolInputError(f"vouchers[{index}] must be an object")
    unknown = sorted(set(raw) - set(_VOUCHER["properties"]))
    if unknown:
        raise ToolInputError(f"vouchers[{index}]: unknown field {str(unknown[0])[:40]}")
    reason = raw.get("reason", "")
    if not isinstance(reason, str) or len(reason) > REASON_MAX:
        raise ToolInputError(f"vouchers[{index}].reason must be a short text")
    try:
        VoucherBody.model_validate(_plan(raw))
    except ValidationError as error:
        raise ToolInputError(_where(error, index)) from None
    return raw


def vouchers_of(arguments: Any) -> tuple[str, str, list[dict[str, Any]]]:
    """The checked arguments: title, explanation and the vouchers as given (`ToolInputError`
    if they do not fit the schema). Their accounts may be masked: see `change_of`."""
    if not isinstance(arguments, dict):
        raise ToolInputError("arguments must be an object")
    unknown = sorted(set(arguments) - set(SCHEMA["properties"]))
    if unknown:
        raise ToolInputError(f"unknown argument {str(unknown[0])[:40]}")
    title, explanation, raw = (
        arguments.get("title"),
        arguments.get("explanation", ""),
        arguments.get("vouchers"),
    )
    if not isinstance(title, str) or not title.strip() or len(title) > TITLE_MAX:
        raise ToolInputError("title must be a short text")
    if not isinstance(explanation, str) or len(explanation) > EXPLANATION_MAX:
        raise ToolInputError("explanation must be a text of at most 2000 characters")
    if not isinstance(raw, list) or not 1 <= len(raw) <= ITEMS_MAX:
        raise ToolInputError(f"vouchers must have 1 to {ITEMS_MAX} items")
    return title, explanation, [_voucher(item, index) for index, item in enumerate(raw)]


def change_of(item: dict[str, Any], account: str, to_account: str | None) -> VoucherChange:
    """A checked voucher (`vouchers_of`) with its real account keys, as a proposal item."""
    plan = {**_plan(item), "account": account, "to_account": to_account}
    return VoucherChange(VoucherBody.model_validate(plan), str(item.get("reason", "")))
