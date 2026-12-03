"""How many times a request computes the flow: once per database state, not once per caller.

The flow (`spending.load_all`) is the most expensive thing a request does. Within one
connection, while the database has not changed, the routes reuse the one already computed
(`flow_cache.ConnectionMemo`); a write, by this connection or another one, computes it again."""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

from michelito import db
from michelito.web.flow_cache import ConnectionMemo
from tests.test_web_perf import Fake, _client, path  # noqa: F401  (fixture)
from tests.test_web_proposals import WRITE


def _loads(sink: Fake) -> int:
    [seen] = sink.seen
    return seen.parts["flow"].n


def _a_fingerprint(client) -> str:  # noqa: ANN001
    rows = client.get("/api/transactions", params={"month": "2026-01"}).json()
    return next(r["fingerprint"] for r in rows["items"] if r["kind"] == "expense")


def test_a_read_that_needs_the_flow_several_times_computes_it_once(path: Path) -> None:  # noqa: F811
    sink = Fake()
    client = _client(path, sink)
    fingerprint = _a_fingerprint(client)
    sink.seen.clear()
    assert client.get(f"/api/transactions/{fingerprint}").status_code == 200
    assert _loads(sink) == 1


def test_an_edit_computes_it_once_before_and_once_after_its_write(path: Path) -> None:  # noqa: F811
    sink = Fake()
    client = _client(path, sink)
    fingerprint = _a_fingerprint(client)
    sink.seen.clear()
    answer = client.patch(
        f"/api/transactions/{fingerprint}", json={"note": "made-up note"}, headers=WRITE
    )
    assert answer.status_code == 200
    assert answer.json()["note"] == "made-up note"  # the answer shows the write
    assert _loads(sink) == 2


# The memo itself.


class Loader:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn
        self.calls = 0

    def __call__(self) -> tuple[int, ...]:
        self.calls += 1
        count = self.conn.execute("SELECT count(*) FROM notes").fetchone()[0]
        return (count,)


def _database(tmp_path: Path) -> Path:
    found = tmp_path / "memo.db"
    with closing(sqlite3.connect(found)) as conn:
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("CREATE TABLE notes (text TEXT)")
        conn.commit()
    return found


def test_the_memo_reuses_the_value_while_nothing_changed(tmp_path: Path) -> None:
    memo = ConnectionMemo()
    with closing(sqlite3.connect(_database(tmp_path))) as conn, memo.open(conn):
        load = Loader(conn)
        assert memo.get(conn, "inputs", load) == memo.get(conn, "inputs", load) == (0,)
        assert load.calls == 1
        assert memo.get(conn, "other inputs", load) == (0,)
        assert load.calls == 2


def test_a_write_by_the_same_connection_computes_it_again(tmp_path: Path) -> None:
    memo = ConnectionMemo()
    with closing(sqlite3.connect(_database(tmp_path))) as conn, memo.open(conn):
        load = Loader(conn)
        memo.get(conn, "inputs", load)
        with conn:
            conn.execute("INSERT INTO notes VALUES ('made-up')")
        assert memo.get(conn, "inputs", load) == (1,)


def test_a_write_by_another_connection_computes_it_again(tmp_path: Path) -> None:
    database = _database(tmp_path)
    memo = ConnectionMemo()
    with closing(sqlite3.connect(database)) as conn, memo.open(conn):
        load = Loader(conn)
        memo.get(conn, "inputs", load)
        with closing(sqlite3.connect(database)) as other, other:
            other.execute("INSERT INTO notes VALUES ('made-up')")
        assert memo.get(conn, "inputs", load) == (1,)


def test_inside_a_transaction_nothing_is_kept(tmp_path: Path) -> None:
    """Rows not committed yet may be rolled back: a value seen inside is never reused."""
    memo = ConnectionMemo()
    with closing(sqlite3.connect(_database(tmp_path))) as conn, memo.open(conn):
        load = Loader(conn)
        conn.execute("INSERT INTO notes VALUES ('made-up')")
        assert memo.get(conn, "inputs", load) == (1,)
        conn.rollback()
        assert memo.get(conn, "inputs", load) == (0,)
        assert load.calls == 2


def test_a_connection_the_memo_did_not_open_is_never_memoized(tmp_path: Path) -> None:
    memo = ConnectionMemo()
    with closing(sqlite3.connect(_database(tmp_path))) as conn:
        load = Loader(conn)
        memo.get(conn, "inputs", load)
        memo.get(conn, "inputs", load)
        assert load.calls == 2


def test_the_memo_forgets_a_connection_once_closed(tmp_path: Path) -> None:
    memo = ConnectionMemo()
    with closing(sqlite3.connect(_database(tmp_path))) as conn:
        with memo.open(conn):
            memo.get(conn, "inputs", Loader(conn))
        assert len(memo) == 0


def test_an_encrypted_connection_works_too(tmp_path: Path) -> None:
    key = bytes(range(32))
    database = tmp_path / "sealed.db"
    memo = ConnectionMemo()
    with closing(db.connect(database, key)) as conn, memo.open(conn):
        calls: list[int] = []

        def load() -> tuple[int, ...]:
            calls.append(1)
            return (len(calls),)

        memo.get(conn, "inputs", load)
        memo.get(conn, "inputs", load)
        assert calls == [1]
