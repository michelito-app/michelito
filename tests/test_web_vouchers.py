"""Transfer vouchers through the board API: create, edit and delete sent and received
transfers (each one logged and undoable), their refusals, and the bank accounts they can be
recorded on.

Made-up data only: today is 2026-03-06; a checking account (DOP) and a savings account (DOP and
USD) are known from February statements, and a card from January.
"""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import (
    catalog,
    categories,
    changelog,
    ledger,
    ledger_store,
    live_store,
    vouchers,
)
from michelito.i18n import t
from michelito.web.app import create_app
from tests.live_helpers import alert, known_card
from tests.voucher_helpers import CHECKING, SAVINGS, bank_statement, ingest_bank

WRITE = {"X-Michelito": "1"}
FEBRUARY = "2026-02"
MARCH = "2026-03"
CARD = "popular:credit_card"
STORED = "TRANSF DE ANA FICTICIA"


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "vouchers.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        statements = (
            bank_statement(
                "checking",
                "777-0",
                "2026-02-28",
                [("2026-02-25", STORED, "1000.00", "credit")],
                "2026-02-01",
            ),
            bank_statement("savings", "888-1", "2026-02-28", [], "2026-02-01"),
            bank_statement("savings", "888-1", "2026-02-28", [], "2026-02-01", currency="USD"),
        )
        for statement in statements:
            assert ingest_bank(conn, statement) == "parsed"
        alert(conn, "a1", amount="300.00", day="03/03/2026", merchant="COLMADO FICTICIO")
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: date(2026, 3, 6)), "http://127.0.0.1")


def _body(**fields: Any) -> dict[str, Any]:
    return {
        "mode": "in",
        "account": CHECKING,
        "day": "2026-03-04",
        "amount_cents": 250000,
        "currency": "DOP",
        "counterparty": "Ana Ficticia",
        **fields,
    }


def _post(client: TestClient, **fields: Any):  # noqa: ANN202
    return client.post("/api/vouchers", json=_body(**fields), headers=WRITE)


def _made(client: TestClient, **fields: Any) -> str:
    response = _post(client, **fields)
    assert response.status_code == 201, response.text
    return response.json()["fingerprints"][0]


def _rows(client: TestClient, month: str = MARCH) -> dict[str, dict]:
    response = client.get("/api/transactions", params={"month": month})
    assert response.status_code == 200
    return {r["fingerprint"]: r for r in response.json()["items"]}


def _alerts(path: Path) -> int:
    with closing(db.connect(path)) as conn:
        return int(conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0])


def _status(path: Path, mark: str) -> str:
    with closing(db.connect(path)) as conn:
        row = conn.execute("SELECT status FROM alerts WHERE id = ?", (int(mark[6:]),)).fetchone()
    return str(row[0])


def _entries(client: TestClient, mark: str) -> list[dict]:
    return [e for e in client.get("/api/log").json()["items"] if mark in e["fingerprints"]]


def _category(path: Path, ref: str) -> int:
    with closing(db.connect(path)) as conn:
        return catalog.resolve_ref(conn, ref)


def _march_statement(path: Path, *rows: tuple[str, str, str, str]) -> None:
    with closing(db.connect(path)) as conn:
        statement = bank_statement("checking", "777-0", "2026-03-31", list(rows), "2026-03-01")
        assert ingest_bank(conn, statement) == "parsed"


def test_create_received_counts_at_once(client: TestClient) -> None:
    made = client.post(
        "/api/vouchers",
        json={
            "mode": "in",
            "account": CHECKING,
            "day": "2026-03-04",
            "amount_cents": 250000,
            "currency": "DOP",
            "counterparty": "Ana Ficticia",
            "reference": "TRF-5821",
            "note": "cena",  # spanish-data
        },
        headers=WRITE,
    )
    assert made.status_code == 201
    fp = made.json()["fingerprints"][0]
    rows = client.get("/api/transactions", params={"month": MARCH}).json()
    row = next(r for r in rows["items"] if r["fingerprint"] == fp)
    assert row["provisional"] and row["amount_cents"] == -250000
    assert row["note"] == "cena"  # spanish-data
    assert rows["income_cents"] >= 250000
    entries = _entries(client, fp)
    assert [(e["kind"], e["target"], e["subject"]) for e in entries] == [
        ("voucher_add", fp, "Ana Ficticia")
    ]


def test_sent_with_category(client: TestClient, path: Path) -> None:
    restaurants = _category(path, categories.RESTAURANTS)
    mark = _made(client, mode="out", category_id=restaurants)
    row = _rows(client)[mark]
    assert row["amount_cents"] == 250000
    assert row["category"] == categories.RESTAURANTS


def test_write_needs_the_header(client: TestClient, path: Path) -> None:
    assert client.post("/api/vouchers", json=_body()).status_code == 403
    assert _alerts(path) == 1


def test_card_account_is_refused(client: TestClient, path: Path) -> None:
    response = _post(client, account=CARD)
    assert response.status_code == 422
    assert response.json()["detail"] == t("web.vouchers.account")
    assert _alerts(path) == 1


def test_currency_the_account_lacks_is_refused(client: TestClient, path: Path) -> None:
    assert _post(client, currency="USD").status_code == 422
    assert _post(client, currency="USD", account=SAVINGS).status_code == 201
    assert _alerts(path) == 2


def test_day_limits(client: TestClient, path: Path) -> None:
    assert _post(client, day="2026-03-08").status_code == 422
    assert _post(client, day="2025-11-05").status_code == 422  # today - 121
    assert _post(client, day="2026-02-30").status_code == 422
    assert _post(client, day="2026-03-07").status_code == 201
    assert _post(client, day="2025-11-06", amount_cents=100).status_code == 201  # today - 120
    assert _alerts(path) == 3


def test_duplicate_reference(client: TestClient, path: Path) -> None:
    first = _made(client, reference="TRF-5821")
    again = _post(client, reference="TRF-5821", amount_cents=100)
    assert again.status_code == 409
    assert again.headers["X-Michelito-Error"] == "duplicate_reference"
    assert again.headers["X-Michelito-Existing"] == first
    assert again.json()["detail"] == "Ya anotaste esa referencia en esta cuenta."  # spanish-ui
    assert _alerts(path) == 2


def test_reference_is_normalized(client: TestClient) -> None:
    first = _made(client, reference="TRF-5821")
    again = _post(client, reference="trf-5821 ", amount_cents=100)
    assert again.status_code == 409
    assert again.headers["X-Michelito-Existing"] == first


def test_same_reference_other_account_is_fine(client: TestClient) -> None:
    _made(client, reference="TRF-5821")
    assert _post(client, reference="TRF-5821", account=SAVINGS).status_code == 201


def test_already_in_statement(client: TestClient, path: Path) -> None:
    stored = next(fp for fp, r in _rows(client, FEBRUARY).items() if r["description"] == STORED)
    before = _alerts(path)
    response = _post(client, day="2026-02-24", amount_cents=100000)
    assert response.status_code == 409
    assert response.headers["X-Michelito-Error"] == "in_statement"
    assert response.headers["X-Michelito-Existing"] == stored
    assert _alerts(path) == before


def test_edit_amount_and_day(client: TestClient) -> None:
    mark = _made(client)
    response = client.put(
        f"/api/vouchers/{mark}", json={"amount_cents": 260000, "day": "2026-03-05"}, headers=WRITE
    )
    assert response.status_code == 200
    assert response.json() == {"fingerprints": [mark]}
    row = _rows(client)[mark]
    assert (row["amount_cents"], row["day"]) == (-260000, "2026-03-05")
    assert [e["kind"] for e in _entries(client, mark)].count("voucher_edit") == 1


def test_edit_into_a_duplicate_is_refused(client: TestClient) -> None:
    first = _made(client, reference="TRF-1")
    second = _made(client, reference="TRF-2", amount_cents=100)
    response = client.put(f"/api/vouchers/{second}", json={"reference": "trf-1"}, headers=WRITE)
    assert response.status_code == 409
    assert response.headers["X-Michelito-Existing"] == first
    mode = client.put(f"/api/vouchers/{second}", json={"mode": "out"}, headers=WRITE)
    assert mode.status_code == 422


def test_edit_or_delete_unknown_is_404(client: TestClient) -> None:
    card = next(fp for fp, r in _rows(client).items() if r["merchant"] == "COLMADO FICTICIO")
    edit = client.put(f"/api/vouchers/{card}", json={"amount_cents": 1}, headers=WRITE)
    assert edit.status_code == 404
    assert client.delete("/api/vouchers/alert-999", headers=WRITE).status_code == 404


def test_delete_and_undo(client: TestClient) -> None:
    mark = _made(client, note="cena")  # spanish-data
    assert client.delete(f"/api/vouchers/{mark}", headers=WRITE).status_code == 204
    assert mark not in _rows(client)
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_delete")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    row = _rows(client)[mark]
    assert row["provisional"] and row["note"] == "cena"  # spanish-data


def test_undo_of_delete_after_its_statement_confirms_it(client: TestClient, path: Path) -> None:
    mark = _made(client, note="cena")  # spanish-data
    assert client.delete(f"/api/vouchers/{mark}", headers=WRITE).status_code == 204
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_delete")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    # Not counted twice: the statement's row is the voucher, with its note.
    rows = _rows(client)
    assert _status(path, mark) == "confirmed"
    assert not rows[mark]["provisional"] and rows[mark]["note"] == "cena"  # spanish-data
    same = [fp for fp, r in rows.items() if r["description"] == "TRANSF DE ANA FICTICIA"]
    assert same == [mark]


def test_undo_create_removes_it(client: TestClient, path: Path) -> None:
    mark = _made(client, note="cena")  # spanish-data
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_add")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert mark not in _rows(client)
    assert _alerts(path) == 1
    with closing(db.connect(path)) as conn:
        assert (
            conn.execute(
                "SELECT COUNT(*) FROM transaction_notes WHERE fingerprint = ?", (mark,)
            ).fetchone()[0]
            == 0
        )


def test_undo_after_confirmation_is_blocked(client: TestClient, path: Path) -> None:
    mark = _made(client, note="cena")  # spanish-data
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    assert _status(path, mark) == "confirmed"
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_add")
    undo = client.post(f"/api/log/{entry['id']}/undo", headers=WRITE)
    assert undo.status_code == 409
    assert _status(path, mark) == "confirmed"
    row = _rows(client)[mark]
    assert not row["provisional"] and row["note"] == "cena"  # spanish-data


def test_edit_or_delete_confirmed_is_refused(client: TestClient, path: Path) -> None:
    mark = _made(client)
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    edit = client.put(f"/api/vouchers/{mark}", json={"amount_cents": 1}, headers=WRITE)
    assert edit.status_code == 409
    assert edit.headers["X-Michelito-Error"] == "confirmed"
    assert "X-Michelito-Existing" not in edit.headers
    delete = client.delete(f"/api/vouchers/{mark}", headers=WRITE)
    assert delete.status_code == 409
    assert delete.headers["X-Michelito-Error"] == "confirmed"


def test_reverse_still_works_for_a_voucher(client: TestClient) -> None:
    mark = _made(client)
    card = next(fp for fp, r in _rows(client).items() if r["merchant"] == "COLMADO FICTICIO")
    for fp in (mark, card):
        response = client.put(f"/api/provisional/{fp}", json={"decision": "reverse"}, headers=WRITE)
        assert response.status_code == 200
    rows = _rows(client)
    assert mark not in rows and card not in rows


def test_accounts_lists_bank_accounts_with_currencies(client: TestClient) -> None:
    response = client.get("/api/vouchers/accounts")
    assert response.status_code == 200
    found = {a["key"]: a for a in response.json()}
    assert set(found) == {CHECKING, SAVINGS}
    assert found[SAVINGS]["currencies"] == ["DOP", "USD"]
    assert found[CHECKING]["currencies"] == ["DOP"]
    assert found[SAVINGS]["kind"] == "savings" and found[SAVINGS]["label"]


# --- Own-account transfers ------------------------------------------------------------------


def _own(client: TestClient, **fields: Any) -> tuple[str, str]:
    body = {
        "mode": "own",
        "account": CHECKING,
        "to_account": SAVINGS,
        "day": "2026-03-04",
        "amount_cents": 1500000,
        "currency": "DOP",
        **fields,
    }
    made = client.post("/api/vouchers", json=body, headers=WRITE)
    assert made.status_code == 201, made.text
    out_fp, in_fp = made.json()["fingerprints"]
    return out_fp, in_fp


def test_own_transfer_makes_two_linked_legs(client: TestClient) -> None:
    out_fp, in_fp = _own(client)
    rows = _rows(client)
    assert rows[out_fp]["amount_cents"] == 1500000 and rows[in_fp]["amount_cents"] == -1500000
    assert rows[out_fp]["kind"] == rows[in_fp]["kind"] == "transfer"
    assert rows[out_fp]["provisional"] and rows[in_fp]["provisional"]


def test_own_transfer_needs_two_accounts_with_currency(client: TestClient, path: Path) -> None:
    before = _alerts(path)
    base = {"mode": "own", "day": "2026-03-04", "amount_cents": 100, "currency": "DOP"}
    same = client.post(
        "/api/vouchers", json={**base, "account": CHECKING, "to_account": CHECKING}, headers=WRITE
    )
    assert same.status_code == 422
    assert same.json()["detail"] == "Elige dos cuentas distintas."  # spanish-ui
    usd = client.post(
        "/api/vouchers",
        json={**base, "account": SAVINGS, "to_account": CHECKING, "currency": "USD"},
        headers=WRITE,
    )
    assert usd.status_code == 422
    assert usd.json()["detail"] == (
        "Las dos cuentas tienen que tener la misma moneda."  # spanish-ui
    )
    missing = client.post("/api/vouchers", json={**base, "account": CHECKING}, headers=WRITE)
    assert missing.status_code == 422
    assert _alerts(path) == before


def test_to_account_needs_an_own_transfer(client: TestClient, path: Path) -> None:
    assert _post(client, to_account=SAVINGS).status_code == 422
    assert _alerts(path) == 1


def test_editing_one_leg_edits_both(client: TestClient) -> None:
    out_fp, in_fp = _own(client)
    response = client.put(
        f"/api/vouchers/{in_fp}", json={"amount_cents": 1600000, "day": "2026-03-05"}, headers=WRITE
    )
    assert response.status_code == 200
    assert response.json() == {"fingerprints": [out_fp, in_fp]}
    rows = _rows(client)
    assert (rows[out_fp]["amount_cents"], rows[out_fp]["day"]) == (1600000, "2026-03-05")
    assert (rows[in_fp]["amount_cents"], rows[in_fp]["day"]) == (-1600000, "2026-03-05")


def test_deleting_one_leg_deletes_both_and_undo_restores_both(client: TestClient) -> None:
    out_fp, in_fp = _own(client, note="ahorro")  # spanish-data
    assert client.delete(f"/api/vouchers/{out_fp}", headers=WRITE).status_code == 204
    rows = _rows(client)
    assert out_fp not in rows and in_fp not in rows
    entry = next(e for e in _entries(client, out_fp) if e["kind"] == "voucher_delete")
    assert in_fp in entry["fingerprints"]
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    rows = _rows(client)
    assert rows[out_fp]["provisional"] and rows[in_fp]["provisional"]
    assert rows[in_fp]["note"] == "ahorro"  # spanish-data
    assert rows[out_fp]["category"] == categories.OWN_TRANSFER


def test_undo_own_transfer_creation_removes_both(client: TestClient, path: Path) -> None:
    out_fp, in_fp = _own(client)
    entry = next(e for e in _entries(client, out_fp) if e["kind"] == "voucher_add")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    rows = _rows(client)
    assert out_fp not in rows and in_fp not in rows
    assert _alerts(path) == 1


def test_swapping_a_pair_with_a_reference_and_undo(client: TestClient) -> None:
    out_fp, in_fp = _own(client, reference="TRF-7")
    swap = client.put(
        f"/api/vouchers/{out_fp}", json={"account": SAVINGS, "to_account": CHECKING}, headers=WRITE
    )
    assert swap.status_code == 200, swap.text
    assert swap.json() == {"fingerprints": [in_fp, out_fp]}
    rows = _rows(client)
    assert rows[in_fp]["amount_cents"] == 1500000 and rows[out_fp]["amount_cents"] == -1500000
    entry = next(e for e in _entries(client, out_fp) if e["kind"] == "voucher_edit")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    rows = _rows(client)
    assert rows[out_fp]["amount_cents"] == 1500000 and rows[in_fp]["amount_cents"] == -1500000


def test_rotating_a_pair_with_a_reference_is_a_409(client: TestClient, path: Path) -> None:
    third = "ficticio:savings:999-2"
    with closing(db.connect(path)) as conn:
        assert ingest_bank(conn, bank_statement("savings", "999-2", "2026-02-28", [])) == "parsed"
    out_fp, in_fp = _own(client, reference="TRF-8")
    before = _rows(client)
    response = client.put(
        f"/api/vouchers/{out_fp}", json={"account": SAVINGS, "to_account": third}, headers=WRITE
    )
    assert response.status_code == 409
    assert response.headers["X-Michelito-Error"] == "duplicate_reference"
    assert response.headers["X-Michelito-Existing"] == in_fp
    after = _rows(client)
    for mark in (out_fp, in_fp):
        assert after[mark] == before[mark]


# --- The group payment ----------------------------------------------------------------------


def _group(path: Path) -> tuple[int, int]:
    """A made-up group where Ana owes the user DOP 1,500.00 (half a dinner the user paid)."""
    with closing(db.connect(path)) as conn, conn:
        me = ledger_store.ensure_me(conn)
        ana = ledger_store.create_contact(conn, "Ana Ficticia")
        group = ledger_store.create_group(conn, "Beach trip", [ana])
        amount = Decimal("3000.00")
        ledger_store.add_entry(
            conn,
            group,
            paid_by=me,
            amount=amount,
            currency="DOP",
            day=date(2026, 3, 1),
            description="Dinner",
            splits=ledger_store.build_splits(amount, me, "equal", [me, ana]),
            mode="equal",
        )
    return group, ana


def _owed(path: Path, group: int, contact: int) -> Decimal:
    with closing(db.connect(path)) as conn:
        person = ledger.states(ledger_store.load(conn))[group].person(contact)
    assert person is not None
    return person.net.get("DOP", Decimal(0))


def _payments(path: Path, mark: str) -> list[tuple[int, str]]:
    with closing(db.connect(path)) as conn:
        rows = conn.execute(
            "SELECT p.amount_cents, p.day FROM ledger_payments p "
            "JOIN ledger_links l ON l.payment_id = p.id WHERE l.fingerprint = ?",
            (mark,),
        ).fetchall()
    return [(int(r[0]), str(r[1])) for r in rows]


def test_received_with_group_records_the_payment(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    assert _payments(path, mark) == [(100000, "2026-03-04")]
    assert _owed(path, group, ana) == Decimal("500.00")


def test_edit_keeps_the_payment_in_step(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    response = client.put(
        f"/api/vouchers/{mark}", json={"amount_cents": 120000, "day": "2026-03-05"}, headers=WRITE
    )
    assert response.status_code == 200
    assert _payments(path, mark) == [(120000, "2026-03-05")]
    assert _owed(path, group, ana) == Decimal("300.00")


def test_delete_removes_the_payment(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    assert client.delete(f"/api/vouchers/{mark}", headers=WRITE).status_code == 204
    assert _payments(path, mark) == []
    assert _owed(path, group, ana) == Decimal("1500.00")
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_delete")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert _payments(path, mark) == [(100000, "2026-03-04")]


def test_reverse_removes_the_payment_and_undo_restores_it(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    response = client.put(f"/api/provisional/{mark}", json={"decision": "reverse"}, headers=WRITE)
    assert response.status_code == 200, response.text
    assert mark not in _rows(client)
    assert _payments(path, mark) == []
    assert _owed(path, group, ana) == Decimal("1500.00")
    entry = next(e for e in _entries(client, mark) if e["kind"] == "provisional")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert mark in _rows(client)
    assert _payments(path, mark) == [(100000, "2026-03-04")]
    assert _owed(path, group, ana) == Decimal("500.00")


def test_reverse_of_a_voucher_in_a_group_entry_is_refused(client: TestClient, path: Path) -> None:
    group, _ = _group(path)
    mark = _made(client, mode="out", counterparty="Luis Ficticio")
    with closing(db.connect(path)) as conn, conn:
        me = ledger_store.ensure_me(conn)
        amount = Decimal("2500.00")
        ledger_store.add_entry(
            conn,
            group,
            paid_by=me,
            amount=amount,
            currency="DOP",
            day=date(2026, 3, 4),
            description="Tickets",
            splits=ledger_store.build_splits(amount, me, "equal", [me]),
            mode="equal",
            fingerprint=mark,
        )
    response = client.put(f"/api/provisional/{mark}", json={"decision": "reverse"}, headers=WRITE)
    assert response.status_code == 409


def test_undo_create_removes_the_payment(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_add")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert _payments(path, mark) == []
    assert _owed(path, group, ana) == Decimal("1500.00")


def test_group_without_contact_is_refused(client: TestClient, path: Path) -> None:
    group, _ = _group(path)
    response = _post(client, group_id=group)
    assert response.status_code == 422
    assert response.json()["detail"] == "Elige la persona del grupo."  # spanish-ui
    assert _alerts(path) == 1


def test_group_hint(client: TestClient, path: Path) -> None:
    group, ana = _group(path)
    found = client.get(
        "/api/vouchers/group-hint", params={"contact_id": ana, "mode": "in", "currency": "DOP"}
    )
    assert found.status_code == 200
    assert found.json() == {
        "group_id": group,
        "name": "Beach trip",
        "owed_cents": 150000,
        "currency": "DOP",
    }
    for mode, currency in (("out", "DOP"), ("in", "USD")):
        none = client.get(
            "/api/vouchers/group-hint",
            params={"contact_id": ana, "mode": mode, "currency": currency},
        )
        assert none.status_code == 200 and none.json() is None
    bad = client.get(
        "/api/vouchers/group-hint", params={"contact_id": ana, "mode": "own", "currency": "DOP"}
    )
    assert bad.status_code == 422
    euro = client.get(
        "/api/vouchers/group-hint", params={"contact_id": ana, "mode": "in", "currency": "EUR"}
    )
    assert euro.status_code == 422


# --- Not this transaction ------------------------------------------------------------------


def _confirmed(client: TestClient, path: Path) -> tuple[str, str]:
    """A received voucher and the March statement row that confirmed it."""
    mark = _made(client, note="cena")  # spanish-data
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    assert _status(path, mark) == "confirmed"
    with closing(db.connect(path)) as conn:
        row = conn.execute(
            "SELECT statement_fingerprint FROM alerts WHERE id = ?", (int(mark[6:]),)
        ).fetchone()[0]
    return mark, str(row)


def test_unconfirm_puts_it_back_and_excludes_the_row(client: TestClient, path: Path) -> None:
    mark, row = _confirmed(client, path)
    assert row not in _rows(client)
    response = client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE)
    assert response.status_code == 200
    assert response.json() == {"fingerprints": [mark]}
    rows = _rows(client)
    assert rows[mark]["provisional"] and rows[mark]["note"] == "cena"  # spanish-data
    assert row in rows and not rows[row]["provisional"]
    assert _status(path, mark) == "provisional"
    # The next reconcile (any write) leaves it apart from that row.
    _made(client, amount_cents=100, reference="TRF-OTHER")
    assert _status(path, mark) == "provisional"
    entries = _entries(client, mark)
    assert any(e["kind"] == "voucher_unconfirm" for e in entries)
    again = client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE)
    assert again.status_code == 409
    assert again.headers["X-Michelito-Error"] == "not_confirmed"
    assert again.json()["detail"] == "Este movimiento no está confirmado."  # spanish-ui
    assert client.post("/api/vouchers/alert-999/unconfirm", headers=WRITE).status_code == 404


def _statement_row(path: Path, mark: str) -> str | None:
    with closing(db.connect(path)) as conn:
        row = conn.execute(
            "SELECT statement_fingerprint FROM alerts WHERE id = ?", (int(mark[6:]),)
        ).fetchone()
    return row[0]


def test_unconfirm_confirms_on_another_row_of_the_same_statement(
    client: TestClient, path: Path
) -> None:
    mark = _made(client, note="cena")  # spanish-data
    _march_statement(
        path,
        ("2026-03-04", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
        ("2026-03-07", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
    )
    first = _statement_row(path, mark)
    assert _status(path, mark) == "confirmed" and first is not None
    assert client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE).status_code == 200
    second = _statement_row(path, mark)
    assert _status(path, mark) == "confirmed" and second not in (None, first)
    rows = _rows(client)
    assert first in rows and not rows[mark]["provisional"]
    assert rows[mark]["note"] == "cena" and rows[mark]["day"] == "2026-03-07"  # spanish-data
    # Not the second one either: it waits again, and never goes back to the first.
    assert client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE).status_code == 200
    assert _status(path, mark) == "provisional"
    _made(client, amount_cents=100, reference="TRF-OTHER")  # one more reconcile
    assert _status(path, mark) == "provisional"
    rows = _rows(client)
    assert first in rows and second in rows and rows[mark]["provisional"]


def test_unconfirm_never_hands_it_a_row_that_is_a_group_payment(
    client: TestClient, path: Path
) -> None:
    group, ana = _group(path)
    mark = _made(client)
    _march_statement(
        path,
        ("2026-03-04", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
        ("2026-03-07", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
    )
    first = _statement_row(path, mark)
    second = next(
        fp
        for fp, r in _rows(client).items()
        if r["description"] == "TRANSF DE ANA FICTICIA" and r["day"] == "2026-03-07"
    )
    with closing(db.connect(path)) as conn, conn:  # the second row is Ana's payment in the group
        me = ledger_store.ensure_me(conn)
        ledger_store.add_payment(
            conn,
            group,
            from_contact=ana,
            to_contact=me,
            amount=Decimal("2500.00"),
            currency="DOP",
            day=date(2026, 3, 7),
            fingerprint=second,
        )
    assert client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE).status_code == 200
    assert _status(path, mark) == "provisional"
    rows = _rows(client)
    assert first in rows and second in rows and rows[mark]["provisional"]
    items = client.get("/api/review", params={"month": MARCH}).json()
    assert any(i["fingerprint"] == mark and i["kind"] == "unconfirmed" for i in items)


def test_unconfirm_is_undoable(client: TestClient, path: Path) -> None:
    mark, row = _confirmed(client, path)
    assert client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE).status_code == 200
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_unconfirm")
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert _status(path, mark) == "confirmed"
    rows = _rows(client)
    assert row not in rows and not rows[mark]["provisional"]


def test_edit_resending_an_old_day_is_accepted(path: Path) -> None:
    """A voucher entered 120 days ago, edited a week later with the same day re-sent."""
    early = TestClient(create_app(path, today=lambda: date(2026, 3, 6)), "http://127.0.0.1")
    mark = _made(early, day="2025-11-06")
    later = TestClient(create_app(path, today=lambda: date(2026, 3, 13)), "http://127.0.0.1")
    response = later.put(
        f"/api/vouchers/{mark}", json={"day": "2025-11-06", "amount_cents": 260000}, headers=WRITE
    )
    assert response.status_code == 200, response.text
    moved = later.put(f"/api/vouchers/{mark}", json={"day": "2025-11-07"}, headers=WRITE)
    assert moved.status_code == 422


# --- Read surfaces: the row's tag, the count and the review item ----------------------------


def _labels(client: TestClient) -> dict[str, str]:
    return {a["key"]: a["label"] for a in client.get("/api/vouchers/accounts").json()}


def test_rows_carry_their_voucher_tag(client: TestClient) -> None:
    mark = _made(client, reference="TRF-5821")
    rows = _rows(client)
    assert rows[mark]["voucher"] == {
        "mode": "in",
        "state": "open",
        "pair": None,
        "reference": "TRF-5821",
        "counterparty": "Ana Ficticia",
        "account_label": _labels(client)[CHECKING],
        "other_account_label": None,
    }
    card = next(r for r in rows.values() if r["merchant"] == "COLMADO FICTICIO")
    assert card["provisional"] and card["voucher"] is None


def test_a_voucher_without_counterparty_has_an_empty_one(client: TestClient) -> None:
    mark = _made(client, mode="out", counterparty="")
    tag = _rows(client)[mark]["voucher"]
    assert (tag["mode"], tag["counterparty"]) == ("out", "")


def test_confirmed_voucher_row_is_tagged_confirmed(client: TestClient, path: Path) -> None:
    mark, row = _confirmed(client, path)
    rows = _rows(client)
    assert rows[mark]["voucher"]["state"] == "confirmed"
    assert not rows[mark]["provisional"]
    assert row not in rows
    # The person the user picked stays with the row the statement brought (decision 5).
    assert rows[mark]["voucher"]["counterparty"] == "Ana Ficticia"
    assert rows[mark]["merchant"] != "Ana Ficticia"


def test_own_pair_tags_point_at_each_other(client: TestClient) -> None:
    out_fp, in_fp = _own(client, reference="TRF-9")
    rows = _rows(client)
    labels = _labels(client)
    out_tag, in_tag = rows[out_fp]["voucher"], rows[in_fp]["voucher"]
    assert (out_tag["mode"], out_tag["pair"], in_tag["mode"], in_tag["pair"]) == (
        "own",
        in_fp,
        "own",
        out_fp,
    )
    assert (out_tag["account_label"], out_tag["other_account_label"]) == (
        labels[CHECKING],
        labels[SAVINGS],
    )
    assert (in_tag["account_label"], in_tag["other_account_label"]) == (
        labels[SAVINGS],
        labels[CHECKING],
    )
    assert out_tag["reference"] == in_tag["reference"] == "TRF-9"


def test_provisional_count_ignores_the_filter(client: TestClient) -> None:
    _made(client)
    every = client.get("/api/transactions", params={"month": MARCH}).json()
    only = client.get("/api/transactions", params={"month": MARCH, "provisional": "true"}).json()
    assert every["provisional_count"] == only["provisional_count"] == 2
    savings = client.get("/api/transactions", params={"month": MARCH, "accounts": SAVINGS}).json()
    assert savings["provisional_count"] == 0
    february = client.get("/api/transactions", params={"month": FEBRUARY}).json()
    assert february["provisional_count"] == 0


def test_provisional_count_counts_an_own_pair_once(client: TestClient) -> None:
    def count(**params: str) -> int:
        found = client.get("/api/transactions", params={"month": MARCH, **params}).json()
        return int(found["provisional_count"])

    both = f"{CHECKING},{SAVINGS}"
    before = {"all": count(), "both": count(accounts=both), "savings": count(accounts=SAVINGS)}
    _own(client)
    # Both legs in scope: the list shows them as one row.
    assert count() == before["all"] + 1
    assert count(accounts=both) == before["both"] + 1
    # Only the in leg's account in scope: that leg, on its own.
    assert count(accounts=SAVINGS) == before["savings"] + 1


def test_provisional_count_keeps_the_pending_leg_of_a_half_confirmed_pair(
    client: TestClient, path: Path
) -> None:
    def count() -> int:
        found = client.get("/api/transactions", params={"month": MARCH}).json()
        return int(found["provisional_count"])

    before = count()
    out_fp, in_fp = _own(client)
    # The checking statement confirms the out leg; the savings one has not arrived.
    _march_statement(path, ("2026-03-04", "TRANSF A CUENTA PROPIA", "15000.00", "debit"))
    rows = _rows(client)
    assert not rows[out_fp]["provisional"] and rows[in_fp]["provisional"]
    assert count() == before + 1


def test_unconfirmed_voucher_review_item_has_its_mode(client: TestClient, path: Path) -> None:
    mark = _made(client, mode="out", counterparty="Luis Ficticio")
    _march_statement(path, ("2026-03-10", "PAGO FICTICIO", "50.00", "debit"))
    items = client.get("/api/review", params={"month": MARCH}).json()
    item = next(i for i in items if i["fingerprint"] == mark)
    assert (item["kind"], item["voucher_mode"]) == ("unconfirmed", "out")
    card = [i for i in items if i["kind"] != "unconfirmed" or i["fingerprint"] != mark]
    assert all(i["voucher_mode"] is None for i in card)


def test_the_pending_label_is_to_confirm() -> None:
    assert t("web.provisional.pending") == "por confirmar"  # spanish-ui


def test_undo_of_unconfirm_after_another_row_confirmed_it(client: TestClient, path: Path) -> None:
    mark = _made(client)
    _march_statement(
        path,
        ("2026-03-04", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
        ("2026-03-07", "TRANSF DE ANA FICTICIA", "2500.00", "credit"),
    )
    first = _statement_row(path, mark)
    assert client.post(f"/api/vouchers/{mark}/unconfirm", headers=WRITE).status_code == 200
    assert _statement_row(path, mark) not in (None, first)
    entry = next(e for e in _entries(client, mark) if e["kind"] == "voucher_unconfirm")
    response = client.post(f"/api/log/{entry['id']}/undo", headers=WRITE)
    assert response.status_code in (200, 201), response.text
    assert _status(path, mark) == "confirmed"
    assert _statement_row(path, mark) == first
    rows = _rows(client)
    assert first not in rows and not rows[mark]["provisional"]


@pytest.mark.parametrize("decision", [None, "keep"])
def test_clearing_a_reverse_brings_the_payment_back(
    client: TestClient, path: Path, decision: str | None
) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    reverse = {"decision": "reverse"}
    assert client.put(f"/api/provisional/{mark}", json=reverse, headers=WRITE).status_code == 200
    assert _payments(path, mark) == []
    response = client.put(f"/api/provisional/{mark}", json={"decision": decision}, headers=WRITE)
    assert response.status_code == 200, response.text
    assert mark in _rows(client)
    assert _payments(path, mark) == [(100000, "2026-03-04")]
    assert _owed(path, group, ana) == Decimal("500.00")
    # Undoing that change takes the payment away again, as the reverse had left it.
    entry = _entries(client, mark)[0]
    assert client.post(f"/api/log/{entry['id']}/undo", headers=WRITE).status_code in (200, 201)
    assert _payments(path, mark) == []
    assert _owed(path, group, ana) == Decimal("1500.00")


def test_search_finds_a_confirmed_voucher_by_its_person(client: TestClient, path: Path) -> None:
    mark = _made(client, counterparty="Prima Lucia")
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    assert _status(path, mark) == "confirmed"
    accented = "lucía"  # spanish-data
    response = client.get("/api/transactions", params={"month": MARCH, "q": accented})
    assert [r["fingerprint"] for r in response.json()["items"]] == [mark]


def test_clearing_a_reverse_follows_the_voucher_and_never_doubles(
    client: TestClient, path: Path
) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    reverse = {"decision": "reverse"}
    assert client.put(f"/api/provisional/{mark}", json=reverse, headers=WRITE).status_code == 200
    edit = {"amount_cents": 120000, "day": "2026-03-05"}
    assert client.put(f"/api/vouchers/{mark}", json=edit, headers=WRITE).status_code == 200
    clear = {"decision": None}
    assert client.put(f"/api/provisional/{mark}", json=clear, headers=WRITE).status_code == 200
    assert _payments(path, mark) == [(120000, "2026-03-05")]
    # Reversed again, and the same payment entered by hand in the group: no second one.
    assert client.put(f"/api/provisional/{mark}", json=reverse, headers=WRITE).status_code == 200
    with closing(db.connect(path)) as conn, conn:
        me = ledger_store.ensure_me(conn)
        ledger_store.add_payment(
            conn,
            group,
            from_contact=ana,
            to_contact=me,
            amount=Decimal("1200.00"),
            currency="DOP",
            day=date(2026, 3, 5),
        )
    assert client.put(f"/api/provisional/{mark}", json=clear, headers=WRITE).status_code == 200
    assert _payments(path, mark) == []
    assert _owed(path, group, ana) == Decimal("300.00")


def test_undo_of_unconfirm_after_another_voucher_took_its_row(
    client: TestClient, path: Path
) -> None:
    first = _made(client)
    _march_statement(path, ("2026-03-05", "TRANSF DE ANA FICTICIA", "2500.00", "credit"))
    row = _statement_row(path, first)
    assert row is not None
    second = _made(client, reference="TRF-TWIN", day="2026-03-05")
    with closing(db.connect(path)) as conn, conn:  # it may look at March's statement too
        conn.execute("UPDATE alerts SET after_statement = 0 WHERE id = ?", (int(second[6:]),))
    assert _status(path, second) == "provisional"
    assert client.post(f"/api/vouchers/{first}/unconfirm", headers=WRITE).status_code == 200
    assert _statement_row(path, second) == row  # the reconcile after it handed the row over
    entry = next(e for e in _entries(client, first) if e["kind"] == "voucher_unconfirm")
    response = client.post(f"/api/log/{entry['id']}/undo", headers=WRITE)
    assert response.status_code == 409  # the row is the other voucher's now: never two on it
    assert _status(path, first) == "provisional"
    assert _statement_row(path, second) == row


def _assert_confirmed_with_payment(
    client: TestClient, path: Path, mark: str, group: int, ana: int
) -> None:
    _march_statement(path, ("2026-03-04", STORED, "1000.00", "credit"))
    assert _status(path, mark) == "confirmed"
    assert _payments(path, mark) == [(100000, "2026-03-04")]
    assert _owed(path, group, ana) == Decimal("500.00")
    rows = [r for r in _rows(client).values() if abs(r["amount_cents"]) == 100000]
    assert len(rows) == 1  # counted once
    assert rows[0]["fingerprint"] == mark and not rows[0]["provisional"]


def test_a_reversed_voucher_the_statement_confirms_gets_its_payment_back(
    client: TestClient, path: Path
) -> None:
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    reverse = {"decision": "reverse"}
    assert client.put(f"/api/provisional/{mark}", json=reverse, headers=WRITE).status_code == 200
    assert _payments(path, mark) == []
    _assert_confirmed_with_payment(client, path, mark, group, ana)
    # The un-void entry carries the payment: undoing it takes both away again.
    entry = next(e for e in _entries(client, mark) if e["kind"] == "provisional")
    assert "ledger_payments" in entry["after"]["rows"]


def test_a_migrated_discard_of_a_voucher_gets_its_payment_back(
    client: TestClient, path: Path
) -> None:
    """Before schema 43 the voucher was discarded (payment dropped in that entry); the migration
    turned the decision into a manual void without a new entry."""
    group, ana = _group(path)
    mark = _made(client, amount_cents=100000, contact_id=ana, group_id=group)
    with closing(db.connect(path)) as conn:
        with (
            conn,
            changelog.track(
                conn,
                "provisional",
                "transaction",
                mark,
                STORED,
                before=t("web.provisional.pending"),
                after=t("web.provisional.discarded"),
                fingerprints=[mark],
            ),
        ):
            vouchers.drop_payment(conn, mark)
            live_store.decide(conn, mark, "discard", "2026-03-05T00:00:00+00:00")
        with conn:  # what migrations_v43 does
            conn.execute(
                "UPDATE provisional_decisions SET decision = 'void' WHERE fingerprint = ?", (mark,)
            )
            conn.execute("UPDATE alerts SET user_reversed = 1 WHERE id = ?", (int(mark[6:]),))
    assert _payments(path, mark) == []
    _assert_confirmed_with_payment(client, path, mark, group, ana)
