"""The e2e server's transfer voucher routes (what the Playwright vouchers spec relies on)."""

from __future__ import annotations

from contextlib import closing
from pathlib import Path

from fastapi.testclient import TestClient

from michelito import db
from michelito.web.app import create_app
from tests import e2e_vouchers
from tests.e2e_server import DEMO_TODAY, build_demo_db

WRITE = {"X-Michelito": "1"}


def _client(tmp_path: Path) -> tuple[TestClient, Path]:
    path = tmp_path / "vouchers.db"
    build_demo_db(path)
    app = create_app(path, today=lambda: DEMO_TODAY)
    e2e_vouchers.register(app, path, DEMO_TODAY)
    return TestClient(app, "http://127.0.0.1"), path


def _alerts(path: Path) -> int:
    with closing(db.connect(path)) as conn:
        return int(conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0])


def test_the_proposal_route_saves_open_voucher_proposals_and_records_nothing(
    tmp_path: Path,
) -> None:
    client, path = _client(tmp_path)

    answers = [client.post(e2e_vouchers.PROPOSAL_PATH, headers=WRITE).json() for _ in range(2)]

    ids = {answer["proposal_id"] for answer in answers}
    assert len(ids) == 2
    found = client.get("/api/proposals").json()
    assert {p["id"] for p in found} == ids
    assert {p["kind"] for p in found} == {"voucher"}
    assert {p["status"] for p in found} == {"open"}
    preview = found[0]["vouchers"][0]["preview"]
    assert preview["error"] is None
    assert (preview["mode"], preview["counterparty"], preview["reference"]) == (
        "in",
        "Luis",
        "TRF-5821",
    )
    assert (preview["day"], preview["amount_cents"], preview["currency"]) == (
        "2026-02-19",
        250000,
        "DOP",
    )
    assert preview["group_name"] == "Luis"
    assert _alerts(path) == 0  # proposed only: nothing recorded


def test_the_statement_route_confirms_a_matching_voucher(tmp_path: Path) -> None:
    client, _ = _client(tmp_path)
    sent = e2e_vouchers.CONFIRMED_SENT
    body = {
        "mode": "out",
        "account": e2e_vouchers.CHECKING,
        "day": sent[0],
        "amount_cents": int(sent[2].replace(".", "")),
        "currency": "DOP",
        "counterparty": "Pedro",  # spanish-data
    }
    made = client.post("/api/vouchers", headers=WRITE, json=body).json()["fingerprints"][0]

    stored = client.post(e2e_vouchers.STATEMENT_PATH, headers=WRITE).json()

    assert stored == {"status": "parsed"}
    items = client.get("/api/transactions", params={"month": "2026-02"}).json()["items"]
    (voucher,) = [i for i in items if i["fingerprint"] == made]
    assert voucher["voucher"]["state"] == "confirmed"
    assert voucher["provisional"] is False
