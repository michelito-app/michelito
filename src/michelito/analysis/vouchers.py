"""Transfer vouchers: a sent or received bank transfer the user records from its voucher before
the statement brings it (see `.superpowers/sdd/transfer-vouchers.md`).

A voucher is one more provisional (`live_store`): an `alerts` row with `source = 'voucher'`,
`status = 'provisional'` and `keeps_identity = 1`, so it counts at once and, when a statement
stored later confirms it (`live_match`), hands its identity (note, category) to the row. The
counterparty is the row's `merchant` (what `live_match.similarity` compares); the concept is the
transaction's note (`corrections.set_note` on `alert-<id>`), so it moves with the identity.

- `check` enforces the rules (`VoucherError`, with a `code`): a bank account that has the
  currency (and, between own accounts, a second one that has it too), the amount and day
  limits, plain text, a category that fits the direction and a group only with a person and
  without a category.
- A transfer between the user's own accounts (`mode="own"`) is two vouchers, the pair: out of
  `account` and into `to_account`, with the same day, amount, currency and reference,
  `pair_id` = the out leg's id on both, each named after the other account and both in the
  own-transfer category (they count as neither spending nor income). Each leg confirms against
  its own account's statement; an edit or a delete of either leg acts on both.
- With a person and a group (`contact_id`, `group_id`), a sent or received voucher is also that
  person's payment in the group (`ledger_store.add_payment`, linked to the voucher's
  fingerprint, so it moves to the statement row with the identity); edits keep it in step and
  a delete removes it. `group_hint` suggests the group.
- `create`, `update`, `delete` and `unconfirm` write inside the caller's `changelog.track` and
  transaction. They refuse (`Conflict`) a reference already recorded on that account, a voucher
  whose row a stored statement already has (it would be confirmed without its identity), and
  editing or deleting one that is no longer provisional or (delete) that is in a link.
- `unconfirm` (the "not this transaction" action) undoes a wrong confirmation: the voucher is
  provisional again and never matches that row (nor the ones it was told before); the caller
  reconciles, so it may be confirmed at once by another row of a stored statement.

A voucher remembers the last statement stored when it was entered (`alerts.after_statement`,
`migrations_v42`) and only matches rows of later ones (`live_match`). After `create`, `update`
and `delete` the caller reconciles (`live_match.reconcile`), as for every provisional write; it
cannot confirm the voucher just written, since a stored row that would is refused.
"""

from __future__ import annotations

import sqlite3
import unicodedata
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal, get_args

from michelito.analysis import (
    accounts,
    catalog,
    categories,
    changelog,
    corrections,
    ledger,
    ledger_store,
    live_match,
    live_store,
    rates,
)
from michelito.i18n import t
from michelito.migrations_v29 import AMOUNT_MAX_CENTS
from michelito.migrations_v41 import REFERENCE_MAX

Mode = Literal["out", "in", "own"]
Direction = Literal["out", "in"]
ConflictCode = Literal[
    "duplicate_reference", "in_statement", "confirmed", "not_confirmed", "linked"
]

COUNTERPARTY_MAX = 80
EXCLUDED_MAX = 128  # `migrations_v41`: the length CHECK of `alerts.excluded_fingerprint`
FUTURE_DAYS = 1  # `web.imports.FUTURE_DAYS`: a day may be this far ahead of today (time zones)
OLDEST_DAYS = 120  # `web.imports.PROVISIONAL_DAYS`: an older transfer belongs in a statement
Currency = Literal["DOP", "USD"]
CURRENCIES: tuple[str, ...] = get_args(Currency)
MODES: tuple[str, ...] = get_args(Mode)
# The category kinds that fit each direction.
_KINDS = {"out": ("expense", "transfer"), "in": ("income", "transfer")}
_DEFAULT_NAME = {"out": "web.vouchers.sent", "in": "web.vouchers.received"}
# Rows of other tables keyed by the voucher's fingerprint that go (and come back on undo) with it.
_OWN_ROWS = ("transaction_notes", "provisional_decisions", "transaction_tags", "review_marks")
# The limits a refusal's message names (its placeholders).
_LIMITS: dict[str, dict[str, int]] = {
    "day": {"days": OLDEST_DAYS},
    "counterparty": {"max": COUNTERPARTY_MAX},
    "reference": {"max": REFERENCE_MAX},
    "note": {"max": corrections.NOTE_MAX},
}


class VoucherError(ValueError):
    """The voucher breaks a rule (422); `code` says which."""

    def __init__(self, code: str) -> None:
        super().__init__(t(f"web.vouchers.{code}", **_LIMITS.get(code, {})))
        self.code = code


class Conflict(Exception):  # noqa: N818 (the API's name for a 409)
    """It clashes with what is stored (409); `existing`: the fingerprint it clashes with."""

    def __init__(self, code: ConflictCode, existing: str | None = None) -> None:
        super().__init__(t(f"web.vouchers.{code}"))
        self.code: ConflictCode = code
        self.existing = existing


class Unknown(LookupError):  # noqa: N818
    """The fingerprint is not a voucher (404)."""

    def __init__(self) -> None:
        super().__init__(t("web.vouchers.unknown"))


@dataclass(frozen=True)
class Draft:
    mode: Mode
    account: str
    day: date
    amount_cents: int
    currency: str
    to_account: str | None = None  # the account an own transfer goes into (only for "own")
    counterparty: str = ""
    reference: str | None = None
    note: str | None = None
    category_id: int | None = None
    contact_id: int | None = None
    group_id: int | None = None


@dataclass(frozen=True)
class Patch:
    """What an edit changes (None: unchanged; `reference=""` clears it). For an own transfer,
    `account` is the out leg's and `to_account` the in leg's, whichever leg is edited."""

    account: str | None = None
    to_account: str | None = None
    day: date | None = None
    amount_cents: int | None = None
    currency: str | None = None
    counterparty: str | None = None
    reference: str | None = None


@dataclass(frozen=True)
class Stored:
    """A voucher as stored."""

    id: int
    account: str
    day: date
    amount_cents: int
    currency: str
    merchant: str
    direction: Direction
    reference: str | None
    status: str
    excluded: str | None
    pair_id: int | None = None

    @property
    def fingerprint(self) -> str:
        return live_store.fingerprint(self.id)

    @property
    def counterparty(self) -> str:
        """The merchant, or "" when it is the direction's default name."""
        return "" if self.merchant == t(_DEFAULT_NAME[self.direction]) else self.merchant


@dataclass(frozen=True)
class VoucherTag:
    """What a transactions row shows of the voucher behind it: its mode, whether a statement
    confirmed it, the other leg's fingerprint (own transfer), its reference, the counterparty
    ("" when it is the direction's default name) and the account labels (`other_account_label`:
    the other leg's account, only for an own transfer)."""

    mode: Mode
    state: Literal["open", "confirmed"]
    pair: str | None
    reference: str | None
    counterparty: str
    account_label: str
    other_account_label: str | None


@dataclass(frozen=True)
class GroupHint:
    """The group a voucher with that person most likely settles, and what is open in it."""

    group_id: int
    name: str
    owed_cents: int
    currency: str


@dataclass(frozen=True)
class _Leg:
    """One alert row of a draft: a single voucher, or one side of an own transfer."""

    account: str
    direction: Direction
    merchant: str
    id: int = 0  # 0: not stored yet
    excluded: str | None = None


@dataclass(frozen=True)
class BankAccount:
    key: str
    label: str
    kind: str
    currencies: tuple[str, ...]


def normalize_reference(text: str | None) -> str | None:
    """Stripped, without inner whitespace and upper-case; empty is None."""
    clean = "".join((text or "").split()).upper()
    if not clean:
        return None
    if len(clean) > REFERENCE_MAX:
        raise VoucherError("reference")
    return clean


def _plain(text: str) -> str:
    """Visible text only (no control or format characters), single spaces."""
    kept = "".join(
        " " if unicodedata.category(c) == "Cc" else c
        for c in text
        if unicodedata.category(c) not in ("Cf", "Co", "Cs")
    )
    return " ".join(kept.split())


def currencies(conn: sqlite3.Connection, key: str) -> tuple[str, ...]:
    """The currencies of the account's statements; both when it has none yet."""
    rows = conn.execute(
        "SELECT DISTINCT s.currency FROM statements s JOIN accounts a ON a.id = s.account_id "
        "WHERE a.key = ?",
        (key,),
    )
    found = {str(row[0]) for row in rows}
    return tuple(c for c in CURRENCIES if c in found) or CURRENCIES


def bank_accounts(conn: sqlite3.Connection) -> list[BankAccount]:
    """The accounts a voucher can be recorded on (savings and checking), with their currencies."""
    return [
        BankAccount(info.key, info.label, info.kind, currencies(conn, info.key))
        for info in accounts.account_infos(conn)
        if info.kind in accounts.BANK_KINDS
    ]


def check(
    conn: sqlite3.Connection, draft: Draft, today: date, *, day_changed: bool = True
) -> Draft:
    """The draft cleaned (plain counterparty, normalized reference, stripped note), or
    `VoucherError` with the first rule it breaks. `day_changed=False` (an edit that keeps the
    day) skips the day window: a voucher already stored may be older than it by now."""
    if draft.mode not in MODES:
        raise VoucherError("mode")
    _check_bank(conn, draft.account)
    if draft.currency not in currencies(conn, draft.account):
        raise VoucherError("currency")
    if draft.mode == "own":
        _check_pair(conn, draft)
    elif draft.to_account is not None:
        raise VoucherError("to_account")
    if not 1 <= draft.amount_cents <= AMOUNT_MAX_CENTS:
        raise VoucherError("amount")
    oldest, latest = today - timedelta(days=OLDEST_DAYS), today + timedelta(days=FUTURE_DAYS)
    if day_changed and not oldest <= draft.day <= latest:
        raise VoucherError("day")
    counterparty = _plain(draft.counterparty)
    if len(counterparty) > COUNTERPARTY_MAX:
        raise VoucherError("counterparty")
    reference = normalize_reference(draft.reference)
    note = (draft.note or "").strip()
    if len(note) > corrections.NOTE_MAX:
        raise VoucherError("note")
    if draft.category_id is not None:
        _check_category(conn, draft.category_id, draft.mode)
    if draft.group_id is not None:
        _check_group(conn, draft)
    return replace(draft, counterparty=counterparty, reference=reference, note=note or None)


def _check_bank(conn: sqlite3.Connection, key: str) -> None:
    row = conn.execute("SELECT kind FROM accounts WHERE key = ?", (key,)).fetchone()
    if row is None or row[0] not in accounts.BANK_KINDS:
        raise VoucherError("account")


def _check_pair(conn: sqlite3.Connection, draft: Draft) -> None:
    """An own transfer: a second bank account, other than the first, with the currency; no
    category (it gets the own-transfer one) and no person."""
    if draft.to_account is None or draft.to_account == draft.account:
        raise VoucherError("same_account")
    _check_bank(conn, draft.to_account)
    if draft.currency not in currencies(conn, draft.to_account):
        raise VoucherError("pair_currency")
    if draft.category_id is not None:
        raise VoucherError("category")
    if draft.contact_id is not None or draft.group_id is not None:
        raise VoucherError("own_person")


def _check_group(conn: sqlite3.Connection, draft: Draft) -> None:
    """A group needs a person (not the user), both existing, and no category of its own."""
    if draft.contact_id is None:
        raise VoucherError("group_needs_person")
    if draft.category_id is not None:
        raise VoucherError("group")
    group = conn.execute("SELECT 1 FROM ledger_groups WHERE id = ?", (draft.group_id,)).fetchone()
    person = conn.execute(
        "SELECT 1 FROM contacts WHERE id = ? AND is_me = 0", (draft.contact_id,)
    ).fetchone()
    if group is None or person is None:
        raise VoucherError("group_unknown")


def _check_category(conn: sqlite3.Connection, category_id: int, mode: str) -> None:
    category = catalog.load(conn).by_id(category_id)
    if category is None or category.kind not in _KINDS.get(mode, ()):
        raise VoucherError("category")
    try:
        catalog.check_choosable(category)
    except catalog.CategoryError:
        raise VoucherError("category") from None


def find(conn: sqlite3.Connection, mark: str) -> Stored | None:
    """The voucher with that fingerprint, or None (not an alert, or not a voucher)."""
    alert_id = live_store.alert_id(mark)
    if alert_id is None:
        return None
    row = conn.execute(
        "SELECT id, account_key, day, amount_cents, currency, merchant, direction, reference, "
        "status, excluded_fingerprint, pair_id FROM alerts WHERE id = ? AND source = ?",
        (alert_id, live_store.VOUCHER_SOURCE),
    ).fetchone()
    if row is None:
        return None
    return Stored(
        id=int(row[0]),
        account=str(row[1]),
        day=date.fromisoformat(row[2]),
        amount_cents=int(row[3]),
        currency=str(row[4]),
        merchant=str(row[5]),
        direction=row[6],
        reference=row[7],
        status=str(row[8]),
        excluded=row[9],
        pair_id=row[10],
    )


def tags(conn: sqlite3.Connection) -> dict[str, VoucherTag]:
    """Every voucher's tag, keyed by the fingerprint the flow shows it with: `alert-<id>` while
    it is open and once confirmed with its identity (`keeps_identity`). One confirmed without
    it (after "not this transaction") is the statement's row alone, so it has none."""
    rows = conn.execute(
        "SELECT id, account_key, merchant, direction, reference, status, keeps_identity, pair_id "
        "FROM alerts WHERE source = ? AND status IN ('provisional', 'confirmed')",
        (live_store.VOUCHER_SOURCE,),
    ).fetchall()
    legs: dict[int, list[tuple[int, str]]] = {}
    for row in rows:
        if row[7] is not None:
            legs.setdefault(int(row[7]), []).append((int(row[0]), str(row[1])))
    labels = {info.key: info.label for info in accounts.account_infos(conn)}
    found = {}
    for alert, account, merchant, direction, reference, status, keeps, pair_id in rows:
        if status == "confirmed" and not keeps:
            continue
        pair = legs.get(pair_id, []) if pair_id is not None else []
        other = next((leg for leg in pair if leg[0] != alert), None)
        default = t(_DEFAULT_NAME[direction])
        found[live_store.fingerprint(int(alert))] = VoucherTag(
            mode="own" if pair_id is not None else direction,
            state="open" if status == "provisional" else "confirmed",
            pair=None if other is None else live_store.fingerprint(other[0]),
            reference=reference,
            counterparty="" if pair_id is not None or merchant == default else str(merchant),
            account_label=accounts.account_label(labels, str(account)),
            other_account_label=None if other is None else accounts.account_label(labels, other[1]),
        )
    return found


def subject(conn: sqlite3.Connection, mark: str) -> str:
    """What the change log names the voucher by: its counterparty, or its account's label."""
    found = find(conn, mark)
    if found is None:
        return mark
    if found.counterparty:
        return found.counterparty
    labels = {info.key: info.label for info in accounts.account_infos(conn)}
    return accounts.account_label(labels, found.account)


def _merchant(draft: Draft) -> str:
    return draft.counterparty or t(_DEFAULT_NAME[draft.mode])


def _legs(conn: sqlite3.Connection, draft: Draft, stored: Sequence[Stored] = ()) -> list[_Leg]:
    """The alert rows a clean draft is: one, or the out and in legs of an own transfer, each
    named after the other account. `stored`: the rows they already are (same order)."""
    if draft.mode == "own" and draft.to_account is not None:
        labels = {info.key: info.label for info in accounts.account_infos(conn)}
        legs = [
            _Leg(draft.account, "out", accounts.account_label(labels, draft.to_account)),
            _Leg(draft.to_account, "in", accounts.account_label(labels, draft.account)),
        ]
    else:
        direction: Direction = "in" if draft.mode == "in" else "out"
        legs = [_Leg(draft.account, direction, _merchant(draft))]
    if not stored:
        return legs
    return [
        replace(leg, id=found.id, excluded=found.excluded)
        for leg, found in zip(legs, stored, strict=True)
    ]


def _refuse_duplicate(
    conn: sqlite3.Connection, account: str, reference: str | None, own_ids: Sequence[int]
) -> None:
    """Another voucher (not one of `own_ids`, the legs being edited) has that reference there."""
    if reference is None:
        return
    ids = list(own_ids) or [0]
    row = conn.execute(
        "SELECT id FROM alerts WHERE account_key = ? AND reference = ? AND id NOT IN ({})".format(
            ", ".join("?" * len(ids))
        ),
        (account, reference, *ids),
    ).fetchone()
    if row is not None:
        raise Conflict("duplicate_reference", live_store.fingerprint(int(row[0])))


def _refuse_stored(conn: sqlite3.Connection, draft: Draft, leg: _Leg) -> None:
    """A stored statement row would confirm it: refused. Every stored row counts, so the voucher
    only ever matches rows of statements stored after it (`after_statement`), where it hands
    over its identity, and never one the user may already have edited as a row of its own."""
    open_ = live_match.Open(
        id=leg.id,
        account=leg.account,
        day=draft.day,
        amount_cents=draft.amount_cents,
        currency=draft.currency,
        merchant=leg.merchant,
        last4=None,
        direction=leg.direction,
        voucher=True,
        excluded=leg.excluded,
    )
    found = live_match.stored_match(conn, open_)
    if found is not None:
        raise Conflict("in_statement", found)


def _refuse_clashes(
    conn: sqlite3.Connection, draft: Draft, legs: Sequence[_Leg], *, swap: bool = False
) -> None:
    """`swap`: the legs trade roles and each row stays on its account, so the pair's other
    leg is no clash. Otherwise only the leg itself is: a leg moving onto the account the other
    leg holds now would break the unique reference while it is written (a 409, not a 500)."""
    together = [leg.id for leg in legs if leg.id]
    for leg in legs:
        own_ids = together if swap else [leg.id] if leg.id else []
        _refuse_duplicate(conn, leg.account, draft.reference, own_ids)
        _refuse_stored(conn, draft, leg)


def refuse_clashes(conn: sqlite3.Connection, draft: Draft) -> None:
    """`Conflict` if a new voucher from this clean draft (`check`'s answer) clashes with what is
    stored, as `create` would refuse it; reads only (a proposal's preview)."""
    _refuse_clashes(conn, draft, _legs(conn, draft))


def _insert(conn: sqlite3.Connection, draft: Draft, leg: _Leg, now: str) -> int:
    cursor = conn.execute(
        "INSERT INTO alerts (message_id, source, parser, received_at, status, account_key, day, "
        "amount_cents, currency, merchant, keeps_identity, direction, reference, after_statement, "
        "created_at, updated_at) VALUES (?, ?, ?, ?, 'provisional', ?, ?, ?, ?, ?, 1, ?, ?, "
        "(SELECT COALESCE(MAX(id), 0) FROM statements), ?, ?)",
        (
            f"voucher-{uuid.uuid4().hex}",
            live_store.VOUCHER_SOURCE,
            live_store.VOUCHER_SOURCE,
            now,
            leg.account,
            draft.day.isoformat(),
            draft.amount_cents,
            draft.currency,
            leg.merchant,
            leg.direction,
            draft.reference,
            now,
            now,
        ),
    )
    return int(cursor.lastrowid or 0)


def create(conn: sqlite3.Connection, draft: Draft, today: date, now: str) -> tuple[str, ...]:
    """Store the voucher (both legs of an own transfer), its note and category and, with a
    group, the person's payment; its fingerprints (out leg first)."""
    clean = check(conn, draft, today)
    legs = _legs(conn, clean)
    _refuse_clashes(conn, clean, legs)
    # The in leg is written first: the change log undoes the rows in the order it first saw
    # them, so undoing this removes the in leg (which points at the out leg) first.
    ids = [_insert(conn, clean, leg, now) for leg in reversed(legs)][::-1]
    if len(ids) > 1:
        conn.execute("UPDATE alerts SET pair_id = ? WHERE id IN (?, ?)", (ids[0], *ids))
    marks = tuple(live_store.fingerprint(found) for found in ids)
    category = clean.category_id
    if clean.mode == "own":
        try:
            category = catalog.resolve_ref(conn, categories.OWN_TRANSFER)
        except catalog.CategoryError:  # the own-transfer category is missing: never uncategorized
            raise VoucherError("category") from None
    for mark in marks:
        if clean.note is not None:
            corrections.set_note(conn, mark, clean.note)
        if category is not None:
            corrections.set_transaction_category(conn, mark, category)
    if clean.group_id is not None and clean.contact_id is not None:
        _add_payment(conn, clean, clean.group_id, clean.contact_id, marks[0])
    return marks


def _add_payment(
    conn: sqlite3.Connection, draft: Draft, group_id: int, contact_id: int, mark: str
) -> None:
    """The person's payment in the group: received from them, or sent to them."""
    me = ledger_store.ensure_me(conn)
    received = draft.mode == "in"
    ledger_store.add_payment(
        conn,
        group_id,
        from_contact=contact_id if received else me,
        to_contact=me if received else contact_id,
        amount=Decimal(draft.amount_cents).scaleb(-2),
        currency=draft.currency,
        day=draft.day,
        fingerprint=mark,
    )


def _payment_id(conn: sqlite3.Connection, mark: str) -> int | None:
    row = conn.execute(
        "SELECT payment_id FROM ledger_links WHERE fingerprint = ? AND payment_id IS NOT NULL",
        (mark,),
    ).fetchone()
    return None if row is None else int(row[0])


def _provisional(conn: sqlite3.Connection, mark: str) -> list[Stored]:
    """The voucher's rows (both legs of an own transfer, out first), all still provisional."""
    found = find(conn, mark)
    if found is None:
        raise Unknown()
    legs = [found]
    if found.pair_id is not None:
        ids = conn.execute(
            "SELECT id FROM alerts WHERE pair_id = ? ORDER BY direction = 'in', id",
            (found.pair_id,),
        )
        legs = [
            leg
            for row in ids.fetchall()
            if (leg := find(conn, live_store.fingerprint(int(row[0]))))
        ]
    if any(leg.status != "provisional" for leg in legs):
        raise Conflict("confirmed")
    return legs


def update(
    conn: sqlite3.Connection, mark: str, patch: Patch, today: date, now: str
) -> tuple[str, ...]:
    """Change the voucher's account, day, amount, currency, counterparty or reference (the mode
    is not editable; an own transfer changes on both legs, and swapping its two accounts makes
    the rows trade roles); its fingerprints (out leg first). The person's payment in a group
    follows the amount, day and currency."""
    stored = _provisional(conn, mark)
    first = stored[0]
    if len(stored) > 1:
        draft = Draft(
            mode="own",
            account=first.account if patch.account is None else patch.account,
            to_account=stored[1].account if patch.to_account is None else patch.to_account,
            day=first.day if patch.day is None else patch.day,
            amount_cents=first.amount_cents if patch.amount_cents is None else patch.amount_cents,
            currency=first.currency if patch.currency is None else patch.currency,
            reference=first.reference if patch.reference is None else patch.reference,
        )
    else:
        draft = Draft(
            mode=first.direction,
            account=first.account if patch.account is None else patch.account,
            to_account=patch.to_account,
            day=first.day if patch.day is None else patch.day,
            amount_cents=first.amount_cents if patch.amount_cents is None else patch.amount_cents,
            currency=first.currency if patch.currency is None else patch.currency,
            counterparty=first.counterparty if patch.counterparty is None else patch.counterparty,
            reference=first.reference if patch.reference is None else patch.reference,
        )
    day_changed = patch.day is not None and patch.day != first.day
    clean = check(conn, draft, today, day_changed=day_changed)
    swap = len(stored) > 1 and (clean.account, clean.to_account) == (
        stored[1].account,
        stored[0].account,
    )
    if swap:
        # A swap of the two accounts: each row stays on its account (its reference stays unique
        # there, also while an undo puts it back) and the rows trade roles instead.
        stored = [stored[1], stored[0]]
    legs = _legs(conn, clean, stored)
    _refuse_clashes(conn, clean, legs, swap=swap)
    pair_id = legs[0].id if len(legs) > 1 else None
    for leg in legs:
        conn.execute(
            "UPDATE alerts SET account_key = ?, direction = ?, day = ?, amount_cents = ?, "
            "currency = ?, merchant = ?, reference = ?, pair_id = ?, updated_at = ? WHERE id = ?",
            (
                leg.account,
                leg.direction,
                clean.day.isoformat(),
                clean.amount_cents,
                clean.currency,
                leg.merchant,
                clean.reference,
                pair_id,
                now,
                leg.id,
            ),
        )
        payment = _payment_id(conn, live_store.fingerprint(leg.id))
        if payment is not None:
            ledger_store.update_payment(
                conn,
                payment,
                amount=Decimal(clean.amount_cents).scaleb(-2),
                day=clean.day,
                currency=clean.currency,
            )
    return tuple(live_store.fingerprint(leg.id) for leg in legs)


def delete(conn: sqlite3.Connection, mark: str) -> tuple[str, ...]:
    """Remove the voucher (both legs of an own transfer), the person's payment in a group and
    what hangs on its fingerprint (note, category, decision, tags, review marks), all back on
    undo; its fingerprints."""
    stored = _provisional(conn, mark)
    marks = tuple(leg.fingerprint for leg in stored)
    if any(linked(conn, found) for found in marks):
        raise Conflict("linked")
    for found in marks:
        drop_payment(conn, found)
        for table in _OWN_ROWS:  # a closed list: the name goes into the SQL
            conn.execute(f"DELETE FROM {table} WHERE fingerprint = ?", (found,))
    if len(stored) > 1:
        # The out leg is touched first, so an undo puts it back before the in leg that points
        # at it (the change log restores rows in the order it first saw them); the in leg is
        # deleted first for the same reason.
        conn.execute("UPDATE alerts SET pair_id = NULL WHERE id = ?", (stored[0].id,))
    for leg in reversed(stored):
        conn.execute("DELETE FROM alerts WHERE id = ?", (leg.id,))
    return marks


def linked(conn: sqlite3.Connection, mark: str) -> bool:
    """In a link other than its own payment in a group (which goes with it): a link's member
    (an exchange, the cash account...) or a group's expense."""
    found = conn.execute(
        "SELECT 1 FROM link_members WHERE fingerprint = ? UNION ALL "
        "SELECT 1 FROM ledger_links WHERE fingerprint = ? AND entry_id IS NOT NULL",
        (mark, mark),
    ).fetchone()
    return found is not None


def drop_payment(conn: sqlite3.Connection, mark: str) -> None:
    """Remove the voucher's own payment in a group, if it has one (back on undo, inside the
    caller's `changelog.track`): deleting or reversing the voucher takes it away."""
    payment = _payment_id(conn, mark)
    if payment is not None:
        ledger_store.delete_payment(conn, payment)


def restore_payment(conn: sqlite3.Connection, mark: str) -> None:
    """Clearing the voucher's "Reversed" (or turning it into Keep) brings back the person's
    payment in a group that the reverse took away (inside the caller's `changelog.track`, so
    undoing that change takes it away again), as undoing the reverse does: in the group and with
    the person the reverse took it from, with the voucher's amount and day as they are now. Not
    when the group is gone or the person is no longer in it, nor when the group already has a
    payment with that person of the same amount and day (the user entered it by hand
    meanwhile)."""
    found = find(conn, mark)
    if found is None or _payment_id(conn, mark) is not None:
        return
    done = changelog.undone(conn)
    # The newest decision that touched its payment (one that did not, like a "Keep" or the
    # statement's un-void being written, says nothing about it).
    reverse = next(
        (
            entry
            for entry in changelog.load(conn, mark, "provisional")
            if entry.id not in done
            and entry.undoes is None
            and any(c.table == "ledger_payments" for c in entry.changes)
        ),
        None,
    )
    gone = (
        None
        if reverse is None
        else next(
            (
                c.before
                for c in reverse.changes
                if c.table == "ledger_payments" and c.after is None and c.before is not None
            ),
            None,
        )
    )
    if gone is None:
        return
    group_id = int(gone["group_id"])
    me = ledger_store.ensure_me(conn)
    received = found.direction == "in"
    person = gone["from_contact"] if received else gone["to_contact"]
    if person is None or not _member(conn, group_id, int(person)):
        return
    clash = conn.execute(
        "SELECT 1 FROM ledger_payments WHERE group_id = ? AND from_contact = ? AND to_contact = ? "
        "AND amount_cents = ? AND currency = ? AND day = ?",
        (
            group_id,
            person if received else me,
            me if received else person,
            found.amount_cents,
            found.currency,
            found.day.isoformat(),
        ),
    ).fetchone()
    if clash is not None:
        return
    ledger_store.add_payment(
        conn,
        group_id,
        from_contact=int(person) if received else me,
        to_contact=me if received else int(person),
        amount=Decimal(found.amount_cents).scaleb(-2),
        currency=found.currency,
        day=found.day,
        fingerprint=mark,
    )


def _member(conn: sqlite3.Connection, group_id: int, contact_id: int) -> bool:
    """The person is still in the group (and the group still exists)."""
    row = conn.execute(
        "SELECT 1 FROM ledger_members WHERE group_id = ? AND contact_id = ?",
        (group_id, contact_id),
    ).fetchone()
    return row is not None


def statements_removed(conn: sqlite3.Connection) -> None:
    """After statements were deleted (inside the caller's transaction): a voucher's
    `after_statement` never stays above the highest id left, since `statements.id` is reused
    (no AUTOINCREMENT) and a statement stored later with a freed id must still be looked at."""
    conn.execute(
        "UPDATE alerts SET after_statement = MIN(after_statement, "
        "(SELECT COALESCE(MAX(id), 0) FROM statements)) WHERE source = ?",
        (live_store.VOUCHER_SOURCE,),
    )


def unconfirm(conn: sqlite3.Connection, mark: str, now: str) -> str:
    """The "not this transaction" action: a confirmed voucher back to provisional, with the row that
    confirmed it excluded from matching it again (that row is its own transaction again), added
    to the ones excluded before (the oldest go when they no longer fit). The caller reconciles:
    another row of a statement stored after the voucher may confirm it."""
    found = find(conn, mark)
    if found is None:
        raise Unknown()
    if found.status != "confirmed":
        raise Conflict("not_confirmed")
    row = conn.execute(
        "SELECT statement_fingerprint FROM alerts WHERE id = ?", (found.id,)
    ).fetchone()
    excluded = [*live_match.excluded_rows(found.excluded), *([row[0]] if row[0] else [])]
    while len(",".join(excluded)) > EXCLUDED_MAX:
        excluded.pop(0)
    conn.execute(
        "UPDATE alerts SET status = 'provisional', excluded_fingerprint = ?, "
        "statement_fingerprint = NULL, keeps_identity = 0, updated_at = ? WHERE id = ?",
        (",".join(excluded) or None, now, found.id),
    )
    return mark


def group_hint(
    conn: sqlite3.Connection, contact_id: int, mode: Direction, currency: str
) -> GroupHint | None:
    """Among the person's groups (not archived, the person not written off), the one where, in
    that currency, they owe the user (`in`) or the user owes them (`out`) the most; ties by the
    lowest id. None when there is none."""
    book = ledger_store.load(conn)
    states = ledger.states(book, rates.load(conn))
    sign = 1 if mode == "in" else -1
    found: list[tuple[int, int, str]] = []
    for group in book.groups:
        member = group.member(contact_id)
        state = states.get(group.id)
        if group.archived or member is None or member.written_off or state is None:
            continue
        person = state.person(contact_id)
        owed = Decimal(0) if person is None else sign * person.net.get(currency, Decimal(0))
        if owed > 0:
            found.append((ledger.to_cents(owed), group.id, group.name))
    if not found:
        return None
    cents, group_id, name = min(found, key=lambda item: (-item[0], item[1]))
    return GroupHint(group_id, name, cents, currency)
