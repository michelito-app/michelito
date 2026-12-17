"""Live sync reconciliation: alerts against cards and statements (see `live_store`).

`reconcile` runs after alerts are stored, after a statement is stored (in a transaction of its
own, once the statement is committed) and after an undo of a provisional's log entry. It is
idempotent: if it fails, the next run does the same work. In order:

1. A held status word now in the parser's table (`STATUSES` was extended) gets its kind.
2. An approved alert on an unknown card is resolved through `cards` (by its last four digits and
   the parser's institution); if no account or more than one has that card, it stays held
   (`unknown_card`), never guessed. One dated before the account's first statement is history
   (`stale`): the statements already cover (or never will) that time.
3. A reversal alert voids the provisional it cancels: same card, currency and exact amount, dated
   from one day before the purchase up to VOID_DAYS after; ties by merchant similarity, then
   the closest date. `voided_by` marks the reversal as used (undoing the void does not redo it).
   A visible provisional gets a logged, undoable `'void'` decision; one that is in a link (a
   shared group, an exchange, an investment...) is not voided: it becomes a To review item
   instead (`live_store.reversals`), so no link is left pointing at nothing. A held alert is
   simply `'voided'`. A decline alert never voids: it is a separate failed attempt.
4. Confirmation: each provisional is looked for among the statement rows of its account (card
   debits, and bank rows in both directions, not yet claimed by another alert) in its direction
   (a sent one, `'out'`, is a debit; a received one, `'in'`, a credit), same currency and exact
   cents, dated from `DAYS_BEFORE` before to `DAYS_AFTER` after it, never a row the user said
   it is not (`excluded_fingerprint`, a comma-separated list: `excluded_rows`). Pairs are
   taken best first: merchant similarity, then the closest date, then the same plastic, then
   the oldest alert. Card alerts (and the other
   non-voucher provisionals) are matched first, over every unclaimed row; transfer vouchers
   (`live_store.VOUCHER_SOURCE`) then, only over the still unclaimed rows of the statements
   stored after the voucher was entered (`alerts.after_statement`, `migrations_v42`), in this
   run or in an earlier one whose reconcile failed or did not look for it (it was deleted, and
   the delete was undone; it was confirmed by another row, and the user said it was not that
   one). A voucher always hands its identity to its row (a row stored before it is refused
   when the voucher is entered: `stored_match`), so a row of a statement stored in an earlier
   run that already carries the user's state (`USER_STATE`: a note or category, tags, a review
   mark, a link, a group payment or expense...) is never its candidate: the voucher waits, and
   Review asks whether it was reversed (a double count in sight, not one hidden behind it).
   On a match the alert stores the row's content fingerprint. Any other provisional's row takes
   its fingerprint (`keeps_identity`: its category, notes, links, marks and log stay) only if
   the provisional was already visible and the row belongs to a statement stored in this same
   run (`new_statements`). A row stored
   earlier (the alert arrived late, or an undone reverse made a provisional visible again)
   keeps its own fingerprint: its own corrections stay with it. A
   discarded provisional is not looked for; a voided one is, and if the statement has the charge
   the void is undone (logged), it is confirmed and it becomes a To review item.

Statement rows are never deleted or rewritten once stored, so a confirmed alert stays confirmed.
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from datetime import date
from difflib import SequenceMatcher

from michelito import alerts
from michelito.alerts.common import status_kind
from michelito.analysis import categories, changelog, live_store, spending
from michelito.analysis.live_store import DAYS_AFTER, DAYS_BEFORE
from michelito.i18n import t
from michelito.parsers.common import CREDIT

VOID_DAYS = 30
_IN_CHUNK = 500  # fingerprints per `IN (...)` (well under SQLite's variable limit)
_SIMILARITY_DIGITS = 2  # rounded: tiny differences fall through to the date

_STATUS_OF_KIND = {
    "approved": "unknown_card",
    "declined": "declined",
    "reversed": "reversed",
    "unknown": "unknown_status",
}


@dataclass(frozen=True)
class Candidate:
    """A statement row an alert may be."""

    fingerprint: str
    account: str
    day: date
    amount_cents: int
    currency: str
    description: str
    last4: str | None
    order: int  # load order (a stable tie-break)
    statement_id: int = 0
    direction: str = "debit"  # the row's (`parsers.common`): "debit" or "credit"


@dataclass(frozen=True)
class Open:
    """A provisional waiting for its statement row."""

    id: int
    account: str
    day: date
    amount_cents: int
    currency: str
    merchant: str
    last4: str | None
    direction: str = "out"  # "out": sent (a debit); "in": received (a credit)
    voucher: bool = False  # a transfer voucher (only rows of later statements; see the module)
    excluded: str | None = None  # the rows the user said it is not (`excluded_rows`)
    after_statement: int = 0  # a voucher: only rows of statements with a higher id


ROW_DIRECTION = {"out": "debit", "in": CREDIT}
# The tables that hold what the user set on a row, by its fingerprint (step 4: a voucher never
# takes the identity of a row of an earlier run that has any of it). A closed list: the names go
# into the SQL.
USER_STATE = (
    "transaction_notes",
    "transaction_tags",
    "review_marks",
    "reviewed_fingerprints",
    "link_members",
    "ledger_links",
    "receipt_links",
    "installment_links",
    "loan_links",
    "salary_marks",
)


def excluded_rows(stored: str | None) -> list[str]:
    """The rows a voucher is not, from its `excluded_fingerprint` (comma-separated, oldest
    first; `vouchers.unconfirm` writes it)."""
    return [found for found in (stored or "").split(",") if found]


def similarity(alert_merchant: str, description: str) -> float:
    """How alike the alert's merchant and the statement's description are (0 to 1), on the
    cleaned text: the statement usually adds the city or a reference."""
    left, right = categories.clean(alert_merchant), categories.clean(description)
    if not left or not right:
        return 0.0
    if right.startswith(left) or left.startswith(right):
        return 1.0
    return round(SequenceMatcher(None, left, right).ratio(), _SIMILARITY_DIGITS)


def match(opens: Iterable[Open], candidates: Iterable[Candidate]) -> dict[int, Candidate]:
    """Pure matching (step 4): alert id -> the statement row it is. Each row is used once."""
    by_key: defaultdict[tuple[str, str, int], list[Candidate]] = defaultdict(list)
    for row in candidates:
        by_key[(row.account, row.currency, row.amount_cents)].append(row)
    pairs = []
    for alert in opens:
        excluded = excluded_rows(alert.excluded)
        for row in by_key.get((alert.account, alert.currency, alert.amount_cents), ()):
            if (
                row.direction != ROW_DIRECTION[alert.direction]
                or row.fingerprint in excluded
                or (alert.voucher and row.statement_id <= alert.after_statement)
            ):
                continue
            offset = (row.day - alert.day).days
            if -DAYS_BEFORE <= offset <= DAYS_AFTER:
                score = (
                    -similarity(alert.merchant, row.description),
                    abs(offset),
                    0 if alert.last4 is not None and alert.last4 == row.last4 else 1,
                    alert.day,
                    alert.id,
                    row.order,
                )
                pairs.append((score, alert.id, row))
    pairs.sort(key=lambda pair: pair[0])
    chosen: dict[int, Candidate] = {}
    used: set[str] = set()
    for _, alert_id, row in pairs:
        if alert_id in chosen or row.fingerprint in used:
            continue
        chosen[alert_id] = row
        used.add(row.fingerprint)
    return chosen


@dataclass(frozen=True)
class Reconciled:
    resolved: int = 0
    voided: int = 0
    confirmed: int = 0


def reconcile(
    conn: sqlite3.Connection, now: str, new_statements: Collection[int] = ()
) -> Reconciled:
    """Steps 1 to 4 (see the module), in the caller's transaction. `new_statements`: the ids of
    the statements stored in this run (the only rows a provisional may hand its identity to)."""
    visible = {
        int(row[0]) for row in conn.execute("SELECT id FROM alerts WHERE status = 'provisional'")
    }
    if not visible and conn.execute("SELECT 1 FROM alerts LIMIT 1").fetchone() is None:
        return Reconciled()
    _restatus(conn, now)
    resolved = _resolve_cards(conn, now)
    voided = _void(conn, now)
    confirmed = _confirm(conn, visible, frozenset(new_statements), now)
    return Reconciled(resolved, voided, confirmed)


def _restatus(conn: sqlite3.Connection, now: str) -> None:
    rows = conn.execute(
        "SELECT id, parser, bank_status FROM alerts WHERE status = 'unknown_status'"
    ).fetchall()
    for alert_id, name, bank_status in rows:
        parser = alerts.by_name(name)
        if parser is None or bank_status is None:
            continue
        kind = status_kind(bank_status, parser.STATUSES)
        if kind != "unknown":
            conn.execute(
                "UPDATE alerts SET status = ?, updated_at = ? WHERE id = ?",
                (_STATUS_OF_KIND[kind], now, alert_id),
            )


def _resolve_cards(conn: sqlite3.Connection, now: str) -> int:
    rows = conn.execute(
        "SELECT id, parser, last4, day FROM alerts WHERE status = 'unknown_card'"
    ).fetchall()
    resolved = 0
    for alert_id, name, last4, day in rows:
        parser = alerts.by_name(name)
        if parser is None:
            continue
        accounts = conn.execute(
            "SELECT DISTINCT a.key FROM cards c JOIN accounts a ON a.id = c.account_id "
            "WHERE c.last4 = ? AND a.institution = ? AND a.kind = 'credit_card'",
            (last4, parser.INSTITUTION),
        ).fetchall()
        if len(accounts) != 1:
            continue
        key = str(accounts[0][0])
        first = conn.execute(
            "SELECT MIN(COALESCE(s.period_start, s.period_end)) FROM statements s "
            "JOIN accounts a ON a.id = s.account_id WHERE a.key = ?",
            (key,),
        ).fetchone()[0]
        status = "stale" if first is not None and day < first else "provisional"
        conn.execute(
            "UPDATE alerts SET status = ?, account_key = ?, updated_at = ? WHERE id = ?",
            (status, key, now, alert_id),
        )
        resolved += 1
    return resolved


def _void(conn: sqlite3.Connection, now: str) -> int:
    cancels = conn.execute(
        "SELECT r.id, r.last4, r.currency, r.amount_cents, r.day, r.merchant FROM alerts r "
        "WHERE r.status = 'reversed' "
        "AND NOT EXISTS (SELECT 1 FROM alerts t WHERE t.voided_by = r.id) ORDER BY r.day, r.id"
    ).fetchall()
    voided = 0
    for cancel_id, last4, currency, amount, day, merchant in cancels:
        targets = conn.execute(
            "SELECT id, day, merchant, status FROM alerts WHERE status IN "
            "('provisional', 'unknown_card', 'unknown_status') AND voided_by IS NULL "
            "AND last4 = ? AND currency = ? AND amount_cents = ? AND id != ?",
            (last4, currency, amount, cancel_id),
        ).fetchall()
        when = date.fromisoformat(day)
        fitting = [
            (
                -similarity(row[2], merchant),
                abs((when - date.fromisoformat(row[1])).days),
                row[0],
                row[2],
                row[3],
            )
            for row in targets
            if -DAYS_BEFORE <= (when - date.fromisoformat(row[1])).days <= VOID_DAYS
        ]
        if not fitting:
            continue
        _, _, target, target_merchant, target_status = min(fitting)
        # `voided_by` marks the cancelling alert as used: an undo of the void does not redo it.
        conn.execute(
            "UPDATE alerts SET voided_by = ?, updated_at = ? WHERE id = ?",
            (cancel_id, now, target),
        )
        if target_status == "provisional":
            if not live_store.is_linked(conn, live_store.fingerprint(target)):
                _log_void(conn, target, target_merchant, now)
            # Linked: not voided, it is a To review item (`live_store.reversals`).
        else:  # held: never was a transaction
            conn.execute("UPDATE alerts SET status = 'voided' WHERE id = ?", (target,))
        voided += 1
    return voided


def _log_void(
    conn: sqlite3.Connection,
    target: int,
    merchant: str,
    now: str,
    *,
    undo: bool = False,
    voucher: bool = False,
) -> None:
    """A visible provisional is cancelled with a `'void'` decision in the change log (or, with
    `undo`, the decision is removed because the statement has the charge), so the user sees it
    in the transaction's history and can undo it. Undoing a reversed voucher's void also brings
    back its group payment (`vouchers.restore_payment`), in the same entry. The undo names who
    reversed it (`alerts.user_reversed`, which it leaves as that origin: `live_store.reversals`)."""
    mark = live_store.fingerprint(target)
    pending, voided = t("web.provisional.pending"), t("web.provisional.voided")
    if undo and _user_reversed(conn, target):
        voided = t("web.provisional.reversed")
    with changelog.track(
        conn,
        "provisional",
        "transaction",
        mark,
        merchant,
        before=voided if undo else pending,
        after=pending if undo else voided,
        merchant=merchant,
        fingerprints=[mark],
    ):
        if undo and voucher:
            from michelito.analysis import vouchers  # noqa: PLC0415 (it imports this module)

            vouchers.restore_payment(conn, mark)
        live_store.decide(conn, mark, None if undo else "void", now)


def _user_reversed(conn: sqlite3.Connection, target: int) -> bool:
    found = conn.execute("SELECT user_reversed FROM alerts WHERE id = ?", (target,)).fetchone()
    return found is not None and bool(found[0])


_OPENS = """
SELECT al.id, al.account_key, al.day, al.amount_cents, al.currency, al.merchant, al.last4,
       al.direction, al.source, al.excluded_fingerprint, al.after_statement
FROM alerts al
LEFT JOIN provisional_decisions d ON d.fingerprint = 'alert-' || al.id AND d.decision = 'discard'
WHERE al.status = 'provisional' AND d.fingerprint IS NULL
"""


def _open(row: sqlite3.Row) -> Open:
    return Open(
        id=row[0],
        account=row[1],
        day=date.fromisoformat(row[2]),
        amount_cents=row[3],
        currency=row[4],
        merchant=row[5],
        last4=row[6],
        direction=row[7],
        voucher=row[8] == live_store.VOUCHER_SOURCE,
        excluded=row[9],
        after_statement=row[10],
    )


def _claimed(conn: sqlite3.Connection) -> set[str]:
    return {
        str(row[0])
        for row in conn.execute(
            "SELECT statement_fingerprint FROM alerts WHERE statement_fingerprint IS NOT NULL"
        )
    }


def _plastics(conn: sqlite3.Connection) -> dict[int, str | None]:
    return {
        int(row[0]): row[1]
        for row in conn.execute(
            "SELECT s.id, c.last4 FROM statements s LEFT JOIN cards c ON c.id = s.card_id"
        )
    }


def _candidate(row: sqlite3.Row, fp: str, order: int, plastics: dict[int, str | None]) -> Candidate:
    return Candidate(
        fingerprint=fp,
        account=row["account"],
        day=date.fromisoformat(row["transacted_on"]),
        amount_cents=row["amount_cents"],
        currency=row["currency"],
        description=row["description"],
        last4=plastics.get(row["statement_id"]),
        order=order,
        statement_id=int(row["statement_id"]),
        direction=row["direction"],
    )


def unclaimed_rows(conn: sqlite3.Connection) -> list[Candidate]:
    """The statement rows no alert claimed yet: card debits and bank rows (both directions)."""
    claimed = _claimed(conn)
    plastics = _plastics(conn)
    cards = [item for item in spending.card_fingerprints(conn) if item[0]["direction"] == "debit"]
    rows = [*cards, *spending.bank_fingerprints(conn)]
    return [
        _candidate(row, fp, order, plastics)
        for order, (row, fp) in enumerate(rows)
        if fp not in claimed
    ]


def unclaimed_between(
    conn: sqlite3.Connection, windows: Mapping[str, tuple[date, date]]
) -> list[Candidate]:
    """`unclaimed_rows` of some accounts only, each between two dates (account key -> first and
    last day, inclusive): the same rows and fingerprints, without reading the others."""
    claimed = _claimed(conn)
    plastics = _plastics(conn)
    found: list[Candidate] = []
    for account, (first, last) in sorted(windows.items()):
        for row, fp in spending.window_fingerprints(conn, account, first, last):
            card_credit = row["kind"] == "credit_card" and row["direction"] != "debit"
            if fp not in claimed and not card_credit:
                found.append(_candidate(row, fp, len(found), plastics))
    return found


def with_user_state(conn: sqlite3.Connection, among: Collection[str] | None = None) -> set[str]:
    """The fingerprints that carry something the user set (`USER_STATE`); with `among`, only
    those of them (the tables are read for those fingerprints alone)."""
    present = {
        str(row[0]) for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    }
    wanted = None if among is None else sorted(set(among))
    if wanted is not None and not wanted:
        return set()
    found: set[str] = set()
    for table in USER_STATE:
        if table not in present:
            continue
        if wanted is None:
            found.update(str(row[0]) for row in conn.execute(f"SELECT fingerprint FROM {table}"))  # noqa: S608
            continue
        for start in range(0, len(wanted), _IN_CHUNK):
            chunk = wanted[start : start + _IN_CHUNK]
            marks = ", ".join("?" * len(chunk))
            query = f"SELECT fingerprint FROM {table} WHERE fingerprint IN ({marks})"  # noqa: S608
            found.update(str(row[0]) for row in conn.execute(query, chunk))
    return found


def open_provisionals(conn: sqlite3.Connection) -> list[Open]:
    """The provisionals not discarded (voided and kept ones too), as `match` takes them."""
    return [_open(row) for row in conn.execute(_OPENS)]


def stored_match(conn: sqlite3.Connection, open_: Open) -> str | None:
    """The fingerprint of the unclaimed stored row of the open's account that `match` would pick
    for it now (any statement, stored in this run or earlier), or None."""
    rows = [row for row in unclaimed_rows(conn) if row.account == open_.account]
    found = match([open_], rows).get(open_.id)
    return None if found is None else found.fingerprint


def _found(
    conn: sqlite3.Connection, opens: list[Open], new_statements: frozenset[int]
) -> dict[int, Candidate]:
    """Each open's row (by alert id): card alerts and the other provisionals first, then the
    vouchers (see the module)."""
    candidates = unclaimed_rows(conn)
    # Card alerts (and other provisionals) first, over every unclaimed row; vouchers then, only
    # over the still unclaimed rows of the statements stored after each one (`match`).
    found = match((o for o in opens if not o.voucher), candidates)
    used = {row.fingerprint for row in found.values()}
    kept = with_user_state(conn)
    left = [
        row
        for row in candidates
        if row.fingerprint not in used
        and (row.statement_id in new_statements or row.fingerprint not in kept)
    ]
    return found | match((o for o in opens if o.voucher), left)


def confirm_voucher(conn: sqlite3.Connection, mark: str, now: str) -> bool:
    """Step 4 for that one provisional voucher alone, in the caller's transaction (and its
    `changelog.track`, so an undo of "not this transaction" also undoes the row it took
    next): whether a row confirmed it. The other provisionals wait for `reconcile`."""
    alert_id = live_store.alert_id(mark)
    opens = open_provisionals(conn)
    if alert_id is None or not any(o.id == alert_id and o.voucher for o in opens):
        return False
    row = _found(conn, opens, frozenset()).get(alert_id)
    if row is None:
        return False
    conn.execute(
        "UPDATE alerts SET status = 'confirmed', statement_fingerprint = ?, keeps_identity = 1, "
        "updated_at = ? WHERE id = ?",
        (row.fingerprint, now, alert_id),
    )
    return True


def _confirm(
    conn: sqlite3.Connection, visible: set[int], new_statements: frozenset[int], now: str
) -> int:
    opens = open_provisionals(conn)
    if not opens:
        return 0
    found = _found(conn, opens, new_statements)
    decisions = live_store.decisions(conn)
    merchants = {alert.id: alert.merchant for alert in opens}
    voucher_ids = {alert.id for alert in opens if alert.voucher}
    for alert_id, row in found.items():
        if decisions.get(live_store.fingerprint(alert_id)) == "void":
            # Reversed (by the bank or the user) but the statement has the charge: the void is
            # undone, and a voucher's group payment the reverse took away comes back with it.
            voucher = alert_id in voucher_ids
            _log_void(conn, alert_id, merchants[alert_id], now, undo=True, voucher=voucher)
        keeps = alert_id in voucher_ids or (
            alert_id in visible and row.statement_id in new_statements
        )
        conn.execute(
            "UPDATE alerts SET status = 'confirmed', statement_fingerprint = ?, "
            "keeps_identity = ?, updated_at = ? WHERE id = ?",
            (row.fingerprint, 1 if keeps else 0, now, alert_id),
        )
    return len(found)
