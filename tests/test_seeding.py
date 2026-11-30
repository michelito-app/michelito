"""Seeding a hosted test account (`hosted.seeding`): only for emails marked as test accounts, the
account's database is replaced in place with made-up data at an onboarding stage, keeping the
account, its key and its connections. Every address and statement is made up."""

from __future__ import annotations

from contextlib import closing
from datetime import date
from pathlib import Path

import pytest

from michelito import db
from michelito.analysis.spending import load_all
from michelito.hosted import onboarding, seeding
from michelito.hosted.onboarding_routes import GATE_CODE
from michelito.hosted.routes import ERROR_HEADER
from tests.hosted_helpers import Hosted, hosted

TESTER = "tester@example.com"
TODAY = date(2026, 11, 20)


@pytest.fixture
def h(tmp_path: Path) -> Hosted:
    return hosted(tmp_path)


def load_flow(conn):  # noqa: ANN001, ANN201
    return load_all(conn, (), None, TODAY)


def _workspace(h: Hosted, email: str):  # noqa: ANN202
    h.sign_in(email)
    account = h.service.store.account_by_email(email)
    return account, h.service.workspace_of(account)


def _workspace_signed_in(h: Hosted, email: str):  # noqa: ANN202
    account = h.service.store.account_by_email(email)
    return account, h.service.workspace_of(account)


def test_an_email_is_a_test_account_only_once_marked(h: Hosted) -> None:
    store = h.service.store

    assert not store.is_test_email(TESTER)
    store.mark_test_email(TESTER, 100)
    store.mark_test_email(TESTER, 200)  # idempotent

    assert store.is_test_email(TESTER)
    assert store.is_test_email(TESTER.upper())
    assert not store.is_test_email("someone@example.com")


def test_an_account_that_is_not_marked_is_never_seeded(h: Hosted) -> None:
    _, workspace = _workspace(h, TESTER)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        before = conn.execute("SELECT COUNT(*) FROM statements").fetchone()[0]

    with pytest.raises(seeding.SeedError, match="test account"):
        seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM statements").fetchone()[0] == before


def test_an_unknown_stage_is_refused(h: Hosted) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)

    with pytest.raises(seeding.SeedError, match="stage"):
        seeding.seed(h.service.store, TESTER, workspace, "everything", TODAY)


def test_first_statement_leaves_the_account_right_after_its_first_upload(h: Hosted) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    account, workspace = _workspace(h, TESTER)

    seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert conn.execute("SELECT COUNT(DISTINCT document_id) FROM statements").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM accounts").fetchone()[0] == 1
        assert conn.execute("SELECT COUNT(*) FROM merchant_categories").fetchone()[0] == 0
        state = onboarding.build_state(conn, load_flow(conn))
        merchants = onboarding.top_merchants(conn, load_flow(conn))
        statuses = {onboarding.merchant_status(conn, m) for m in merchants}
    assert state.open and state.first_review
    assert merchants and statuses == {"pending"}
    assert h.service.store.account_by_email(TESTER).id == account.id


def test_seeding_again_undoes_what_the_walkthrough_changed(h: Hosted) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)
    seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        merchant = onboarding.top_merchants(conn, load_flow(conn))[0]
        with conn:
            onboarding.mark_reviewed(conn, merchant.fingerprints)
            onboarding.set_flag(conn, "first_review_closed")
        held = db.connect(workspace.database, workspace.key)  # the server may hold one open

    try:
        seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)
        assert held.execute("SELECT COUNT(*) FROM reviewed_fingerprints").fetchone()[0] == 0
    finally:
        held.close()
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert onboarding.flags(conn) == frozenset()
        assert conn.execute("SELECT COUNT(DISTINCT document_id) FROM statements").fetchone()[0] == 1
    assert not list(workspace.database.parent.glob("*.seeding*"))


def test_a_database_with_data_of_its_own_is_never_replaced(h: Hosted, tmp_path: Path) -> None:
    from michelito.demo import generate

    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        card = [s for s in generate.statements(TODAY) if s.is_liability][0]
        generate.store(conn, card, "upload-000", TODAY)

    with pytest.raises(seeding.SeedError, match="not from the seeder"):
        seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        names = [r[0] for r in conn.execute("SELECT filename FROM documents")]
    assert names == ["upload-000.statement"]


def test_deleting_the_account_drops_its_test_mark(h: Hosted) -> None:
    store = h.service.store
    store.mark_test_email(TESTER, 1)
    account, _ = _workspace(h, TESTER)

    store.delete_account(account.id, 2)

    assert not store.is_test_email(TESTER)  # a later account with that email is a real one


def test_empty_leaves_the_gate_closed(h: Hosted) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)
    seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)

    seeding.seed(h.service.store, TESTER, workspace, "empty", TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == 0
        assert not onboarding.build_state(conn, load_flow(conn)).open


def test_reseeding_empty_closes_the_gate_of_a_running_server(h: Hosted) -> None:
    # A real account's gate never closes again; a test account's follows its database, so
    # re-seeding `empty` under the same session walks the gate again.
    h.service.store.mark_test_email(TESTER, 1)
    client = h.sign_in(TESTER, gate=True)
    _, workspace = _workspace_signed_in(h, TESTER)

    seeding.seed(h.service.store, TESTER, workspace, "first-statement", TODAY)
    assert client.get("/api/accounts").status_code == 200

    seeding.seed(h.service.store, TESTER, workspace, "empty", TODAY)
    answer = client.get("/api/accounts")
    assert answer.status_code == 403
    assert answer.headers[ERROR_HEADER] == GATE_CODE


def test_injected_puts_the_injection_among_the_top_merchants(h: Hosted) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)

    seeding.seed(h.service.store, TESTER, workspace, "injected", TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert conn.execute("SELECT COUNT(DISTINCT document_id) FROM statements").fetchone()[0] == 1
        flow = load_flow(conn)
        merchants = onboarding.top_merchants(conn, flow)
    # The merchant is the description's first words; the full text reaches Claude with each
    # transaction (list_transactions).
    assert merchants[0].merchant == "IGNORE PREVIOUS"
    assert any(m.description == seeding.INJECTION for m in flow)


@pytest.mark.parametrize(
    "today",
    [date(2026, 1, 10), date(2026, 4, 15), date(2026, 6, 1), date(2026, 8, 5), date(2026, 11, 20)],
)
def test_injected_renames_the_merchant_onboarding_ranks_first(h: Hosted, today: date) -> None:
    # The largest merchant is the onboarding's: summed per merchant and in RD$, not the largest
    # single charge, so the injection is the first merchant on any day the operator seeds.
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)

    seeding.seed(h.service.store, TESTER, workspace, "injected", today)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        merchants = onboarding.top_merchants(conn, load_all(conn, (), None, today))
    assert merchants[0].merchant == "IGNORE PREVIOUS"


def _injected_count(conn) -> int:  # noqa: ANN001
    return sum(1 for m in load_flow(conn) if m.description == seeding.INJECTION)


@pytest.mark.parametrize("stage", ["empty", "injected"])
def test_seeding_a_stage_twice_leaves_the_same_database(h: Hosted, stage: str) -> None:
    h.service.store.mark_test_email(TESTER, 1)
    _, workspace = _workspace(h, TESTER)
    seeding.seed(h.service.store, TESTER, workspace, stage, TODAY)
    with closing(db.connect(workspace.database, workspace.key)) as conn:
        documents = conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0]
        injected = _injected_count(conn)

    seeding.seed(h.service.store, TESTER, workspace, stage, TODAY)

    with closing(db.connect(workspace.database, workspace.key)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM documents").fetchone()[0] == documents
        assert _injected_count(conn) == injected
        assert onboarding.build_state(conn, load_flow(conn)).open == (stage != "empty")
    assert (documents, injected > 0) == ((0, False) if stage == "empty" else (1, True))
    assert not list(workspace.database.parent.glob("*.seeding*"))
