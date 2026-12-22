""" "Reversed" through the board API: a provisional the user marks as reversed is a manual void
(`'void'` with `alerts.user_reversed = 1`), stops counting, is logged and can be undone and redone
exactly; an old bundle's "discard" means the same; `null` clears it."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import live_store
from michelito.i18n import t
from michelito.web.app import create_app
from tests.ledger_helpers import share
from tests.live_helpers import alert, card_statement, ingest_card, known_card

WRITE = {"X-Michelito": "1"}
MARCH = "2026-03"
COLMADO = "COLMADO FICTICIO"
REVERSED = "no se cobró (marcado por ti)"  # spanish-ui


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "reverse.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        ingest_card(
            conn,
            card_statement("2026-02-28", [("2026-02-20", "SUPERMERCADO FICTICIO", "1000.00")]),
        )
        alert(conn, "a1", amount="1,500.00", day="03/03/2026", merchant=COLMADO)
        alert(conn, "a2", amount="250.00", day="04/03/2026", merchant="CAFETERIA FICTICIA")
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: date(2026, 3, 6)), "http://127.0.0.1")


def _total(client: TestClient) -> int:
    return int(client.get("/api/summary", params={"month": MARCH}).json()["total_cents"])


def _mark(client: TestClient) -> str:
    rows = client.get("/api/transactions", params={"month": MARCH}).json()["items"]
    return str(next(r["fingerprint"] for r in rows if r["merchant"] == COLMADO))


def _stored(path: Path, mark: str) -> tuple[str | None, int]:
    with closing(db.connect(path)) as conn:
        decision = live_store.decisions(conn).get(mark)
        flag = conn.execute(
            "SELECT user_reversed FROM alerts WHERE id = ?", (live_store.alert_id(mark),)
        ).fetchone()[0]
    return decision, int(flag)


def _put(client: TestClient, mark: str, decision: str | None) -> dict:
    response = client.put(f"/api/provisional/{mark}", json={"decision": decision}, headers=WRITE)
    assert response.status_code == 200, response.text
    return dict(response.json())


def _entries(client: TestClient, mark: str) -> list[dict]:
    return [e for e in client.get("/api/log").json()["items"] if mark in e["fingerprints"]]


def test_the_reversed_label() -> None:
    assert t("web.provisional.reversed") == REVERSED
    assert t("web.provisional.voided") == "anulado por una alerta de reverso"  # spanish-ui


def test_reverse_stops_counting_and_is_logged(client: TestClient, path: Path) -> None:
    mark, before = _mark(client), _total(client)
    assert _put(client, mark, "reverse") == {"fingerprint": mark, "decision": "reverse"}
    assert _total(client) == before - 150000
    assert _stored(path, mark) == ("void", 1)
    entries = [e for e in _entries(client, mark) if e["kind"] == "provisional"]
    assert len(entries) == 1
    assert (entries[0]["before"]["text"], entries[0]["after"]["text"]) == (
        t("web.provisional.pending"),
        REVERSED,
    )
    undo = client.post(f"/api/log/{entries[0]['id']}/undo", headers=WRITE)
    assert undo.status_code in (200, 201), undo.text
    assert _total(client) == before
    assert _stored(path, mark) == (None, 0)
    redo = client.post(f"/api/log/{entries[0]['id']}/redo", headers=WRITE)
    assert redo.status_code in (200, 201), redo.text
    assert _total(client) == before - 150000
    assert _stored(path, mark) == ("void", 1)


def test_discard_from_an_old_bundle_reverses(client: TestClient, path: Path) -> None:
    mark = _mark(client)
    assert _put(client, mark, "discard") == {"fingerprint": mark, "decision": "reverse"}
    assert _stored(path, mark) == ("void", 1)


def test_null_clears_reverse(client: TestClient, path: Path) -> None:
    mark, before = _mark(client), _total(client)
    _put(client, mark, "reverse")
    assert _put(client, mark, None) == {"fingerprint": mark, "decision": None}
    assert _total(client) == before
    assert _stored(path, mark) == (None, 0)
    cleared = _entries(client, mark)[0]
    assert (cleared["before"]["text"], cleared["after"]["text"]) == (
        REVERSED,
        t("web.provisional.pending"),
    )
    # Undoing the clear reverses it again, flag included.
    undo = client.post(f"/api/log/{cleared['id']}/undo", headers=WRITE)
    assert undo.status_code in (200, 201), undo.text
    assert _stored(path, mark) == ("void", 1)


def test_keep_after_reverse_is_no_longer_reversed(client: TestClient, path: Path) -> None:
    mark = _mark(client)
    _put(client, mark, "reverse")
    assert _put(client, mark, "keep") == {"fingerprint": mark, "decision": "keep"}
    assert _stored(path, mark) == ("keep", 0)


def test_linked_provisional_cannot_be_reversed(client: TestClient, path: Path) -> None:
    mark = _mark(client)
    with closing(db.connect(path)) as conn, conn:
        share(conn, mark, Decimal("1500.00"), people=2, with_whom="Ana")
    response = client.put(f"/api/provisional/{mark}", json={"decision": "reverse"}, headers=WRITE)
    assert response.status_code == 409
    assert response.json()["detail"] == t("web.provisional.linked")
    assert _stored(path, mark) == (None, 0)
    assert not [e for e in _entries(client, mark) if e["kind"] == "provisional"]


def test_a_statement_bringing_back_a_reversal_keeps_the_flag(
    client: TestClient, path: Path
) -> None:
    """`live_match` undoing a void (the statement has the charge) is not the user's un-reverse:
    the flag stays as the origin (R1)."""
    mark = _mark(client)
    _put(client, mark, "reverse")
    with closing(db.connect(path)) as conn:
        statement = card_statement("2026-03-31", [("2026-03-03", COLMADO, "1500.00")])
        assert ingest_card(conn, statement) == "parsed"
        assert live_store.reversals(conn) == {mark: "charged_manual"}
    assert _stored(path, mark) == (None, 1)
