"""Parser of the PDF export of Popular's website (checking or savings account).

It is what the "PDF" button of the website's transaction search downloads, not the page printed
from the browser (`popular_web`, whose layout is different). It is not a statement either: it
is stored as one more printout of the portal (`popular_web.NAME`, one of `db.PRINTOUT_PARSERS`),
so it covers its range and gives way to the official statements, and an export and a printout
of the same range are the same document for the duplicate check.

The first page has a title, the holder, the account (its type and number, see `_ACCOUNT`) and a
summary (current balance, balance at the last cut-off…). Then comes a
table with date, comments, amount, balance and check number. The amount and the balance carry
their currency in a word of their own ("RD$", "US$"); a debit has a trailing "-" ("1,500.00-"),
an overdraft a leading one ("-3.02"). A lone "-" sits before the amount's currency on every
row. The check number (the bank's reference) may be missing. A long comment is spread over
lines above and below the row, which is why each loose comment line goes to the row closest in
height. The header repeats on every page. It prints no totals: what is validated is the balance
chain, row by row. Rows go from oldest to newest.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from michelito.parsers import popular_web
from michelito.parsers.common import (
    CREDIT,
    DEBIT,
    Line,
    Page,
    ParseError,
    Section,
    Statement,
    Transaction,
    Word,
    normalize,
    parse_amount,
    parse_date,
)

NAME = "popular_export"
INSTITUTION = "popular"
# Stored as the portal's printout: see the module's docstring.
STORED_AS = popular_web.NAME

_DATE = re.compile(r"^\d{2}/\d{2}/\d{4}$")
_MONEY = re.compile(r"^(?P<lead>-)?(?P<amount>\d{1,3}(?:,\d{3})*\.\d{2})(?P<trail>-)?$")
_SYMBOLS = {"RD$": "DOP", "US$": "USD"}
# A word is in a column if its left edge is within this distance of the header's.
_COLUMN_TOLERANCE = 12.0
# A comment line goes to the closest row if it is at this height or less (rows are ~21 apart,
# their comment lines ~6 above or below).
_ATTACH_DISTANCE = 12.0
# The export's Spanish text (normalized: lowercase, no accents).
# spanish-data: begin
_TITLE = "estado de cuenta"
_ACCOUNT = re.compile(r"^cuenta (?P<type>corriente|de ahorros?) (?P<number>\d{6,})$")
_KINDS = {
    "corriente": ("checking", "Cuenta corriente"),
    "de ahorro": ("savings", "Cuenta de ahorro"),
    "de ahorros": ("savings", "Cuenta de ahorro"),
}
_DAY = "fecha"  # table column headers
_COMMENTS = "comentarios"
_AMOUNT = "monto"
_BALANCE = "balance"
_CHECK = "cheque"
# spanish-data: end
_HEADER = (_DAY, _COMMENTS, _AMOUNT, _BALANCE)


@dataclass(frozen=True)
class _Columns:
    day: float
    comments: float
    amount: float
    balance: float
    check: float | None


@dataclass(frozen=True)
class _Row:
    page: int
    top: float
    day: date
    inline: str
    amount: Decimal
    balance: Decimal
    currency: str
    reference: str | None
    raw: str


def matches(pages: tuple[Page, ...]) -> bool:
    if not pages:
        return False
    texts = [normalize(line.text) for line in pages[0]]
    return (
        _TITLE in texts
        and any(_ACCOUNT.match(text) for text in texts)
        and any(_is_header(line) for line in pages[0])
    )


def parse(pages: tuple[Page, ...]) -> Statement:
    if not pages:
        raise ParseError("empty document")
    kind, product, identifier = _account(pages[0])
    rows, details = _rows_and_details(pages)
    if not rows:
        raise ParseError("the export has no movements")
    currencies = {row.currency for row in rows}
    if len(currencies) != 1:
        raise ParseError("the export mixes currencies")
    currency = currencies.pop()
    transactions = tuple(
        _transaction(row, details.get(index, []), currency) for index, row in enumerate(rows)
    )
    first = rows[0]
    section = Section(
        currency=currency,
        previous_balance=first.balance - first.amount,
        closing_balance=rows[-1].balance,
        minimum_payment=None,
        credit_limit=None,
        printed_debits=_sum(transactions, DEBIT),
        printed_credits=_sum(transactions, CREDIT),
        transactions=transactions,
    )
    days = [row.day for row in rows]
    return Statement(
        parser=STORED_AS,
        institution=INSTITUTION,
        kind=kind,
        product=product,
        identifier=identifier,
        period_end=max(days),
        due_date=None,
        sections=(section,),
        period_start=min(days),
    )


def _account(page: Page) -> tuple[str, str, str]:
    for line in page:
        found = _ACCOUNT.match(normalize(line.text))
        if found:
            kind, product = _KINDS[found["type"]]
            return kind, product, found["number"]
    raise ParseError("the account was not found in the header")


def _is_header(line: Line) -> bool:
    keys = {normalize(word.text) for word in line.words}
    return all(name in keys for name in _HEADER)


def _columns(line: Line) -> _Columns:
    found: dict[str, Word] = {}
    for word in line.words:
        found.setdefault(normalize(word.text), word)
    check = found.get(_CHECK)
    return _Columns(
        day=found[_DAY].x0,
        comments=found[_COMMENTS].x0,
        amount=found[_AMOUNT].x0,
        balance=found[_BALANCE].x0,
        check=check.x0 if check else None,
    )


def _rows_and_details(
    pages: tuple[Page, ...],
) -> tuple[list[_Row], dict[int, list[tuple[float, str]]]]:
    """Rows (in order) and, per row, the comment lines that belong to it."""
    rows: list[_Row] = []
    loose: list[tuple[int, float, str]] = []
    columns: _Columns | None = None
    for number, page in enumerate(pages):
        # What comes before the table header (the account's header and summary) is not table;
        # a page without a table header goes on with the previous page's columns, so that its
        # rows are not lost silently.
        in_table = not any(_is_header(line) for line in page)
        for line in page:
            if _is_header(line):
                columns, in_table = _columns(line), True
                continue
            if columns is None or not in_table:
                continue
            row = _row(line, columns, number)
            if row is not None:
                rows.append(row)
            elif _has_money(line, columns):
                # An amount outside a row would be a movement lost silently.
                raise ParseError("a line with an amount outside a row")
            elif _near(line.words[0].x0, columns.comments):
                loose.append((number, line.words[0].top, line.text))
    details: dict[int, list[tuple[float, str]]] = {}
    for page_number, top, text in loose:
        owner = _nearest_row(rows, page_number, top)
        if owner is not None:
            details.setdefault(owner, []).append((top, text))
    return rows, details


def _row(line: Line, columns: _Columns, page: int) -> _Row | None:
    """The row that starts with its date; if the amount or the balance is not in its column it
    fails (a row lost silently would only be noticed if it breaks the chain)."""
    words = line.words
    if not (_DATE.match(words[0].text) and _near(words[0].x0, columns.day)):
        return None
    amount = _in_column(words, columns.amount)
    balance = _in_column(words, columns.balance)
    if amount is None or balance is None:
        raise ParseError(f"row of {words[0].text} without amount or balance")
    amount_symbol, balance_symbol = words[amount - 1].text, words[balance - 1].text
    if amount_symbol not in _SYMBOLS or balance_symbol != amount_symbol:
        raise ParseError(f"row of {words[0].text} without a currency or with two")
    middle = list(words[1 : amount - 1])
    if middle and middle[-1].text == "-":
        middle.pop()
    check = words[balance + 1 :]
    reference = " ".join(word.text for word in check) or None
    if check and columns.check is not None and not _near(check[0].x0, columns.check):
        raise ParseError(f"row of {words[0].text} with something after the balance")
    return _Row(
        page=page,
        top=words[0].top,
        day=parse_date(words[0].text),
        inline=" ".join(word.text for word in middle),
        amount=_money(words[amount].text),
        balance=_money(words[balance].text),
        currency=_SYMBOLS[amount_symbol],
        reference=reference,
        raw=line.text,
    )


def _in_column(words: tuple[Word, ...], left: float) -> int | None:
    """The index of the amount that starts at that column (after its currency word)."""
    for index, word in enumerate(words):
        if index > 0 and _near(word.x0, left) and _MONEY.match(word.text):
            return index
    return None


def _has_money(line: Line, columns: _Columns) -> bool:
    """An amount in the amount or balance column after its currency word: what a row has. A
    comment may quote an amount on its own, even one that reaches those columns."""
    words = line.words
    return any(
        _MONEY.match(word.text)
        and words[index - 1].text in _SYMBOLS
        and (_near(word.x0, columns.amount) or _near(word.x0, columns.balance))
        for index, word in enumerate(words)
        if index > 0
    )


def _near(x: float, column: float) -> bool:
    return abs(x - column) <= _COLUMN_TOLERANCE


def _money(text: str) -> Decimal:
    found = _MONEY.match(text)
    if found is None or (found["lead"] and found["trail"]):
        raise ParseError(f"invalid amount: {text!r}")
    value = parse_amount(found["amount"])
    return -value if found["lead"] or found["trail"] else value


def _nearest_row(rows: list[_Row], page: int, top: float) -> int | None:
    """The row of the same page closest in height; on a tie, the one above."""
    candidates = [(abs(row.top - top), index) for index, row in enumerate(rows) if row.page == page]
    if not candidates:
        return None
    distance, index = min(candidates)
    return index if distance <= _ATTACH_DISTANCE else None


def _transaction(row: _Row, details: list[tuple[float, str]], currency: str) -> Transaction:
    pieces = sorted([(row.top, row.inline), *details])
    return Transaction(
        transacted_on=row.day,
        posted_on=row.day,
        description=" ".join(" ".join(text for _, text in pieces).split()),
        amount=abs(row.amount),
        direction=DEBIT if row.amount < 0 else CREDIT,
        currency=currency,
        reference=row.reference,
        mcc=None,
        raw_line=row.raw,
        balance=row.balance,
    )


def _sum(transactions: tuple[Transaction, ...], direction: str) -> Decimal:
    return sum((item.amount for item in transactions if item.direction == direction), Decimal(0))
