"""The expensive parts of the flow kept between loads (`analysis.flow_parts`): whatever is
written, a load that reuses them gives exactly what a load from scratch gives."""

from __future__ import annotations

import os
import sqlite3
import threading
import time
from collections.abc import Callable, Iterator
from contextlib import closing
from datetime import date
from pathlib import Path
from typing import Any

import anyio
import pytest
from fastapi.testclient import TestClient

from michelito import db
from michelito.analysis import catalog, categories, corrections, live_store, spending
from michelito.analysis.flow_parts import KEPT, FlowParts
from michelito.analysis.transfers import Holders
from michelito.web import ai_records, internal
from michelito.web.app import create_app
from michelito.web.flow_cache import FlowCache
from michelito.web.workspace import Workspace
from tests.live_helpers import NOW, alert, known_card
from tests.test_spending import seed
from tests.voucher_helpers import insert_voucher

TODAY = date(2026, 2, 12)
WRITE = {"X-Michelito": "1"}
NAMED = "ENVIO ZOILA INVENTADA 4321 8765"


def _seeded(conn: sqlite3.Connection) -> None:
    """Statements, a card alert and a bank voucher still waiting for theirs."""
    seed(conn)
    known_card(conn)
    alert(conn, "a1", merchant="TIENDA FICTICIA", day="05/02/2026")
    account = conn.execute("SELECT key FROM accounts WHERE kind = 'savings'").fetchone()[0]
    insert_voucher(conn, account, "2026-02-06", 25000, "out", "ANA INVENTADA")
    # A transfer to someone else that names a person and two numbers: whose they are decides
    # whether it is a transfer between one's own accounts.
    conn.execute(
        "UPDATE transactions SET description = ? WHERE id = (SELECT MIN(t.id) FROM transactions t "
        "JOIN statements s ON s.id = t.statement_id JOIN accounts a ON a.id = s.account_id "
        "WHERE a.kind = 'savings' AND t.direction = 'debit')",
        (NAMED,),
    )
    conn.commit()


@pytest.fixture
def conn(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    with closing(db.connect(tmp_path / "michelito.db")) as opened:
        _seeded(opened)
        yield opened


@pytest.fixture
def classified(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The text of each row classified (the expensive work a kept part saves)."""
    seen: list[str] = []
    for name in ("categorize", "categorize_bank"):
        original = getattr(categories, name)

        def counting(text: str, *args: Any, _original: Any = original) -> str:
            seen.append(text)
            return _original(text, *args)

        monkeypatch.setattr(categories, name, counting)
    return seen


def _load(
    conn: sqlite3.Connection, parts: FlowParts | None, holders: Any = (), day: date = TODAY
) -> tuple[spending.Movement, ...]:
    return spending.load_all(conn, holders, None, day, parts)


def _expense(conn: sqlite3.Connection) -> spending.Movement:
    return next(
        m for m in _load(conn, None) if m.kind == "expense" and m.amount > 0 and not m.provisional
    )


def _note(conn: sqlite3.Connection) -> None:
    corrections.set_note(conn, _expense(conn).fingerprint, "made-up note")


def _category(conn: sqlite3.Connection) -> None:
    corrections.set_transaction_category(conn, _expense(conn).fingerprint, categories.HEALTH)


def _merchant(conn: sqlite3.Connection) -> None:
    corrections.set_merchant_category(conn, _expense(conn).merchant, categories.HEALTH)


def _one_off(conn: sqlite3.Connection) -> None:
    corrections.set_one_off(conn, _expense(conn).fingerprint, True)


def _renamed(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE categories SET name = name || ' x'")


def _keyword(conn: sqlite3.Connection) -> None:
    word = categories.clean(_expense(conn).description).split()[0]
    chosen = catalog.load(conn).by_ref(categories.HEALTH)
    assert chosen is not None
    conn.execute(
        "INSERT INTO category_keywords (category_id, keyword) VALUES (?, ?)", (chosen.id, word)
    )


def _amount(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE transactions SET amount_cents = amount_cents + 100")


def _mcc(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE transactions SET mcc = '8011' WHERE mcc IS NOT NULL")


def _description(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE transactions SET description = description || ' OTRO'")


def _deleted(conn: sqlite3.Connection) -> None:
    conn.execute("DELETE FROM transactions WHERE id = (SELECT MIN(id) FROM transactions)")


def _new_provisional(conn: sqlite3.Connection) -> None:
    conn.execute("UPDATE alerts SET merchant = 'OTRA TIENDA', amount_cents = 4321")


def _voided(conn: sqlite3.Connection) -> None:
    for mark in [m.fingerprint for m in _load(conn, None) if m.provisional]:
        live_store.decide(conn, mark, "void", NOW)


def _bank_amount(conn: sqlite3.Connection) -> None:
    conn.execute(
        "UPDATE transactions SET amount_cents = amount_cents + 100 WHERE description = ?", (NAMED,)
    )


def _confirmed(conn: sqlite3.Connection) -> None:
    """A statement row takes the alert's identity (no row changes: only the alias)."""
    conn.execute(
        "UPDATE alerts SET status = 'confirmed', keeps_identity = 1, statement_fingerprint = ? "
        "WHERE source != 'voucher'",
        (_expense(conn).fingerprint,),
    )


def _own_account(conn: sqlite3.Connection) -> None:
    """A new account, with no statements, whose number a row names."""
    conn.execute(
        "INSERT INTO accounts (institution, kind, key, name) "
        "VALUES ('ficticio', 'savings', 'ficticio:savings:0004321', 'Other')"
    )


def _own_card(conn: sqlite3.Connection) -> None:
    """An older card of a known account (its label does not change) whose digits a row names."""
    conn.execute(
        "INSERT INTO cards (account_id, last4, product, first_seen, last_seen) "
        "SELECT account_id, '8765', product, '2000-01-01', '2000-01-01' FROM cards LIMIT 1"
    )


WRITES: tuple[Callable[[sqlite3.Connection], None], ...] = (
    _note,
    _category,
    _merchant,
    _one_off,
    _renamed,
    _keyword,
    _amount,
    _mcc,
    _description,
    _deleted,
    _new_provisional,
    _voided,
    _bank_amount,
    _confirmed,
    _own_account,
    _own_card,
)


@pytest.mark.parametrize("write", WRITES, ids=lambda w: w.__name__.strip("_"))
def test_after_any_write_the_kept_parts_give_what_a_fresh_load_gives(
    conn: sqlite3.Connection, write: Callable[[sqlite3.Connection], None]
) -> None:
    parts = FlowParts()
    before = _load(conn, parts)
    assert before == _load(conn, None)

    write(conn)
    inside = _load(conn, parts)  # not committed yet: compared by content, so still exact
    assert inside == _load(conn, None)
    conn.rollback()
    assert _load(conn, parts) == before

    write(conn)
    conn.commit()
    after = _load(conn, parts)
    assert after == _load(conn, None)
    assert after != before


def test_the_writes_one_after_another(conn: sqlite3.Connection) -> None:
    parts = FlowParts()
    for write in (*WRITES[:7], *WRITES[:4]):
        write(conn)
        conn.commit()
        assert _load(conn, parts) == _load(conn, None)


def test_a_provisional_follows_what_the_statements_teach(conn: sqlite3.Connection) -> None:
    """A code that changes what a merchant teaches without changing its own row's category."""
    conn.execute("UPDATE alerts SET merchant = 'FULANITO ROCO 9' WHERE source != 'voucher'")
    conn.execute(
        "UPDATE transactions SET description = 'FULANITO ROCO NETFLIX', mcc = '5411' "
        "WHERE id = (SELECT MIN(id) FROM transactions WHERE mcc IS NOT NULL)"
    )
    conn.commit()
    parts = FlowParts()

    def category() -> str:
        found = _load(conn, parts)
        assert found == _load(conn, None)
        return next(m.category for m in found if m.merchant == "FULANITO ROCO" and m.provisional)

    assert category() == categories.GROCERIES
    conn.execute("UPDATE transactions SET mcc = '8011' WHERE description = 'FULANITO ROCO NETFLIX'")
    conn.commit()
    assert category() == categories.HEALTH


def test_other_holders_and_another_catalog_are_other_inputs(conn: sqlite3.Connection) -> None:
    parts = FlowParts()
    known = catalog.load(conn)
    word = categories.clean(_expense(conn).description).split()[0]
    health = known.by_ref(categories.HEALTH)
    assert health is not None
    preview = known.with_keywords(health.id, [word])
    plain = _load(conn, parts)
    for holders in (("ZOILA INVENTADA",), Holders(names=("ZOILA INVENTADA",)), ()):
        found = _load(conn, parts, holders)
        assert found == _load(conn, None, holders)
        assert (found != plain) == bool(holders)
    shown = spending.load_all(conn, (), preview, TODAY, parts)
    assert shown == spending.load_all(conn, (), preview, TODAY)
    assert shown != _load(conn, parts)


def test_the_reversed_ones_are_the_same_with_kept_parts(conn: sqlite3.Connection) -> None:
    _voided(conn)
    parts = FlowParts()
    _load(conn, parts)
    found = spending.reversed_movements(conn, (), None, parts)
    assert found
    assert found == spending.reversed_movements(conn)


@pytest.mark.parametrize("write", [_note, _category, _merchant, _one_off, _renamed, _keyword])
def test_an_edit_classifies_no_statement_row_again(
    conn: sqlite3.Connection, classified: list[str], write: Callable[[sqlite3.Connection], None]
) -> None:
    write_first = _load(conn, None)
    assert write_first
    parts = FlowParts()
    _load(conn, parts)
    write(conn)
    classified.clear()
    _load(conn, parts)
    assert classified == []


# The parts themselves.


def test_only_equal_inputs_reuse_a_value() -> None:
    parts = FlowParts()
    calls: list[int] = []

    def compute() -> int:
        calls.append(1)
        return len(calls)

    assert parts.get("a", (1, ("x",)), compute) == 1
    assert parts.get("a", (1, ("x",)), compute) == 1
    assert parts.get("a", (1, ("y",)), compute) == 2
    assert parts.get("b", (1, ("x",)), compute) == 3


def test_going_back_to_the_previous_state_reuses_it_and_older_ones_are_dropped() -> None:
    parts = FlowParts()
    calls: list[int] = []

    def compute() -> int:
        calls.append(1)
        return len(calls)

    for state in range(KEPT + 1):
        parts.get("a", state, compute)
    calls.clear()
    parts.get("a", KEPT, compute)
    parts.get("a", 1, compute)
    assert calls == []
    parts.get("a", 0, compute)
    assert calls == [1]


def test_a_failed_part_keeps_nothing() -> None:
    parts = FlowParts()

    def broken() -> int:
        raise RuntimeError("made up")

    with pytest.raises(RuntimeError):
        parts.get("a", 1, broken)
    assert parts.get("a", 1, lambda: 7) == 7


def test_requests_at_once_share_one_computation() -> None:
    parts = FlowParts()
    started, release = threading.Event(), threading.Event()
    calls: list[int] = []

    def slow() -> int:
        calls.append(1)
        started.set()
        assert release.wait(timeout=5)
        return 1

    found: list[int] = []
    threads = [
        threading.Thread(target=lambda: found.append(parts.get("a", 1, slow))) for _ in range(3)
    ]
    for thread in threads:
        thread.start()
    assert started.wait(timeout=5)
    release.set()
    for thread in threads:
        thread.join(timeout=5)
    assert found == [1, 1, 1]
    assert calls == [1]


# Where they live: with the loaded flow, and gone with it.


def test_the_cache_gives_each_database_its_own_parts(tmp_path: Path) -> None:
    flows = FlowCache(max_entries=2)
    one = flows.parts(tmp_path / "one.db")
    assert flows.parts(tmp_path / "one.db") is one
    two = flows.parts(tmp_path / "two.db")
    assert two is not one
    flows.parts(tmp_path / "one.db")  # used now: the other one is the oldest
    flows.parts(tmp_path / "three.db")
    assert flows.parts(tmp_path / "one.db") is one
    assert flows.parts(tmp_path / "two.db") is not two


def test_ending_the_sessions_or_leaving_them_idle_drops_the_parts(tmp_path: Path) -> None:
    seconds = [0.0]
    flows = FlowCache(idle_seconds=10, clock=lambda: seconds[0])
    first = flows.parts(tmp_path / "one.db")
    flows.clear()
    second = flows.parts(tmp_path / "one.db")
    assert second is not first
    seconds[0] = 11.0
    flows.prune()
    assert flows.parts(tmp_path / "one.db") is not second


# Through the app: right after a write (its file is too new for `FlowCache`), every screen shows
# what an app that never kept anything shows.

SCREENS = (
    "/api/months",
    "/api/summary?month=2026-01",
    "/api/transactions?month=2026-01&reversed=true",
    "/api/pending",
    "/api/shared",
    "/api/cash-box",
    "/api/review?month=2026-01",
    "/api/budget",
    "/api/investments",
    "/api/categories",
)


def _shown(client: TestClient) -> dict[str, Any]:
    answers = {path: client.get(path) for path in SCREENS}
    assert {path: a.status_code for path, a in answers.items()} == dict.fromkeys(SCREENS, 200)
    return {path: answer.json() for path, answer in answers.items()}


def test_every_kind_of_write_shows_at_once_on_every_screen(tmp_path: Path) -> None:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        _seeded(conn)
    client = TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")

    def send(method: str, url: str, body: Any = None) -> Any:
        answer = client.request(method, url, json=body, headers=WRITE)
        assert answer.is_success, (method, url, answer.text)
        fresh = TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")
        assert _shown(client) == _shown(fresh), (method, url)
        return answer.json() if answer.content else None

    rows = client.get("/api/transactions?month=2026-01").json()["items"]
    spent = [r["fingerprint"] for r in rows if r["kind"] == "expense" and r["amount_cents"] > 0]
    tx = f"/api/transactions/{spent[0]}"
    chosen = next(c["id"] for c in client.get("/api/categories").json() if c["kind"] == "expense")
    before = _shown(client)

    send("PATCH", tx, {"note": "made-up note"})
    send("PATCH", tx, {"one_off": True})
    send("PATCH", tx, {"category_id": chosen, "scope": "transaction"})
    send("PATCH", f"/api/transactions/{spent[1]}", {"category_id": chosen, "scope": "merchant"})
    send("PATCH", f"/api/categories/{chosen}", {"name": "Inventada", "keywords": ["TIENDA"]})
    send("PUT", "/api/rates/2026-01", {"value": "61.5"})
    group = send("POST", "/api/shared/groups", {"name": "Cena", "people": [{"name": "Ana"}]})
    people = [m["id"] for m in group["members"]]
    entry = {
        "day": "2026-01-10",
        "description": "Cena inventada",
        "amount_cents": 20000,
        "currency": "DOP",
        "paid_by": people[1],
        "people": people,
    }
    send("POST", f"/api/shared/groups/{group['id']}/entries", entry)
    cash = {"day": "2026-01-15", "amount_cents": 1500, "currency": "DOP"}
    send("POST", "/api/cash-box/entries", {**cash, "kind": "expense", "concept": "pan"})
    last = client.get("/api/log").json()["items"][0]["id"]
    send("POST", f"/api/log/{last}/undo")
    assert _shown(client) != before


def test_a_save_and_the_screens_after_it_classify_nothing_again(
    tmp_path: Path, classified: list[str]
) -> None:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        _seeded(conn)
    client = TestClient(create_app(path, today=lambda: TODAY), "http://127.0.0.1")
    rows = client.get("/api/transactions?month=2026-01").json()["items"]
    classified.clear()

    saved = client.patch(
        f"/api/transactions/{rows[0]['fingerprint']}", json={"note": "made up"}, headers=WRITE
    )
    _shown(client)

    assert saved.json()["note"] == "made up"
    assert classified == []


def test_an_action_tried_on_a_copy_reuses_the_steps_of_its_database(
    tmp_path: Path, classified: list[str]
) -> None:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        _seeded(conn)
    app = create_app(path, today=lambda: TODAY)
    workspace = Workspace(path, tmp_path / "holders.txt")
    given = {"name": "Inventada", "kind": "expense"}

    async def tried() -> None:
        await internal.call(app, workspace, "127.0.0.1", "GET", "/api/months")
        classified.clear()
        with ai_records._copy(workspace) as copy:  # noqa: SLF001
            for method, url, body in (
                ("POST", "/api/categories", given),
                ("GET", "/api/months", None),
            ):
                answer = await internal.call(app, copy, "127.0.0.1", method, url, None, body)
                assert answer.status in (200, 201), answer.body

    anyio.run(tried)

    assert classified == []


def test_using_the_kept_flow_keeps_its_steps_alive(tmp_path: Path, classified: list[str]) -> None:
    """Someone who only looks around for a while still gets a fast first save."""
    seconds = [0.0]
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        _seeded(conn)
    old = time.time() - 60
    os.utime(path, (old, old))
    flows = FlowCache(idle_seconds=10, clock=lambda: seconds[0])
    app = create_app(path, today=lambda: TODAY, flows=flows)
    client = TestClient(app, "http://127.0.0.1")
    for _ in range(4):
        rows = client.get("/api/transactions?month=2026-01").json()["items"]
        seconds[0] += 6
    classified.clear()
    client.patch(f"/api/transactions/{rows[0]['fingerprint']}", json={"note": "x"}, headers=WRITE)
    assert classified == []


def test_a_sign_out_during_a_load_leaves_nothing_behind(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "michelito.db"
    with closing(db.connect(path)) as conn:
        _seeded(conn)
    flows = FlowCache()
    original = spending.load_all

    def signed_out(*args: Any) -> Any:
        flows.clear()
        return original(*args)

    monkeypatch.setattr(spending, "load_all", signed_out)
    client = TestClient(create_app(path, today=lambda: TODAY, flows=flows), "http://127.0.0.1")
    assert client.get("/api/months").status_code == 200
    assert flows._parts == {}  # noqa: SLF001
    assert len(flows) == 0
