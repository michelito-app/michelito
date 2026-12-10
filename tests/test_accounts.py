from datetime import date, timedelta

import pytest

from michelito import db
from michelito.analysis import accounts
from tests.test_spending import seed


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    seed(connection)
    yield connection
    connection.close()


def test_account_infos_labels_and_coverage(conn) -> None:
    infos = accounts.account_infos(conn)

    assert len(infos) == 3
    kinds = [i.kind for i in infos]
    assert kinds == sorted(kinds, key=lambda kind: kind != "credit_card")
    assert kinds.count("credit_card") == 2
    for info in infos:
        if info.kind == "credit_card":
            assert info.label.endswith("···" + _last4(conn, info))
        else:
            name = conn.execute("SELECT name FROM accounts WHERE key = ?", (info.key,)).fetchone()
            assert info.label == name[0]
        latest = conn.execute(
            "SELECT MAX(s.period_end) FROM statements s JOIN accounts a ON a.id = s.account_id "
            "WHERE a.key = ?",
            (info.key,),
        ).fetchone()[0]
        assert info.through == date.fromisoformat(latest)


def _last4(conn, info: accounts.AccountInfo) -> str:
    row = conn.execute(
        "SELECT c.last4 FROM cards c JOIN accounts a ON a.id = c.account_id WHERE a.key = ? "
        "ORDER BY c.last_seen DESC LIMIT 1",
        (info.key,),
    ).fetchone()
    return row[0]


def test_since_is_the_oldest_start_or_a_month_before_a_cutoff_without_one(conn) -> None:
    rows = conn.execute(
        "SELECT a.key, s.period_start, s.period_end FROM statements s "
        "JOIN accounts a ON a.id = s.account_id"
    ).fetchall()
    infos = {i.key: i for i in accounts.account_infos(conn)}
    for key in {row[0] for row in rows}:
        starts = []
        for _, start, end in (row for row in rows if row[0] == key):
            if start:
                starts.append(date.fromisoformat(start))
            else:  # card statements: the month up to the cutoff
                cutoff = date.fromisoformat(end)
                year, month = divmod(cutoff.year * 12 + cutoff.month - 2, 12)
                month += 1
                starts.append(date(year, month, cutoff.day) + timedelta(days=1))
        assert infos[key].since == min(starts)
