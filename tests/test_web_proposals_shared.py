"""AI proposals of kind `shared` (`web.proposals_shared`): saved only if every item would apply
(a dry run), shown in Review with who is new, who joins and the balances after, and applied
item by item through `POST /api/shared/batch` as `claude` (an item that no longer applies
fails, the others go in). Made-up data."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import spending
from michelito.web import proposals, proposals_shared
from michelito.web.ledger_batch import BatchBody
from michelito.web.proposals import ProposalError
from michelito.web.proposals_shared import SharedChange
from tests.test_spending import _add_bank_rows, seed
from tests.test_web_ledger_batch import ROSA_SENT, SUPERMARKET, TO_ANA

WRITE = {"X-Michelito": "1"}
TODAY = date(2026, 2, 1)


@pytest.fixture
def path(tmp_path: Path) -> Path:
    found = tmp_path / "michelito.db"
    with closing(db.connect(found)) as conn:
        seed(conn)
        _add_bank_rows(
            conn,
            [
                ("2026-01-20", ROSA_SENT, "credit", "100000"),
                ("2026-01-21", TO_ANA, "debit", "30000"),
            ],
        )
    return found


@pytest.fixture
def board(path: Path) -> TestClient:
    from michelito.web.app import create_app

    return TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")


def _flow(conn) -> list[spending.Movement]:  # noqa: ANN001
    return list(spending.load_all(conn, (), None, TODAY))


def _fp(conn, text: str) -> str:  # noqa: ANN001
    return next(m.fingerprint for m in _flow(conn) if m.description.startswith(text))


def _dinner(conn, name: str = "Dinner") -> BatchBody:  # noqa: ANN001
    rosa = {"name": "Rosa Ficticia", "alias": "ROSA FICTICIA"}
    return BatchBody.model_validate(
        {
            "new_group": {"name": name},
            "expenses": [{"fingerprint": _fp(conn, SUPERMARKET), "people": [rosa]}],
            "payments": [{"fingerprint": _fp(conn, ROSA_SENT), "person": rosa}],
        }
    )


def _propose(path: Path, *changes: SharedChange) -> int:
    with closing(db.connect(path)) as conn:
        return proposals_shared.propose(conn, _flow(conn), "Claude", "Dinner", "Split", changes)


def _dinner_change(path: Path) -> SharedChange:
    with closing(db.connect(path)) as conn:
        return SharedChange(_dinner(conn), "Rosa paid her half")


def test_review_shows_the_group_the_people_and_the_balances_after(
    path: Path, board: TestClient
) -> None:
    proposal_id = _propose(path, _dinner_change(path))

    (found,) = board.get("/api/proposals").json()
    assert found["id"] == proposal_id and found["kind"] == "shared"
    (item,) = found["shared"]
    assert item["reason"] == "Rosa paid her half" and item["status"] == "open"
    preview = item["preview"]
    assert preview["error"] is None
    assert preview["group_name"] == "Dinner" and preview["new_group"] is True
    assert preview["people"] == [
        {"contact_id": None, "name": "Rosa Ficticia", "new": True, "joins": False}
    ]
    (entry,) = preview["entries"]
    assert {s["name"]: s["cents"] for s in entry["splits"]} == {
        "me": 100000,
        "Rosa Ficticia": 100000,
    }
    (payment,) = preview["payments"]
    assert payment["from_name"] == "Rosa Ficticia" and payment["amount_cents"] == 100000
    assert [(m["name"], m["balance"]) for m in preview["after"]] == [("Rosa Ficticia", [])]
    # Nothing is in the ledger until it is applied.
    assert board.get("/api/shared").json()["groups"] == []


def test_applying_goes_through_the_ledger_as_claude(path: Path, board: TestClient) -> None:
    proposal_id = _propose(path, _dinner_change(path))
    item_id = board.get("/api/proposals").json()[0]["shared"][0]["id"]

    done = board.post(
        f"/api/proposals/{proposal_id}/apply", json={"item_ids": [item_id]}, headers=WRITE
    )

    assert done.status_code == 200, done.text
    assert done.json()["status"] == "applied"
    assert done.json()["shared"][0]["status"] == "applied"
    (group,) = board.get("/api/shared").json()["groups"]
    assert group["name"] == "Dinner"
    newest = board.get("/api/log").json()["items"][0]
    assert newest["author"] == "claude"


def test_an_unticked_item_is_skipped_and_a_stale_one_fails(path: Path, board: TestClient) -> None:
    with closing(db.connect(path)) as conn:
        house = BatchBody.model_validate(
            {
                "new_group": {"name": "Trip"},
                "expenses": [{"fingerprint": _fp(conn, SUPERMARKET), "people": [{"name": "Ana"}]}],
            }
        )
        paid = BatchBody.model_validate(
            {
                "new_group": {"name": "Ana's"},
                "expenses": [
                    {
                        "fingerprint": next(
                            m.fingerprint
                            for m in _flow(conn)
                            if m.kind == "expense"
                            and not m.link
                            and m.fingerprint != _fp(conn, SUPERMARKET)
                            and m.amount > 0
                        ),
                        "people": [{"name": "Ana"}],
                    }
                ],
                "payments": [{"fingerprint": _fp(conn, TO_ANA), "person": {"name": "Ana"}}],
            }
        )
    proposal_id = _propose(path, SharedChange(house, "a"), SharedChange(paid, "b"))
    first, second = board.get("/api/proposals").json()[0]["shared"]
    # Meanwhile the supermarket goes into a group by hand: the first item no longer applies.
    made = board.post(
        "/api/shared/batch",
        json={
            "new_group": {"name": "By hand"},
            "expenses": [{"fingerprint": house.expenses[0].fingerprint, "people": [{"name": "X"}]}],
        },
        headers=WRITE,
    )
    assert made.status_code == 201, made.text
    stale = board.get("/api/proposals").json()[0]["shared"][0]["preview"]
    assert stale["error"]

    done = board.post(
        f"/api/proposals/{proposal_id}/apply", json={"item_ids": [first["id"]]}, headers=WRITE
    ).json()

    states = {i["id"]: (i["status"], i["message"]) for i in done["shared"]}
    assert states[first["id"]][0] == "failed" and states[first["id"]][1]
    assert states[second["id"]] == ("skipped", "")


def test_what_a_shared_proposal_cannot_hold(path: Path, board: TestClient) -> None:
    board.post("/api/shared/groups", json={"name": "Dinner"}, headers=WRITE)
    with closing(db.connect(path)) as conn:
        flow = _flow(conn)
        dinner = _dinner(conn)
        other = _dinner(conn, "Another")
        unknown = BatchBody.model_validate(
            {"new_group": {"name": "X"}, "expenses": [{"fingerprint": "nope"}]}
        )
        cases = {
            "items": [],
            "group_exists": [SharedChange(dinner, "")],
            "repeated_transaction": [
                SharedChange(_dinner(conn, "One"), ""),
                SharedChange(other, ""),
            ],
            "invalid_item": [SharedChange(unknown, "")],
        }
        for code, changes in cases.items():
            with pytest.raises(ProposalError) as raised:
                proposals_shared.propose(conn, flow, "Claude", "T", "", changes)
            assert raised.value.code == code, code
        assert proposals.load_all(conn) == []
        # The dry runs left nothing behind.
        assert conn.execute("SELECT COUNT(*) FROM ledger_groups").fetchone()[0] == 1
