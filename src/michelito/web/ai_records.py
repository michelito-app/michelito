"""AI proposals of kind `record` (schema 44): actions of the app (`web.ai_actions`), in order.

- `Weight`: what the rows an action touched on that copy say of it, whatever its name and
  arguments: whether it removes records, and how many it changes (`web.ai_policy`).
- `rehearse`: runs them all, through the app's own routes, on a throwaway copy of the database
  (encrypted like it, deleted at once). If one does not fit, nothing is saved anywhere and the AI
  is told which and why. What each one did there, as the change log says it, is its preview.
- `propose`: saves them as one open proposal with those previews.
- `changed`: when the person approves, whether what they were shown is still what would happen;
- `apply`: runs the chosen ones for real, in order (`web.proposal_routes`).
"""

from __future__ import annotations

import json
import logging
import sqlite3
import tempfile
from collections import Counter
from collections.abc import Iterator, Mapping, Sequence
from contextlib import closing, contextmanager
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

import anyio
from pydantic import BaseModel, ValidationError

from michelito import db, encrypted
from michelito.analysis import changelog
from michelito.i18n import t
from michelito.migrations_v44 import PLAN_MAX, PREVIEW_MAX, REASON_MAX
from michelito.web import ai_action, ai_actions, proposals
from michelito.web.ai_action import Action, ActionError, Runner
from michelito.web.log_routes import entry_views
from michelito.web.log_schemas import SideOut
from michelito.web.proposals import ProposalError
from michelito.web.workspace import Workspace

log = logging.getLogger(__name__)

KIND = "record"
ITEMS_MAX = 50
# What is owed between people, and the rest of what a person records.
_OWED = ("ledger_entries", "ledger_payments")
_RECORDS = (
    "loans",
    "loan_rates",
    "loan_balances",
    "loan_installments",
    "installment_plans",
    "cash_entries",
    "cash_schedules",
    "cash_reconciliations",
    "categories",
    "tags",
    "alerts",
    "insights",
)
_PENDING = "pending"  # `cash_entries.status`
# One row each per thing the person would have to check.
_COUNTED = (
    *_OWED,
    "cash_entries",  # a schedule that starts in the past writes every one since
    "installment_links",
    "loan_links",
    "link_members",
    "transaction_tags",
)


@dataclass(frozen=True)
class Record:
    """One action with its checked arguments."""

    action: Action
    args: BaseModel
    reason: str = ""

    @property
    def plan(self) -> str:
        given = self.args.model_dump(mode="json", exclude_unset=True)
        return json.dumps({"action": self.action.name, "args": given}, ensure_ascii=False)


class RecordError(ActionError):
    """An action that does not fit, by its position."""

    def __init__(self, index: int, error: ActionError) -> None:
        super().__init__(str(error))
        self.index = index
        self.duplicate = isinstance(error, ai_action.PossibleDuplicate)


class RecordItemOut(BaseModel):
    id: int
    reason: str
    status: str
    message: str
    changes: list[dict[str, Any]]  # `log_schemas.EntryOut`, without the rows


def weight_of(preview: str) -> tuple[bool, int]:
    """Whether a saved preview removes records, and how many it touches (`_weight`)."""
    changes = json.loads(preview)
    return (
        any(c.get("removes", False) for c in changes),
        sum(int(c.get("records", 0)) for c in changes),
    )


def record_of(plan: str, reason: str = "") -> Record | None:
    """A saved plan (None if it no longer reads, which a saved one always does)."""
    try:
        found = json.loads(plan)
        action = ai_actions.BY_NAME[found["action"]]
        return Record(action, action.body.model_validate(found["args"]), reason)
    except (ValueError, KeyError, TypeError, ValidationError):
        return None


@contextmanager
def _copy(workspace: Workspace) -> Iterator[Workspace]:
    """A copy made with SQLite's backup API (reading the file directly could drop the locks that
    other connections hold on it): an encrypted one stays encrypted."""
    with tempfile.TemporaryDirectory(prefix="michelito-rehearsal-") as folder:
        target = Path(folder) / "copy.db"
        if workspace.key is not None:
            encrypted.snapshot(workspace.database, target, workspace.key)
        else:
            with (
                closing(sqlite3.connect(workspace.database)) as origin,
                closing(sqlite3.connect(target)) as copy,
            ):
                origin.backup(copy)
        target.chmod(0o600)
        yield replace(workspace, database=target, copy_of=workspace.database)


def _last_change(workspace: Workspace) -> int:
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        return int(conn.execute("SELECT COALESCE(MAX(id), 0) FROM change_log").fetchone()[0])


def _weight(entry: changelog.Entry) -> dict[str, Any]:
    """`removes`: the entry takes away something recorded (a debt with someone counts even when
    another takes its place: it stops being theirs). `records`: how many it touches."""
    gone: Counter[str] = Counter()
    touched: Counter[str] = Counter()
    for change in entry.changes:
        touched[change.table] += 1
        if (change.after or change.before or {}).get("status") == _PENDING:
            continue  # a scheduled one nobody answered yet: skipping it takes nothing away
        if change.after is None:
            gone[change.table] += 1
        elif change.before is None and change.table not in _OWED:
            gone[change.table] -= 1
    removes = any(gone[table] > 0 for table in (*_OWED, *_RECORDS))
    return {
        "removes": removes,
        "records": max((touched[table] for table in _COUNTED), default=0),
    }


def _changes_after(workspace: Workspace, last: int) -> list[dict[str, Any]]:
    """What was logged after `last`, as the log shows it; an undo as the change it undoes."""
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        ids = [r[0] for r in conn.execute("SELECT id FROM change_log WHERE id > ?", (last,))]
        chains = changelog.toggles(conn)
        found = [changelog.get(conn, chains.root(int(i))) for i in ids]
        views = entry_views(conn, found)
        weights = {entry.id: _weight(entry) for entry in found}
    # The rows are the log's own business: here only what the line says.
    return [
        view.model_copy(
            update={
                "before": SideOut(text=view.before.text, rows={}),
                "after": SideOut(text=view.after.text, rows={}),
                "fingerprints": [],
            }
        ).model_dump(mode="json")
        | weights[view.id]
        for view in views
    ]


async def rehearse(
    runner: Runner, records: Sequence[Record], stop: bool = True
) -> list[list[dict[str, Any]]]:
    """What each action does, tried in order on a copy; `RecordError` at the first that does
    not fit (without `stop`, that one does nothing and the rest go on)."""
    copy = _copy(runner.workspace)
    place = await anyio.to_thread.run_sync(copy.__enter__)
    try:
        trial = replace(runner, workspace=place, trial=stop)
        previews = []
        for index, record in enumerate(records):
            last = await anyio.to_thread.run_sync(_last_change, place)
            try:
                await record.action.run(trial, record.args)
            except ActionError as error:
                if stop:
                    raise RecordError(index, error) from None
            preview = await anyio.to_thread.run_sync(_changes_after, place, last)
            if stop and not preview:
                raise RecordError(index, ActionError(t("web.ai.nothing_changes")))
            previews.append(preview)
        return previews
    finally:
        await anyio.to_thread.run_sync(copy.__exit__, None, None, None)


def propose(
    conn: sqlite3.Connection,
    source: str,
    title: str,
    explanation: str,
    records: Sequence[Record],
    previews: Sequence[Sequence[Mapping[str, Any]]],
) -> int:
    """Save rehearsed actions as one open proposal (in its own transaction); its id."""
    if not 1 <= len(records) <= ITEMS_MAX:
        raise ProposalError("items", f"between 1 and {ITEMS_MAX}")
    rows = []
    for index, (record, preview) in enumerate(zip(records, previews, strict=True)):
        shown = json.dumps(preview, ensure_ascii=False)
        if len(record.plan) > PLAN_MAX or len(shown) > PREVIEW_MAX:
            raise ProposalError("too_long", f"actions[{index}]")
        rows.append((proposals.plain(record.reason, REASON_MAX), record.plan, shown))
    with conn:
        proposal_id = proposals.open_proposal(conn, source, title, explanation, KIND)
        conn.executemany(
            "INSERT INTO ai_record_items (proposal_id, reason, plan, preview) VALUES (?, ?, ?, ?)",
            [(proposal_id, *row) for row in rows],
        )
    return proposal_id


def _shown(changes: Sequence[Mapping[str, Any]]) -> list[tuple[Any, ...]]:
    """What the person reads of a preview (ids and times may differ from one try to another)."""
    return [
        (c["kind"], c["summary"], c["subject"], c["before"]["text"], c["after"]["text"])
        for c in changes
    ]


async def changed(
    runner: Runner, chosen: Sequence[proposals.RecordItem]
) -> dict[int, list[dict[str, Any]]]:
    """The chosen actions that would now do something else than their preview says (a debt that
    grew since, someone renamed), with what they would do. One that no longer fits is left to
    `apply`, which says why."""
    records = [(i, r) for i in chosen if (r := record_of(i.plan)) is not None]
    now = await rehearse(runner, [r for _, r in records], stop=False)
    return {
        item.id: preview
        for (item, _), preview in zip(records, now, strict=True)
        if preview and _shown(preview) != _shown(json.loads(item.preview))
    }


def refresh(conn: sqlite3.Connection, previews: Mapping[int, list[dict[str, Any]]]) -> None:
    """Keep the new previews, so the person decides on them (in its own transaction)."""
    with conn:
        conn.executemany(
            "UPDATE ai_record_items SET preview = ? WHERE id = ?",
            [(json.dumps(p, ensure_ascii=False), item) for item, p in previews.items()],
        )


async def apply(
    runner: Runner, chosen: Sequence[proposals.RecordItem]
) -> dict[int, tuple[proposals.ItemStatus, str]]:
    """Run the chosen actions for real, in order; each one's outcome."""
    outcomes: dict[int, tuple[proposals.ItemStatus, str]] = {}
    for item in chosen:
        record = record_of(item.plan)
        if record is None:
            outcomes[item.id] = ("failed", "")
            continue
        try:
            await record.action.run(runner, record.args)
        except ActionError as error:
            outcomes[item.id] = ("failed", str(error)[:200])
        except Exception as error:  # noqa: BLE001 - what is already saved needs its outcome
            # Only the kind of error: its text may carry the person's data.
            log.error("an AI's %s action failed: %s", record.action.name, type(error).__name__)
            outcomes[item.id] = ("failed", t("web.proposals.failed"))
        else:
            outcomes[item.id] = ("applied", "")
    return outcomes


def item_out(item: proposals.RecordItem) -> RecordItemOut:
    return RecordItemOut(
        id=item.id,
        reason=item.reason,
        status=item.status,
        message=item.message,
        changes=json.loads(item.preview),
    )
