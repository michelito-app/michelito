"""What an AI allowed to record directly may save without the person's click.

The server decides, from the saved proposal and the database; nothing the AI says counts. A
proposal waits in Review when (`why_it_waits`):

- `import`: it brings in a bank statement or loose bank charges (the latter are not in the change
  log, so they could not be undone);
- `deletes`, `closes_debt` or `rules`: an action deletes, closes a debt without a payment, or
  changes a rule that reaches many transactions (a category's keywords or kind); or, whatever
  it is called, its rehearsal took something recorded away (`ai_records.weight_of`);
- `undoes_person`: it undoes, or puts back, something the person did or approved;
- `duplicates`: a loose row looks like something already stored, or a shared expense or payment
  from the bank like one already written by hand in that group;
- `large`: it is more than `LIMIT` changes, counting what this AI recorded directly in the last
  `WINDOW` too, so a large batch cannot be cut into small ones. A category rule counts every
  transaction it moves.

`start` marks a proposal as recorded directly, checking the limit again in the same statement, so
two requests at once cannot pass together what one alone could not.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Collection, Sequence
from datetime import timedelta
from typing import Literal

from michelito.analysis import categories, changelog
from michelito.analysis.spending import Movement
from michelito.web import ai_action, ai_actions, ai_records, proposals, proposals_shared

LIMIT = 20
WINDOW = timedelta(hours=1)
Reason = Literal[
    "import", "deletes", "closes_debt", "rules", "undoes_person", "duplicates", "large"
]


def _category_units(
    found: proposals.Proposal, flow: Sequence[Movement], cards: Collection[str]
) -> int:
    total = 0
    for item in found.items:
        if not item.sets_category or item.scope == "transaction":
            total += 1
            continue
        if item.scope == "merchant":
            moved = sum(m.merchant == item.merchant for m in flow)
        else:
            word = categories.brand_word(item.merchant)
            moved = sum(
                m.account in cards and categories.brand_word(m.merchant) == word for m in flow
            )
        total += max(1, moved)
    return total


def units(conn: sqlite3.Connection, found: proposals.Proposal, flow: Sequence[Movement]) -> int:
    """How many changes the whole proposal is (at least one): what the person would have to
    check. Creating a group with its people is one, undone at once."""
    cards = {str(r[0]) for r in conn.execute("SELECT key FROM accounts WHERE kind = 'credit_card'")}
    total = _category_units(found, flow, cards) + len(found.rows) + len(found.vouchers)
    for item in found.shared:
        plan = proposals_shared.plan_of(item)
        total += 1 if plan is None else len(plan.expenses) + len(plan.payments)
    for action in found.records:
        record = ai_records.record_of(action.plan)
        if record is None or isinstance(record.args, ai_actions.LogChange):
            total += 1
            continue
        _, touched = ai_records.weight_of(action.preview)
        total += max(record.action.units(record.args), touched)
    return max(1, total)


def _own_direct(conn: sqlite3.Connection, change_id: int, source: str) -> bool:
    """The change and everything that undid or redid it were recorded directly by this AI."""
    chains = changelog.toggles(conn)
    root = chains.root(change_id)
    for entry_id in (root, *chains.records(root)):
        entry = changelog.get(conn, entry_id)
        if entry.author != proposals.author_of(source):
            return False
        direct = conn.execute(
            "SELECT direct FROM ai_proposals WHERE id = ?", (entry.proposal_id,)
        ).fetchone()
        own_reading = entry.target_type == "insight" and entry.proposal_id is None
        if not own_reading and (direct is None or int(direct[0]) == 0):
            return False
    return True


def _record_reason(conn: sqlite3.Connection, found: proposals.Proposal) -> Reason | None:
    for item in found.records:
        record = ai_records.record_of(item.plan)
        if record is None:
            return "deletes"  # unreadable: the person decides
        waits = record.action.waits(record.args)
        if waits is not None:
            return waits
        if isinstance(record.args, ai_actions.LogChange):
            if not _own_direct(conn, record.args.change_id, found.source):
                return "undoes_person"
        elif ai_records.weight_of(item.preview)[0]:
            return "deletes"  # whatever the action is called, its rehearsal took records away
    return None


def _recent(conn: sqlite3.Connection, source: str) -> int:
    since = (changelog.now() - WINDOW).isoformat(timespec="seconds")
    row = conn.execute(
        "SELECT COALESCE(SUM(direct), 0) FROM ai_proposals WHERE source = ? AND created_at >= ?",
        (source, since),
    ).fetchone()
    return int(row[0])


def _by_hand_already(
    conn: sqlite3.Connection, found: proposals.Proposal, flow: Sequence[Movement]
) -> bool:
    """A bank transaction to share that its group may already have, written by hand: the same
    amount within `DUPLICATE_DAYS`, linked to no transaction."""
    moves = {m.fingerprint: m for m in flow}
    for item in found.shared:
        plan = proposals_shared.plan_of(item)
        if plan is None or plan.group_id is None:
            continue
        for table, link, given in (
            ("ledger_entries", "entry_id", plan.expenses),
            ("ledger_payments", "payment_id", plan.payments),
        ):
            rows = conn.execute(
                f"SELECT amount_cents, currency, day FROM {table} WHERE group_id = ? AND id NOT "  # noqa: S608
                f"IN (SELECT {link} FROM ledger_links WHERE {link} IS NOT NULL)",
                (plan.group_id,),
            ).fetchall()
            for move in (moves[g.fingerprint] for g in given if g.fingerprint in moves):
                cents = abs(int(move.amount * 100))
                if any(
                    int(row[0]) == cents
                    and row[1] == move.currency
                    and ai_action.near(row[2], move.day.isoformat())
                    for row in rows
                ):
                    return True
    return False


def why_it_waits(
    conn: sqlite3.Connection, found: proposals.Proposal, flow: Sequence[Movement]
) -> Reason | None:
    """Why the proposal waits for the person (None: it may be recorded directly)."""
    if found.kind in ("statement", "provisional"):
        return "import"
    if any(row.duplicate_of for row in found.rows):
        return "duplicates"
    if _by_hand_already(conn, found, flow):
        return "duplicates"
    reason = _record_reason(conn, found)
    if reason is not None:
        return reason
    if _recent(conn, found.source) + units(conn, found, flow) > LIMIT:
        return "large"
    return None


def start(conn: sqlite3.Connection, proposal_id: int, source: str, count: int) -> bool:
    """Mark an open proposal as recorded directly (in its own transaction), if it still fits
    under the limit; whether it did."""
    since = (changelog.now() - WINDOW).isoformat(timespec="seconds")
    with conn:
        return (
            conn.execute(
                "UPDATE ai_proposals SET direct = ? WHERE id = ? AND status = 'open' AND ? + "
                "(SELECT COALESCE(SUM(direct), 0) FROM ai_proposals WHERE source = ? "
                "AND created_at >= ?) <= ?",
                (count, proposal_id, count, source, since, LIMIT),
            ).rowcount
            == 1
        )


def cancel(conn: sqlite3.Connection, proposal_id: int) -> None:
    """It could not be applied and is still open: it waits in Review like any other (what it did
    save before failing stays marked, so the person sees it)."""
    with conn:
        conn.execute(
            "UPDATE ai_proposals SET direct = 0 WHERE id = ? AND status = 'open' AND NOT EXISTS "
            "(SELECT 1 FROM change_log WHERE proposal_id = ai_proposals.id)",
            (proposal_id,),
        )
