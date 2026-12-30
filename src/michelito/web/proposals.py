"""AI proposals (schemas 28 and 29): what an AI connector asks to change, kept until the person
answers.

- `propose`: checks a batch of transaction changes against the database (each transaction must
  exist and appear once; each change sets at least one of a category, a note, the one-off flag
  or a review mark; a category must exist, be one a person can choose and belong to a
  transaction whose category can change; a review mark must be a known review kind) and saves
  it as one open proposal, with a snapshot of each transaction (its note too: what Review shows
  as "before"). Nothing in the ledger changes.
- `load_all` / `load`: the proposals as Review shows them.
- `finish`: after applying (`web.proposal_routes`), each item's outcome and the batch's status.

Every text in a proposal (title, explanation, reasons) comes from the AI: it is plain text,
cut to its maximum, and the interface shows it as data.
"""

from __future__ import annotations

import sqlite3
import unicodedata
from collections.abc import Collection, Mapping, Sequence
from contextvars import ContextVar
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from michelito.analysis import catalog, categories, changelog, corrections
from michelito.analysis.review import KINDS as REVIEW_KINDS
from michelito.analysis.spending import Movement
from michelito.migrations_v28 import EXPLANATION_MAX, REASON_MAX, TITLE_MAX
from michelito.web import batch_edit
from michelito.web import categories as categories_view

ITEMS_MAX = 200
OPEN_MAX = 50  # open proposals an account may have at once
# Who proposed, as Review shows it: the connection's provider (`hosted.connector.provider_of`,
# from its redirect URI), never the name the client gave itself.
SOURCES = {"claude": "Claude", "gemini": "Gemini"}
SOURCE_MAX = 80
# The proposal the server is recording directly right now (`hosted.mcp_routes`), in its own call
# to the apply route: no request from the network can set it.
RECORDING: ContextVar[int | None] = ContextVar("recording_proposal", default=None)
Scope = Literal["transaction", "merchant", "brand"]
Status = Literal["open", "applying", "applied", "dismissed"]
ItemStatus = Literal["open", "applied", "skipped", "failed"]


class ProposalError(ValueError):
    """A batch that cannot be saved; `code` says why, `detail` where (no values)."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code if not detail else f"{code}: {detail}")
        self.code = code
        self.detail = detail


@dataclass(frozen=True)
class Change:
    """What to change in one transaction: `None` leaves that field as it is (`note=""` clears
    the note); `review` is a review kind to mark as reviewed."""

    fingerprint: str
    category_id: int | None
    scope: Scope
    reason: str = ""
    note: str | None = None
    one_off: bool | None = None
    review: str | None = None

    @property
    def empty(self) -> bool:
        return (
            self.category_id is None
            and self.note is None
            and self.one_off is None
            and self.review is None
        )


@dataclass(frozen=True)
class Item:
    id: int
    fingerprint: str
    category_id: int
    scope: Scope
    reason: str
    day: str
    merchant: str
    description: str
    amount_cents: int
    currency: str
    from_category: str
    status: ItemStatus
    message: str
    sets_category: bool = True
    note: str | None = None
    old_note: str = ""
    one_off: bool | None = None
    review_kind: str | None = None

    @property
    def category_only(self) -> bool:
        """Schema 28's kind of item: only the category changes."""
        return (
            self.sets_category
            and self.note is None
            and self.one_off is None
            and self.review_kind is None
        )


@dataclass(frozen=True)
class ImportRow:
    """A loose row of a `provisional` or `cash` proposal (schema 29)."""

    id: int
    day: str
    description: str
    amount_cents: int
    currency: str
    direction: str  # "out" or "in"
    category_id: int | None
    duplicate_of: str  # the stored transaction it seems to repeat ('' if none)
    status: ItemStatus
    message: str
    fingerprint: str  # what it became once applied ('' before)


@dataclass(frozen=True)
class SharedItem:
    """An item of a `shared` proposal (schema 34): a group with its expenses and payments
    (`plan`, the JSON of `web.ledger_batch.BatchBody`; see `web.proposals_shared`)."""

    id: int
    reason: str
    plan: str
    status: ItemStatus
    message: str


@dataclass(frozen=True)
class VoucherItem:
    """An item of a `voucher` proposal (schema 41): a transfer voucher the AI read (`plan`, the
    JSON of `web.voucher_schemas.VoucherBody`; see `web.voucher_proposals`) and, once applied,
    the voucher it became (`fingerprint`)."""

    id: int
    reason: str
    plan: str
    status: ItemStatus
    message: str
    fingerprint: str


@dataclass(frozen=True)
class RecordItem:
    """One action of a `record` proposal (schema 44): `plan` (the action and its arguments) and
    `preview` (what it did when it was rehearsed), both JSON; see `web.ai_records`."""

    id: int
    reason: str
    plan: str
    preview: str
    status: ItemStatus
    message: str


@dataclass(frozen=True)
class StatementSummary:
    """The statement of a `statement` proposal, without its rows."""

    period_start: str | None
    period_end: str
    currencies: tuple[str, ...]
    transactions: int
    document_status: str  # how it was stored once applied ('' before)


@dataclass(frozen=True)
class Proposal:
    id: int
    created_at: str
    source: str
    title: str
    explanation: str
    status: Status
    decided_at: str | None
    items: tuple[Item, ...]
    kind: str = "category"
    account_key: str = ""
    rows: tuple[ImportRow, ...] = ()
    statement: StatementSummary | None = None
    shared: tuple[SharedItem, ...] = ()
    vouchers: tuple[VoucherItem, ...] = ()
    records: tuple[RecordItem, ...] = ()
    direct: int = 0  # recorded directly, without waiting: how many changes it counted as


def plain(text: str, limit: int) -> str:
    """Visible text only (no control or format characters), single spaces, cut to `limit`."""
    kept = "".join(
        " " if unicodedata.category(c) == "Cc" else c
        for c in text
        if unicodedata.category(c) not in ("Cf", "Co", "Cs")
    )
    return " ".join(kept.split())[:limit]


def _cents(amount: Decimal) -> int:
    return int((amount * 100).to_integral_value())


def _check(
    changes: Sequence[Change],
    flow: Sequence[Movement],
    known: catalog.Catalog,
    cards: Collection[str] = (),
) -> list[tuple[Change, Movement]]:
    if not 1 <= len(changes) <= ITEMS_MAX:
        raise ProposalError("items", f"between 1 and {ITEMS_MAX}")
    by_fingerprint: Mapping[str, Movement] = {m.fingerprint: m for m in flow if m.fingerprint}
    seen: set[str] = set()
    checked = []
    for index, change in enumerate(changes):
        where = f"changes[{index}]"
        movement = by_fingerprint.get(change.fingerprint)
        if movement is None:
            raise ProposalError("unknown_transaction", where)
        if change.fingerprint in seen:
            raise ProposalError("repeated_transaction", where)
        seen.add(change.fingerprint)
        if change.empty:
            raise ProposalError("empty_change", where)
        if change.review is not None and change.review not in REVIEW_KINDS:
            raise ProposalError("unknown_review", where)
        if change.category_id is not None:
            _check_category(change.category_id, movement, known, where)
            if change.scope == "brand" and (
                movement.account not in cards or categories.brand_word(movement.merchant) is None
            ):
                raise ProposalError("no_brand", where)
        checked.append((change, movement))
    return checked


def _check_category(
    category_id: int, movement: Movement, known: catalog.Catalog, where: str
) -> None:
    if movement.link in batch_edit.FIXED_BY_LINK:
        raise ProposalError("linked_transaction", where)
    try:
        categories_view.edit_target(known, None, category_id)
    except catalog.CategoryError:
        raise ProposalError("unknown_category", where) from None


def _note(note: str | None) -> str | None:
    return None if note is None else plain(note, corrections.NOTE_MAX)


def _flag(value: bool | None) -> int | None:
    return None if value is None else int(value)


def author_of(source: str) -> str:
    """The change log's author of what a proposal from `source` applies: `gemini` for Gemini's,
    `claude` for any other (proposals saved before schema 35 carry the client's own name)."""
    return "gemini" if source == SOURCES["gemini"] else "claude"


def open_proposal(
    conn: sqlite3.Connection, source: str, title: str, explanation: str, kind: str = "category"
) -> int:
    """Insert an open proposal (inside the caller's transaction); its id. `ProposalError` if
    the title is empty or the account already has `OPEN_MAX` open proposals."""
    shown_title = plain(title, TITLE_MAX)
    if not shown_title:
        raise ProposalError("title")
    count = conn.execute("SELECT COUNT(*) FROM ai_proposals WHERE status = 'open'").fetchone()
    if int(count[0]) >= OPEN_MAX:
        raise ProposalError("too_many_open")
    cursor = conn.execute(
        "INSERT INTO ai_proposals (created_at, source, title, explanation, kind) "
        "VALUES (?, ?, ?, ?, ?)",
        (
            changelog.now().isoformat(timespec="seconds"),
            plain(source, SOURCE_MAX) or "MCP",
            shown_title,
            plain(explanation, EXPLANATION_MAX),
            kind,
        ),
    )
    return int(cursor.lastrowid or 0)


def propose(
    conn: sqlite3.Connection,
    flow: Sequence[Movement],
    source: str,
    title: str,
    explanation: str,
    changes: Sequence[Change],
) -> int:
    """Save one open proposal (in its own transaction); its id. `ProposalError` if anything in
    it does not hold, or the account already has `OPEN_MAX` open proposals."""
    if not plain(title, TITLE_MAX):
        raise ProposalError("title")
    known = catalog.load(conn)
    cards = {str(r[0]) for r in conn.execute("SELECT key FROM accounts WHERE kind = 'credit_card'")}
    checked = _check(changes, flow, known, cards)
    with conn:
        proposal_id = open_proposal(conn, source, title, explanation)
        conn.executemany(
            "INSERT INTO ai_proposal_items (proposal_id, kind, fingerprint, category_id, scope, "
            "reason, day, merchant, description, amount_cents, currency, from_category, "
            "sets_category, note, old_note, one_off, review_kind) "
            "VALUES (?, 'category', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (
                    proposal_id,
                    change.fingerprint,
                    change.category_id or 0,
                    change.scope if change.category_id is not None else "transaction",
                    plain(change.reason, REASON_MAX),
                    movement.day.isoformat(),
                    movement.merchant,
                    movement.description,
                    _cents(movement.amount),
                    movement.currency,
                    known.name_of(movement.ref),
                    int(change.category_id is not None),
                    _note(change.note),
                    movement.note[: corrections.NOTE_MAX],
                    _flag(change.one_off),
                    change.review,
                )
                for change, movement in checked
            ],
        )
    return proposal_id


_PROPOSAL = (
    "id, created_at, source, title, explanation, status, decided_at, kind, account_key, direct"
)
_ROW = (
    "id, proposal_id, day, description, amount_cents, currency, direction, category_id, "
    "duplicate_of, status, message, fingerprint"
)
_ITEM = (
    "id, proposal_id, fingerprint, category_id, scope, reason, day, merchant, description, "
    "amount_cents, currency, from_category, status, message, sets_category, note, old_note, "
    "one_off, review_kind"
)


def _item(row: sqlite3.Row) -> Item:
    return Item(
        row["id"],
        row["fingerprint"],
        row["category_id"],
        row["scope"],
        row["reason"],
        row["day"],
        row["merchant"],
        row["description"],
        row["amount_cents"],
        row["currency"],
        row["from_category"],
        row["status"],
        row["message"],
        bool(row["sets_category"]),
        row["note"],
        row["old_note"],
        None if row["one_off"] is None else bool(row["one_off"]),
        row["review_kind"],
    )


def _row(row: sqlite3.Row) -> ImportRow:
    return ImportRow(
        row["id"],
        row["day"],
        row["description"],
        row["amount_cents"],
        row["currency"],
        row["direction"],
        row["category_id"],
        row["duplicate_of"],
        row["status"],
        row["message"],
        row["fingerprint"],
    )


def _build(conn: sqlite3.Connection, found: Sequence[sqlite3.Row]) -> list[Proposal]:
    """The proposals of those rows with their items, loose rows and statement summaries."""
    ids = [r["id"] for r in found]
    items: dict[int, list[Item]] = {i: [] for i in ids}
    rows: dict[int, list[ImportRow]] = {i: [] for i in ids}
    statements: dict[int, StatementSummary] = {}
    shared: dict[int, list[SharedItem]] = {i: [] for i in ids}
    voucher_items: dict[int, list[VoucherItem]] = {i: [] for i in ids}
    records: dict[int, list[RecordItem]] = {i: [] for i in ids}
    if ids:
        marks = ",".join("?" * len(ids))
        for row in conn.execute(
            f"SELECT {_ITEM} FROM ai_proposal_items WHERE proposal_id IN ({marks}) ORDER BY id", ids
        ):
            items[row["proposal_id"]].append(_item(row))
        for row in conn.execute(
            f"SELECT {_ROW} FROM ai_import_rows WHERE proposal_id IN ({marks}) ORDER BY id", ids
        ):
            rows[row["proposal_id"]].append(_row(row))
        for row in conn.execute(
            "SELECT id, proposal_id, reason, plan, status, message FROM ai_shared_items "
            f"WHERE proposal_id IN ({marks}) ORDER BY id",
            ids,
        ):
            shared[row["proposal_id"]].append(
                SharedItem(row["id"], row["reason"], row["plan"], row["status"], row["message"])
            )
        for row in conn.execute(
            "SELECT id, proposal_id, reason, plan, status, message, fingerprint "
            f"FROM ai_voucher_items WHERE proposal_id IN ({marks}) ORDER BY id",
            ids,
        ):
            voucher_items[row["proposal_id"]].append(
                VoucherItem(
                    row["id"],
                    row["reason"],
                    row["plan"],
                    row["status"],
                    row["message"],
                    row["fingerprint"],
                )
            )
        for row in conn.execute(
            "SELECT id, proposal_id, reason, plan, preview, status, message "
            f"FROM ai_record_items WHERE proposal_id IN ({marks}) ORDER BY id",
            ids,
        ):
            records[row["proposal_id"]].append(
                RecordItem(
                    row["id"],
                    row["reason"],
                    row["plan"],
                    row["preview"],
                    row["status"],
                    row["message"],
                )
            )
        for row in conn.execute(
            "SELECT proposal_id, period_start, period_end, currencies, transactions, "
            f"document_status FROM ai_import_statements WHERE proposal_id IN ({marks})",
            ids,
        ):
            statements[row["proposal_id"]] = StatementSummary(
                row["period_start"],
                row["period_end"],
                tuple(row["currencies"].split(",")),
                row["transactions"],
                row["document_status"],
            )
    return [
        Proposal(
            r["id"],
            r["created_at"],
            r["source"],
            r["title"],
            r["explanation"],
            r["status"],
            r["decided_at"],
            tuple(items[r["id"]]),
            r["kind"],
            r["account_key"],
            tuple(rows[r["id"]]),
            statements.get(r["id"]),
            tuple(shared[r["id"]]),
            tuple(voucher_items[r["id"]]),
            tuple(records[r["id"]]),
            r["direct"],
        )
        for r in found
    ]


def load_all(conn: sqlite3.Connection, decided: int = 10) -> list[Proposal]:
    """The open proposals (newest first), then the last `decided` answered ones."""
    previous = conn.row_factory
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            f"SELECT {_PROPOSAL} FROM ai_proposals WHERE status = 'open' ORDER BY id DESC"
        ).fetchall()
        rows += conn.execute(
            f"SELECT {_PROPOSAL} FROM ai_proposals WHERE status != 'open' "
            "ORDER BY decided_at DESC, id DESC LIMIT ?",
            (decided,),
        ).fetchall()
        return _build(conn, rows)
    finally:
        conn.row_factory = previous


def load(conn: sqlite3.Connection, proposal_id: int) -> Proposal | None:
    previous = conn.row_factory
    conn.row_factory = sqlite3.Row
    try:
        row = conn.execute(
            f"SELECT {_PROPOSAL} FROM ai_proposals WHERE id = ?", (proposal_id,)
        ).fetchone()
        return None if row is None else _build(conn, [row])[0]
    finally:
        conn.row_factory = previous


def claim(conn: sqlite3.Connection, proposal_id: int, direct: bool = False) -> bool:
    """Mark an open proposal as being applied; False if it was not open (already answered, or
    another request is applying it). Unless the server itself is recording it (`direct`), it is
    the person's answer: what `ai_policy.start` marked and could not finish does not count."""
    with conn:
        return (
            conn.execute(
                "UPDATE ai_proposals SET status = 'applying', direct = CASE WHEN ? THEN direct "
                "ELSE 0 END WHERE id = ? AND status = 'open'",
                (direct, proposal_id),
            ).rowcount
            == 1
        )


def release(conn: sqlite3.Connection, proposal_id: int) -> None:
    """Back to open after applying failed half way (what was applied stays in the log)."""
    with conn:
        conn.execute(
            "UPDATE ai_proposals SET status = 'open', direct = CASE WHEN EXISTS (SELECT 1 "
            "FROM change_log WHERE proposal_id = ai_proposals.id) THEN direct ELSE 0 END "
            "WHERE id = ? AND status = 'applying'",
            (proposal_id,),
        )


def finish(
    conn: sqlite3.Connection,
    proposal_id: int,
    status: Status,
    outcomes: Mapping[int, tuple[ItemStatus, str]],
    made: Mapping[int, str] | None = None,
) -> None:
    """Record the answer: the batch's status and each item's (or loose row's) outcome, the
    rest skipped; `made`: the fingerprint each applied loose row or voucher became."""
    with conn:
        conn.execute(
            "UPDATE ai_proposals SET status = ?, decided_at = ? WHERE id = ? "
            "AND status IN ('open', 'applying')",
            (status, changelog.now().isoformat(timespec="seconds"), proposal_id),
        )
        conn.execute(
            "UPDATE ai_proposal_items SET status = 'skipped' WHERE proposal_id = ? "
            "AND status = 'open'",
            (proposal_id,),
        )
        conn.executemany(
            "UPDATE ai_proposal_items SET status = ?, message = ? WHERE id = ? AND proposal_id = ?",
            [(state, message, item, proposal_id) for item, (state, message) in outcomes.items()],
        )
        conn.execute(
            "UPDATE ai_shared_items SET status = 'skipped' WHERE proposal_id = ? "
            "AND status = 'open'",
            (proposal_id,),
        )
        conn.executemany(
            "UPDATE ai_shared_items SET status = ?, message = ? WHERE id = ? AND proposal_id = ?",
            [(state, message, item, proposal_id) for item, (state, message) in outcomes.items()],
        )
        conn.execute(
            "UPDATE ai_voucher_items SET status = 'skipped' WHERE proposal_id = ? "
            "AND status = 'open'",
            (proposal_id,),
        )
        conn.executemany(
            "UPDATE ai_voucher_items SET status = ?, message = ?, fingerprint = ? WHERE id = ? "
            "AND proposal_id = ?",
            [
                (state, message, (made or {}).get(item, ""), item, proposal_id)
                for item, (state, message) in outcomes.items()
            ],
        )
        conn.execute(
            "UPDATE ai_record_items SET status = 'skipped' WHERE proposal_id = ? "
            "AND status = 'open'",
            (proposal_id,),
        )
        conn.executemany(
            "UPDATE ai_record_items SET status = ?, message = ? WHERE id = ? AND proposal_id = ?",
            [(state, message, item, proposal_id) for item, (state, message) in outcomes.items()],
        )
        conn.execute(
            "UPDATE ai_import_rows SET status = 'skipped' WHERE proposal_id = ? "
            "AND status = 'open'",
            (proposal_id,),
        )
        conn.executemany(
            "UPDATE ai_import_rows SET status = ?, message = ?, fingerprint = ? WHERE id = ? "
            "AND proposal_id = ?",
            [
                (state, message, (made or {}).get(row, ""), row, proposal_id)
                for row, (state, message) in outcomes.items()
            ],
        )


def item_ids(found: Proposal) -> list[int]:
    """The ids of everything a proposal holds, whatever its kind."""
    return [
        *(i.id for i in found.items),
        *(i.id for i in found.rows),
        *(i.id for i in found.shared),
        *(i.id for i in found.vouchers),
        *(i.id for i in found.records),
    ]
