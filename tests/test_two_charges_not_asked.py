"""Two charges close in time are two purchases: Review never asks whether one replaced the other
(it used to, as `possible_reversal`). A reversal needs a credit; a charge that never reaches its
statement is asked about then, as Unconfirmed. Invented data only."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db, dossier
from michelito.analysis import review, review_marks, spending
from michelito.web import proposals
from michelito.web.app import create_app
from tests.live_helpers import alert, card_statement, ingest_card, known_card

SHOP = "TIENDA FICTICIA"
MARCH = "2026-03"
WRITE = {"X-Michelito": "1"}


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "two.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        ingest_card(
            conn,
            card_statement("2026-02-28", [("2026-02-20", "SUPERMERCADO FICTICIO", "1000.00")]),
        )
        alert(conn, "a1", amount="1,900.00", day="03/03/2026", merchant=SHOP)
        alert(conn, "a2", amount="1,520.00", day="03/03/2026", merchant=SHOP)
    return found


def _client(path: Path, today: date) -> TestClient:
    return TestClient(create_app(path, today=lambda: today), "http://127.0.0.1")


def _items(client: TestClient) -> list[dict]:
    response = client.get("/api/review", params={"month": MARCH, "reviewed": "true"})
    assert response.status_code == 200, response.text
    return [i for i in response.json() if i["merchant"] == SHOP]


def test_review_and_the_dossier_do_not_ask_about_two_charges(path: Path) -> None:
    assert _items(_client(path, date(2026, 3, 6))) == []
    with closing(db.connect(path)) as conn:
        built = dossier.build(conn, MARCH, holders=())
    assert built.data["to_review"] == []


def test_the_kind_is_gone_but_an_old_answer_stays_stored(path: Path) -> None:
    assert "possible_reversal" not in review.KINDS
    with closing(db.connect(path)) as conn, conn:
        review_marks.set_reviewed(conn, "alert-1", "possible_reversal", True)
    client = _client(path, date(2026, 3, 6))
    assert _items(client) == []
    response = client.put(
        "/api/review/possible_reversal/alert-1", json={"reviewed": True}, headers=WRITE
    )
    assert response.status_code == 422


def test_a_charge_missing_from_its_statement_is_still_asked_about(path: Path) -> None:
    with closing(db.connect(path)) as conn:
        ingest_card(
            conn,
            card_statement(
                "2026-03-31", [("2026-03-03", SHOP, "1520.00")], period_start="2026-03-01"
            ),
        )
    [item] = _items(_client(path, date(2026, 4, 6)))
    assert (item["kind"], item["amount_cents"]) == ("unconfirmed", 190000)


def test_a_stored_proposal_with_the_old_answer_still_reads_and_applies(path: Path) -> None:
    with closing(db.connect(path)) as conn, conn:
        flow = spending.load_all(conn)
        mark = next(m.fingerprint for m in flow if m.provisional)
        change = proposals.Change(mark, None, "transaction", "why", note="Two", review="duplicate")
        proposal_id = proposals.propose(conn, flow, "Claude", "Title", "", [change])
        conn.execute("UPDATE ai_proposal_items SET review_kind = 'possible_reversal'")
    client = _client(path, date(2026, 3, 6))
    [item] = client.get("/api/proposals").json()[0]["items"]
    assert item["review_kind"] == "possible_reversal"
    answer = client.post(
        f"/api/proposals/{proposal_id}/apply", json={"item_ids": [item["id"]]}, headers=WRITE
    )
    assert answer.json()["items"][0]["status"] == "applied", answer.text
    assert client.get(f"/api/transactions/{mark}").json()["note"] == "Two"
