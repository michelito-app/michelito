"""The AI proposals in Review (see `web.proposals`).

- `GET /api/proposals`: the open proposals and the last answered ones, each with its items.
- `POST /api/proposals/{id}/apply` (`{"item_ids": [...]}`): apply the chosen items; the rest of
  the batch is skipped and the proposal is answered. Changes go through the app's own routes
  (`web.internal`) as `claude`, so each one is in the change log and can be undone there:
  "only this one" category changes, one `PATCH /api/transactions` per target category (one
  change-log entry each); merchant rules and items that also set a note or the one-off flag,
  one `PATCH /api/transactions/{fingerprint}` each; a review mark,
  `PUT /api/review/{kind}/{fingerprint}`. An item is applied only if every part of it was.
  A statement (`web.imports`) is stored whole, like a document (if it no longer squares or is
  already stored, 409 and the proposal stays open); provisional charges become provisionals of
  their account (`alerts`, confirmed by their statement); cash rows go through
  `POST /api/cash-box/entries` as `claude`, one entry each; a `shared` item (a group with its
  expenses and payments, `web.proposals_shared`) is one `POST /api/shared/batch` as `claude`
  (one change in the log, all or nothing). An open `shared` item is shown with a dry run of it.
  A `voucher` item (`web.voucher_proposals`) is one `POST /api/vouchers` as `claude`: recorded
  (its fingerprint kept), skipped when it clashes with what is stored by then (a 409: the same
  reference recorded meanwhile, or a statement that has it), failed otherwise.
  A `record` item (`web.ai_records`) is one action of the app, run through its own routes.
  Every change made here keeps the proposal's id in the log (`changelog.PROPOSAL`).
- `GET /api/ai-changes`: what an AI recorded directly in the last days (`web.ai_policy`), as the
  change log shows it, for "Recorded by Claude" in Review.
- `POST /api/proposals/{id}/dismiss`: answer it without changing anything.

409 if the proposal was already answered or is being applied (it is claimed first, so two
clicks cannot apply it twice); 404 if it does not exist.
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import date, timedelta
from typing import Any

import anyio
from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from michelito.analysis import accounts as account_data
from michelito.analysis import cash_box, catalog, changelog
from michelito.analysis.review import RETIRED_KINDS
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import (
    ai_records,
    imports,
    internal,
    proposals,
    proposals_shared,
    voucher_proposals,
)
from michelito.web.ai_actions import Runner
from michelito.web.log_routes import entry_views
from michelito.web.log_schemas import EntryOut
from michelito.web.proposals_shared import SharedItemOut
from michelito.web.schemas import EDITS_MAX
from michelito.web.turns import one_at_a_time
from michelito.web.voucher_proposals import VoucherItemOut
from michelito.web.workspace import CURRENT

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]
RECENT_DAYS = 7  # how long "Recorded by Claude" keeps a change in Review
RECENT_MAX = 50
DETAIL_MAX = 200  # a failed or skipped item's reason, cut short


class ItemOut(BaseModel):
    id: int
    fingerprint: str
    scope: str
    reason: str
    day: str
    merchant: str
    description: str
    amount_cents: int
    currency: str
    from_category: str
    to_category_id: int | None  # None: the item leaves the category alone
    to_category: str  # its current name ("" if it no longer exists or is left alone)
    status: str
    message: str
    sets_category: bool
    note: str | None  # the note it sets ("" clears it; None leaves it)
    old_note: str  # the transaction's note when it was proposed
    one_off: bool | None
    review_kind: str | None  # the review kind it marks as reviewed


class RowOut(BaseModel):
    id: int
    day: str
    description: str
    amount_cents: int
    currency: str
    direction: str
    category: str  # the suggested category's name ("" if none)
    duplicate_of: str
    status: str
    message: str


class SectionOut(BaseModel):
    currency: str
    transactions: int
    debits_cents: int | None
    credits_cents: int | None
    closing_cents: int | None
    continues: bool | None  # its previous balance is the last stored closing (None: unknown)


class StatementOut(BaseModel):
    period_start: str | None
    period_end: str
    currencies: list[str]
    transactions: int
    document_status: str
    sections: list[SectionOut] = []


class ProposalOut(BaseModel):
    id: int
    created_at: str
    source: str
    title: str
    explanation: str
    status: str
    decided_at: str | None
    kind: str
    account_label: str  # the account of a statement or provisional charges ("" otherwise)
    items: list[ItemOut]
    rows: list[RowOut]
    statement: StatementOut | None
    shared: list[SharedItemOut] = []
    vouchers: list[VoucherItemOut] = []
    records: list[ai_records.RecordItemOut] = []
    direct: bool = False  # recorded directly, without waiting for the person

    @classmethod
    def of(
        cls, found: proposals.Proposal, known: catalog.Catalog, labels: dict[str, str]
    ) -> ProposalOut:
        def name(category_id: int | None) -> str:
            category = None if category_id is None else known.by_id(category_id)
            return "" if category is None else category.name

        summary = found.statement

        return cls(
            id=found.id,
            created_at=found.created_at,
            source=found.source,
            title=found.title,
            explanation=found.explanation,
            status=found.status,
            direct=found.direct > 0,
            records=[ai_records.item_out(i) for i in found.records],
            decided_at=found.decided_at,
            kind=found.kind,
            account_label=labels.get(found.account_key, found.account_key),
            rows=[
                RowOut(
                    id=r.id,
                    day=r.day,
                    description=r.description,
                    amount_cents=r.amount_cents,
                    currency=r.currency,
                    direction=r.direction,
                    category=name(r.category_id),
                    duplicate_of=r.duplicate_of,
                    status=r.status,
                    message=r.message,
                )
                for r in found.rows
            ],
            statement=None
            if summary is None
            else StatementOut(
                period_start=summary.period_start,
                period_end=summary.period_end,
                currencies=list(summary.currencies),
                transactions=summary.transactions,
                document_status=summary.document_status,
            ),
            items=[
                ItemOut(
                    id=i.id,
                    fingerprint=i.fingerprint,
                    scope=i.scope,
                    reason=i.reason,
                    day=i.day,
                    merchant=i.merchant,
                    description=i.description,
                    amount_cents=i.amount_cents,
                    currency=i.currency,
                    from_category=i.from_category,
                    to_category_id=i.category_id if i.sets_category else None,
                    to_category=name(i.category_id) if i.sets_category else "",
                    status=i.status,
                    message=i.message,
                    sets_category=i.sets_category,
                    note=i.note,
                    old_note=i.old_note,
                    one_off=i.one_off,
                    review_kind=i.review_kind,
                )
                for i in found.items
            ],
        )


class ApplyBody(BaseModel):
    item_ids: list[int] = Field(max_length=proposals.ITEMS_MAX)


Outcomes = dict[int, tuple[proposals.ItemStatus, str]]


class _Refused(Exception):
    """A statement that could not be stored after all: the proposal stays open."""


def _detail(answer: internal.Answer) -> str:
    """The route's own reason (a text, or a validation list's messages), cut short."""
    body = answer.body
    detail = body.get("detail") if isinstance(body, dict) else None
    if isinstance(detail, list):
        detail = "; ".join(str(d.get("msg", "")) for d in detail if isinstance(d, dict))
    if isinstance(detail, str) and detail:
        return detail[:DETAIL_MAX]
    return t("web.proposals.failed")


async def _apply_items(
    app: Any, request: Request, found: proposals.Proposal, chosen: Sequence[proposals.Item]
) -> Outcomes:
    workspace = CURRENT.get()
    if workspace is None:
        raise HTTPException(401, t("web.no_session"))
    host = request.headers.get("host", "localhost")
    reason = f"{found.source}: {found.title}"[: changelog.REASON_MAX]
    author = proposals.author_of(found.source)
    outcomes: Outcomes = {}
    by_category: dict[int, list[proposals.Item]] = defaultdict(list)
    rest: list[proposals.Item] = []
    for item in chosen:
        if item.category_only and item.scope == "transaction":
            by_category[item.category_id].append(item)
        else:
            rest.append(item)
    outcomes.update(await _apply_edits(app, workspace, host, rest, author))
    for category_id, items in by_category.items():
        answer = await internal.call(
            app,
            workspace,
            host,
            "PATCH",
            "/api/transactions",
            body={
                "fingerprints": [i.fingerprint for i in items],
                "category_id": category_id,
                "reason": reason,
            },
            author=author,
        )
        if answer.status != 200 or not isinstance(answer.body, dict):
            for item in items:
                outcomes[item.id] = ("failed", _detail(answer))
            continue
        skipped = {s["fingerprint"]: s.get("message", "") for s in answer.body.get("skipped", [])}
        for item in items:
            if item.fingerprint in skipped:
                outcomes[item.id] = ("skipped", str(skipped[item.fingerprint])[:DETAIL_MAX])
            else:
                outcomes[item.id] = ("applied", "")
    return outcomes


def _edit_body(item: proposals.Item) -> dict[str, Any]:
    """The transaction's own fields the item sets (empty: it only marks a review)."""
    body: dict[str, Any] = {}
    if item.sets_category:
        body.update(category_id=item.category_id, scope=item.scope)
    if item.note is not None:
        body["note"] = item.note
    if item.one_off is not None:
        body["one_off"] = item.one_off
    return body


async def _apply_edits(
    app: Any, workspace: Any, host: str, items: Sequence[proposals.Item], author: str
) -> Outcomes:
    """The items' own fields together, on one connection (`POST /api/transaction-edits`: the
    flow is computed once per change, not several times per change), then each one's review
    mark. An item is applied only if every part was; a part done before a failure stays in the
    log, undoable."""
    editing = [item for item in items if _edit_body(item)]
    failed: dict[int, str] = {}
    for start in range(0, len(editing), EDITS_MAX):
        failed |= await _post_edits(
            app, workspace, host, editing[start : start + EDITS_MAX], author
        )
    outcomes: Outcomes = {}
    for item in items:
        if item.id in failed:
            outcomes[item.id] = ("failed", failed[item.id][:DETAIL_MAX])
        elif item.review_kind is not None and item.review_kind not in RETIRED_KINDS:
            outcomes[item.id] = await _mark_reviewed(app, workspace, host, item, author)
        else:
            outcomes[item.id] = ("applied", "")
    return outcomes


async def _post_edits(
    app: Any, workspace: Any, host: str, chunk: Sequence[proposals.Item], author: str
) -> dict[int, str]:
    """One `POST /api/transaction-edits` call; the items that failed, with their reason."""
    answer = await internal.call(
        app,
        workspace,
        host,
        "POST",
        "/api/transaction-edits",
        body={"edits": [{"fingerprint": i.fingerprint, **_edit_body(i)} for i in chunk]},
        author=author,
    )
    results = answer.body.get("results") if isinstance(answer.body, dict) else None
    if answer.status != 200 or not isinstance(results, list) or len(results) != len(chunk):
        return {item.id: _detail(answer) for item in chunk}
    return {
        item.id: str(result.get("detail") or t("web.proposals.failed"))
        for item, result in zip(chunk, results, strict=True)
        if result.get("status") != "applied"
    }


async def _mark_reviewed(
    app: Any, workspace: Any, host: str, item: proposals.Item, author: str
) -> tuple[proposals.ItemStatus, str]:
    answer = await internal.call(
        app,
        workspace,
        host,
        "PUT",
        f"/api/review/{item.review_kind}/{item.fingerprint}",
        body={"reviewed": True},
        author=author,
    )
    return ("applied", "") if answer.status == 200 else ("failed", _detail(answer))


async def _apply_cash(
    app: Any, request: Request, chosen: Sequence[proposals.ImportRow], author: str
) -> Outcomes:
    """Each chosen row as a cash entry, through the cash route (logged, undoable)."""
    workspace = CURRENT.get()
    if workspace is None:
        raise HTTPException(401, t("web.no_session"))
    host = request.headers.get("host", "localhost")
    outcomes: Outcomes = {}
    for row in chosen:
        try:
            answer = await _post_cash(app, workspace, host, row, author)
        except Exception as exc:  # noqa: BLE001 - the rest are answered; never applied twice
            outcomes[row.id] = ("failed", type(exc).__name__)
            continue
        ok = answer.status in (200, 201)
        outcomes[row.id] = ("applied", "") if ok else ("failed", _detail(answer))
    return outcomes


async def _post_cash(
    app: Any, workspace: Any, host: str, row: proposals.ImportRow, author: str
) -> internal.Answer:
    return await internal.call(
        app,
        workspace,
        host,
        "POST",
        "/api/cash-box/entries",
        body={
            "kind": "expense" if row.direction == "out" else "income",
            "day": row.day,
            "amount_cents": row.amount_cents,
            "currency": row.currency,
            "category_id": row.category_id,
            "concept": row.description[: cash_box.CONCEPT_MAX],
        },
        author=author,
    )


def _document_outcome(status: str) -> tuple[proposals.ItemStatus, str]:
    if status == "parsed":
        return "applied", ""
    if status == "duplicate":
        return "skipped", t("web.proposals.duplicate_statement")
    return "failed", t("web.proposals.failed")


async def _apply_shared(
    app: Any, request: Request, chosen: Sequence[proposals.SharedItem], author: str
) -> Outcomes:
    """Each chosen item through the batch route (one change in the log each, all or nothing)."""
    workspace = CURRENT.get()
    if workspace is None:
        raise HTTPException(401, t("web.no_session"))
    host = request.headers.get("host", "localhost")
    outcomes: Outcomes = {}
    for item in chosen:
        plan = proposals_shared.plan_of(item)
        if plan is None:
            outcomes[item.id] = ("failed", t("web.proposals.failed"))
            continue
        answer = await internal.call(
            app,
            workspace,
            host,
            "POST",
            "/api/shared/batch",
            body=plan.model_dump(mode="json", exclude_defaults=True),
            author=author,
        )
        outcomes[item.id] = ("applied", "") if answer.status == 201 else ("failed", _detail(answer))
    return outcomes


async def _apply_vouchers(
    app: Any, request: Request, chosen: Sequence[proposals.VoucherItem], author: str
) -> tuple[Outcomes, dict[int, str]]:
    """Each chosen voucher through the voucher route (one change in the log each): the outcomes
    and the fingerprint each recorded one got."""
    workspace = CURRENT.get()
    if workspace is None:
        raise HTTPException(401, t("web.no_session"))
    host = request.headers.get("host", "localhost")
    outcomes: Outcomes = {}
    made: dict[int, str] = {}
    for item in chosen:
        plan = voucher_proposals.plan_of(item)
        if plan is None:
            outcomes[item.id] = ("failed", t("web.proposals.failed"))
            continue
        answer = await internal.call(
            app,
            workspace,
            host,
            "POST",
            "/api/vouchers",
            body=plan.model_dump(mode="json", exclude_none=True),
            author=author,
        )
        marks = answer.body.get("fingerprints") if isinstance(answer.body, dict) else None
        if answer.status == 201 and isinstance(marks, list) and marks:
            outcomes[item.id] = ("applied", "")
            made[item.id] = str(marks[0])
        elif answer.status == 409:
            outcomes[item.id] = ("skipped", _detail(answer))
        else:
            outcomes[item.id] = ("failed", _detail(answer))
    return outcomes, made


def register(
    app: FastAPI,
    connection: Connection,
    load_flow: LoadFlow,
    today: Callable[[], date] = date.today,
) -> None:
    def labels(conn: sqlite3.Connection) -> dict[str, str]:
        return {info.key: info.label for info in account_data.account_infos(conn)}

    def shared_out(conn: sqlite3.Connection, found: proposals.Proposal) -> list[SharedItemOut]:
        flow = load_flow(conn) if found.status == "open" else ()
        return [
            SharedItemOut(
                id=item.id,
                reason=item.reason,
                status=item.status,
                message=item.message,
                preview=proposals_shared.preview(conn, flow, item, today())
                if found.status == "open"
                else None,
            )
            for item in found.shared
        ]

    def vouchers_out(conn: sqlite3.Connection, found: proposals.Proposal) -> list[VoucherItemOut]:
        is_open = found.status == "open"
        return [
            VoucherItemOut(
                id=item.id,
                reason=item.reason,
                status=item.status,
                message=item.message,
                fingerprint=item.fingerprint,
                preview=voucher_proposals.preview(conn, item, today()) if is_open else None,
            )
            for item in found.vouchers
        ]

    def out(conn: sqlite3.Connection, found: proposals.Proposal) -> ProposalOut:
        shown = ProposalOut.of(found, catalog.load(conn), labels(conn))
        if found.kind == "shared":
            return shown.model_copy(update={"shared": shared_out(conn, found)})
        if found.kind == voucher_proposals.KIND:
            return shown.model_copy(update={"vouchers": vouchers_out(conn, found)})
        if shown.statement is None:
            return shown
        summaries = imports.section_summaries(
            conn, found.account_key, imports.payload_of(conn, found.id)
        )
        sections = [SectionOut(**vars(summary)) for summary in summaries]
        return shown.model_copy(
            update={"statement": shown.statement.model_copy(update={"sections": sections})}
        )

    def read_all() -> list[ProposalOut]:
        with connection() as conn:
            return [out(conn, p) for p in proposals.load_all(conn)]

    def read_open(proposal_id: int) -> proposals.Proposal:
        with connection() as conn:
            found = proposals.load(conn, proposal_id)
        if found is None:
            raise HTTPException(404, t("web.proposals.unknown"))
        if found.status != "open":
            raise HTTPException(409, t("web.proposals.answered"))
        return found

    def claim(proposal_id: int) -> bool:
        with connection() as conn:
            direct = proposals.RECORDING.get() == proposal_id
            return proposals.claim(conn, proposal_id, direct)

    def release(proposal_id: int) -> None:
        with connection() as conn:
            proposals.release(conn, proposal_id)

    def answer(
        proposal_id: int,
        status: proposals.Status,
        outcomes: Outcomes,
        made: dict[int, str] | None = None,
    ) -> ProposalOut:
        with connection() as conn:
            proposals.finish(conn, proposal_id, status, outcomes, made)
            done = proposals.load(conn, proposal_id)
            assert done is not None
            return out(conn, done)

    def store_statement(found: proposals.Proposal) -> str:
        with connection() as conn:
            try:
                return imports.store_statement(conn, found.id, found.account_key)
            except proposals.ProposalError as error:  # the account changed since: not stored
                raise _Refused(str(error)) from None

    def add_provisionals(found: proposals.Proposal, row_ids: list[int]) -> dict[int, str]:
        with connection() as conn:
            return imports.add_provisionals(conn, found.id, found.account_key, row_ids)

    async def _confirm_shown(runner: Runner, picked: list[proposals.RecordItem]) -> None:
        """Nobody approves something else than what they saw: if an action would now do
        something different, its preview is renewed and the person decides again."""
        different = await ai_records.changed(runner, picked)
        if not different:
            return

        def renew() -> None:
            with connection() as conn:
                ai_records.refresh(conn, different)

        await anyio.to_thread.run_sync(renew)
        raise HTTPException(409, t("web.ai.preview_changed"))

    async def apply_kind(
        request: Request, found: proposals.Proposal, wanted: set[int]
    ) -> tuple[Outcomes, dict[int, str]]:
        """What applying does for each kind: (outcomes by item or row id, fingerprints made)."""
        author = proposals.author_of(found.source)
        if found.kind == "category":
            chosen = [i for i in found.items if i.id in wanted]
            return await _apply_items(app, request, found, chosen), {}
        if found.kind == "statement":
            status = await anyio.to_thread.run_sync(store_statement, found)
            state, message = _document_outcome(status)
            if state == "failed":  # it no longer squares: stays open, to dismiss
                raise _Refused(message)
            return {}, {}  # stored, or already stored: answered either way
        if found.kind == "shared":
            chosen_shared = [i for i in found.shared if i.id in wanted]
            return await _apply_shared(app, request, chosen_shared, author), {}
        if found.kind == voucher_proposals.KIND:
            chosen_vouchers = [i for i in found.vouchers if i.id in wanted]
            return await _apply_vouchers(app, request, chosen_vouchers, author)
        if found.kind == ai_records.KIND:
            workspace = CURRENT.get()
            assert workspace is not None  # `read_open` already needed it
            # What looks repeated was settled with the person before it was proposed.
            runner = Runner(app, workspace, request.headers.get("host", "localhost"), author, True)
            picked = [i for i in found.records if i.id in wanted]
            if proposals.RECORDING.get() != found.id:
                await _confirm_shown(runner, picked)
            return await ai_records.apply(runner, picked), {}
        rows = [r for r in found.rows if r.id in wanted]
        if found.kind == "cash":
            return await _apply_cash(app, request, rows, author), {}
        made = await anyio.to_thread.run_sync(add_provisionals, found, [r.id for r in rows])
        return {r.id: ("applied", "") for r in rows if r.id in made}, made

    @app.get("/api/proposals")
    def get_proposals() -> list[ProposalOut]:
        return read_all()

    @app.get("/api/ai-changes")
    def get_ai_changes() -> list[EntryOut]:
        """What an AI recorded directly in the last `RECENT_DAYS`, newest first."""
        since = changelog.now() - timedelta(days=RECENT_DAYS)
        with connection() as conn:
            rows = conn.execute(
                "SELECT l.id FROM change_log l JOIN ai_proposals p ON p.id = l.proposal_id "
                "WHERE p.direct > 0 AND l.undoes IS NULL AND l.at >= ? ORDER BY l.id DESC LIMIT ?",
                (since.isoformat(), RECENT_MAX),
            ).fetchall()
            found = [changelog.get(conn, int(r[0])) for r in rows]
            return entry_views(conn, found, None, load_flow(conn)) if found else []

    @app.post("/api/proposals/{proposal_id}/apply")
    async def post_apply(proposal_id: int, body: ApplyBody, request: Request) -> ProposalOut:
        if proposals.RECORDING.get() == proposal_id:  # the recording already has the turn
            return await apply_chosen(proposal_id, body, request)
        async with one_at_a_time() as free:
            if not free:
                raise HTTPException(409, t("web.proposals.busy"))
            return await apply_chosen(proposal_id, body, request)

    async def apply_chosen(proposal_id: int, body: ApplyBody, request: Request) -> ProposalOut:
        found = await anyio.to_thread.run_sync(read_open, proposal_id)
        wanted = set(body.item_ids)
        known_ids = (
            {i.id for i in found.items}
            | {r.id for r in found.rows}
            | {s.id for s in found.shared}
            | {v.id for v in found.vouchers}
            | {r.id for r in found.records}
        )
        if not wanted <= known_ids:
            raise HTTPException(422, t("web.proposals.unknown_item"))
        if not await anyio.to_thread.run_sync(claim, proposal_id):
            raise HTTPException(409, t("web.proposals.answered"))
        token = changelog.PROPOSAL.set(proposal_id)
        try:
            outcomes, made = await apply_kind(request, found, wanted)
        except _Refused as refused:
            await anyio.to_thread.run_sync(release, proposal_id)
            raise HTTPException(409, str(refused)) from None
        except Exception:
            await anyio.to_thread.run_sync(release, proposal_id)
            raise
        finally:
            changelog.PROPOSAL.reset(token)
        return await anyio.to_thread.run_sync(answer, proposal_id, "applied", outcomes, made)

    @app.post("/api/proposals/{proposal_id}/dismiss")
    def post_dismiss(proposal_id: int) -> ProposalOut:
        read_open(proposal_id)
        return answer(proposal_id, "dismissed", {})
