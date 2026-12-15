"""AI proposals of kind `voucher` (`web.voucher_proposals`): transfer vouchers the AI read from an
image the person shared, checked like the form checks them, shown in Review with their account
labels and group, and recorded item by item through `POST /api/vouchers` as `claude`.

Made-up data only: today is 2026-03-06; a checking and a savings account (DOP) are known from
February statements, and a card from January.
"""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import live_store
from michelito.hosted import mcp_voucher_tool
from michelito.i18n import t
from michelito.web import voucher_proposals
from michelito.web.app import create_app
from michelito.web.proposals import ProposalError
from michelito.web.voucher_proposals import VoucherChange
from michelito.web.voucher_schemas import VoucherBody
from tests.live_helpers import alert, known_card
from tests.test_web_vouchers import CARD, _group
from tests.voucher_helpers import CHECKING, SAVINGS, bank_statement, ingest_bank

WRITE = {"X-Michelito": "1"}
TODAY = date(2026, 3, 6)


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "voucher-proposals.db"
    with closing(db.connect(found)) as conn:
        known_card(conn)
        for statement in (
            bank_statement("checking", "777-0", "2026-02-28", [], "2026-02-01"),
            bank_statement("savings", "888-1", "2026-02-28", [], "2026-02-01"),
        ):
            assert ingest_bank(conn, statement) == "parsed"
        alert(conn, "a1", amount="300.00", day="03/03/2026", merchant="COLMADO FICTICIO")
    return found


@pytest.fixture
def client(path: Path) -> TestClient:
    return TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")


def _item(**fields: Any) -> dict[str, Any]:
    return {
        "mode": "in",
        "account": CHECKING,
        "day": "2026-03-04",
        "amount_cents": 250000,
        "currency": "DOP",
        "counterparty": "Ana Ficticia",
        "reference": "TRF-5821",
        "concept": "Beach trip share",
        **fields,
    }


def _change(**fields: Any) -> VoucherChange:
    item = _item(**fields)
    return mcp_voucher_tool.change_of(item, item["account"], item.get("to_account"))


def _propose(path: Path, *changes: VoucherChange) -> int:
    with closing(db.connect(path)) as conn:
        return voucher_proposals.propose(conn, TODAY, "Claude", "Voucher", "From an image", changes)


def _alerts(path: Path) -> int:
    with closing(db.connect(path)) as conn:
        return int(conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0])


# --- Saving the proposal ----------------------------------------------------------------------


def test_propose_saves_a_voucher_proposal(path: Path) -> None:
    proposal_id = _propose(path, VoucherChange(_change().plan, "Ana's share"))

    with closing(db.connect(path)) as conn:
        kind = conn.execute("SELECT kind FROM ai_proposals WHERE id = ?", (proposal_id,))
        assert kind.fetchone()[0] == "voucher"
        rows = conn.execute(
            "SELECT reason, plan, status FROM ai_voucher_items WHERE proposal_id = ?",
            (proposal_id,),
        ).fetchall()
    assert len(rows) == 1
    reason, plan, status = rows[0]
    assert (reason, status) == ("Ana's share", "open")
    saved = VoucherBody.model_validate_json(plan)
    assert saved.note == "Beach trip share" and saved.account == CHECKING
    assert _alerts(path) == 1  # only the card's alert: nothing recorded yet


def test_propose_refuses_a_card_account(path: Path) -> None:
    with pytest.raises(ProposalError) as refused:
        _propose(path, _change(), _change(account=CARD, reference=None))
    assert (refused.value.code, refused.value.detail) == ("account", "vouchers[1]")
    with closing(db.connect(path)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM ai_proposals").fetchone()[0] == 0


def test_propose_refuses_an_empty_title(path: Path) -> None:
    with pytest.raises(ProposalError) as refused, closing(db.connect(path)) as conn:
        voucher_proposals.propose(conn, TODAY, "Claude", " ", "", [_change()])
    assert refused.value.code == "title"


# --- Review -----------------------------------------------------------------------------------


def test_review_shows_the_preview(path: Path, client: TestClient) -> None:
    group, ana = _group(path)
    pair = _change(mode="own", reference=None, to_account=SAVINGS, counterparty="")
    _propose(path, _change(contact_id=ana, group_id=group), pair)

    (found,) = client.get("/api/proposals").json()
    assert found["kind"] == "voucher"
    first, second = found["vouchers"]
    assert first["status"] == "open" and first["fingerprint"] == ""
    preview = first["preview"]
    assert preview["error"] is None
    assert preview["mode"] == "in" and preview["counterparty"] == "Ana Ficticia"
    assert preview["group_name"] == "Beach trip"
    assert preview["account_label"] and preview["account_label"] != CHECKING
    assert preview["to_account_label"] is None
    assert (preview["day"], preview["amount_cents"], preview["currency"]) == (
        "2026-03-04",
        250000,
        "DOP",
    )
    assert preview["reference"] == "TRF-5821"
    own = second["preview"]
    assert own["mode"] == "own" and own["to_account_label"] and own["group_name"] is None
    assert _alerts(path) == 1


def test_review_shows_a_voucher_that_no_longer_fits(path: Path, client: TestClient) -> None:
    _propose(path, _change())
    body = {k: v for k, v in _item().items() if k != "concept"}
    assert client.post("/api/vouchers", json=body, headers=WRITE).status_code == 201

    (found,) = client.get("/api/proposals").json()
    assert found["vouchers"][0]["preview"]["error"] == t("web.vouchers.duplicate_reference")


# --- Applying ---------------------------------------------------------------------------------


def _apply(client: TestClient, proposal_id: int, *item_ids: int) -> dict[str, Any]:
    done = client.post(
        f"/api/proposals/{proposal_id}/apply", json={"item_ids": list(item_ids)}, headers=WRITE
    )
    assert done.status_code == 200, done.text
    return done.json()


def test_apply_records_it_as_claude(path: Path, client: TestClient) -> None:
    proposal_id = _propose(path, _change())
    (item,) = client.get("/api/proposals").json()[0]["vouchers"]

    done = _apply(client, proposal_id, item["id"])

    assert done["status"] == "applied"
    (applied,) = done["vouchers"]
    assert applied["status"] == "applied" and applied["preview"] is None
    mark = applied["fingerprint"]
    assert live_store.is_provisional(mark)
    alert_id = int(mark.removeprefix(live_store.FINGERPRINT_PREFIX))
    with closing(db.connect(path)) as conn:
        status = conn.execute("SELECT status FROM alerts WHERE id = ?", (alert_id,))
        assert status.fetchone()[0] == "provisional"
    newest = client.get("/api/log").json()["items"][0]
    assert newest["author"] == "claude" and mark in newest["fingerprints"]
    rows = client.get("/api/transactions", params={"month": "2026-03"}).json()["items"]
    assert next(r for r in rows if r["fingerprint"] == mark)["note"] == "Beach trip share"


def test_apply_duplicate_is_skipped(path: Path, client: TestClient) -> None:
    proposal_id = _propose(path, _change(), _change(reference="TRF-9999", amount_cents=100))
    first, second = client.get("/api/proposals").json()[0]["vouchers"]
    by_hand = {k: v for k, v in _item().items() if k != "concept"}
    assert client.post("/api/vouchers", json=by_hand, headers=WRITE).status_code == 201

    done = _apply(client, proposal_id, first["id"], second["id"])

    skipped, applied = done["vouchers"]
    assert skipped["status"] == "skipped" and skipped["fingerprint"] == ""
    assert skipped["message"] == t("web.vouchers.duplicate_reference")
    assert applied["status"] == "applied"
    assert _alerts(path) == 3  # the card's, the one by hand and the second item


def test_apply_only_the_ticked_items(path: Path, client: TestClient) -> None:
    proposal_id = _propose(path, _change(), _change(reference="TRF-9999"))
    first, _ = client.get("/api/proposals").json()[0]["vouchers"]

    done = _apply(client, proposal_id, first["id"])

    assert [v["status"] for v in done["vouchers"]] == ["applied", "skipped"]
    assert _alerts(path) == 2


def test_dismiss_records_nothing(path: Path, client: TestClient) -> None:
    proposal_id = _propose(path, _change())

    done = client.post(f"/api/proposals/{proposal_id}/dismiss", headers=WRITE)

    assert done.status_code == 200, done.text
    assert done.json()["status"] == "dismissed"
    assert done.json()["vouchers"][0]["status"] == "skipped"
    assert _alerts(path) == 1
    assert (
        client.post(
            f"/api/proposals/{proposal_id}/apply", json={"item_ids": []}, headers=WRITE
        ).status_code
        == 409
    )
