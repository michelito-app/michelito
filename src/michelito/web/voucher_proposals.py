"""AI proposals of kind `voucher` (schema 41): transfer vouchers an AI read from an image the
person shared (`hosted.mcp_voucher_tool`). The image never reaches Michelito: each item is the
voucher's fields, as `POST /api/vouchers` takes them.

- `propose`: saves one open proposal only if every voucher passes `vouchers.check` (the refusal
  names the item: `ProposalError(code, "vouchers[i]")`). Nothing is recorded.
- `preview`: what an item would record, with its account labels and group name; `error` when it
  no longer fits (a rule, or a clash with what is stored now: the same reference recorded
  meanwhile, or a statement that already has it).

Applying is `web.proposal_routes`: one `POST /api/vouchers` per ticked item, as `claude`.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, ValidationError

from michelito.analysis import accounts, vouchers
from michelito.i18n import t
from michelito.migrations_v28 import REASON_MAX
from michelito.migrations_v41 import ITEMS_MAX
from michelito.web import proposals
from michelito.web.proposals import ProposalError
from michelito.web.voucher_routes import draft_of
from michelito.web.voucher_schemas import VoucherBody

KIND = "voucher"


@dataclass(frozen=True)
class VoucherChange:
    plan: VoucherBody
    reason: str = ""


class VoucherPreviewOut(BaseModel):
    mode: str
    account_label: str
    to_account_label: str | None  # the account an own transfer goes into
    day: str
    amount_cents: int
    currency: str
    counterparty: str
    reference: str | None
    group_name: str | None  # the group it would be a payment in
    error: str | None = None  # it no longer fits (and why)


class VoucherItemOut(BaseModel):
    id: int
    reason: str
    status: str
    message: str
    fingerprint: str  # the voucher it became once applied ("" before)
    preview: VoucherPreviewOut | None  # only while the proposal is open


def propose(
    conn: sqlite3.Connection,
    today: date,
    source: str,
    title: str,
    explanation: str,
    items: Sequence[VoucherChange],
) -> int:
    """Save one open `voucher` proposal (in its own transaction); its id. `ProposalError` if a
    voucher breaks a rule, or as `proposals.open_proposal` refuses."""
    if not proposals.plain(title, proposals.TITLE_MAX):
        raise ProposalError("title")
    if not 1 <= len(items) <= ITEMS_MAX:
        raise ProposalError("items", f"between 1 and {ITEMS_MAX}")
    for index, item in enumerate(items):
        try:
            vouchers.check(conn, draft_of(item.plan), today)
        except vouchers.VoucherError as error:
            raise ProposalError(error.code, f"vouchers[{index}]") from None
    with conn:
        proposal_id = proposals.open_proposal(conn, source, title, explanation, KIND)
        conn.executemany(
            "INSERT INTO ai_voucher_items (proposal_id, reason, plan) VALUES (?, ?, ?)",
            [
                (
                    proposal_id,
                    proposals.plain(item.reason, REASON_MAX),
                    item.plan.model_dump_json(exclude_none=True),
                )
                for item in items
            ],
        )
    return proposal_id


def plan_of(item: proposals.VoucherItem) -> VoucherBody | None:
    """The item's plan (None if it no longer reads, which a saved plan always does)."""
    try:
        return VoucherBody.model_validate_json(item.plan)
    except ValidationError:
        return None


def _problem(conn: sqlite3.Connection, plan: VoucherBody, today: date) -> str | None:
    """Why recording it now would be refused (None: it would be recorded)."""
    try:
        vouchers.refuse_clashes(conn, vouchers.check(conn, draft_of(plan), today))
    except (vouchers.VoucherError, vouchers.Conflict) as error:
        return str(error)
    return None


def _group_name(conn: sqlite3.Connection, group_id: int | None) -> str | None:
    if group_id is None:
        return None
    row = conn.execute("SELECT name FROM ledger_groups WHERE id = ?", (group_id,)).fetchone()
    return None if row is None else str(row[0])


def preview(
    conn: sqlite3.Connection, item: proposals.VoucherItem, today: date
) -> VoucherPreviewOut | None:
    """What the item would record (None if its plan no longer reads)."""
    plan = plan_of(item)
    if plan is None:
        return None
    labels = {info.key: info.label for info in accounts.account_infos(conn)}
    try:
        error = _problem(conn, plan, today)
    except sqlite3.OperationalError:  # another writer holds the database: shown, not a 500
        error = t("web.proposals.failed")
    return VoucherPreviewOut(
        mode=plan.mode,
        account_label=accounts.account_label(labels, plan.account),
        to_account_label=None
        if plan.to_account is None
        else accounts.account_label(labels, plan.to_account),
        day=plan.day,
        amount_cents=plan.amount_cents,
        currency=plan.currency,
        counterparty=plan.counterparty,
        reference=plan.reference,
        group_name=_group_name(conn, plan.group_id),
        error=error,
    )
