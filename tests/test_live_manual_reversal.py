"""The statement verifies a manual reversal (the user's "Reversed"): a statement that covers the
charge's window without it confirms the reversal; one that has the charge brings it back (logged
as the user's reversal undone) and Review asks about it with its own text."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import live_store
from michelito.i18n import t
from michelito.web.app import create_app
from tests import alert_samples as samples
from tests.live_helpers import alert, card_statement, ingest_card, known_card, status

WRITE = {"X-Michelito": "1"}
MARCH = "2026-03"
COLMADO = "COLMADO FICTICIO"
CAFETERIA = "CAFETERIA FICTICIA"
REVERSED = "no se cobró (marcado por ti)"  # spanish-ui
MANUAL_TEXT = (
    "Marcaste que este cargo no se cobró, pero tu estado lo trae. "  # spanish-ui
    "Revísalo con el banco."  # spanish-ui
)


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "manual-reversal.db"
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


def _total(client: TestClient) -> int:
    return int(client.get("/api/summary", params={"month": MARCH}).json()["total_cents"])


def _rows(client: TestClient, merchant: str) -> list[dict]:
    rows = client.get("/api/transactions", params={"month": MARCH}).json()["items"]
    return [r for r in rows if r["merchant"] == merchant]


def _reverse(client: TestClient) -> str:
    mark = str(_rows(client, COLMADO)[0]["fingerprint"])
    response = client.put(f"/api/provisional/{mark}", json={"decision": "reverse"}, headers=WRITE)
    assert response.status_code == 200, response.text
    return mark


def _march_statement(path: Path, *rows: tuple[str, str, str]) -> None:
    with closing(db.connect(path)) as conn:
        assert ingest_card(conn, card_statement("2026-03-31", list(rows))) == "parsed"


def _flag(path: Path, mark: str) -> int:
    with closing(db.connect(path)) as conn:
        found = conn.execute(
            "SELECT user_reversed FROM alerts WHERE id = ?", (live_store.alert_id(mark),)
        ).fetchone()
    return int(found[0])


def _reversal_items(client: TestClient) -> list[dict]:
    items = client.get("/api/review", params={"month": MARCH, "reviewed": True}).json()
    return [i for i in items if i["kind"] == "reversal"]


def test_the_manual_charged_text() -> None:
    assert t("web.review.reversal_charged_manual") == MANUAL_TEXT


def test_a_reversal_waits_for_the_statement(client: TestClient, path: Path) -> None:
    mark = _reverse(client)
    with closing(db.connect(path)) as conn:
        assert live_store.reversal_states(conn) == {mark: "pending"}


def test_statement_without_the_charge_confirms_the_reversal(client: TestClient, path: Path) -> None:
    mark = _reverse(client)
    before = _total(client)
    _march_statement(path, ("2026-03-04", CAFETERIA, "250.00"))
    with closing(db.connect(path)) as conn:
        assert status(conn, mark) == "provisional"
        assert live_store.decisions(conn)[mark] == "void"
        assert live_store.reversal_states(conn) == {mark: "confirmed"}
        assert live_store.reversals(conn) == {}
    assert _total(client) == before
    assert _rows(client, COLMADO) == []
    assert _reversal_items(client) == []


def test_statement_with_the_charge_brings_it_back(client: TestClient, path: Path) -> None:
    before_reverse = _total(client)
    mark = _reverse(client)
    _march_statement(path, ("2026-03-03", COLMADO, "1500.00"), ("2026-03-04", CAFETERIA, "250.00"))
    with closing(db.connect(path)) as conn:
        assert status(conn, mark) == "confirmed"
        assert mark not in live_store.decisions(conn)
        assert live_store.reversals(conn) == {mark: "charged_manual"}
        assert live_store.reversal_states(conn) == {}
    assert _flag(path, mark) == 1  # the origin stays (R1)
    rows = _rows(client, COLMADO)
    assert len(rows) == 1 and not rows[0]["provisional"]  # counted once
    assert _total(client) == before_reverse
    entries = [e for e in client.get("/api/log").json()["items"] if mark in e["fingerprints"]]
    undone = [e for e in entries if e["kind"] == "provisional"][0]  # newest first
    assert (undone["before"]["text"], undone["after"]["text"]) == (
        REVERSED,
        t("web.provisional.pending"),
    )
    found = _reversal_items(client)
    assert [(i["fingerprint"], i["reason"]) for i in found] == [(mark, MANUAL_TEXT)]
    # "Already reviewed" (Keep) is not the user's un-reverse: the origin stays.
    reviewed = client.put(f"/api/review/reversal/{mark}", json={"reviewed": True}, headers=WRITE)
    assert reviewed.status_code == 200, reviewed.text
    assert _flag(path, mark) == 1
    assert [i["reviewed"] for i in _reversal_items(client)] == [True]


def test_bank_reversal_text_unchanged(client: TestClient, path: Path) -> None:
    mark = str(_rows(client, COLMADO)[0]["fingerprint"])
    with closing(db.connect(path)) as conn:
        alert(conn, "r1", amount="1,500.00", day="04/03/2026", merchant=COLMADO,
              status=samples.REVERSED)  # fmt: skip
        assert live_store.reversal_states(conn) == {mark: "pending"}
    _march_statement(path, ("2026-03-03", COLMADO, "1500.00"))
    with closing(db.connect(path)) as conn:
        assert live_store.reversals(conn) == {mark: "charged"}
    assert _flag(path, mark) == 0
    entries = [e for e in client.get("/api/log").json()["items"] if mark in e["fingerprints"]]
    undone = [e for e in entries if e["kind"] == "provisional"][0]
    assert undone["before"]["text"] == t("web.provisional.voided")
    found = _reversal_items(client)
    assert [(i["fingerprint"], i["reason"]) for i in found] == [
        (mark, t("web.review.reversal_charged"))
    ]


def test_a_bank_void_the_statement_covers_is_confirmed(client: TestClient, path: Path) -> None:
    mark = str(_rows(client, COLMADO)[0]["fingerprint"])
    with closing(db.connect(path)) as conn:
        alert(conn, "r1", amount="1,500.00", day="04/03/2026", merchant=COLMADO,
              status=samples.REVERSED)  # fmt: skip
    _march_statement(path, ("2026-03-04", CAFETERIA, "250.00"))
    with closing(db.connect(path)) as conn:
        assert live_store.reversal_states(conn) == {mark: "confirmed"}


def test_a_retracted_alert_is_not_a_reversal(client: TestClient, path: Path) -> None:
    """The inbox take-back writes 'discard' (a retraction): never a reversal, flag or not."""
    mark = str(_rows(client, COLMADO)[0]["fingerprint"])
    with closing(db.connect(path)) as conn, conn:
        live_store.decide(conn, mark, "discard", "2026-03-05T00:00:00+00:00")
        conn.execute(
            "UPDATE alerts SET user_reversed = 1 WHERE id = ?", (live_store.alert_id(mark),)
        )
    _march_statement(path, ("2026-03-04", CAFETERIA, "250.00"))
    with closing(db.connect(path)) as conn:
        assert live_store.reversal_states(conn) == {}
        assert live_store.reversals(conn) == {}
