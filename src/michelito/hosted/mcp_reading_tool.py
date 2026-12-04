"""The AI connector's one direct write: `save_month_reading`, its schema and its argument checks
(pure).

A month reading (`analysis.insights`) is the AI's written analysis of one month, shown on that
month's summary. Unlike every other change it does not wait in Review: it touches no
transaction, and the reading it replaces stays in the change log (`web.insight_routes`, author
`claude` or `gemini`), where the person can undo it. It is saved through the same route the app
uses, so the size limit and the log entry are the app's own. The name, description and schema
are for the model, in English.
"""

from __future__ import annotations

import re
from typing import Any

from michelito.analysis.insights import TEXT_MAX
from michelito.hosted.mcp_tools import ToolInputError

NAME = "save_month_reading"
MONTH_PATTERN = r"\d{4}-(0[1-9]|1[0-2])"
DESCRIPTION = (
    "Save your reading of one month in Michelito: a short analysis in Markdown, in the person's "
    "language, that they will see on that month's summary. Read the month first with "
    "get_month_dossier. It replaces the month's saved reading; the old one stays in the "
    "person's change log and they can undo it there. It changes no transaction. Only save it "
    "when the person asked for a reading of that month."
)
SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "month": {"type": "string", "pattern": MONTH_PATTERN, "description": "YYYY-MM."},
        "text": {
            "type": "string",
            "minLength": 1,
            "maxLength": TEXT_MAX,
            "description": f"The reading, Markdown, at most {TEXT_MAX} characters.",
        },
    },
    "required": ["month", "text"],
    "additionalProperties": False,
}


def descriptor() -> dict[str, Any]:
    return {
        "name": NAME,
        "title": "Save a month reading",
        "description": DESCRIPTION,
        "inputSchema": SCHEMA,
        "annotations": {
            "readOnlyHint": False,
            "destructiveHint": False,
            "idempotentHint": True,
            "openWorldHint": False,
        },
    }


def arguments_of(arguments: Any) -> tuple[str, str]:
    """The checked month and text (`ToolInputError` otherwise; never echoes a value)."""
    if not isinstance(arguments, dict):
        raise ToolInputError("arguments must be an object")
    extra = sorted(set(arguments) - {"month", "text"})
    if extra:
        raise ToolInputError(f"unknown argument {extra[0][:40]}")
    month, text = arguments.get("month"), arguments.get("text")
    if not isinstance(month, str) or not re.fullmatch(MONTH_PATTERN, month):
        raise ToolInputError("month must be YYYY-MM")
    if not isinstance(text, str) or not text.strip():
        raise ToolInputError("text must be a non-empty string")
    if len(text.strip()) > TEXT_MAX:
        raise ToolInputError(f"text is too long (at most {TEXT_MAX} characters)")
    return month, text
