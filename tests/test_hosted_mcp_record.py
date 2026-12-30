"""An AI that records through the connector: what the person lets it do when connecting, what is
recorded at once and what still waits for their click, `record_shared`, `undo_change` and the
"Recorded by Claude" block. People, amounts and statements are made up."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.hosted import mcp_record_tool
from michelito.web import ai_actions, ai_policy
from tests.hosted_helpers import WRITE, Hosted, hosted
from tests.test_hosted_mcp import ALICE, _a_change, _connect, _rpc, _tool
from tests.test_spending import seed

RECORD = mcp_record_tool.SHARED
UNDO = mcp_record_tool.UNDO


@pytest.fixture
def h(tmp_path: Path) -> Hosted:
    return hosted(tmp_path)


@pytest.fixture
def alice(h: Hosted) -> TestClient:
    client = h.sign_in(ALICE)
    with _database(h) as conn:
        seed(conn)
    return client


@pytest.fixture
def direct(h: Hosted, alice: TestClient) -> str:
    return _connect(h, alice, direct=True)[1]


def _database(h: Hosted) -> Any:
    workspace = h.service.workspace_of(h.service.store.account_by_email(ALICE))
    return closing(db.connect(workspace.database, workspace.key))


def _record(h: Hosted, token: str, *actions: dict[str, Any], **more: Any) -> dict[str, Any]:
    return _tool(h, token, RECORD, title="Lo de la cena", actions=list(actions), **more)


def _refused(h: Hosted, token: str, name: str, **arguments: Any) -> str:
    result = _rpc(h, token, "tools/call", {"name": name, "arguments": arguments})["result"]
    assert result.get("isError"), result
    return result["content"][0]["text"]


def _groups(client: TestClient) -> list[dict[str, Any]]:
    return client.get("/api/shared").json()["groups"]


def _group(client: TestClient, name: str = "Cena") -> dict[str, Any]:
    group_id = next(g["id"] for g in _groups(client) if g["name"] == name)
    return client.get(f"/api/shared/groups/{group_id}").json()


def _balance(client: TestClient, person: str, group: str = "Cena") -> dict[str, int]:
    member = next(m for m in _group(client, group)["members"] if m["name"] == person)
    return {b["currency"]: b["cents"] for b in member["balance"]}


GROUP = {"action": "create_group", "name": "Cena", "people": [{"name": "Ana"}]}
DINNER = {
    "action": "add_expense",
    "group": "Cena",
    "amount_cents": 20000,
    "currency": "DOP",
    "day": "2026-01-10",
    "description": "Cena inventada",
    "people": [{"me": True}, {"name": "ana"}],
}
PAID = {
    "action": "add_payment",
    "group": "Cena",
    "person": {"name": "Ana"},
    "direction": "received",
    "amount_cents": 10514,
    "day": "2026-01-12",
}


# What the person chose when connecting.


def test_approving_needs_a_choice_of_what_it_may_do(h: Hosted, alice: TestClient) -> None:
    answer = alice.post("/api/connector/requests/mcpq_x", json={"approve": True}, headers=WRITE)
    assert answer.status_code == 422


def test_the_permission_can_change_and_counts_at_once(h: Hosted, alice: TestClient) -> None:
    _, token = _connect(h, alice)
    (connection,) = alice.get("/api/connector/connections").json()
    assert connection["direct"] is False
    assert _record(h, token, GROUP)["status"] == "waiting_for_approval"
    assert _groups(alice) == []

    path = f"/api/connector/connections/{connection['id']}"
    assert alice.patch(path, json={"direct": True}, headers=WRITE).status_code == 204

    assert _record(h, token, GROUP)["status"] == "recorded"
    assert alice.patch(path, json={"direct": False}, headers=WRITE).status_code == 204
    assert _record(h, token, {**GROUP, "name": "Lunch"})["status"] == "waiting_for_approval"


def test_the_token_cannot_change_its_own_permission(h: Hosted, alice: TestClient) -> None:
    _, token = _connect(h, alice)
    (connection,) = alice.get("/api/connector/connections").json()
    answer = h.client().patch(
        f"/api/connector/connections/{connection['id']}",
        json={"direct": True},
        headers={**WRITE, "Authorization": f"Bearer {token}"},
    )
    assert answer.status_code == 401
    assert alice.get("/api/connector/connections").json()[0]["direct"] is False


def test_another_account_cannot_change_the_permission(h: Hosted, alice: TestClient) -> None:
    _connect(h, alice)
    (connection,) = alice.get("/api/connector/connections").json()
    bob = h.sign_in("bob@example.com")
    path = f"/api/connector/connections/{connection['id']}"
    assert bob.patch(path, json={"direct": True}, headers=WRITE).status_code == 404


def test_the_ai_is_told_what_it_may_do(h: Hosted, alice: TestClient, direct: str) -> None:
    _, proposes = _connect(h, alice)

    def told(token: str) -> str:
        return _rpc(h, token, "initialize", {"capabilities": {}})["result"]["instructions"]

    assert "record directly" in told(direct)
    assert "cannot change anything directly" in told(proposes)


# Recording in Shared.


def test_a_whole_dinner_is_recorded_in_one_call(h: Hosted, alice: TestClient, direct: str) -> None:
    done = _record(h, direct, GROUP, DINNER, PAID)

    assert done["status"] == "recorded" and done["recorded"] == 3
    assert len(done["change_ids"]) == 3
    assert _balance(alice, "Ana") == {"DOP": -514}
    log = alice.get("/api/log").json()["items"][:3]
    assert {e["author"] for e in log} == {"claude"}


def test_nothing_is_saved_when_one_action_does_not_fit(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    why = _refused(
        h,
        direct,
        RECORD,
        title="x",
        actions=[GROUP, {**DINNER, "people": [{"me": True}, {"name": "Nadie"}]}],
    )

    assert "actions[1]" in why and "Nadie" in why
    assert _groups(alice) == [] and alice.get("/api/proposals").json() == []


def test_a_repeated_expense_is_asked_about_first(h: Hosted, alice: TestClient, direct: str) -> None:
    _record(h, direct, GROUP, DINNER)
    again = {**DINNER, "day": "2026-01-12", "description": "Another"}

    why = _refused(h, direct, RECORD, title="x", actions=[again])
    assert "possible_duplicate" in why
    assert len(_group(alice)["timeline"]) == 1

    assert _record(h, direct, again, not_duplicates=True)["status"] == "recorded"
    assert len(_group(alice)["timeline"]) == 2


def test_the_same_expense_sent_at_once_is_recorded_once(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _record(h, direct, GROUP)
    call = {"name": RECORD, "arguments": {"title": "Again", "actions": [DINNER]}}
    with ThreadPoolExecutor(4) as pool:
        answers = list(pool.map(lambda _: _rpc(h, direct, "tools/call", call)["result"], range(4)))

    assert sum(not a.get("isError") for a in answers) == 1
    assert len([r for r in _group(alice)["timeline"] if r["kind"] == "entry"]) == 1


def _charge(client: TestClient) -> dict[str, Any]:
    rows = client.get("/api/transactions", params={"kind": "expense"}).json()
    rows = rows["items"] if isinstance(rows, dict) else rows
    return next(r for r in rows if r["amount_cents"] > 0)


def _by_hand(charge: dict[str, Any]) -> dict[str, Any]:
    same = {n: charge[n] for n in ("day", "currency", "amount_cents")}
    return {**DINNER, **same}


def test_a_charge_already_written_by_hand_is_asked_about(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    charge = _charge(alice)
    _record(h, direct, GROUP, _by_hand(charge))
    linked = {
        "action": "add_expense",
        "group": "Cena",
        "fingerprint": charge["fingerprint"],
        "people": DINNER["people"],
    }
    refused = _refused(h, direct, RECORD, title="From the bank", actions=[linked])
    assert "possible_duplicate" in refused

    shared = _tool(
        h,
        direct,
        "propose_shared_changes",
        title="From the bank",
        items=[
            {
                "group_id": _group(alice)["id"],
                "expenses": [{"fingerprint": charge["fingerprint"], "people": [{"name": "Ana"}]}],
            }
        ],
    )
    assert shared["status"] == "waiting_for_approval" and "already recorded" in shared["why"]


def test_a_second_group_with_the_same_name_is_refused(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _record(h, direct, GROUP)
    _refused(h, direct, RECORD, title="Again", actions=[{**GROUP, "name": "CENA"}])
    assert len(_groups(alice)) == 1


def test_splitting_equally_again_and_an_edit_that_changes_nothing(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    exact = {k: v for k, v in DINNER.items() if k != "people"} | {
        "split": "exact",
        "shares": [
            {"person": {"me": True}, "cents": 15000},
            {"person": {"name": "Ana"}, "cents": 5000},
        ],
    }
    _record(h, direct, GROUP, exact)
    (entry,) = [r for r in _group(alice)["timeline"] if r["kind"] == "entry"]
    equal = {
        "action": "update_expense",
        "group": "Cena",
        "entry_id": entry["id"],
        "split": "equal",
    }
    assert _record(h, direct, equal)["status"] == "recorded"
    (entry,) = [r for r in _group(alice)["timeline"] if r["kind"] == "entry"]
    assert [s["cents"] for s in entry["splits"]] == [10000, 10000]
    assert "not saved" in _refused(h, direct, RECORD, title="Again", actions=[equal])


def test_a_proposed_record_shows_what_it_does_and_applies_on_the_click(
    h: Hosted, alice: TestClient
) -> None:
    _, token = _connect(h, alice)
    sent = _record(h, token, GROUP, DINNER)
    assert sent["status"] == "waiting_for_approval" and "why" not in sent

    (proposal,) = alice.get("/api/proposals").json()
    assert proposal["kind"] == "record" and proposal["direct"] is False
    texts = [c["summary"] for r in proposal["records"] for c in r["changes"]]
    assert len(texts) == 2 and all(texts)
    applied = alice.post(
        f"/api/proposals/{proposal['id']}/apply",
        json={"item_ids": [r["id"] for r in proposal["records"]]},
        headers=WRITE,
    )
    assert applied.status_code == 200, applied.text
    assert _balance(alice, "Ana") == {"DOP": 10000}


def test_an_edit_keeps_what_it_does_not_name(h: Hosted, alice: TestClient, direct: str) -> None:
    _record(h, direct, GROUP, DINNER)
    (entry,) = _group(alice)["timeline"]
    change = {"action": "update_expense", "group": "Cena", "entry_id": entry["id"]}

    _record(h, direct, {**change, "description": "Cena corregida"})
    (after,) = _group(alice)["timeline"]
    assert after["description"] == "Cena corregida"
    kept = ("day", "amount_cents", "currency", "paid_by", "splits", "split")
    assert {k: after[k] for k in kept} == {k: entry[k] for k in kept}


@pytest.mark.parametrize(
    "action",
    [
        {"action": "delete_expense", "group": "Cena", "entry_id": 1},
        {"action": "write_off", "group": "Cena", "person": {"name": "Ana"}},
    ],
)
def test_deleting_and_closing_a_debt_wait_for_the_click(
    h: Hosted, alice: TestClient, direct: str, action: dict[str, Any]
) -> None:
    _record(h, direct, GROUP, DINNER)

    sent = _record(h, direct, action)

    assert sent["status"] == "waiting_for_approval" and sent["why"]
    assert _balance(alice, "Ana") == {"DOP": 10000}


def test_settling_what_the_person_owes_waits(h: Hosted, alice: TestClient, direct: str) -> None:
    _record(h, direct, GROUP, DINNER, PAID)
    settle = {"action": "settle", "group": "Cena", "person": {"name": "Ana"}}

    sent = _record(h, direct, settle)

    assert sent["status"] == "waiting_for_approval"
    assert _balance(alice, "Ana") == {"DOP": -514}
    proposal = next(p for p in alice.get("/api/proposals").json() if p["status"] == "open")
    alice.post(
        f"/api/proposals/{proposal['id']}/apply",
        json={"item_ids": [r["id"] for r in proposal["records"]]},
        headers=WRITE,
    )
    assert _balance(alice, "Ana") == {}


def test_an_approval_never_does_something_else_than_what_was_shown(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _record(h, direct, GROUP, DINNER, PAID)
    _record(h, direct, {"action": "settle", "group": "Cena", "person": {"name": "Ana"}})
    taxi = {**DINNER, "description": "Taxi", "amount_cents": 90000, "paid_by": {"name": "Ana"}}
    _record(h, direct, taxi)

    def answer() -> Any:
        proposal = next(p for p in alice.get("/api/proposals").json() if p["status"] == "open")
        (item,) = proposal["records"]
        path = f"/api/proposals/{proposal['id']}/apply"
        return item, alice.post(path, json={"item_ids": [item["id"]]}, headers=WRITE)

    old, refused = answer()
    assert refused.status_code == 409 and "RD$ 5.14" in old["changes"][0]["summary"]
    assert _balance(alice, "Ana") == {"DOP": -45514}
    new, approved = answer()
    assert "RD$ 455.14" in new["changes"][0]["summary"]
    assert approved.status_code == 200 and _balance(alice, "Ana") == {}


def test_an_unexpected_failure_keeps_what_was_saved_before(
    h: Hosted, alice: TestClient, direct: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from michelito.web import ai_records  # noqa: PLC0415

    real = ai_records.apply

    async def then_break(runner: Any, chosen: Any) -> Any:
        write = type(runner).write

        async def write_or_break(self: Any, method: str, path: str, *a: Any, **k: Any) -> Any:
            if path.endswith("/entries"):
                raise RuntimeError("made up")
            return await write(self, method, path, *a, **k)

        with monkeypatch.context() as patched:
            patched.setattr(type(runner), "write", write_or_break)
            return await real(runner, chosen)

    monkeypatch.setattr(ai_records, "apply", then_break)
    done = _record(h, direct, GROUP, DINNER)

    assert done["status"] == "partly_recorded" and done["recorded"] == 1
    assert [e["kind"] for e in alice.get("/api/ai-changes").json()] == ["group_new"]


def test_one_action_that_waits_makes_the_whole_request_wait(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _record(h, direct, GROUP, DINNER)
    (entry,) = _group(alice)["timeline"]
    delete = {"action": "delete_expense", "group": "Cena", "entry_id": entry["id"]}

    assert _record(h, direct, PAID, delete)["status"] == "waiting_for_approval"
    assert len(_group(alice)["timeline"]) == 1


# Large batches, also cut into small ones.


def _people(count: int, start: int = 0) -> list[dict[str, Any]]:
    return [{"action": "add_person", "name": f"Persona {n}"} for n in range(start, start + count)]


def test_a_large_batch_waits(h: Hosted, direct: str) -> None:
    sent = _record(h, direct, *_people(ai_policy.LIMIT + 1))
    assert sent["status"] == "waiting_for_approval" and str(ai_policy.LIMIT) in sent["why"]


def test_a_large_batch_cut_into_small_ones_waits_too(h: Hosted, direct: str) -> None:
    assert _record(h, direct, *_people(12))["status"] == "recorded"
    assert _record(h, direct, *_people(9, 12))["status"] == "waiting_for_approval"
    assert _record(h, direct, *_people(8, 12))["status"] == "recorded"
    assert _record(h, direct, *_people(1, 30))["status"] == "waiting_for_approval"


def test_a_failed_direct_recording_waits_and_is_then_the_persons(
    h: Hosted, alice: TestClient, direct: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    from michelito.web import ai_records  # noqa: PLC0415

    real = ai_records.apply

    async def broken(*_args: Any) -> Any:
        raise RuntimeError("made up")

    monkeypatch.setattr(ai_records, "apply", broken)
    with pytest.raises(RuntimeError):
        _record(h, direct, GROUP)
    monkeypatch.setattr(ai_records, "apply", real)

    (proposal,) = alice.get("/api/proposals").json()
    assert proposal["status"] == "open" and proposal["direct"] is False
    alice.post(
        f"/api/proposals/{proposal['id']}/apply",
        json={"item_ids": [r["id"] for r in proposal["records"]]},
        headers=WRITE,
    )
    assert alice.get("/api/ai-changes").json() == []
    change_id = alice.get("/api/log").json()["items"][0]["id"]
    assert _tool(h, direct, UNDO, change_id=change_id)["status"] == "waiting_for_approval"


def test_a_leftover_mark_does_not_make_the_persons_approval_direct(
    h: Hosted, alice: TestClient
) -> None:
    _, token = _connect(h, alice)
    _record(h, token, GROUP)
    (proposal,) = alice.get("/api/proposals").json()
    with _database(h) as conn, conn:  # as if the server had stopped between marking and applying
        conn.execute("UPDATE ai_proposals SET direct = 1")
    alice.post(
        f"/api/proposals/{proposal['id']}/apply",
        json={"item_ids": [r["id"] for r in proposal["records"]]},
        headers=WRITE,
    )
    assert alice.get("/api/ai-changes").json() == []


# The tools there already were.


def test_a_category_is_recorded_directly(h: Hosted, alice: TestClient, direct: str) -> None:
    fingerprint, _, target = _a_change(h, direct)
    done = _tool(
        h,
        direct,
        "propose_transaction_changes",
        title="x",
        changes=[{"fingerprint": fingerprint, "category_id": target}],
    )
    assert done["status"] == "recorded"
    assert alice.get(f"/api/transactions/{fingerprint}").json()["category_id"] == target


# Undoing.


def test_it_undoes_and_redoes_what_it_recorded(h: Hosted, alice: TestClient, direct: str) -> None:
    _record(h, direct, GROUP)
    (change_id,) = _record(h, direct, DINNER)["change_ids"]

    assert _tool(h, direct, UNDO, change_id=change_id)["status"] == "recorded"
    assert _group(alice)["timeline"] == []
    assert _tool(h, direct, UNDO, change_id=change_id, redo=True)["status"] == "recorded"
    assert len(_group(alice)["timeline"]) == 1


def test_undoing_what_the_person_did_waits(h: Hosted, alice: TestClient, direct: str) -> None:
    body = {"name": "Viaje", "people": [{"name": "Luis"}]}
    alice.post("/api/shared/groups", json=body, headers=WRITE)
    change_id = alice.get("/api/log").json()["items"][0]["id"]

    sent = _tool(h, direct, UNDO, change_id=change_id)

    assert sent["status"] == "waiting_for_approval"
    assert [g["name"] for g in _groups(alice)] == ["Viaje"]


def test_putting_back_what_the_person_undid_waits(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    (change_id,) = _record(h, direct, GROUP)["change_ids"]
    assert alice.post(f"/api/log/{change_id}/undo", headers=WRITE).status_code == 200

    sent = _tool(h, direct, UNDO, change_id=change_id, redo=True)

    assert sent["status"] == "waiting_for_approval" and _groups(alice) == []


def test_undoing_what_the_person_approved_waits(h: Hosted, alice: TestClient) -> None:
    _, proposes = _connect(h, alice)
    _record(h, proposes, GROUP)
    (proposal,) = alice.get("/api/proposals").json()
    alice.post(
        f"/api/proposals/{proposal['id']}/apply",
        json={"item_ids": [r["id"] for r in proposal["records"]]},
        headers=WRITE,
    )
    change_id = alice.get("/api/log").json()["items"][0]["id"]
    _, direct = _connect(h, alice, direct=True)

    assert _tool(h, direct, UNDO, change_id=change_id)["status"] == "waiting_for_approval"


def test_an_unknown_change_is_refused(h: Hosted, direct: str) -> None:
    assert _refused(h, direct, UNDO, change_id=99999).startswith("not saved")


# "Recorded by Claude" in Review.


def test_the_block_lists_only_what_was_recorded_directly(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    body = {"name": "Viaje", "people": [{"name": "Luis"}]}
    alice.post("/api/shared/groups", json=body, headers=WRITE)
    _record(h, direct, GROUP, DINNER)

    listed = alice.get("/api/ai-changes").json()

    assert len(listed) == 2 and all(e["author"] == "claude" for e in listed)
    alice.post(f"/api/log/{listed[0]['id']}/undo", headers=WRITE)
    after = alice.get("/api/ai-changes").json()
    assert [e["id"] for e in after] == [e["id"] for e in listed]
    assert after[0]["undone"] is True


def test_a_change_recorded_directly_does_not_wait_in_review(
    h: Hosted, alice: TestClient, direct: str
) -> None:
    _record(h, direct, GROUP)
    assert [p for p in alice.get("/api/proposals").json() if p["status"] == "open"] == []


# The rehearsal leaves nothing behind.


def test_the_rehearsal_copy_is_encrypted_and_deleted(
    h: Hosted, alice: TestClient, direct: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from michelito.web import ai_records  # noqa: PLC0415

    folder = tmp_path / "rehearsals"
    folder.mkdir()
    monkeypatch.setattr(ai_records.tempfile, "tempdir", str(folder))
    heads: list[bytes] = []
    real = ai_records._last_change

    def spy(workspace: Any) -> int:
        heads.append(Path(workspace.database).read_bytes()[:15])
        return real(workspace)

    monkeypatch.setattr(ai_records, "_last_change", spy)
    _record(h, direct, GROUP)

    assert heads and all(head != b"SQLite format 3" for head in heads)
    assert list(folder.iterdir()) == []


# The tool's schema.


def test_every_field_an_action_takes_is_in_the_tools_schema() -> None:
    for tool in mcp_record_tool.TOOLS.values():
        for action in ai_actions.in_area(tool.area):
            missing = set(action.body.model_fields) - set(tool.fields)
            assert not missing, (action.name, missing)
    areas = {a.area for a in ai_actions.ACTIONS}
    assert areas == {t.area for t in mcp_record_tool.TOOLS.values()} | {ai_actions.LOG}
    listed = json.dumps(mcp_record_tool.descriptors())
    for refused in ("oneOf", "anyOf", "$ref", '"null"'):  # Gemini does not take them
        assert refused not in listed


def test_a_field_the_action_does_not_take_is_refused(h: Hosted, direct: str) -> None:
    why = _refused(h, direct, RECORD, title="x", actions=[{**GROUP, "entry_id": 3}])
    assert "actions[0].entry_id" in why
