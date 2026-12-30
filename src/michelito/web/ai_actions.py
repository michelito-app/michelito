"""What an AI can record with one tool per area: each action is one of the app's own writes.

`ACTIONS` is every one of them (what an action is: `web.ai_action`). Shared's are written by hand
(`web.ai_shared_actions`), since its people and splits need their own shape; the rest are made
from the routes (`web.ai_route_actions`).

`Action.routes`: the write routes it covers. `tests/test_ai_parity.py` holds that every write of
the app is covered by an action or a tool, or excluded on purpose.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from michelito.web import ai_debt_actions, ai_plan_actions, ai_shared_actions
from michelito.web.ai_action import Action, Runner, Strict

SHARED = ai_shared_actions.SHARED
LOG = "log"


class LogChange(Strict):
    change_id: int


async def _undo(run: Runner, args: LogChange) -> Any:
    return await run.write("POST", f"/api/log/{args.change_id}/undo")


async def _redo(run: Runner, args: LogChange) -> Any:
    return await run.write("POST", f"/api/log/{args.change_id}/redo")


ACTIONS: tuple[Action, ...] = (
    *ai_shared_actions.ACTIONS,
    *ai_debt_actions.LOAN_ACTIONS,
    *ai_debt_actions.INSTALLMENT_ACTIONS,
    *ai_debt_actions.RECURRING_ACTIONS,
    *ai_debt_actions.EXCHANGE_ACTIONS,
    *ai_plan_actions.CASH_ACTIONS,
    *ai_plan_actions.BUDGET_ACTIONS,
    *ai_plan_actions.INVESTMENT_ACTIONS,
    *ai_plan_actions.LABEL_ACTIONS,
    *ai_plan_actions.DETAIL_ACTIONS,
    Action("undo", LOG, LogChange, "change_id", _undo, ("POST /api/log/{entry_id}/undo",)),
    Action("redo", LOG, LogChange, "change_id", _redo, ("POST /api/log/{entry_id}/redo",)),
)
BY_NAME: Mapping[str, Action] = {a.name: a for a in ACTIONS}


def in_area(area: str) -> tuple[Action, ...]:
    return tuple(a for a in ACTIONS if a.area == area)
