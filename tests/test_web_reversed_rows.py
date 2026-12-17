"""Reversed provisionals stay listed in Transactions (`reversal`: "pending" until the statement
covers their window, "confirmed" after it), with the category the alert had, but never count:
not in the totals, not in `count`, not in the "to confirm" count or filter. Only when the list
asks for them (`reversed=true`, Transactions); every other caller gets the list as before."""

from __future__ import annotations

import time
from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import spending
from michelito.i18n import t
from michelito.web.app import create_app
from michelito.web.flow_cache import FlowCache
from tests.live_helpers import alert, card_statement, ingest_card, known_card

WRITE = {"X-Michelito": "1"}
MARCH = "2026-03"
COLMADO = "COLMADO FICTICIO"
CAFETERIA = "CAFETERIA FICTICIA"
REVERSED_CENTS = 150000


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "reversed-rows.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        ingest_card(
            conn,
            card_statement("2026-02-28", [("2026-02-20", "SUPERMERCADO FICTICIO", "1000.00")]),
        )
        alert(conn, "a1", amount="1,500.00", day="03/03/2026", merchant=COLMADO)
        alert(conn, "a2", amount="250.00", day="04/03/2026", merchant=CAFETERIA)
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: date(2026, 4, 6)), "http://127.0.0.1")


def _list(client: TestClient, **params: object) -> dict:
    """The list as Transactions asks for it (with the reversed rows) unless `reversed` says."""
    query = {"month": MARCH, "reversed": "true", **params}
    response = client.get("/api/transactions", params=query)
    assert response.status_code == 200, response.text
    return dict(response.json())


def _row(page: dict, merchant: str) -> dict | None:
    return next((r for r in page["items"] if r["merchant"] == merchant), None)


def _reverse(client: TestClient) -> str:
    found = _row(_list(client), COLMADO)
    assert found is not None
    mark = str(found["fingerprint"])
    response = client.put(f"/api/provisional/{mark}", json={"decision": "reverse"}, headers=WRITE)
    assert response.status_code == 200, response.text
    return mark


def test_reversed_row_is_listed_but_not_counted(client: TestClient) -> None:
    before = _list(client)
    mark = _reverse(client)
    after = _list(client)
    reversed_ = _row(after, COLMADO)
    assert reversed_ is not None
    assert reversed_["fingerprint"] == mark
    assert reversed_["reversal"] == "pending"
    assert reversed_["provisional"] is True
    assert reversed_["amount_cents"] == REVERSED_CENTS
    assert reversed_["category"] == _row(before, COLMADO)["category"]  # type: ignore[index]
    assert _row(after, CAFETERIA)["reversal"] is None  # type: ignore[index]
    assert after["total_cents"] == before["total_cents"] - REVERSED_CENTS
    assert after["count"] == before["count"] - 1
    assert after["provisional_count"] == before["provisional_count"] - 1
    assert after["income_cents"] == before["income_cents"]
    assert after["unconverted_usd_cents"] == before["unconverted_usd_cents"]
    assert len(after["items"]) == len(before["items"])


def test_reversed_row_respects_filters(client: TestClient) -> None:
    _reverse(client)
    shown = _row(_list(client), COLMADO)
    assert shown is not None
    assert _row(_list(client, q="colmado"), COLMADO) is not None
    assert _row(_list(client, q="cafeteria"), COLMADO) is None
    assert _row(_list(client, account=shown["account"]), COLMADO) is not None
    assert _row(_list(client, account="another-account"), COLMADO) is None
    assert _row(_list(client, category_id=shown["category_id"]), COLMADO) is not None
    assert _row(_list(client, kind="income"), COLMADO) is None
    assert _row(_list(client, kind=shown["kind"]), COLMADO) is not None
    assert _row(_list(client, provisional=True), COLMADO) is None
    assert _row(_list(client, shared="shared"), COLMADO) is None
    april = _list(client, month="2026-04")
    assert _row(april, COLMADO) is None
    ranged = client.get(
        "/api/transactions", params={"from": "2026-02", "to": MARCH, "reversed": "true"}
    ).json()
    assert _row(ranged, COLMADO) is not None


def test_without_the_flag_the_list_is_as_before(client: TestClient) -> None:
    before = _list(client, reversed="false")
    _reverse(client)
    plain = client.get("/api/transactions", params={"month": MARCH}).json()
    assert _row(plain, COLMADO) is None
    assert all(r["reversal"] is None for r in plain["items"])
    assert len(plain["items"]) == plain["count"] == before["count"] - 1
    assert plain["total_cents"] == before["total_cents"] - REVERSED_CENTS
    flagged = _list(client)
    assert {k: v for k, v in flagged.items() if k != "items"} == {
        k: v for k, v in plain.items() if k != "items"
    }


@pytest.mark.parametrize("flag", ["true", "false"])
def test_reversed_rows_page_with_the_rest(client: TestClient, flag: str) -> None:
    _reverse(client)
    whole = _list(client, reversed=flag)
    assert (_row(whole, COLMADO) is not None) == (flag == "true")
    seen = []
    offset: int | None = 0
    while offset is not None:
        page = _list(client, reversed=flag, limit=1, offset=offset)
        assert page["count"] == whole["count"]
        seen.extend(r["fingerprint"] for r in page["items"])
        offset = page["next_offset"]
    assert seen == [r["fingerprint"] for r in whole["items"]]


def test_reversed_rows_are_kept_until_the_database_changes(
    path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Kept between requests like the flow (a cache whose clock says every write is settled),
    computed again after a reversal, an undo or a new statement."""
    calls = []
    real = spending.reversed_movements

    def counted(*args: object, **kwargs: object) -> tuple[spending.Movement, ...]:
        calls.append(1)
        return real(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(spending, "reversed_movements", counted)
    flows = FlowCache(wall=lambda: time.time() + 60)
    client = TestClient(
        create_app(path, today=lambda: date(2026, 4, 6), flows=flows), "http://127.0.0.1"
    )
    mark = _reverse(client)
    assert _row(_list(client), COLMADO)["reversal"] == "pending"  # type: ignore[index]
    loads = len(calls)
    _list(client)
    _list(client, q="colmado")
    assert len(calls) == loads  # unchanged database: kept
    undo = client.put(f"/api/provisional/{mark}", json={"decision": None}, headers=WRITE)
    assert undo.status_code == 200, undo.text
    assert _row(_list(client), COLMADO)["reversal"] is None  # type: ignore[index]
    assert len(calls) == loads  # nothing reversed: not even read
    _reverse(client)
    assert _row(_list(client), COLMADO)["reversal"] == "pending"  # type: ignore[index]
    assert len(calls) == loads + 1
    with closing(db.connect(path)) as conn:
        statement = card_statement("2026-03-31", [("2026-03-04", CAFETERIA, "250.00")])
        assert ingest_card(conn, statement) == "parsed"
    assert _row(_list(client), COLMADO)["reversal"] == "confirmed"  # type: ignore[index]
    assert len(calls) == loads + 2  # the statement changed the file: computed again


def test_no_reversed_rows_are_read_for_the_to_confirm_filter(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _reverse(client)
    calls = []
    monkeypatch.setattr(spending, "reversed_movements", lambda *a, **k: calls.append(1) or ())
    _list(client, provisional="true")
    _list(client, shared="shared")
    _list(client, reversed="false")
    assert calls == []


def test_single_row_endpoint_returns_reversed_row(client: TestClient) -> None:
    mark = _reverse(client)
    response = client.get(f"/api/transactions/{mark}")
    assert response.status_code == 200, response.text
    assert response.json()["reversal"] == "pending"
    assert response.json()["fingerprint"] == mark


def test_a_reversed_row_cannot_be_edited(client: TestClient) -> None:
    mark = _reverse(client)
    response = client.patch(f"/api/transactions/{mark}", json={"note": "x"}, headers=WRITE)
    assert response.status_code == 409
    assert response.json()["detail"] == t("web.provisional.reversed_locked")


def test_a_reversed_row_keeps_the_edits_made_before(client: TestClient) -> None:
    found = _row(_list(client), COLMADO)
    assert found is not None
    mark = str(found["fingerprint"])
    other = _row(_list(client), CAFETERIA)
    assert other is not None
    edit = client.patch(
        f"/api/transactions/{mark}",
        json={"category_id": other["category_id"], "note": "nota inventada"},
        headers=WRITE,
    )
    assert edit.status_code == 200, edit.text
    edited = edit.json()
    _reverse(client)
    shown = _row(_list(client), COLMADO)
    assert shown is not None
    assert (shown["category"], shown["category_id"], shown["note"]) == (
        edited["category"],
        edited["category_id"],
        "nota inventada",
    )
    assert shown["corrected"] is True


def test_confirmed_state_after_statement(client: TestClient, path: Path) -> None:
    _reverse(client)
    with closing(db.connect(path)) as conn:
        statement = card_statement("2026-03-31", [("2026-03-04", CAFETERIA, "250.00")])
        assert ingest_card(conn, statement) == "parsed"
    shown = _row(_list(client), COLMADO)
    assert shown is not None
    assert shown["reversal"] == "confirmed"


def test_the_reversed_locked_text() -> None:
    assert t("web.provisional.reversed_locked") == (
        "Está reversado: deshaz el reverso para editarlo"  # spanish-ui
    )
