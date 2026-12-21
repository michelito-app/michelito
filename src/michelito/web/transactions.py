"""Transaction queries and edits for the web."""

from __future__ import annotations

import sqlite3
import unicodedata
from collections import Counter
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal
from typing import Literal, get_args

from michelito.analysis import catalog, categories, corrections, rates
from michelito.analysis.accounts import AccountInfo, account_label
from michelito.analysis.categories import Kind
from michelito.analysis.live_store import ReversalState
from michelito.analysis.rates import Rate
from michelito.analysis.spending import Movement
from michelito.analysis.vouchers import VoucherTag
from michelito.i18n import t
from michelito.web.installments import Tag
from michelito.web.links import RowLinks
from michelito.web.loans import Tag as LoanTag
from michelito.web.receipts import ReceiptView
from michelito.web.tag_view import TagChip

Scope = Literal["transaction", "merchant", "brand"]
SCOPES: tuple[str, ...] = get_args(Scope)
CARD_KIND = "credit_card"
# Shared-expense filter: all, or only those with something pending ("they owe you").
SharedFilter = Literal["shared", "pending"]
# "Type" filter: a category kind, or "neutral" (transfer kinds that count neither as spending nor
# as income) and "third_party" (transfers to other people: they lower what you kept). "transfer"
# (both) stays for old links.
ListKind = Literal["income", "expense", "transfer", "neutral", "third_party"]


@dataclass(frozen=True)
class NearAlert:
    """The unconfirmed provisional a statement row shadows (`live_near`): the row counts in its
    place while the person decides whether it is that one ("it is this one")."""

    fingerprint: str
    day: date
    merchant: str
    amount_cents: int
    currency: str


@dataclass(frozen=True)
class BankReversal:
    """The other half of a paired bank reversal (`reversals`): on the debit, the "DEV ..." credit
    that gave it back (role "returned"); on that credit, the debit it gives back ("return_of")."""

    role: Literal["returned", "return_of"]
    fingerprint: str
    day: date
    merchant: str
    account_label: str
    amount: Decimal  # as on the statement (a credit is negative)
    currency: str


@dataclass(frozen=True)
class TxView:
    fingerprint: str
    day: date
    merchant: str
    description: str
    category: str
    kind: Kind
    original_category: str
    account: str
    account_label: str
    amount: Decimal
    currency: str
    amount_dop: Decimal | None  # None: dollars without the month's rate
    one_off: bool
    corrected: bool
    merchant_year_count: int  # the merchant's purchases in the transaction's year
    one_off_reasons: tuple[str, ...] = ()  # suggested as one-off: why
    one_off_dismissed: bool = False  # the user said it is not a one-off
    category_id: int | None = None
    note: str = ""
    gross: Decimal | None = None  # statement amount of a shared expense (amount: your share)
    links: RowLinks = RowLinks()
    provisional: bool = False  # from a bank alert, its statement has not arrived yet
    approved: bool = False  # hosted: it entered because the person approved an email
    cash_state: str = ""  # an unanswered scheduled cash occurrence: "pending" or "unconfirmed"
    awaiting_statement: bool = False  # provisional nothing categorizes yet: "to categorize"
    brand: str | None = None  # a card merchant's brand word (`brand_of`): "all its branches"
    receipts: tuple[ReceiptView, ...] = ()  # the merchant receipts linked to it (`web.receipts`)
    installment: Tag | None = None  # the installment plan it is part of (`web.installments`)
    loan: LoanTag | None = None  # the loan it pays (`web.loans`)
    tags: tuple[TagChip, ...] = ()  # the tags it is in (`web.tag_view`)
    voucher: VoucherTag | None = None  # the transfer voucher behind it (`vouchers.tags`)
    near_alert: NearAlert | None = None  # the provisional this row shadows (`live_near`)
    # A reversed provisional (`live_store.reversal_states`): listed, never counted. "pending"
    # until a statement covers its window, "confirmed" after. None: a counted row.
    reversal: ReversalState | None = None
    bank_reversal: BankReversal | None = None  # the other half of a paired bank reversal

    @property
    def suggested_one_off(self) -> bool:
        return bool(self.one_off_reasons)


@dataclass(frozen=True)
class Filters:
    month: str
    account: str | None = None
    category: str | None = None
    q: str | None = None
    kind: ListKind | None = None
    accounts: Collection[str] | None = None  # several accounts; None: all
    # Stable reference of the requested category (the caller resolves it, see `catalog`);
    # wins over `category` (a name).
    category_ref: str | None = None
    shared: SharedFilter | None = None
    provisional: bool = False  # only the provisional ones (still without a statement)
    last_month: str | None = None  # a range: `month` (the first) to this one; None: one month

    @property
    def last(self) -> str:
        return self.last_month or self.month


def _of_kind(move: Movement, kind: ListKind | None) -> bool:
    if kind is None:
        return True
    if kind == "third_party":
        return move.ref == categories.THIRD_PARTY
    if kind == "neutral":
        return move.kind == "transfer" and move.ref != categories.THIRD_PARTY
    return move.kind == kind


def list_transactions(
    movements: Sequence[Movement],
    accounts: Sequence[AccountInfo],
    rates_by_month: Mapping[str, Rate],
    filters: Filters,
    suggested: Mapping[str, tuple[str, ...]] | None = None,
    dismissed: Collection[str] = (),
    known: catalog.Catalog | None = None,
    link_rows: Callable[[Collection[str]], Mapping[str, RowLinks]] | None = None,
    names: Mapping[str, str] | None = None,
) -> list[TxView]:
    """The transactions of the month (or range), newest first (load order within a day).

    `suggested`: reasons of the rows suggested as one-off, by fingerprint; `dismissed`:
    fingerprints whose suggestion the user dismissed; `known`, the catalog (for each
    category's id); `link_rows`, the link data of some fingerprints (`web.links.row_links`);
    `names`, one more text the search looks at, by fingerprint (a confirmed transfer voucher's
    person, whose row shows the statement's text).
    """
    reasons = suggested or {}
    also = names or {}
    labels = {info.key: info.label for info in accounts}
    halves = _reversal_halves(movements, labels)
    cards = {info.key for info in accounts if info.kind == CARD_KIND}
    needle = _fold(filters.q or "").strip()
    # An old link may carry the former name of a renamed category.
    category = None if filters.category is None else categories.canonical(filters.category)
    year_counts = Counter(
        (m.merchant, m.day.year) for m in movements if m.amount > 0 and m.kind == "expense"
    )
    selected = [
        m
        for m in movements
        if filters.month <= m.month <= filters.last
        and (filters.account is None or m.account == filters.account)
        and (filters.accounts is None or m.account in filters.accounts)
        and _in_category(m, filters.category_ref, category)
        and _of_kind(m, filters.kind)
        and (not needle or _matches(m, needle, also.get(m.fingerprint, "")))
        and (not filters.provisional or m.provisional)
    ]
    selected.sort(key=lambda m: m.day, reverse=True)  # stable: keeps the load order
    rows = link_rows([m.fingerprint for m in selected]) if link_rows else {}
    if filters.shared is not None:
        selected = [m for m in selected if _in_shared(rows.get(m.fingerprint), filters.shared)]
    return [
        TxView(
            fingerprint=m.fingerprint,
            day=m.day,
            merchant=m.merchant,
            description=m.description,
            category=m.category,
            kind=m.kind,
            original_category=m.original_category,
            account=m.account,
            account_label=account_label(labels, m.account),
            amount=m.amount,
            currency=m.currency,
            amount_dop=rates.to_dop(m.amount, m.currency, rates.rate_for(rates_by_month, m.month)),
            one_off=m.one_off,
            corrected=m.corrected,
            merchant_year_count=year_counts[(m.merchant, m.day.year)],
            one_off_reasons=reasons.get(m.fingerprint, ()),
            one_off_dismissed=m.fingerprint in dismissed,
            category_id=_id_of(known, m.ref),
            note=m.note,
            gross=m.gross,
            links=rows.get(m.fingerprint, RowLinks()),
            provisional=m.provisional,
            cash_state=m.cash_state,
            awaiting_statement=m.awaiting_statement,
            brand=categories.brand_word(m.merchant) if m.account in cards else None,
            bank_reversal=halves.get(m.fingerprint),
        )
        for m in selected
    ]


def _reversal_halves(
    movements: Sequence[Movement], labels: Mapping[str, str]
) -> dict[str, BankReversal]:
    """Each half of every paired bank reversal -> the other half (from the whole flow, so a pair
    across two months shows on both)."""
    by_fp = {m.fingerprint: m for m in movements}

    def half(role: Literal["returned", "return_of"], m: Movement) -> BankReversal:
        return BankReversal(
            role=role,
            fingerprint=m.fingerprint,
            day=m.day,
            merchant=m.merchant,
            account_label=account_label(labels, m.account),
            amount=m.amount,
            currency=m.currency,
        )

    found: dict[str, BankReversal] = {}
    for credit in movements:
        debit = by_fp.get(credit.reversal_of) if credit.reversal_of else None
        if debit is None:
            continue
        found[credit.fingerprint] = half("return_of", debit)
        found[debit.fingerprint] = half("returned", credit)
    return found


def reversed_views(
    reversed_: Sequence[Movement],
    states: Mapping[str, ReversalState],
    counted: Sequence[Movement],
    accounts: Sequence[AccountInfo],
    rates_by_month: Mapping[str, Rate],
    filters: Filters,
    known: catalog.Catalog | None = None,
) -> list[TxView]:
    """The reversed provisionals (`spending.reversed_movements`) the list shows with the
    counted rows, under the same month, account, text, category and kind filters, newest first.
    Never under "to confirm" (they no longer are) nor "shared" (nothing links them). `counted`:
    the flow, for each merchant's purchases in the year."""
    if filters.provisional or filters.shared is not None:
        return []
    shown = [m for m in reversed_ if m.fingerprint in states]
    views = list_transactions(shown, accounts, rates_by_month, filters, known=known)
    year_counts = Counter(
        (m.merchant, m.day.year) for m in counted if m.amount > 0 and m.kind == "expense"
    )
    return [
        replace(
            v,
            reversal=states[v.fingerprint],
            provisional=True,
            merchant_year_count=year_counts[(v.merchant, v.day.year)],
        )
        for v in views
    ]


def merged(counted: Sequence[TxView], reversed_: Sequence[TxView]) -> list[TxView]:
    """Both lists in one, newest first; within a day the counted rows come first."""
    rows = [*counted, *reversed_]
    rows.sort(key=lambda v: v.day, reverse=True)  # stable
    return rows


def provisional_count(
    movements: Sequence[Movement], filters: Filters, pairs: Mapping[str, str] | None = None
) -> int:
    """The provisional rows of the month (or range) and accounts, ignoring every other filter
    (the provisional one too): what the "to confirm" filter would show. `pairs` maps each leg of
    an own transfer to the other one: a pending in leg (a credit) whose out leg is also in scope
    and pending is one row with it in the list, so it is not counted again. Once its statement
    confirmed the out leg, the in leg is a row of its own, still to confirm."""
    in_scope = [
        m
        for m in movements
        if filters.month <= m.month <= filters.last
        and (filters.account is None or m.account == filters.account)
        and (filters.accounts is None or m.account in filters.accounts)
    ]
    pending = {m.fingerprint for m in in_scope if m.provisional}
    partners = pairs or {}
    return sum(
        1
        for m in in_scope
        if m.provisional and not (m.amount < 0 and partners.get(m.fingerprint) in pending)
    )


def _in_shared(row: RowLinks | None, wanted: SharedFilter) -> bool:
    """In a group (an entry the user paid, or a group movement); "pending": owed to the user."""
    found = None if row is None else row.ledger
    if found is None or found.entry is None:
        return False
    return wanted == "shared" or found.entry.pending > 0


def _matches(item: Movement, needle: str, name: str = "") -> bool:
    """The search looks at the merchant, the description, the note and `name` (a voucher's
    person)."""
    texts = (item.merchant, item.description, item.note, name)
    return any(needle in _fold(text) for text in texts)


def _in_category(item: Movement, ref: str | None, name: str | None) -> bool:
    if ref is not None:
        return item.ref == ref
    return name is None or item.category == name


def _id_of(known: catalog.Catalog | None, ref: str) -> int | None:
    found = None if known is None else known.by_ref(ref)
    return None if found is None else found.id


def find(movements: Sequence[Movement], fingerprint: str) -> Movement:
    for movement in movements:
        if movement.fingerprint == fingerprint:
            return movement
    raise LookupError(t("web.unknown_transaction_fingerprint", fingerprint=fingerprint))


def apply_edit(
    conn: sqlite3.Connection,
    movement: Movement,
    category: str | int | None,
    one_off: bool | None,
    scope: Scope,
    note: str | None = None,
) -> None:
    """Save the edit inside the caller's database transaction (`with conn:`).

    `category`: id or analysis reference (`catalog.Category.ref`). With merchant scope, the new
    rule replaces the transaction's own correction, if any (otherwise that correction would
    keep winning). `None` leaves that field alone; an empty note deletes it.
    """
    if scope not in SCOPES:
        raise ValueError(t("web.tx.unknown_scope", scope=scope))
    if category is not None:
        catalog.resolve_ref(conn, category)  # fail before writing anything
    if note is not None:
        corrections.set_note(conn, movement.fingerprint, note)
    if one_off is not None and one_off != movement.one_off:
        corrections.set_one_off(conn, movement.fingerprint, one_off)
    if category is None:
        return
    if scope == "merchant":
        corrections.set_transaction_category(conn, movement.fingerprint, None)
        corrections.set_merchant_category(conn, movement.merchant, category)
    elif scope == "brand":
        word = brand_of(conn, movement)
        if word is None:
            raise ValueError(t("web.tx.no_brand"))
        # The branch's own rule and correction would keep winning over the keyword.
        corrections.set_transaction_category(conn, movement.fingerprint, None)
        corrections.set_merchant_category(conn, movement.merchant, None)
        catalog.add_keyword(conn, category, word)
    else:
        corrections.set_transaction_category(conn, movement.fingerprint, category)


def brand_of(conn: sqlite3.Connection, movement: Movement) -> str | None:
    """The brand word a rule for all the branches would use (`categories.brand_word`); only
    card merchants, whose key is the merchant's name and not a bank channel."""
    row = conn.execute("SELECT kind FROM accounts WHERE key = ?", (movement.account,)).fetchone()
    if row is None or row[0] != CARD_KIND:
        return None
    return categories.brand_word(movement.merchant)


def _fold(text: str) -> str:
    """Lowercase without accents, for comparing."""
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()
