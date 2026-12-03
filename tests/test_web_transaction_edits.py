"""`POST /api/transaction-edits`: several transactions' own fields in one request.

Each edit is what `PATCH /api/transactions/{fingerprint}` does (its checks, its change-log
entry, undoable on its own); a refused one does not stop the others. Accepting a proposal goes
through it, so the flow is computed once per change instead of several times per change."""

from __future__ import annotations

from contextlib import closing
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import changelog
from tests.test_web_perf import Fake, _client, path  # noqa: F401  (fixture)
from tests.test_web_proposals import WRITE

URL = "/api/transaction-edits"


def _expenses(client: TestClient, count: int) -> list[str]:
    rows = client.get("/api/transactions", params={"month": "2026-01"}).json()["items"]
    found = [r["fingerprint"] for r in rows if r["kind"] == "expense" and not r["link"]]
    assert len(found) >= count
    return found[:count]


def test_each_edit_is_applied_with_its_own_entry(path: Path) -> None:  # noqa: F811
    client = _client(path, None)
    first, second = _expenses(client, 2)
    answer = client.post(
        URL,
        json={
            "edits": [
                {"fingerprint": first, "note": "made-up note"},
                {"fingerprint": second, "one_off": True},
            ]
        },
        headers=WRITE,
    )
    assert answer.status_code == 200, answer.text
    assert answer.json() == {
        "results": [
            {"fingerprint": first, "status": "applied", "detail": ""},
            {"fingerprint": second, "status": "applied", "detail": ""},
        ]
    }
    assert client.get(f"/api/transactions/{first}").json()["note"] == "made-up note"
    assert client.get(f"/api/transactions/{second}").json()["one_off"] is True
    with closing(db.connect(path)) as conn:
        assert len(changelog.load(conn, first)) == 1
        assert len(changelog.load(conn, second)) == 1


def test_a_refused_edit_does_not_stop_the_others(path: Path) -> None:  # noqa: F811
    client = _client(path, None)
    [known] = _expenses(client, 1)
    answer = client.post(
        URL,
        json={
            "edits": [
                {"fingerprint": "no-such-transaction", "note": "made-up"},
                {"fingerprint": known, "category_id": 999_999},
                {"fingerprint": known, "note": "made-up note"},
            ]
        },
        headers=WRITE,
    )
    results = answer.json()["results"]
    assert [r["status"] for r in results] == ["failed", "failed", "applied"]
    assert all(r["detail"] for r in results[:2])
    assert client.get(f"/api/transactions/{known}").json()["note"] == "made-up note"


def test_it_needs_the_write_header(path: Path) -> None:  # noqa: F811
    client = _client(path, None)
    [known] = _expenses(client, 1)
    answer = client.post(URL, json={"edits": [{"fingerprint": known, "note": "x"}]})
    assert answer.status_code == 403


def test_the_flow_is_computed_once_per_change_plus_one(path: Path) -> None:  # noqa: F811
    sink = Fake()
    client = _client(path, sink)
    fingerprints = _expenses(client, 3)
    sink.seen.clear()
    client.post(
        URL,
        json={"edits": [{"fingerprint": f, "note": "made-up"} for f in fingerprints]},
        headers=WRITE,
    )
    [seen] = sink.seen
    assert seen.parts["flow"].n == len(fingerprints)  # before each edit; the last is not read


def test_accepting_a_proposal_edits_in_one_internal_call(path: Path) -> None:  # noqa: F811
    from datetime import date

    from michelito.analysis import spending
    from michelito.web import proposals
    from michelito.web.proposals import Change

    with closing(db.connect(path)) as conn:
        flow = spending.load_all(conn, (), None, date(2026, 2, 12))
        picks = [m for m in flow if m.kind == "expense" and not m.link][:4]
        changes = [
            Change(picks[0].fingerprint, None, "transaction", "r", note="made-up note"),
            Change(picks[1].fingerprint, None, "transaction", "r", one_off=True),
            Change(picks[2].fingerprint, None, "transaction", "r", note="other", one_off=False),
            Change(
                picks[3].fingerprint, None, "transaction", "r", note="made-up", review="one_off"
            ),
        ]
        proposal_id = proposals.propose(conn, flow, "Claude", "Title", "Because", changes)
    sink = Fake()
    client = _client(path, sink)
    items = client.get("/api/proposals").json()[0]["items"]
    sink.seen.clear()
    answer = client.post(
        f"/api/proposals/{proposal_id}/apply",
        json={"item_ids": [i["id"] for i in items]},
        headers=WRITE,
    )
    assert answer.status_code == 200, answer.text
    assert [i["status"] for i in answer.json()["items"]] == ["applied"] * 4
    [seen] = sink.seen
    assert seen.parts["internal"].n == 2  # the edits together, then the one review mark
    assert seen.parts["flow"].n == len(changes) + 1  # before each edit, then the review mark
    assert client.get(f"/api/transactions/{picks[0].fingerprint}").json()["note"] == "made-up note"
    with closing(db.connect(path)) as conn:
        for pick in picks:
            assert len(changelog.load(conn, pick.fingerprint)) >= 1  # each undoable on its own


def test_a_failed_edit_fails_only_its_item_and_skips_its_review(
    path: Path,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import date

    from michelito.analysis import spending
    from michelito.web import edit_log, proposals
    from michelito.web.proposals import Change

    with closing(db.connect(path)) as conn:
        flow = spending.load_all(conn, (), None, date(2026, 2, 12))
        picks = [m for m in flow if m.kind == "expense" and not m.link][:2]
        changes = [
            Change(picks[0].fingerprint, None, "transaction", "r", note="gone", review="one_off"),
            Change(picks[1].fingerprint, None, "transaction", "r", note="made-up note"),
        ]
        proposal_id = proposals.propose(conn, flow, "Claude", "Title", "Because", changes)
    real = edit_log.edit_transaction

    def refuse_the_first(conn, target, *args, **kwargs):  # noqa: ANN001, ANN002, ANN003, ANN202
        if target.fingerprint == picks[0].fingerprint:
            raise ValueError("made-up refusal")
        return real(conn, target, *args, **kwargs)

    monkeypatch.setattr(edit_log, "edit_transaction", refuse_the_first)
    sink = Fake()
    client = _client(path, sink)
    items = client.get("/api/proposals").json()[0]["items"]
    sink.seen.clear()
    answer = client.post(
        f"/api/proposals/{proposal_id}/apply",
        json={"item_ids": [i["id"] for i in items]},
        headers=WRITE,
    )
    done = [(i["status"], i["message"]) for i in answer.json()["items"]]
    assert done == [("failed", "made-up refusal"), ("applied", "")]
    assert sink.seen[0].parts["internal"].n == 1  # no review mark for the failed edit


def test_an_unexpected_failure_fails_only_its_edit(
    path: Path,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import sqlite3

    from michelito.web import edit_log

    client = _client(path, None)
    first, second = _expenses(client, 2)
    real = edit_log.edit_transaction

    def break_the_first(conn, target, *args, **kwargs):  # noqa: ANN001, ANN002, ANN003, ANN202
        if target.fingerprint == first:
            raise sqlite3.OperationalError("made-up disk error")
        return real(conn, target, *args, **kwargs)

    monkeypatch.setattr(edit_log, "edit_transaction", break_the_first)
    answer = client.post(
        URL,
        json={
            "edits": [
                {"fingerprint": first, "note": "made-up"},
                {"fingerprint": second, "note": "made-up note"},
            ]
        },
        headers=WRITE,
    )
    assert answer.status_code == 200
    results = answer.json()["results"]
    assert [r["status"] for r in results] == ["failed", "applied"]
    assert "disk" not in results[0]["detail"]  # an internal error is not shown as is


def test_two_edits_of_one_transaction_see_each_other(path: Path) -> None:  # noqa: F811
    client = _client(path, None)
    [known] = _expenses(client, 1)
    answer = client.post(
        URL,
        json={
            "edits": [
                {"fingerprint": known, "note": "first"},
                {"fingerprint": known, "one_off": True},
            ]
        },
        headers=WRITE,
    )
    assert [r["status"] for r in answer.json()["results"]] == ["applied", "applied"]
    row = client.get(f"/api/transactions/{known}").json()
    assert (row["note"], row["one_off"]) == ("first", True)
    with closing(db.connect(path)) as conn:
        assert len(changelog.load(conn, known)) == 2


def test_a_call_carries_at_most_edits_max(path: Path) -> None:  # noqa: F811
    from michelito.web.schemas import EDITS_MAX

    client = _client(path, None)
    edits = [{"fingerprint": f"made-up-{n}", "note": "x"} for n in range(EDITS_MAX + 1)]
    assert client.post(URL, json={"edits": edits}, headers=WRITE).status_code == 422


def test_a_bigger_proposal_is_split_into_several_calls(
    path: Path,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from datetime import date

    from michelito.analysis import spending
    from michelito.web import proposal_routes, proposals
    from michelito.web.proposals import Change

    monkeypatch.setattr(proposal_routes, "EDITS_MAX", 2)
    with closing(db.connect(path)) as conn:
        flow = spending.load_all(conn, (), None, date(2026, 2, 12))
        picks = [m for m in flow if m.kind == "expense" and not m.link][:3]
        changes = [Change(p.fingerprint, None, "transaction", "r", note="made-up") for p in picks]
        proposal_id = proposals.propose(conn, flow, "Claude", "Title", "Because", changes)
    sink = Fake()
    client = _client(path, sink)
    items = client.get("/api/proposals").json()[0]["items"]
    sink.seen.clear()
    answer = client.post(
        f"/api/proposals/{proposal_id}/apply",
        json={"item_ids": [i["id"] for i in items]},
        headers=WRITE,
    )
    assert [i["status"] for i in answer.json()["items"]] == ["applied"] * 3
    [seen] = sink.seen
    assert seen.parts["internal"].n == 2  # two edits, then the third


def test_the_demo_charges_a_call_as_its_most_edits() -> None:
    from michelito.demo.app import cost_of
    from michelito.web.schemas import EDITS_MAX

    assert cost_of(URL) == EDITS_MAX
