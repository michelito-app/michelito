""" "Was it reversed?" in Review (`reversal_suggest`): an undecided provisional followed, within
two days, by another charge of the same merchant on the same account with another amount.
Invented data only."""

from __future__ import annotations

from contextlib import closing
from dataclasses import replace
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db, dossier
from michelito.analysis import categories, reversal_suggest
from michelito.analysis.reversal_suggest import Suggestion
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web.app import create_app
from tests.ledger_helpers import share
from tests.live_helpers import alert, card_statement, ingest_card, known_card

CARD = "popular:credit_card"
OTHER = "bhd:credit_card"
SHOP = "TIENDA FICTICIA"


def _move(
    fingerprint: str,
    day: str,
    amount: str,
    *,
    provisional: bool = False,
    account: str = CARD,
    merchant: str = SHOP,
    currency: str = "DOP",
) -> Movement:
    return Movement(
        day=date.fromisoformat(day),
        merchant=merchant,
        description=merchant,
        category="groceries",
        amount=Decimal(amount),
        currency=currency,
        institution="popular",
        fingerprint=fingerprint,
        account=account,
        provisional=provisional,
    )


FIRST = _move("alert-1", "2026-03-03", "1900.00", provisional=True)


def _find(*later: Movement, first: Movement = FIRST) -> dict[str, Suggestion]:
    return reversal_suggest.find([first], [first, *later])


def test_another_amount_the_same_day_is_a_suggestion() -> None:
    second = _move("alert-2", "2026-03-03", "1520.00", provisional=True)
    assert _find(second) == {
        "alert-1": Suggestion("alert-2", date(2026, 3, 3), 152000, "DOP", SHOP),
    }


def test_the_same_amount_is_left_to_the_duplicate_check() -> None:
    assert _find(_move("alert-2", "2026-03-03", "1900.00", provisional=True)) == {}


def test_two_days_after_counts_three_do_not() -> None:
    assert set(_find(_move("row-1", "2026-03-05", "1520.00"))) == {"alert-1"}
    assert _find(_move("row-1", "2026-03-06", "1520.00")) == {}


def test_a_charge_before_it_is_not_a_later_one() -> None:
    assert _find(_move("row-1", "2026-03-02", "1520.00")) == {}


def test_another_card_currency_direction_or_merchant_is_not_it() -> None:
    assert _find(_move("row-1", "2026-03-03", "1520.00", account=OTHER)) == {}
    assert _find(_move("row-1", "2026-03-03", "15.20", currency="USD")) == {}
    assert _find(_move("row-1", "2026-03-03", "-1520.00")) == {}
    assert _find(_move("row-1", "2026-03-03", "1520.00", merchant="FARMACIA INVENTADA")) == {}


def test_a_similar_merchant_text_is_the_same_merchant() -> None:
    second = _move("row-1", "2026-03-04", "1520.00", merchant="TIENDA FICTICIA SANTO DOMINGO")
    assert set(_find(second)) == {"alert-1"}


def test_the_closest_in_time_wins() -> None:
    found = _find(
        _move("row-2", "2026-03-05", "1400.00"),
        _move("row-1", "2026-03-04", "1520.00"),
    )
    assert found["alert-1"].other_fingerprint == "row-1"


RIDES = "VIAJES INVENTADOS"


def _rides(*days: str) -> list[Movement]:
    """Earlier charges of a merchant charged often (made-up rides)."""
    return [_move(f"ride-{i}", day, "150.00", merchant=RIDES) for i, day in enumerate(days)]


USUAL_RIDES = _rides("2026-02-05", "2026-02-12", "2026-02-19", "2026-02-24", "2026-03-01")


def test_a_merchant_charged_often_is_not_asked_about_another_amount() -> None:
    # Several rides the same day are several rides, not a reversal and a corrected charge.
    first = _move("alert-1", "2026-03-03", "54.00", provisional=True, merchant=RIDES)
    second = _move("alert-2", "2026-03-03", "84.00", provisional=True, merchant=RIDES)
    assert reversal_suggest.find([first], [*USUAL_RIDES, first, second]) == {}


def test_a_merchant_charged_often_is_still_asked_about_an_almost_equal_amount() -> None:
    first = _move("alert-1", "2026-03-03", "1000.00", provisional=True, merchant=RIDES)
    second = _move("alert-2", "2026-03-03", "1040.00", provisional=True, merchant=RIDES)
    assert set(reversal_suggest.find([first], [*USUAL_RIDES, first, second])) == {"alert-1"}


def test_only_the_last_thirty_days_make_a_merchant_charged_often() -> None:
    old = _rides("2026-01-05", "2026-01-12", "2026-01-19", "2026-01-24", "2026-01-30")
    first = _move("alert-1", "2026-03-03", "54.00", provisional=True, merchant=RIDES)
    second = _move("alert-2", "2026-03-03", "84.00", provisional=True, merchant=RIDES)
    assert set(reversal_suggest.find([first], [*old, first, second])) == {"alert-1"}


def _almost_equal_pair() -> tuple[Movement, Movement]:
    first = _move("alert-1", "2026-03-03", "85.00", provisional=True, merchant=RIDES)
    return first, _move("alert-2", "2026-03-03", "87.00", provisional=True, merchant=RIDES)


def test_two_answers_of_two_purchases_stop_the_question_at_that_merchant() -> None:
    first, second = _almost_equal_pair()
    flow = [*USUAL_RIDES, first, second]
    once, twice = {"ride-0"}, {"ride-0", "ride-1"}
    assert set(reversal_suggest.find([first], flow, answered=once)) == {"alert-1"}
    assert reversal_suggest.find([first], flow, answered=twice) == {}


def test_answers_at_another_merchant_do_not_stop_the_question() -> None:
    first, second = _almost_equal_pair()
    others = [_move(f"shop-{i}", "2026-02-20", "500.00") for i in range(2)]
    flow = [*USUAL_RIDES, *others, first, second]
    assert set(reversal_suggest.find([first], flow, answered={"shop-0", "shop-1"})) == {"alert-1"}


def test_answers_at_a_merchant_that_shares_a_word_do_not_stop_the_question() -> None:
    # `live_near.similar` finds these alike: good to ask, not to stop asking.
    first = _move("alert-1", "2026-03-03", "900.00", provisional=True, merchant="ESTACION BETA")
    second = _move("alert-2", "2026-03-03", "950.00", provisional=True, merchant="ESTACION BETA")
    others = [_move(f"gas-{i}", "2026-02-20", "500.00", merchant="ESTACION ALFA") for i in range(2)]
    flow = [*others, first, second]
    assert set(reversal_suggest.find([first], flow, answered={"gas-0", "gas-1"})) == {"alert-1"}


def test_an_answered_one_still_comes_out_so_it_can_be_undone() -> None:
    first, second = _almost_equal_pair()
    flow = [*USUAL_RIDES, first, second]
    answered = {"alert-1", "ride-0", "ride-1"}
    assert set(reversal_suggest.find([first], flow, answered=answered)) == {"alert-1"}


def test_two_alerts_the_same_day_suggest_only_on_the_first() -> None:
    second = _move("alert-2", "2026-03-03", "1520.00", provisional=True)
    assert set(reversal_suggest.find([FIRST, second], [FIRST, second])) == {"alert-1"}


def test_only_the_given_provisionals_are_asked_about() -> None:
    # The caller leaves out the kept, reversed and shadowed ones: only those given are asked.
    second = _move("row-1", "2026-03-03", "1520.00")
    assert reversal_suggest.find([], [FIRST, second]) == {}
    statement_row = replace(FIRST, provisional=False)
    assert reversal_suggest.find([statement_row], [statement_row, second]) == {}


def _pair(category: str) -> tuple[Movement, Movement]:
    first = replace(FIRST, category=category)
    return first, replace(
        _move("alert-2", "2026-03-04", "500.00", provisional=True), category=category
    )


def test_two_incomes_are_never_asked_about() -> None:
    first, second = _pair(categories.SALARY)
    assert reversal_suggest.find([first], [first, second]) == {}


def test_two_own_transfers_are_never_asked_about() -> None:
    first, second = _pair(categories.OWN_TRANSFER)
    assert reversal_suggest.find([first], [first, second]) == {}


def test_a_voucher_pair_is_never_asked_about() -> None:
    second = _move("alert-2", "2026-03-04", "1520.00", provisional=True)
    assert reversal_suggest.find([FIRST], [FIRST, second], {"alert-1"}) == {}
    assert reversal_suggest.find([FIRST], [FIRST, second], {"alert-2"}) == {}
    assert set(reversal_suggest.find([FIRST], [FIRST, second])) == {"alert-1"}


# Through the board API, on a synthetic card with two alerts of the same store.

WRITE = {"X-Michelito": "1"}
MARCH = "2026-03"
REASON = (
    "¿El banco cambió el cargo de RD$ 1,900 por el de RD$ 1,520 "  # spanish-ui
    "del 3 de marzo en {merchant}, o son dos compras?"  # spanish-ui
)


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "suggest.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        ingest_card(
            conn,
            card_statement("2026-02-28", [("2026-02-20", "SUPERMERCADO FICTICIO", "1000.00")]),
        )
        alert(conn, "a1", amount="1,900.00", day="03/03/2026", merchant=SHOP)
        alert(conn, "a2", amount="1,520.00", day="03/03/2026", merchant=SHOP)
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: date(2026, 3, 6)), "http://127.0.0.1")


def _suggestions(client: TestClient, **params: str) -> list[dict]:
    response = client.get("/api/review", params={"month": MARCH, **params})
    assert response.status_code == 200, response.text
    return [i for i in response.json() if i["kind"] == "possible_reversal"]


def _marks(client: TestClient) -> dict[str, str]:
    rows = client.get("/api/transactions", params={"month": MARCH}).json()["items"]
    return {str(r["amount_cents"]): str(r["fingerprint"]) for r in rows if r["merchant"] == SHOP}


def test_review_asks_about_the_first_charge(client: TestClient) -> None:
    marks = _marks(client)
    [item] = _suggestions(client)
    assert item["fingerprint"] == marks["190000"]
    assert item["other_fingerprint"] == marks["152000"]
    assert item["provisional"] is True
    assert item["amount_cents"] == 190000
    assert item["reason"] == REASON.format(merchant=item["merchant"])
    assert not item["reviewed"]


def test_reversing_it_takes_the_item_away(client: TestClient) -> None:
    [item] = _suggestions(client)
    response = client.put(
        f"/api/provisional/{item['fingerprint']}", json={"decision": "reverse"}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    assert _suggestions(client) == []
    assert _suggestions(client, reviewed="true") == []


def test_keeping_it_takes_the_item_away(client: TestClient) -> None:
    [item] = _suggestions(client)
    response = client.put(
        f"/api/provisional/{item['fingerprint']}", json={"decision": "keep"}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    assert _suggestions(client, reviewed="true") == []


def test_two_purchases_dismisses_it_for_good_and_undoes(client: TestClient, path: Path) -> None:
    [item] = _suggestions(client)
    mark = item["fingerprint"]
    response = client.put(
        f"/api/review/possible_reversal/{mark}", json={"reviewed": True}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    assert _suggestions(client) == []
    [kept] = _suggestions(client, reviewed="true")
    assert kept["reviewed"] is True
    # Another alert of the store later on does not bring it back.
    with closing(db.connect(path)) as conn:
        alert(conn, "a3", amount="1,300.00", day="04/03/2026", merchant=SHOP)
    assert all(i["fingerprint"] != mark for i in _suggestions(client))
    # Undone like any other review mark.
    response = client.put(
        f"/api/review/possible_reversal/{mark}", json={"reviewed": False}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    assert any(i["fingerprint"] == mark for i in _suggestions(client))


def test_review_stops_asking_at_a_store_answered_twice(client: TestClient, path: Path) -> None:
    def answer(mark: str, reviewed: bool) -> None:
        url = f"/api/review/possible_reversal/{mark}"
        response = client.put(url, json={"reviewed": reviewed}, headers=WRITE)
        assert response.status_code == 200, response.text

    [first] = _suggestions(client)
    answer(first["fingerprint"], True)
    with closing(db.connect(path)) as conn:
        alert(conn, "a3", amount="1,300.00", day="04/03/2026", merchant=SHOP)
    [second] = _suggestions(client)  # answered once: it still asks
    answer(second["fingerprint"], True)
    with closing(db.connect(path)) as conn:
        alert(conn, "a4", amount="1,100.00", day="05/03/2026", merchant=SHOP)
    assert _suggestions(client) == []
    assert len(_suggestions(client, reviewed="true")) == 2
    # Taking an answer back asks again.
    answer(second["fingerprint"], False)
    assert second["fingerprint"] in {i["fingerprint"] for i in _suggestions(client)}


def test_the_labels() -> None:
    assert t("dossier.review_kind.possible_reversal") == "posible_reverso"  # spanish-data
    none = (
        "No hay ningún cargo parecido en tu estado de marzo: "  # spanish-ui
        "probablemente no se cobró."  # spanish-ui
    )
    assert t("web.review.unconfirmed_none_reason", month="marzo") == none


def test_an_unconfirmed_charge_is_asked_only_as_unconfirmed(path: Path) -> None:
    # The statement closed over the 1,900 alert and charged only the 1,520 one.
    with closing(db.connect(path)) as conn:
        ingest_card(
            conn,
            card_statement(
                "2026-03-31", [("2026-03-03", SHOP, "1520.00")], period_start="2026-03-01"
            ),
        )
    client = TestClient(create_app(path, today=lambda: date(2026, 4, 6)), "http://127.0.0.1")
    items = client.get("/api/review", params={"month": MARCH}).json()
    [unconfirmed] = [i for i in items if i["kind"] == "unconfirmed"]
    assert unconfirmed["amount_cents"] == 190000
    assert _suggestions(client) == []


def test_a_linked_charge_is_not_asked_about(client: TestClient, path: Path) -> None:
    mark = _marks(client)["190000"]
    with closing(db.connect(path)) as conn, conn:
        share(conn, mark, Decimal("1900.00"), people=2, with_whom="Ana")
    assert all(i["fingerprint"] != mark for i in _suggestions(client, reviewed="true"))


def _dossier_reversals(path: Path) -> list[str]:
    with closing(db.connect(path)) as conn:
        built = dossier.build(conn, MARCH, holders=())
    return [r["fingerprint"] for r in built.data["to_review"] if r["kind"] == "possible_reversal"]


def test_the_dossier_lists_the_question_like_the_board(client: TestClient, path: Path) -> None:
    [item] = _suggestions(client)
    assert _dossier_reversals(path) == [item["fingerprint"]]


def test_the_dossier_hides_a_kept_provisional(client: TestClient, path: Path) -> None:
    [item] = _suggestions(client)
    response = client.put(
        f"/api/provisional/{item['fingerprint']}", json={"decision": "keep"}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    assert _dossier_reversals(path) == []


def test_charges_in_another_currency_or_of_a_voucher_do_not_make_it_charged_often() -> None:
    first = _move("alert-1", "2026-03-03", "54.00", provisional=True, merchant=RIDES)
    second = _move("alert-2", "2026-03-03", "84.00", provisional=True, merchant=RIDES)
    in_usd = [replace(m, currency="USD") for m in USUAL_RIDES]
    assert set(reversal_suggest.find([first], [*in_usd, first, second])) == {"alert-1"}
    vouchers = {m.fingerprint for m in USUAL_RIDES}
    found = reversal_suggest.find([first], [*USUAL_RIDES, first, second], vouchers)
    assert set(found) == {"alert-1"}
