"""Everything a person can record in the app, an AI can record too.

Every write route of the app is in exactly one place: covered by an action (`web.ai_actions`),
covered by an older tool (`BY_TOOL`), or kept for the person (`PERSON_ONLY`, with the reason). A
new write route fails here until someone decides."""

from __future__ import annotations

from collections.abc import Iterator
from fnmatch import fnmatchcase
from pathlib import Path
from typing import Any

import pytest

from michelito.web import ai_actions
from tests.hosted_helpers import hosted

WRITES = {"POST", "PUT", "PATCH", "DELETE"}

BY_TOOL = {
    "PATCH /api/transactions": "propose_transaction_changes",
    "PATCH /api/transactions/{fingerprint}": "propose_transaction_changes",
    "POST /api/transaction-edits": "propose_transaction_changes",
    "PUT /api/review/{kind}/{fingerprint}": "propose_transaction_changes",
    "PUT /api/onboarding/merchants/review": "propose_transaction_changes",
    "POST /api/shared/batch": "propose_shared_changes",
    "POST /api/shared/groups/from-credit": "propose_shared_changes",
    "POST /api/cash-box/entries": "import_cash_entries",
    "POST /api/vouchers": "import_transfer_vouchers",
    "PUT /api/insights/{month}": "save_month_reading",
}

# Patterns: what stays the person's, and why.
PERSON_ONLY = {
    "* /api/auth/*": "signing in",
    "* /oauth/*": "connecting an AI",
    "* /api/connector/*": "what an AI may do",
    "* /api/mcp": "the connector itself",
    "* /api/account": "deleting the account",
    "* /api/invitations*": "who may use the app",
    "* /api/mailbox*": "connecting mail",
    "* /api/forwarding/*": "connecting mail",
    "POST /api/inbound-email": "connecting mail",
    "* /api/extension*": "connecting a bank or store",
    "POST /api/banks/requests": "connecting a bank",
    "* /api/uploads*": "files and their passwords",
    "POST /share-target": "files and their passwords",
    "* /api/notifications/*": "the person's devices and notices",
    "* /api/proposals/*": "the person's answer to an AI",
    "* /api/discovery/*": "interface state",
    "PUT /api/onboarding/flags/{flag}": "interface state",
    "POST /api/today/seen": "interface state",
    "POST /api/shared/review-people/done": "interface state",
    "PATCH /api/log/{entry_id}": "the person's own note on a change: it records nothing",
    "POST /api/categories/{category_id}/preview": "changes nothing",
    "* /api": "not found",
    "* /api/{rest:path}": "not found",
}


def _routes(routes: list[Any]) -> Iterator[str]:
    for route in routes:
        for method in (getattr(route, "methods", None) or set()) & WRITES:
            yield f"{method} {route.path}"
        nested = getattr(route, "original_router", None)
        if nested is not None:
            yield from _routes(nested.routes)


@pytest.fixture(scope="module")
def writes(tmp_path_factory: pytest.TempPathFactory) -> set[str]:
    folder: Path = tmp_path_factory.mktemp("parity")
    app: Any = hosted(folder).client().app
    while not hasattr(app, "routes"):
        app = app.app
    return set(_routes(app.routes))


def _places(route: str) -> list[str]:
    found = [f"action {a.name}" for a in ai_actions.ACTIONS if route in a.routes]
    if route in BY_TOOL:
        found.append(BY_TOOL[route])
    if any(fnmatchcase(route, p) for p in PERSON_ONLY):
        found.append("person only")
    return found


def test_every_write_is_covered_or_decided(writes: set[str]) -> None:
    undecided = sorted(r for r in writes if not _places(r))
    assert undecided == [], "add an action (web.ai_actions) or decide here why not"


def test_no_write_is_in_two_places(writes: set[str]) -> None:
    assert {r: p for r in writes if len(p := _places(r)) > 1} == {}


def test_nothing_listed_is_gone(writes: set[str]) -> None:
    listed = {r for a in ai_actions.ACTIONS for r in a.routes} | set(BY_TOOL)
    assert sorted(listed - writes) == []
    assert [p for p in PERSON_ONLY if not any(fnmatchcase(r, p) for r in writes)] == []
