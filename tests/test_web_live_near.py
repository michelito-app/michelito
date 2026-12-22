"""Near statement matches through the board API: the review item lists the near rows, the row
that shadows an alert says so, and "it is this one" links them (logged, undoable)."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import categories
from michelito.web.app import create_app
from tests.live_helpers import alert, card_statement, ingest_card, known_card

WRITE = {"X-Michelito": "1"}
FEBRUARY = "2026-02"
RIDE = "RIDEAPP *TRIP HELP.RIDEAPP.COM"
HOLD = "RIDEAPP* PENDING.RIDEAPP.COM"
NEAR_REASON = "Tu estado de febrero trae un cargo parecido con otro monto. ¿Es este?"  # spanish-ui
NONE_REASON = (
    "No hay ningún cargo parecido en tu estado de febrero: probablemente no se cobró."  # spanish-ui
)


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "near.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        alert(conn, "a1", amount="100.00", day="05/02/2026", merchant=HOLD)
        alert(conn, "a2", amount="700.00", day="05/02/2026", merchant="FARMACIA FICTICIA")
        ingest_card(
            conn,
            card_statement(
                "2026-02-28",
                [
                    ("2026-02-06", RIDE, "104.00"),
                    ("2026-02-20", "SUPERMERCADO FICTICIO", "1000.00"),
                ],
            ),
        )
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: date(2026, 3, 6)), "http://127.0.0.1")


def _rows(client: TestClient) -> list[dict]:
    response = client.get("/api/transactions", params={"month": FEBRUARY})
    assert response.status_code == 200
    return response.json()["items"]


def _unconfirmed(client: TestClient, reviewed: bool = False) -> dict[str, dict]:
    params = {"month": FEBRUARY, "reviewed": "true" if reviewed else "false"}
    items = client.get("/api/review", params=params).json()
    return {i["merchant"]: i for i in items if i["kind"] == "unconfirmed"}


def _ride_row(client: TestClient) -> dict:
    return next(r for r in _rows(client) if r["description"] == RIDE)


def test_the_review_item_lists_its_near_rows(client: TestClient) -> None:
    items = _unconfirmed(client)
    ride = next(i for i in items.values() if i["description"] == HOLD)
    row = _ride_row(client)
    assert ride["near"] == [
        {
            "fingerprint": row["fingerprint"],
            "day": "2026-02-06",
            "description": RIDE,
            "amount_cents": 10400,
            "currency": "DOP",
            "difference_cents": 400,
        }
    ]
    assert ride["reason"] == NEAR_REASON
    assert (ride["amount_cents"], ride["provisional"], ride["reviewed"]) == (10000, True, False)
    pharmacy = items["FARMACIA FICTICIA"]
    assert pharmacy["near"] == []
    assert pharmacy["reason"] == NONE_REASON


def test_the_shadowing_row_carries_the_alert_and_the_alert_is_hidden(client: TestClient) -> None:
    rows = _rows(client)
    assert HOLD not in {r["description"] for r in rows}
    ride = _ride_row(client)
    mark = ride["near_alert"]["fingerprint"]
    assert ride["near_alert"] == {
        "fingerprint": mark,
        "day": "2026-02-05",
        "merchant": HOLD,
        "amount_cents": 10000,
        "currency": "DOP",
    }
    assert all(r["near_alert"] is None for r in rows if r["description"] != RIDE)
    single = client.get(f"/api/transactions/{ride['fingerprint']}").json()
    assert single["near_alert"] == ride["near_alert"]
    summary = client.get("/api/summary", params={"month": FEBRUARY}).json()
    assert summary["total_cents"] == 10400 + 70000 + 100000  # the row, not the alert


def test_keep_from_review_unshadows_the_alert(client: TestClient) -> None:
    mark = _ride_row(client)["near_alert"]["fingerprint"]
    keep = client.put(f"/api/review/unconfirmed/{mark}", json={"reviewed": True}, headers=WRITE)
    assert keep.status_code == 200
    assert _ride_row(client)["near_alert"] is None
    assert HOLD in {r["description"] for r in _rows(client)}
    kept = next(i for i in _unconfirmed(client, reviewed=True).values() if i["fingerprint"] == mark)
    assert kept["reviewed"]
    assert len(kept["near"]) == 1  # "it is this one" is still offered


def test_discard_of_a_shadowed_alert(client: TestClient) -> None:
    mark = _ride_row(client)["near_alert"]["fingerprint"]
    discard = client.put(f"/api/provisional/{mark}", json={"decision": "discard"}, headers=WRITE)
    assert discard.status_code == 200
    assert _ride_row(client)["near_alert"] is None
    assert all(i["fingerprint"] != mark for i in _unconfirmed(client, reviewed=True).values())


def _alert_row(path: Path, mark: str) -> tuple:
    with closing(db.connect(path)) as conn:
        found = conn.execute(
            "SELECT status, statement_fingerprint, keeps_identity FROM alerts WHERE id = ?",
            (int(mark.removeprefix("alert-")),),
        ).fetchone()
    return tuple(found)


def _decision(path: Path, mark: str) -> str | None:
    with closing(db.connect(path)) as conn:
        found = conn.execute(
            "SELECT decision FROM provisional_decisions WHERE fingerprint = ?", (mark,)
        ).fetchone()
    return None if found is None else str(found[0])


def test_editing_the_shadowing_row_keeps_the_mark_and_link_keeps_the_rows_identity(
    client: TestClient, path: Path
) -> None:
    row = _ride_row(client)
    mark = row["near_alert"]["fingerprint"]
    note = "viaje al aeropuerto"  # spanish-data
    body = {"note": note, "category": categories.RESTAURANTS}
    edit = client.patch(f"/api/transactions/{row['fingerprint']}", json=body, headers=WRITE)
    assert edit.status_code == 200
    assert edit.json()["near_alert"]["fingerprint"] == mark
    assert _ride_row(client)["near_alert"]["fingerprint"] == mark
    assert HOLD not in {r["description"] for r in _rows(client)}
    linked = client.post(
        f"/api/provisional/{mark}/link", json={"row": row["fingerprint"]}, headers=WRITE
    )
    assert linked.status_code == 200
    assert _alert_row(path, mark) == ("confirmed", row["fingerprint"], 0)
    rows = {r["fingerprint"]: r for r in _rows(client)}
    assert mark not in rows
    kept = rows[row["fingerprint"]]
    assert (kept["note"], kept["category"], kept["near_alert"]) == (
        note,
        categories.RESTAURANTS,
        None,
    )


def test_link_confirms_with_the_alerts_identity_and_undoes(client: TestClient, path: Path) -> None:
    row = _ride_row(client)
    mark = row["near_alert"]["fingerprint"]
    # Kept first, so it is visible and can be categorized; "it is this one" clears the Keep.
    client.put(f"/api/provisional/{mark}", json={"decision": "keep"}, headers=WRITE)
    patch = client.patch(
        f"/api/transactions/{mark}", json={"category": categories.RESTAURANTS}, headers=WRITE
    )
    assert patch.status_code == 200
    linked = client.post(
        f"/api/provisional/{mark}/link", json={"row": row["fingerprint"]}, headers=WRITE
    )
    assert linked.status_code == 200
    assert linked.json() == {"fingerprint": mark, "row": row["fingerprint"]}
    rows = {r["fingerprint"]: r for r in _rows(client)}
    assert row["fingerprint"] not in rows
    assert (rows[mark]["description"], rows[mark]["amount_cents"]) == (RIDE, 10400)
    assert (rows[mark]["provisional"], rows[mark]["category"]) == (False, categories.RESTAURANTS)
    assert rows[mark]["near_alert"] is None
    assert all(i["fingerprint"] != mark for i in _unconfirmed(client, reviewed=True).values())

    entries = [e for e in client.get("/api/log").json()["items"] if mark in e["fingerprints"]]
    assert entries[0]["kind"] == "provisional_link"
    undo = client.post(f"/api/log/{entries[0]['id']}/undo", headers=WRITE)
    assert undo.status_code in (200, 201)
    # Back to provisional, kept (as before the link): visible, and the row is its own again.
    assert _alert_row(path, mark) == ("provisional", None, 0)
    assert _decision(path, mark) == "keep"
    rows = {r["fingerprint"]: r for r in _rows(client)}
    assert rows[mark]["provisional"]
    assert rows[row["fingerprint"]]["description"] == RIDE


def test_link_refusals(client: TestClient) -> None:
    ride = _ride_row(client)
    mark = ride["near_alert"]["fingerprint"]
    other = next(r for r in _rows(client) if r["description"] == "SUPERMERCADO FICTICIO")
    url = f"/api/provisional/{mark}/link"
    assert client.post(url, json={"row": other["fingerprint"]}, headers=WRITE).status_code == 409
    assert client.post(url, json={"row": ride["fingerprint"]}).status_code == 403
    assert client.post(url, json={}, headers=WRITE).status_code == 422
    unknown = client.post(
        "/api/provisional/alert-999/link", json={"row": ride["fingerprint"]}, headers=WRITE
    )
    assert unknown.status_code == 404
    statement = client.post(
        f"/api/provisional/{other['fingerprint']}/link",
        json={"row": ride["fingerprint"]},
        headers=WRITE,
    )
    assert statement.status_code == 404
