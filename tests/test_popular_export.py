"""The PDF export of Popular's website (the "PDF" button of the transaction search)."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from michelito import db
from michelito.ingest import process_documents
from michelito.parsers import detect, popular_export, popular_web
from michelito.parsers.common import CREDIT, DEBIT, ParseError, validate_statement
from tests import samples
from tests.test_ingest import add_document

# spanish-data: begin
CHECKING_PRODUCT = "Cuenta corriente"
SAVINGS_PRODUCT = "Cuenta de ahorro"
# spanish-data: end


def test_the_export_is_detected_as_such() -> None:
    assert detect(samples.POPULAR_EXPORT) is popular_export
    assert detect(samples.POPULAR_EXPORT_USD) is popular_export


@pytest.mark.parametrize(
    "pages",
    [
        samples.POPULAR_WEB,
        samples.POPULAR_CUENTA_DOP,
        samples.POPULAR_PAGES,
        samples.BANRESERVAS,
        (samples.UNKNOWN,),
        (),
    ],
)
def test_other_documents_are_not_an_export(pages: tuple) -> None:
    assert not popular_export.matches(pages)


def test_the_export_is_stored_as_a_printout_of_the_account() -> None:
    statement = popular_export.parse(samples.POPULAR_EXPORT)

    assert statement.parser == popular_web.NAME
    assert statement.parser in db.PRINTOUT_PARSERS
    assert (statement.institution, statement.kind) == ("popular", "checking")
    assert (statement.product, statement.identifier) == (CHECKING_PRODUCT, "123456789")
    assert (statement.period_start, statement.period_end) == (date(2026, 1, 12), date(2026, 1, 20))
    assert statement.due_date is None


def test_every_row_across_pages_is_read_with_its_balance_chain() -> None:
    statement = popular_export.parse(samples.POPULAR_EXPORT)

    (section,) = statement.sections
    assert section.currency == "DOP"
    assert [t.transacted_on.day for t in section.transactions] == [12, 16, 17, 19, 20]
    assert section.previous_balance == Decimal("54998.50")
    assert section.closing_balance == Decimal("65996.25")
    assert section.printed_debits == Decimal("1502.25")
    assert section.printed_credits == Decimal("12500.00")
    assert not validate_statement(statement)


def test_the_comment_lines_above_and_below_join_their_row() -> None:
    (section,) = popular_export.parse(samples.POPULAR_EXPORT).sections

    _, card, _, tax, transfer = section.transactions
    assert card.description == "PAGO TARJETA TIENDA FICTICIA S.R.L. SANTO DOMINGO"
    assert (card.direction, card.amount) == (DEBIT, Decimal("1500.00"))
    assert tax.description == (
        "IMPUESTO 0.15% DGII 1 TRANS POR $ 1,500.00 Del 16/01/2026 Al 16/01/2026"
    )
    assert (transfer.description, transfer.direction) == (
        "TRANSFERENCIA RECIBIDA DE PERSONA INVENTADA",
        CREDIT,
    )


def test_the_check_column_is_the_reference_and_may_be_empty() -> None:
    (section,) = popular_export.parse(samples.POPULAR_EXPORT).sections

    assert [t.reference for t in section.transactions[:3]] == [
        "0000000000001",
        "0000000000002",
        None,
    ]
    assert section.transactions[0].balance == Decimal("64998.50")


def test_a_dollar_savings_account_states_its_currency() -> None:
    statement = popular_export.parse(samples.POPULAR_EXPORT_USD)

    (section,) = statement.sections
    assert (statement.kind, statement.product) == ("savings", SAVINGS_PRODUCT)
    assert statement.identifier == "987654321"
    assert section.currency == "USD"
    assert section.transactions[0].currency == "USD"
    assert section.previous_balance == Decimal("1500.00")


def test_an_overdraft_balance_is_negative() -> None:
    (section,) = popular_export.parse(samples.POPULAR_EXPORT_OVERDRAFT).sections

    assert section.closing_balance == Decimal("-3.02")
    assert section.previous_balance == Decimal("1512.07")


def test_a_broken_chain_does_not_validate() -> None:
    statement = popular_export.parse(samples.POPULAR_EXPORT_BROKEN_CHAIN)

    assert validate_statement(statement)


def test_an_export_without_movements_is_an_error() -> None:
    with pytest.raises(ParseError):
        popular_export.parse(samples.popular_export(()))


def test_mixed_currencies_are_an_error() -> None:
    rows = (samples.EXPORT_ROWS[0], (*samples.EXPORT_ROWS[1][:2], "US$1,500.00-",
                                     *samples.EXPORT_ROWS[1][3:]))  # fmt: skip
    with pytest.raises(ParseError):
        popular_export.parse(samples.popular_export(rows))


def test_an_amount_outside_a_row_is_an_error() -> None:
    pages = samples.popular_export(
        samples.EXPORT_ROWS, extra=((400.0, " " * 55 + "RD$  9,999.99"),)
    )
    with pytest.raises(ParseError):
        popular_export.parse(pages)


def test_a_row_without_a_balance_is_an_error() -> None:
    row = ("12/01/2026", ("DEPOSITO",), "10,000.00", "", None)
    with pytest.raises(ParseError):
        popular_export.parse(samples.popular_export((row,)))


_DOCUMENTS = {
    "export.pdf": samples.POPULAR_EXPORT,
    "export_again.pdf": samples.POPULAR_EXPORT,
    "broken.pdf": samples.POPULAR_EXPORT_BROKEN_CHAIN,
}


def _reader(path: Path, password: str) -> tuple:
    return _DOCUMENTS[path.name]


def test_ingest_stores_the_export_as_a_printout() -> None:
    with closing(db.connect(":memory:")) as conn:
        add_document(conn, "export.pdf")

        assert process_documents(conn, "x", _reader) == {"parsed": 1}
        document = conn.execute("SELECT parser FROM documents").fetchone()[0]
        stored = conn.execute("SELECT parser FROM statements").fetchone()[0]
        assert (document, stored) == (popular_export.NAME, popular_web.NAME)


def test_the_same_export_twice_is_a_duplicate() -> None:
    with closing(db.connect(":memory:")) as conn:
        add_document(conn, "export.pdf")
        add_document(conn, "export_again.pdf")

        assert process_documents(conn, "x", _reader) == {"parsed": 1, "duplicate": 1}


def test_ingest_refuses_an_export_whose_chain_breaks() -> None:
    with closing(db.connect(":memory:")) as conn:
        add_document(conn, "broken.pdf")

        assert process_documents(conn, "x", _reader) == {"invalid": 1}


def test_a_page_without_the_table_header_keeps_its_rows() -> None:
    first, second = samples.POPULAR_EXPORT
    headerless = tuple(line for line in second if "Comentarios" not in line.text)  # spanish-data

    statement = popular_export.parse((first, headerless))

    assert len(statement.sections[0].transactions) == 5
    assert statement.period_end == date(2026, 1, 20)


def test_a_comment_line_may_quote_an_amount_in_the_amount_column() -> None:
    quoted = " " * 16 + "PAGO A TERCERO POR UN MONTO QUE LLEGA HASTA" + " " * 1 + "1,512.07"
    pages = samples.popular_export(samples.EXPORT_ROWS, extra=((400.0, quoted),))

    assert len(popular_export.parse(pages).sections[0].transactions) == 5
