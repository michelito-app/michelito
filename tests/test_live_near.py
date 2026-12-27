"""Near statement matches: an unmatched provisional and the statement rows that are probably it
with another amount (see `.superpowers/sdd/near-statement-matches.md`)."""

from __future__ import annotations

import sqlite3
from datetime import date
from decimal import Decimal

import pytest

from michelito import db
from michelito.analysis import categories, corrections, live_near, live_store, spending
from michelito.analysis.live_match import Candidate, Open
from tests import alert_samples as samples
from tests.live_helpers import NOW, alert, card_statement, ingest_card, known_card, status
from tests.voucher_helpers import CHECKING, bank_statement, ingest_bank, insert_voucher


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    yield connection
    connection.close()


def _flow(conn: sqlite3.Connection) -> dict[str, spending.Movement]:
    return {m.fingerprint: m for m in spending.load_all(conn)}


def _row_fp(conn: sqlite3.Connection, description: str) -> str:
    return next(m.fingerprint for m in spending.load_all(conn) if m.description == description)


# --- similar() -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("alert_merchant", "description"),
    [
        ("RIDEAPP* PENDING.RIDEAPP.COM", "RIDEAPP *TRIP HELP.RIDEAPP.COM"),
        ("LUZSUR-WB", "LUZSUR-WB SANTO DOMINGO"),
        ("FALAFEL NORTE CENTRAL DELIV", "FALAFEL NORTE CENTRAL DELIV DISTRITO NACI"),
    ],
)
def test_these_merchants_are_similar(alert_merchant: str, description: str) -> None:
    assert live_near.similar(alert_merchant, description)


def test_a_trade_word_does_not_hide_the_same_merchant() -> None:
    assert live_near.similar("ZULU PAPELERIA", "PAPELERIA ZULU CENTRO SANTO DOMINGO")
    assert live_near.similar("FERRETERIA", "FERRETERIA SANTO DOMINGO")  # nothing but the trade
    assert live_near.similar("FERRETERIA QX", "PAGAYA*FERRETERIA QX")
    assert live_near.similar("QX", "QX SANTO DOMINGO")
    assert live_near.similar("QX", "QX CENTRO")
    assert live_near.similar("FERRETERIA", "FERRETERIA 0012")
    assert live_near.similar("QXZ", "QXZ 0012 SANTO DOMINGO")


def test_different_merchants_are_not_similar() -> None:
    assert not live_near.similar("COLMADO FICTICIO", "FARMACIA INVENTADA")


def test_place_and_noise_words_alone_do_not_make_merchants_similar() -> None:
    far = "HELADERIA MOREL DISTRITO NACIONAL SANTO DOMINGO"
    assert not live_near.similar("ZAPATOS SANTO DOMINGO", far)
    assert not live_near.similar("KIOSKO 24 SANTO DOMINGO", "BARBERIA ELEGANTE DOMINGO ESTE")


def test_a_shared_word_of_four_letters_or_more_is_enough() -> None:
    assert live_near.similar("PIZZA BRAVO", "BRAVO 0012 CENTRO COMERCIAL")
    assert not live_near.similar("KFZ GOMERA", "HELADOS KFZ")  # three letters are not enough


@pytest.mark.parametrize(
    ("alert_merchant", "description"),
    [
        ("TRANSF JUANITO PEREZ", "TRANSF MARIA GOMEZ"),
        ("SUPERMERCADO NORTE", "SUPERMERCADO ESTRELLA"),
        ("PAGO LUZSUR", "PAGO AGUAS DEL VALLE"),
        ("ZULU PAPELERIA", "REPARTOYA*PAPELERIA QRS"),
        ("FERRETERIA NORTE", "FERRETERIA ESTRELLA"),
        ("ESTACION ALFA", "ESTACION BETA"),
        ("RESTAURANTE ZULU", "RESTAURANTE ESTRELLA"),
        # Names made only of left-out words: the generic one does not count again.
        ("SUPERMERCADO NACIONAL", "SUPERMERCADO ESTRELLA"),
        ("FARMACIA NACIONAL", "FARMACIA ZULU"),
        ("PLAZA COLMADO", "PLAZA ZULU"),
        ("FARM", "FARMACIA ZULU"),
        ("FERRETERIA", "FERRETERIA ZULU"),
        # Next to nothing left once they are out: it is not a prefix of just anything.
        ("CAFETERIA LA", "LA BALLENA"),
        ("LA BALLENA", "CAFETERIA LA"),
        ("COLMADO DE", "DELFIN COMERCIAL"),
        ("HOTEL 5", "FERRETERIA 5"),
        ("HOTEL 100", "FERRETERIA 100"),
        ("PIZZERIA DEL", "DELFIN COMERCIAL"),
        ("SALON SAN", "SANDWICH ZULU"),
        ("COLMADO LOS", "LOSETAS ZULU"),
        ("TALLER MAR", "MARINA ZULU"),
    ],
)
def test_generic_words_do_not_make_merchants_similar(alert_merchant: str, description: str) -> None:
    assert not live_near.similar(alert_merchant, description)


# --- pure near rows --------------------------------------------------------------------------


def _open(**fields: object) -> Open:
    base: dict[str, object] = {
        "id": 1,
        "account": "a",
        "day": date(2026, 2, 10),
        "amount_cents": 100000,
        "currency": "DOP",
        "merchant": "LUZSUR-WB",
        "last4": "5151",
    }
    return Open(**(base | fields))  # type: ignore[arg-type]


def _candidate(fp: str, **fields: object) -> Candidate:
    base: dict[str, object] = {
        "fingerprint": fp,
        "account": "a",
        "day": date(2026, 2, 10),
        "amount_cents": 100003,
        "currency": "DOP",
        "description": "LUZSUR-WB SANTO DOMINGO",
        "last4": "5151",
        "order": 0,
    }
    return Candidate(**(base | fields))  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("cents", "near"),
    [(70000, True), (69999, False), (130000, True), (130001, False), (100000, False)],
)
def test_near_rows_are_within_thirty_percent_and_never_equal(cents: int, near: bool) -> None:
    found = live_near.find([_open()], [_candidate("x", amount_cents=cents)])
    assert bool(found.get(1)) is near


@pytest.mark.parametrize(("offset", "near"), [(-2, False), (-1, True), (5, True), (6, False)])
def test_near_rows_use_the_matching_window(offset: int, near: bool) -> None:
    day = date.fromordinal(date(2026, 2, 10).toordinal() + offset)
    assert bool(live_near.find([_open()], [_candidate("x", day=day)]).get(1)) is near


def test_near_rows_need_the_same_account_currency_direction_and_a_similar_merchant() -> None:
    assert live_near.find([_open()], [_candidate("x", account="b")]) == {}
    assert live_near.find([_open()], [_candidate("x", currency="USD")]) == {}
    assert live_near.find([_open()], [_candidate("x", direction="credit")]) == {}
    assert live_near.find([_open()], [_candidate("x", description="FARMACIA INVENTADA")]) == {}
    assert live_near.find([_open(excluded="x")], [_candidate("x")]) == {}


def test_rows_with_user_state_are_near_except_for_linked_alerts_and_vouchers() -> None:
    assert live_near.find([_open()], [_candidate("x")], blocked={"x"})[1][0].fingerprint == "x"
    assert live_near.find([_open()], [_candidate("x")], blocked={"x"}, linked={1}) == {}
    voucher = _open(voucher=True)
    assert live_near.find([voucher], [_candidate("x", statement_id=1)], blocked={"x"}) == {}
    assert live_near.find([voucher], [_candidate("x", statement_id=1)])[1]


def test_a_voucher_only_has_near_rows_of_later_statements() -> None:
    voucher = _open(voucher=True, after_statement=3)
    assert live_near.find([voucher], [_candidate("x", statement_id=3)]) == {}
    assert live_near.find([voucher], [_candidate("x", statement_id=4)])[1][0].fingerprint == "x"


def test_near_rows_come_best_first() -> None:
    rows = [
        _candidate("far", amount_cents=120000, order=0),
        _candidate("close", amount_cents=100500, order=1),
        _candidate("other", description="LUZSUR PAGO", amount_cents=100100, order=2),
    ]
    found = live_near.find([_open()], rows)
    assert [r.fingerprint for r in found[1]] == ["close", "far", "other"]


def test_one_row_shadows_one_alert_only() -> None:
    alerts = [_open(id=1, amount_cents=99000), _open(id=2, amount_cents=100000)]
    rows = [_candidate("x")]
    found = live_near.find(alerts, rows)
    assert set(found) == {1, 2}
    shadows = live_near.shadow(alerts, found, eligible={1, 2})
    assert {k: v.fingerprint for k, v in shadows.items()} == {2: "x"}  # the closest amount
    assert live_near.shadow(alerts, found, eligible={1}) == {1: rows[0]}


def test_shadow_ties_go_to_the_closest_date_then_the_oldest_alert() -> None:
    rows = [_candidate("x", day=date(2026, 2, 11))]
    later = [_open(id=1, day=date(2026, 2, 10)), _open(id=2, day=date(2026, 2, 11))]
    found = live_near.find(later, rows)
    assert set(live_near.shadow(later, found, {1, 2})) == {2}
    same = [_open(id=5), _open(id=4)]
    found = live_near.find(same, [_candidate("x")])
    assert set(live_near.shadow(same, found, {4, 5})) == {4}


# --- through the database --------------------------------------------------------------------

RIDE = "RIDEAPP *TRIP HELP.RIDEAPP.COM"


def _ride(conn: sqlite3.Connection, charged: str = "104.00") -> str:
    """A ride alerted as a 100.00 hold and charged with its final fare."""
    known_card(conn)
    mark = alert(
        conn, "a1", amount="100.00", day="05/02/2026", merchant="RIDEAPP* PENDING.RIDEAPP.COM"
    )
    ingest_card(conn, card_statement("2026-02-28", [("2026-02-06", RIDE, charged)]))
    return mark


def test_a_near_row_shadows_the_alert_and_counts_instead(conn) -> None:
    mark = _ride(conn)
    assert status(conn, mark) == "provisional"  # never confirmed on its own
    row = _row_fp(conn, RIDE)
    near = live_near.near_rows(conn)
    assert [r.fingerprint for r in near[mark]] == [row]
    assert live_near.shadowed(conn) == {mark: row}
    flow = _flow(conn)
    assert mark not in flow
    assert flow[row].amount == Decimal("104.00")
    february = [m for m in flow.values() if m.month == "2026-02"]
    assert sum(m.amount for m in february) == Decimal("104.00")


def test_exact_cents_still_confirm_on_their_own(conn) -> None:
    mark = _ride(conn, charged="100.00")
    assert status(conn, mark) == "confirmed"
    assert live_near.near_rows(conn) == {}


def test_an_alert_whose_window_is_not_covered_has_no_near_rows(conn) -> None:
    known_card(conn)
    mark = alert(conn, "a1", amount="100.00", day="26/02/2026", merchant="RIDEAPP* PENDING")
    ingest_card(conn, card_statement("2026-02-28", [("2026-02-27", RIDE, "104.00")]))
    assert mark not in live_near.near_rows(conn)
    assert mark in _flow(conn)


def test_two_alerts_near_one_row_shadow_only_one(conn) -> None:
    known_card(conn)
    first = alert(conn, "a1", amount="1,000.00", day="05/02/2026", merchant="LUZSUR-WB")
    second = alert(conn, "a2", amount="990.00", day="05/02/2026", merchant="LUZSUR-WB")
    ingest_card(
        conn, card_statement("2026-02-28", [("2026-02-06", "LUZSUR-WB SANTO DOMINGO", "1000.03")])
    )
    near = live_near.near_rows(conn)
    assert set(near) == {first, second}
    assert set(live_near.shadowed(conn)) == {first}
    flow = _flow(conn)
    assert first not in flow
    assert second in flow  # the total never goes below what was really charged


def test_keep_unshadows_but_the_near_rows_stay_listed(conn) -> None:
    mark = _ride(conn)
    with conn:
        live_store.decide(conn, mark, "keep", NOW)
    assert live_near.shadowed(conn) == {}
    assert mark in live_near.near_rows(conn)
    assert mark in _flow(conn)


def test_discard_hides_the_alert_and_it_has_no_near_rows(conn) -> None:
    mark = _ride(conn)
    with conn:
        live_store.decide(conn, mark, "discard", NOW)
    assert live_near.near_rows(conn) == {}
    assert mark not in _flow(conn)


def test_editing_the_shadowing_row_keeps_the_shadow(conn) -> None:
    mark = _ride(conn)
    row = _row_fp(conn, RIDE)
    with conn:
        corrections.set_note(conn, row, "el viaje al aeropuerto")  # spanish-data
        corrections.set_transaction_category(conn, row, categories.RESTAURANTS)
    assert live_near.shadowed(conn) == {mark: row}
    assert mark not in _flow(conn)


def test_link_to_a_row_with_user_state_keeps_the_rows_identity(conn) -> None:
    mark = _ride(conn)
    row = _row_fp(conn, RIDE)
    with conn:
        corrections.set_note(conn, row, "el viaje al aeropuerto")  # spanish-data
    with conn:
        live_near.link(conn, mark, row, NOW)
    stored = conn.execute(
        "SELECT status, statement_fingerprint, keeps_identity FROM alerts WHERE id = ?",
        (live_store.alert_id(mark),),
    ).fetchone()
    assert tuple(stored) == ("confirmed", row, 0)
    flow = _flow(conn)
    assert mark not in flow
    assert flow[row].note == "el viaje al aeropuerto"  # spanish-data
    assert sum(m.amount for m in flow.values() if m.month == "2026-02") == Decimal("104.00")


def test_a_linked_alert_never_gets_a_row_with_user_state(conn) -> None:
    from tests.ledger_helpers import share  # noqa: PLC0415

    mark = _ride(conn)
    with conn:
        share(conn, mark, Decimal("100.00"), people=2, with_whom="Ana")
        corrections.set_note(conn, _row_fp(conn, RIDE), "otro viaje")  # spanish-data
    assert mark not in live_near.near_rows(conn)


def test_an_exact_match_by_another_alert_releases_the_shadow(conn) -> None:
    mark = _ride(conn)
    row = _row_fp(conn, RIDE)
    other = alert(conn, "a2", amount="104.00", day="06/02/2026", merchant="RIDEAPP* TRIP")
    assert status(conn, other) == "confirmed"
    assert live_near.shadowed(conn) == {}
    assert mark in _flow(conn)
    with pytest.raises(live_near.NotNear):
        live_near.link(conn, mark, row, NOW)


def test_a_reversal_voids_a_shadowed_alert(conn) -> None:
    mark = _ride(conn)
    alert(conn, "r1", amount="100.00", day="06/02/2026", merchant="RIDEAPP* PENDING.RIDEAPP.COM",
          status=samples.REVERSED)  # fmt: skip
    assert live_store.decisions(conn).get(mark) == "void"
    assert live_near.near_rows(conn) == {}
    flow = _flow(conn)
    assert mark not in flow
    assert flow[_row_fp(conn, RIDE)].amount == Decimal("104.00")


def test_a_linked_alert_is_never_shadowed(conn) -> None:
    from tests.ledger_helpers import share  # noqa: PLC0415

    mark = _ride(conn)
    with conn:
        share(conn, mark, Decimal("100.00"), people=2, with_whom="Ana")
    assert mark in live_near.near_rows(conn)
    assert live_near.shadowed(conn) == {}
    assert mark in _flow(conn)


def test_link_confirms_the_alert_with_its_identity(conn) -> None:
    mark = _ride(conn)
    row = _row_fp(conn, RIDE)
    with conn:
        corrections.set_transaction_category(conn, mark, categories.RESTAURANTS)
        corrections.set_note(conn, mark, "al aeropuerto")  # spanish-data
        live_store.decide(conn, mark, "keep", NOW)
    with conn:
        live_near.link(conn, mark, row, NOW)
    assert status(conn, mark) == "confirmed"
    stored = conn.execute(
        "SELECT statement_fingerprint, keeps_identity FROM alerts WHERE id = ?",
        (live_store.alert_id(mark),),
    ).fetchone()
    assert tuple(stored) == (row, 1)
    assert mark not in live_store.decisions(conn)  # the Keep is cleared
    flow = _flow(conn)
    assert row not in flow
    linked = flow[mark]
    assert (linked.description, linked.amount, linked.provisional) == (
        RIDE,
        Decimal("104.00"),
        False,
    )
    assert (linked.ref, linked.note) == (categories.RESTAURANTS, "al aeropuerto")  # spanish-data
    assert live_near.near_rows(conn) == {}


def test_link_refuses_a_row_that_is_not_near(conn) -> None:
    mark = _ride(conn)
    with pytest.raises(live_near.NotNear):
        live_near.link(conn, mark, "not-a-row", NOW)
    assert status(conn, mark) == "provisional"


# --- vouchers --------------------------------------------------------------------------------

TRANSFER = "TRANSF JUANITO FICTICIO 0042"


def _voucher(conn: sqlite3.Connection, *rows: tuple[str, str, str, str]) -> str:
    """A sent voucher of 5,000.00 on a checking account; its statement comes after it."""
    first = bank_statement(
        "checking", "777-0", "2026-01-31", [("2026-01-10", "DEPOSITO", "1.00", "credit")]
    )
    assert ingest_bank(conn, first) == "parsed"
    mark = insert_voucher(conn, CHECKING, "2026-02-05", 500000, "out", "JUANITO FICTICIO")
    later = bank_statement("checking", "777-0", "2026-02-28", list(rows), "2026-02-01")
    assert ingest_bank(conn, later) == "parsed"
    return mark


def test_a_voucher_is_shadowed_by_a_near_row_of_a_later_statement(conn) -> None:
    mark = _voucher(conn, ("2026-02-06", TRANSFER, "5100.00", "debit"))
    assert status(conn, mark) == "provisional"
    row = _row_fp(conn, TRANSFER)
    assert live_near.shadowed(conn) == {mark: row}
    assert mark not in _flow(conn)
    with conn:
        live_near.link(conn, mark, row, NOW)
    flow = _flow(conn)
    assert flow[mark].description == TRANSFER
    assert row not in flow


def test_a_voucher_has_no_near_row_in_the_other_direction(conn) -> None:
    mark = _voucher(conn, ("2026-02-06", TRANSFER, "5100.00", "credit"))
    assert live_near.near_rows(conn) == {}
    assert mark in _flow(conn)


def test_a_voucher_never_gets_a_row_with_user_state(conn) -> None:
    mark = _voucher(conn, ("2026-02-06", TRANSFER, "5100.00", "debit"))
    with conn:
        corrections.set_note(conn, _row_fp(conn, TRANSFER), "renta")  # spanish-data
    assert mark not in live_near.near_rows(conn)
    assert mark in _flow(conn)


def test_a_bank_alert_follows_the_card_rules(conn) -> None:
    first = bank_statement(
        "checking", "777-0", "2026-01-31", [("2026-01-10", "DEPOSITO", "1.00", "credit")]
    )
    assert ingest_bank(conn, first) == "parsed"
    made = live_store.Made("bank-1", CHECKING, "0000", date(2026, 2, 5), 500000, "DOP", "LUZSUR-WB")
    with conn:
        mark = live_store.add_made_up(conn, made, NOW)
    later = bank_statement(
        "checking",
        "777-0",
        "2026-02-28",
        [("2026-02-06", "LUZSUR-WB SANTO DOMINGO", "5100.00", "debit")],
        "2026-02-01",
    )
    assert ingest_bank(conn, later) == "parsed"
    row = _row_fp(conn, "LUZSUR-WB SANTO DOMINGO")
    with conn:
        corrections.set_note(conn, row, "la luz")  # spanish-data
    assert live_near.shadowed(conn) == {mark: row}
    assert mark not in _flow(conn)


# --- cost ------------------------------------------------------------------------------------


def _statements_read(conn: sqlite3.Connection, call) -> list[str]:  # noqa: ANN001
    seen: list[str] = []
    conn.set_trace_callback(seen.append)
    try:
        call()
    finally:
        conn.set_trace_callback(None)
    return [q for q in seen if "FROM transactions" in q]


def test_no_statement_row_is_read_without_an_eligible_alert(conn) -> None:
    mark = _ride(conn)
    with conn:
        live_store.decide(conn, mark, "keep", NOW)
    assert _statements_read(conn, lambda: live_near.shadowed(conn)) == []
    assert _statements_read(conn, lambda: spending.load_all(conn))  # the flow itself reads them
    known = db.connect(":memory:")
    known_card(known)
    assert _statements_read(known, lambda: live_near.load(known)) == []
    known.close()


def test_statement_rows_are_read_only_around_the_alerts(conn) -> None:
    _ride(conn)
    queries = _statements_read(conn, lambda: live_near.load(conn))
    assert queries
    assert all("BETWEEN" in q for q in queries)
