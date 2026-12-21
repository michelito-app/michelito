"""Transactions: loads, categorizes and aggregates the saved transactions.

Cards and bank accounts (savings and checking) are loaded. What counts as an expense:
- Credit card debits (purchases, interest, fees).
- Bank account debits recognized by a rule (taxes, bank fees, insurance, cash, loans; see
  `categories.categorize_bank`). The rest are "transfers to third parties": not an expense,
  but the Summary subtracts them from what you have left.
- Card refunds and credits that are not payments subtract (negative amount), just like an
  insurer's reimbursement in a bank account (Health, negative).
- Card promotion credits (cashback, bonuses) are income ("other income").
- Bank account credits are income ("salary" or "other income"; negative), except a reversal
  ("DEV …"): it takes the category of the debit it cancels (`reversals`) or, without one,
  subtracts from "transfers to third parties".
- Card payments and transfers between my accounts are transfers: they don't count.
- A shared expense you paid counts only for your share (and what was written off; see
  `ledger`); the payments you receive or make for a group are "reimbursement" and the legs of a
  currency exchange, "currency exchange" (`links`): neither is income or expense. Your share of
  an expense someone else paid is a **group movement** (no bank, account `GROUP_ACCOUNT`): an
  expense in its month and category (accrual), even before you pay that person back.
- In an investment (`links`, `investments`) the contribution is "investments" (a transfer: it
  doesn't subtract from what you have left), the yield "investment returns" (income) and the
  return of capital "capital return" (a transfer); of a mixed credit only the yield part is
  income (`amount`; `gross` keeps the whole credit).
- The cash box (`cash_box`) is one more account: its inflows (income) and outflows (expense)
  entered by hand are its own transactions; a withdrawal stored in it or a deposit that came
  out of it is "cash box" (a transfer: neither expense nor income, it doesn't subtract from what
  you have left).

Each currency is aggregated separately; nothing is converted.
"""

from __future__ import annotations

import sqlite3
from collections import Counter, defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import date, timedelta
from decimal import Decimal
from functools import cached_property
from typing import Any

from michelito import config
from michelito.analysis import (
    accounts,
    cash_box,
    cash_box_store,
    catalog,
    categories,
    corrections,
    coverage,
    investments,
    ledger,
    ledger_store,
    links,
    live_store,
    reversals,
    transfers,
)
from michelito.analysis.rates import Rate
from michelito.analysis.rates import load as load_rates
from michelito.parsers.common import CREDIT

# A card without a statement close in this time (relative to the most recent one) is taken as
# closed and doesn't limit how far the data is complete.
_ACTIVE_WINDOW = timedelta(days=45)

# The order (date, statement close, position in the statement) doesn't depend on ids, so the
# fingerprints of two identical charges on the same day are assigned the same after reparsing.
_TRANSACTIONS = """
SELECT t.statement_id, t.transacted_on, t.description, t.amount_cents, t.direction,
       t.currency, t.mcc,
       a.institution, a.kind, a.key AS account
FROM transactions t
JOIN statements s ON s.id = t.statement_id
JOIN accounts a ON a.id = s.account_id
WHERE a.kind {kinds}
ORDER BY t.transacted_on, s.period_end, s.currency, t.sequence
"""
_CARD_TRANSACTIONS = _TRANSACTIONS.format(kinds="= 'credit_card'")
_BANK_TRANSACTIONS = _TRANSACTIONS.format(kinds="IN ('savings', 'checking')")
# One account's rows between two dates (`window_fingerprints`). Fingerprints count identical rows
# of the same account and day, so a date-bounded read gives the same ones as reading them all.
_WINDOW_TRANSACTIONS = _TRANSACTIONS.format(
    kinds="IN ('credit_card', 'savings', 'checking') AND a.key = ? "
    "AND t.transacted_on BETWEEN ? AND ?"
)

# A statement row, or the dict that stands for a provisional one (`_provisional`).
RowLike = Mapping[str, Any] | sqlite3.Row

_IDENTITY = ("account", "transacted_on", "description", "amount_cents", "direction", "currency")

_CUTS_BY_CARD = """
SELECT MIN(s.period_end), MAX(s.period_end)
FROM statements s JOIN accounts a ON a.id = s.account_id
WHERE a.kind = 'credit_card'
GROUP BY a.id
"""


@dataclass(frozen=True)
class Movement:
    day: date
    merchant: str
    description: str
    category: str
    amount: Decimal  # positive: expense; negative: refund or credit
    currency: str
    institution: str
    fingerprint: str = ""
    one_off: bool = False  # extraordinary expense: left out of averages
    corrected: bool = False  # the user set the category
    account: str = ""  # the card's accounts.key
    original_category: str = ""  # category before corrections (learned rule or MCC)
    # Stable references (`catalog.Category.ref`) when `category` / `original_category` are the
    # display name; empty: the name is the reference (that's how tests build them). Logic
    # compares `ref`, never the name: renaming doesn't change it.
    category_key: str = ""
    original_key: str = ""
    category_kind: categories.Kind | None = None  # kind of a user category
    note: str = ""  # the user's free-form note
    # Link (`links`, `ledger`): "shared" (shared expense: `amount` is what counts as your
    # expense and `gross` the statement amount), "group" (your share of a group expense with no
    # transaction: `gross` is the whole expense), "reimbursement" (a payment for a group),
    # "exchange" (a leg of a currency exchange) or "investment" (a contribution or credit of an
    # investment; in a mixed credit `amount` is only the yield and `gross` the whole credit).
    # Empty: none.
    link: str = ""
    gross: Decimal | None = None
    # From a bank alert, still waiting for its statement (`live_store`): it counts like any
    # other transaction, but never in a statement's validation.
    provisional: bool = False
    # A provisional that only the final fallback (`OTHER`) categorized: no correction, rule,
    # keyword, learned merchant or word decides it, so its statement's MCC will. Shown as "to
    # categorize" instead of "Other" (`_awaiting`).
    awaiting_statement: bool = False
    # A scheduled cash occurrence nobody answered (`cash_box.entry_state`): "pending" (within the
    # first days) or "unconfirmed" (a payment kept as paid); empty otherwise.
    cash_state: str = ""
    # A bank reversal ("DEV ...") paired with the debit it cancels (`reversals`): that debit's
    # fingerprint. Empty: not a paired reversal.
    reversal_of: str = ""

    @property
    def ref(self) -> str:
        return self.category_key or self.category

    @property
    def original_ref(self) -> str:
        return self.original_key or self.original_category

    @property
    def kind(self) -> categories.Kind:
        """The transaction's kind: its category gives it, so correcting the category changes it."""
        return self.category_kind or categories.kind_of(self.ref)

    @cached_property
    def month(self) -> str:
        # Worked out once: the Summary asks for this dozens of times per movement. (It is not a
        # field: equality, `replace` and the constructor are unchanged.)
        return self.day.isoformat()[:7]

    @cached_property
    def previous_bank_key(self) -> str | None:
        """`categories.previous_bank_key` of the description when this movement is keyed by the
        bank (`categories.bank_merchant_key`); None otherwise (a card key never changed).
        Worked out once: the recurring marks ask on every request, over the whole kept flow."""
        if self.merchant != categories.bank_merchant_key(self.description):
            return None
        return categories.previous_bank_key(self.description)


@dataclass(frozen=True)
class MerchantTotal:
    name: str
    total: Decimal
    purchases: int


@dataclass(frozen=True)
class CategoryChange:
    category: str
    current: Decimal
    average: Decimal


def load_movements(
    conn: sqlite3.Connection,
    holders: Sequence[str] | transfers.Holders = (),
    known: catalog.Catalog | None = None,
) -> tuple[Movement, ...]:
    """Expense transactions, with the user's corrections already applied.

    `holders` as in `load_all`: without them, a transfer to an own account stays a transfer to
    third parties (not an expense, but not "between my accounts" either).
    """
    return tuple(m for m in load_all(conn, holders, known) if m.kind == "expense")


def load_all(
    conn: sqlite3.Connection,
    holders: Sequence[str] | transfers.Holders = (),
    known: catalog.Catalog | None = None,
    today: date | None = None,
) -> tuple[Movement, ...]:
    """Every card and bank account transaction (expenses, income, transfers).

    Transfers are detected (see `transfers`): card payments and transactions between the
    user's accounts, recognized by a holder's name in `holders` (normalized with
    `categories.clean`; or a `transfers.Holders`, which also brings own account numbers) or by
    the number of another own account.
    Portal printouts don't repeat days already covered (see `coverage`).
    In a bank account, the default category comes from `categories.categorize_bank`; a reversal
    ("DEV …") takes its debit's (see `reversals`).
    The user's corrections always win over what was detected; in a bank account, a merchant's
    only if its kind fits the direction (see `_bank_kinds`).

    Order: 1. corrections (the transaction's wins over the merchant's); 2. detected transfers;
    3. the user's keywords (`catalog`; in a bank, only if the kind fits the direction, like a
    merchant rule); 4. rules, MCC and learned merchants.
    `known`: the catalog to use (by default the database's; another one, to preview keywords).
    `today`: the local date that decides whether an unanswered scheduled cash collection still
    counts (`cash_box.entry_state`; by default, the system's).
    Each transaction comes out with its category's current name and its reference.
    """
    known = known or catalog.load(conn)
    cards = list(conn.execute(_CARD_TRANSACTIONS))
    # Before counting occurrences: a repeated printout row must not shift the fingerprints.
    banks = _bank_rows(conn)
    learned = _learned(cards)
    fixes = corrections.load(conn, known)
    live = live_store.load(conn)
    seen: Counter[tuple[object, ...]] = Counter()
    movements = []
    for row in (*cards, *banks):
        identity = tuple(row[key] for key in _IDENTITY)
        mark = _fingerprint(row, seen[identity])
        # A statement row that confirmed a provisional keeps the provisional's identity.
        movements.append(_movement(row, learned, fixes, live.aliases.get(mark, mark)))
        seen[identity] += 1
    hidden = _shadowed(conn) if live.provisionals else {}
    movements.extend(
        _provisional(item, learned, fixes)
        for item in live.provisionals
        if item.fingerprint not in hidden
    )
    infos = accounts.account_infos(conn)
    found = _categorized(conn, movements, infos, holders, known)
    # At the end: a reversal takes the debit's final category (detected or corrected).
    reversed_ = reversals.reversal_pairs(found, infos)
    paired = [_awaiting(_with_reversal(m, reversed_.get(m.fingerprint), fixes)) for m in found]
    # What was entered by hand in the cash box, after detecting transfers and reversals: it
    # doesn't come from a statement (see `cash_box`).
    day = today or config.local_today()
    manual = [
        _manual_movement(e, fixes, known, day)
        for e in cash_box_store.load_entries(conn)
        if cash_box.counts(e, day)
    ]
    rates = load_rates(conn)
    book = ledger_store.load(conn)
    groups = ledger.states(book, rates)
    grouped = group_movements(book, groups, known, fixes)
    named = tuple(
        _named(m, known) for m in (*paired, *(m for m in manual if m is not None), *grouped)
    )
    # Last: the user's links (shared expenses, reimbursements and exchanges) win.
    bank_keys = {info.key for info in infos if info.kind in accounts.BANK_KINDS}
    return with_links(named, links.load(conn), known, bank_keys, rates, groups)


def reversed_movements(
    conn: sqlite3.Connection,
    holders: Sequence[str] | transfers.Holders = (),
    known: catalog.Catalog | None = None,
) -> tuple[Movement, ...]:
    """The reversed provisionals (`live_store.voided`), which `load_all` leaves out, as they
    would be if they still counted: the same categorization (corrections and notes by their own
    fingerprint, merchant rules, learned MCC, detected transfers, keywords). They are judged
    alone, so a reversed charge never pairs with a counted one; nothing links them (a linked
    provisional cannot be reversed)."""
    items = live_store.voided(conn)
    if not items:
        return ()
    known = known or catalog.load(conn)
    learned = _learned(conn.execute(_CARD_TRANSACTIONS))
    fixes = corrections.load(conn, known)
    movements = [_provisional(item, learned, fixes) for item in items]
    found = _categorized(conn, movements, accounts.account_infos(conn), holders, known)
    return tuple(_named(_awaiting(m), known) for m in found)


def _learned(cards: Iterable[sqlite3.Row]) -> dict[str, str]:
    """Merchant -> category learned from the card statements' MCCs."""
    return categories.learn_merchants(
        (row["description"], row["mcc"]) for row in cards if not _is_payment(row)
    )


def _categorized(
    conn: sqlite3.Connection,
    movements: Sequence[Movement],
    infos: Sequence[accounts.AccountInfo],
    holders: Sequence[str] | transfers.Holders,
    known: catalog.Catalog,
) -> list[Movement]:
    """Detected transfers first (a correction still wins), then the user's keywords."""
    detected = transfers.detect_transfers(
        movements, infos, holders, card_last4=transfers.last4_by_card_account(conn)
    )
    kinds = {info.key: info.kind for info in infos}
    return [
        _with_detected(m, detected[m.fingerprint])
        if m.fingerprint in detected
        else _with_keyword(m, known, kinds.get(m.account))
        for m in movements
    ]


GROUP_ACCOUNT = accounts.GROUP_ACCOUNT
GROUP_INSTITUTION = "ledger"


def group_fingerprint(entry_id: int) -> str:
    return f"group-{entry_id}"


def group_movements(
    book: ledger.Ledger,
    groups: Mapping[int, ledger.GroupState],
    known: catalog.Catalog,
    fixes: corrections.Corrections,
) -> list[Movement]:
    """Your share of each group expense with no transaction of yours (someone else paid it, or
    you paid without a linked transaction): a movement in its month and category (the entry's,
    else the group's, else "Other"); the category set by hand wins. A linked entry whose
    transaction is missing (a changed statement) adds nothing."""
    found = []
    for group in book.groups:
        state = groups.get(group.id)
        for item in () if state is None else state.entries:
            entry = item.entry
            if entry.fingerprint is not None or item.counted <= 0:
                continue
            mark = group_fingerprint(entry.id)
            chosen_id = entry.category_id or group.category_id
            category = None if chosen_id is None else known.by_id(chosen_id)
            original = categories.OTHER if category is None else category.ref
            chosen = fixes.transaction_category(mark)
            found.append(
                Movement(
                    day=entry.day,
                    merchant=group.name,
                    description=entry.description,
                    category=chosen or original,
                    amount=item.counted,
                    currency=entry.currency,
                    institution=GROUP_INSTITUTION,
                    fingerprint=mark,
                    one_off=fixes.is_one_off(mark),
                    note=fixes.note_for(mark),
                    corrected=chosen is not None and chosen != original,
                    account=GROUP_ACCOUNT,
                    original_category=original,
                    link="group",
                    gross=entry.amount,
                )
            )
    return found


def with_links(
    movements: Sequence[Movement],
    found: links.Links,
    known: catalog.Catalog,
    banks: Collection[str] | None = None,
    rates: Mapping[str, Rate] | None = None,
    groups: Mapping[int, ledger.GroupState] | None = None,
) -> tuple[Movement, ...]:
    """Applies the links: without any, returns the same transactions.

    - A transaction linked to a group entry (if it is still a positive expense) counts for what
      `ledger.group_state` says (your share and what was written off); `gross` keeps the
      statement amount.
    - A transaction linked to a group payment is always "reimbursement" (received or paid back:
      neither income nor expense). The exception: a credit in another currency without a rate
      for its month, which counted nothing, stays as it was.
    - The legs of an exchange are always "currency exchange" (also when the exchange is missing
      a leg or no longer balances), except those not from a bank account.
    - In an investment, a contribution (if it is still a debit) is "investments"; a credit,
      "investment returns" or "capital return" by its kind; a mixed one is "investment returns"
      for the part that isn't capital (`gross`, the whole credit). If the capital part is no
      longer smaller than the credit (the statement changed), it all counts as capital. Capital
      returned beyond what was contributed up to that day is a gain: it counts as "investment
      returns" (income).
    `banks`: bank accounts (an exchange's legs can only be from them; None: all).
    `rates`: rates by month, to count a reimbursement in the expense's other currency (without
    them, a reimbursement in another currency doesn't lower what you are owed).
    """
    groups = groups or {}
    if not groups and not found.exchanges and not found.investments and not found.cash_boxes:
        return tuple(movements)
    by_fp = {m.fingerprint: m for m in movements}
    counted: dict[str, Decimal] = {}
    credits: set[str] = set()
    for state in groups.values():
        for item in state.entries:
            fp = item.entry.fingerprint
            move = None if fp is None else by_fp.get(fp)
            if move is not None and move.kind == "expense" and move.amount > 0:
                counted[move.fingerprint] = item.counted
        credits.update(
            p.payment.fingerprint
            for p in state.payments
            if p.payment.fingerprint in by_fp
            # A credit in another currency without a rate counted nothing: it stays income
            # (otherwise that money would vanish from the totals).
            and p.payment.fingerprint not in state.uncounted
        )
    legs = {
        leg
        for exchange in found.exchanges
        for leg in exchange.legs
        if leg in by_fp and (banks is None or by_fp[leg].account in banks)
    }
    invested = {
        member.fingerprint: member
        for investment in found.investments
        for member in investment.members
        if member.fingerprint in by_fp
    }
    capitals: dict[str, Decimal] = {}
    for investment in found.investments:
        pairs = [(by_fp[m.fingerprint], m) for m in investment.members if m.fingerprint in by_fp]
        capitals.update(investments.effective_capitals(pairs, rates or {}))
    boxed = {m.fingerprint: m.role for box in found.cash_boxes for m in box.members}
    return tuple(
        _invested(m, invested[m.fingerprint], capitals.get(m.fingerprint), known)
        if m.fingerprint in invested
        else _boxed(m, boxed[m.fingerprint], known)
        if m.fingerprint in boxed
        else _linked(m, counted, credits, legs, known)
        for m in movements
    )


def _boxed(item: Movement, role: str, known: catalog.Catalog) -> Movement:
    """A stored withdrawal (if it is still a debit) or a deposit from the box (if it is still a
    credit) is "cash box"; if the statement changed, it stays as it was."""
    if (role == "stored" and item.amount > 0) or (role == "deposit" and item.amount < 0):
        return _relabeled(item, categories.CASH_BOX, known, "cash_box")
    return item


def _manual_movement(
    entry: cash_box.ManualEntry,
    fixes: corrections.Corrections,
    known: catalog.Catalog,
    today: date,
) -> Movement | None:
    """An inflow (income) or outflow (expense) entered in the box, as a transaction of its
    account; the initial balance is not a flow transaction. Its concept is its merchant (as
    comparable text) and its description. The category set by hand on the entry wins; otherwise
    the concept's merchant rule or keyword (`cash_box_store.implied_ref`). An entry without a
    concept (from before schema 23) keeps the generic merchant and description, and only its own
    correction applies, as before."""
    if entry.kind == "initial":
        return None
    mark = entry.fingerprint
    original = cash_box_store.implied_ref(fixes, known, entry.kind, entry.concept)
    chosen = fixes.transaction_category(mark)
    state = cash_box.entry_state(entry, today)
    return Movement(
        day=entry.day,
        merchant=cash_box.MERCHANT
        if entry.concept is None
        else cash_box.concept_merchant(entry.concept),
        description=cash_box.DESCRIPTIONS[entry.kind] if entry.concept is None else entry.concept,
        category=chosen or original,
        amount=-entry.amount if entry.kind == "income" else entry.amount,
        currency=entry.currency,
        institution="manual",
        fingerprint=mark,
        one_off=fixes.is_one_off(mark),
        note=fixes.note_for(mark),
        corrected=chosen is not None and chosen != original,
        account=entry.account_key,
        original_category=original,
        cash_state="" if state == "lapsed" else state,
    )


def _invested(
    item: Movement,
    member: links.InvestmentMember,
    capital: Decimal | None,
    known: catalog.Catalog,
) -> Movement:
    """An investment transaction with the category its kind gives (see `with_links`). A
    contribution that is no longer a debit, or a credit that is no longer a credit, stays as it
    was. `capital`: the capital part that counts (`investments.effective_capitals`): what was
    returned beyond what was contributed is yield."""
    if member.role == "contribution":
        if item.amount <= 0:
            return item
        return _relabeled(item, categories.INVESTMENT, known, "investment")
    if item.amount >= 0:
        return item
    if member.role == "return":
        return _relabeled(item, categories.INVESTMENT_RETURN, known, "investment")
    if capital is None:
        capital = -item.amount if member.role == "capital" else (member.capital or -item.amount)
    if capital >= -item.amount:
        return _relabeled(item, categories.INVESTMENT_CAPITAL, known, "investment")
    if capital <= 0:
        return _relabeled(item, categories.INVESTMENT_RETURN, known, "investment")
    relabeled = _relabeled(item, categories.INVESTMENT_RETURN, known, "investment")
    return replace(relabeled, amount=item.amount + capital, gross=item.amount)


def _linked(
    item: Movement,
    counted: Mapping[str, Decimal],
    credits: Collection[str],
    legs: Collection[str],
    known: catalog.Catalog,
) -> Movement:
    if item.fingerprint in counted:
        return replace(item, amount=counted[item.fingerprint], gross=item.amount, link="shared")
    if item.fingerprint in credits:
        return _relabeled(item, categories.REIMBURSEMENT, known, "reimbursement")
    if item.fingerprint in legs:
        return _relabeled(item, categories.CURRENCY_EXCHANGE, known, "exchange")
    return item


def _relabeled(item: Movement, ref: str, known: catalog.Catalog, link: str) -> Movement:
    return replace(
        item,
        category=known.name_of(ref),
        category_key=ref,
        category_kind=known.kind_of(ref),
        corrected=False,
        link=link,
        awaiting_statement=False,  # a link decided it
    )


def _awaiting(item: Movement) -> Movement:
    """Mark a provisional nothing could categorize yet (`Movement.awaiting_statement`)."""
    if item.provisional and not item.corrected and item.ref == categories.OTHER:
        return replace(item, awaiting_statement=True)
    return item


def _with_keyword(item: Movement, known: catalog.Catalog, account_kind: str | None) -> Movement:
    """The longest matching keyword decides, unless the user corrected the transaction."""
    if item.corrected:
        return item
    allowed = _kinds_for(account_kind, item.amount < 0)
    text = categories.clean(item.description)
    for hit in known.keyword_hits(text):
        if allowed is None or hit.category.kind in allowed:
            ref = hit.category.ref
            return replace(item, category=ref, original_category=ref)
    return item


def _named(item: Movement, known: catalog.Catalog) -> Movement:
    """With the category's current name and its stable reference."""
    ref, original = item.ref, item.original_ref
    return replace(
        item,
        category=known.name_of(ref),
        category_key=ref,
        original_category=known.name_of(original),
        original_key=original,
        category_kind=known.kind_of(ref),
    )


def _with_detected(item: Movement, category: str | None) -> Movement:
    """What was detected (transfer or reversal) is the default category; a correction replaces
    it."""
    if category is None:
        return item
    chosen = item.category if item.corrected else category
    return replace(item, category=chosen, original_category=category)


def _with_reversal(
    item: Movement, debit: Movement | None, fixes: corrections.Corrections
) -> Movement:
    """A paired reversal takes its debit's final category and remembers that debit.

    Only that transaction's own correction beats it: reversals share a merchant key
    ("DEV LBTR"), so a merchant rule (or one for the previous key) doesn't count.
    """
    if debit is None:
        return item
    own = fixes.transaction_category(item.fingerprint)
    return replace(
        item,
        category=own or debit.ref,
        corrected=own is not None,
        original_category=debit.ref,
        reversal_of=debit.fingerprint,
    )


def _is_payment(row: RowLike) -> bool:
    return row["direction"] == CREDIT and categories.is_payment(row["description"])


def _is_promotion(row: RowLike) -> bool:
    return row["direction"] == CREDIT and categories.is_promotion(row["description"])


def _fingerprint(row: RowLike, occurrence: int) -> str:
    """The content fingerprint of a statement row (`corrections.fingerprint`)."""
    return corrections.fingerprint(
        row["account"],
        date.fromisoformat(row["transacted_on"]),
        row["description"],
        row["amount_cents"],
        row["direction"],
        row["currency"],
        occurrence,
    )


def statement_fingerprints(
    conn: sqlite3.Connection, statement_ids: Collection[int]
) -> frozenset[str]:
    """The fingerprints `load_all` gives the rows of these statements (the same rows, order,
    occurrences and provisional aliases), e.g. to mark what one document brought."""
    wanted = set(statement_ids)
    if not wanted:
        return frozenset()
    cards = list(conn.execute(_CARD_TRANSACTIONS))
    banks = _bank_rows(conn)
    aliases = live_store.load(conn).aliases
    seen: Counter[tuple[object, ...]] = Counter()
    found = set()
    for row in (*cards, *banks):
        identity = tuple(row[key] for key in _IDENTITY)
        mark = _fingerprint(row, seen[identity])
        seen[identity] += 1
        if row["statement_id"] in wanted:
            found.add(aliases.get(mark, mark))
    return frozenset(found)


def _bank_rows(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    """The bank account rows `load_all` keeps: portal printouts don't repeat days already
    covered (`coverage`)."""
    covered = coverage.bank_coverage(conn)
    return [
        row
        for row in conn.execute(_BANK_TRANSACTIONS)
        if covered.keeps(row["statement_id"], date.fromisoformat(row["transacted_on"]))
    ]


def _with_fingerprints(rows: Iterable[sqlite3.Row]) -> list[tuple[sqlite3.Row, str]]:
    seen: Counter[tuple[object, ...]] = Counter()
    found = []
    for row in rows:
        identity = tuple(row[key] for key in _IDENTITY)
        found.append((row, _fingerprint(row, seen[identity])))
        seen[identity] += 1
    return found


def window_fingerprints(
    conn: sqlite3.Connection, account: str, first: date, last: date
) -> list[tuple[sqlite3.Row, str]]:
    """The rows `load_all` keeps of one account dated `first` to `last` (inclusive), with the
    same content fingerprints (near statement matches, `live_near`)."""
    rows = list(conn.execute(_WINDOW_TRANSACTIONS, (account, first.isoformat(), last.isoformat())))
    if rows and rows[0]["kind"] != "credit_card":
        covered = coverage.bank_coverage(conn)
        rows = [
            row
            for row in rows
            if covered.keeps(row["statement_id"], date.fromisoformat(row["transacted_on"]))
        ]
    return _with_fingerprints(rows)


def card_fingerprints(conn: sqlite3.Connection) -> list[tuple[sqlite3.Row, str]]:
    """Every card statement row with its content fingerprint, counted like `load_all` (the
    same order and occurrences), for matching alerts against statements (`live_match`)."""
    return _with_fingerprints(conn.execute(_CARD_TRANSACTIONS))


def bank_fingerprints(conn: sqlite3.Connection) -> list[tuple[sqlite3.Row, str]]:
    """Every bank account row `load_all` keeps with its content fingerprint (the same filter,
    order and occurrences), for matching provisionals and vouchers (`live_match`)."""
    return _with_fingerprints(_bank_rows(conn))


def _shadowed(conn: sqlite3.Connection) -> Mapping[str, str]:
    """Unmatched provisionals a near statement row stands for while the user decides
    (`live_near`): they do not count, the row does."""
    # Imported here: `live_near` reads statement rows through `live_match`, which uses this
    # module's fingerprints.
    from michelito.analysis import live_near  # noqa: PLC0415

    return live_near.shadowed(conn)


def _provisional(
    item: live_store.Provisional, learned: dict[str, str], fixes: corrections.Corrections
) -> Movement:
    """A provisional as the statement row it will be (a debit, or a credit for a received
    voucher): the same categorization (merchant rules, MCC learned from the statements) and
    corrections by its own fingerprint."""
    row = {
        "transacted_on": item.day.isoformat(),
        "description": item.merchant,
        "amount_cents": item.amount_cents,
        "direction": CREDIT if item.direction == "in" else "debit",
        "currency": item.currency,
        "mcc": None,
        "institution": item.institution,
        "kind": item.kind,
        "account": item.account,
    }
    return replace(_movement(row, learned, fixes, item.fingerprint), provisional=True)


def _movement(
    row: RowLike,
    learned: dict[str, str],
    fixes: corrections.Corrections,
    mark: str,
) -> Movement:
    day = date.fromisoformat(row["transacted_on"])
    legacy = categories.merchant_key(row["description"])
    if row["kind"] == "credit_card":
        merchant, chosen = legacy, fixes.category_for(mark, legacy)
    else:
        merchant = categories.bank_merchant_key(row["description"])
        previous = categories.previous_bank_key(row["description"])
        chosen = fixes.category_for(mark, merchant, _bank_kinds(row), (previous, legacy))
    amount = Decimal(row["amount_cents"]) / 100
    if row["kind"] != "credit_card":
        original = categories.categorize_bank(row["description"], row["direction"])
    elif _is_payment(row):
        original = categories.CARD_PAYMENT
    elif _is_promotion(row):
        original = categories.OTHER_INCOME
    else:
        original = categories.categorize(row["description"], row["mcc"], learned)
    return Movement(
        day=day,
        merchant=merchant,
        description=row["description"],
        category=chosen or original,
        amount=-amount if row["direction"] == CREDIT else amount,
        currency=row["currency"],
        institution=row["institution"],
        fingerprint=mark,
        one_off=fixes.is_one_off(mark),
        note=fixes.note_for(mark),
        corrected=chosen is not None,
        account=row["account"],
        original_category=original,
    )


def _bank_kinds(row: RowLike) -> tuple[categories.Kind, ...] | None:
    """Kinds a merchant rule can give a bank transaction; on cards, all of them.

    The same counterpart sends and receives ("LBTR JUAN PEREZ"), and a previous key was just
    the channel ("PAGO DE", "MB A"): without this limit, a rule meant for a deposit would also
    change the debits.
    """
    return _kinds_for(row["kind"], row["direction"] == CREDIT)


def _kinds_for(account_kind: str | None, credit: bool) -> tuple[categories.Kind, ...] | None:
    if account_kind in (None, "credit_card"):
        return None
    if credit:
        return ("income", "transfer")
    return ("expense", "transfer")


def _active_cards(conn: sqlite3.Connection) -> list[tuple[date, date]]:
    """First and last statement close of each card that still receives statements."""
    cuts = [
        (date.fromisoformat(first), date.fromisoformat(last))
        for first, last in conn.execute(_CUTS_BY_CARD)
    ]
    if not cuts:
        return []
    newest = max(last for _, last in cuts)
    return [(first, last) for first, last in cuts if newest - last <= _ACTIVE_WINDOW]


def complete_through(conn: sqlite3.Connection) -> date | None:
    """Last day with data from every active card (the oldest close among them)."""
    cards = _active_cards(conn)
    return min(last for _, last in cards) if cards else None


def first_full_month(conn: sqlite3.Connection) -> str | None:
    """First month fully covered by every active card.

    A card's first statement brings only the end of the month before its close; the close's
    month is complete with the next statement.
    """
    cards = _active_cards(conn)
    return max(first for first, _ in cards).strftime("%Y-%m") if cards else None


def last_full_month(through: date) -> str:
    """Last month fully covered up to `through`."""
    if (through + timedelta(days=1)).month != through.month:
        return through.strftime("%Y-%m")
    return (through.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")


def months_back(last: str, count: int) -> tuple[str, ...]:
    year, month = (int(part) for part in last.split("-"))
    found: list[str] = []
    for _ in range(count):
        found.append(f"{year:04d}-{month:02d}")
        year, month = (year, month - 1) if month > 1 else (year - 1, 12)
    return tuple(reversed(found))


def _select(movements: Iterable[Movement], currency: str, months: Sequence[str]) -> list[Movement]:
    wanted = set(months)
    return [m for m in movements if m.currency == currency and m.month in wanted]


def monthly_totals(
    movements: Iterable[Movement], currency: str, months: Sequence[str]
) -> dict[str, Decimal]:
    totals = dict.fromkeys(months, Decimal(0))
    for item in _select(movements, currency, months):
        totals[item.month] += item.amount
    return totals


def by_category(
    movements: Iterable[Movement], currency: str, months: Sequence[str]
) -> list[tuple[str, Decimal]]:
    totals: defaultdict[str, Decimal] = defaultdict(Decimal)
    for item in _select(movements, currency, months):
        totals[item.category] += item.amount
    return sorted(((name, total) for name, total in totals.items() if total), key=_by_amount)


def monthly_by_category(
    movements: Iterable[Movement], currency: str, months: Sequence[str]
) -> dict[str, dict[str, Decimal]]:
    """Spending of each category in each month; months without spending stay at zero."""
    table: dict[str, dict[str, Decimal]] = {}
    for item in _select(movements, currency, months):
        row = table.setdefault(item.category, dict.fromkeys(months, Decimal(0)))
        row[item.month] += item.amount
    return table


def top_merchants(
    movements: Iterable[Movement], currency: str, months: Sequence[str], limit: int
) -> list[MerchantTotal]:
    totals: defaultdict[str, Decimal] = defaultdict(Decimal)
    purchases: Counter[str] = Counter()
    for item in _select(movements, currency, months):
        totals[item.merchant] += item.amount
        if item.amount > 0:
            purchases[item.merchant] += 1
    ranked = sorted(totals.items(), key=_by_amount)[:limit]
    return [MerchantTotal(name, total, purchases[name]) for name, total in ranked]


def compare_month(
    movements: Sequence[Movement], currency: str, month: str, baseline: Sequence[str]
) -> list[CategoryChange]:
    """The month's spending by category against the monthly average of `baseline`.

    One-off expenses count in the month, but not in the average.
    """
    current = dict(by_category(movements, currency, (month,)))
    before = dict(by_category(regular(movements), currency, baseline))
    periods = Decimal(len(baseline) or 1)
    changes = [
        CategoryChange(name, current.get(name, Decimal(0)), before.get(name, Decimal(0)) / periods)
        for name in current.keys() | before.keys()
    ]
    return sorted(changes, key=lambda c: (-(c.current - c.average), c.category))


def regular(movements: Iterable[Movement]) -> list[Movement]:
    """Transactions without the one-off expenses: the basis of any average."""
    return [m for m in movements if not m.one_off]


def _by_amount(item: tuple[str, Decimal]) -> tuple[Decimal, str]:
    return (-item[1], item[0])
