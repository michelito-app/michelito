"""Transfer vouchers at the store level (`analysis.vouchers`): the rules `check` enforces, what
`create`, `update` and `delete` write, and their conflicts.

Made-up data only: a checking account (DOP) and a savings account (DOP and USD) known from
February statements, and a card account.
"""

from __future__ import annotations

import sqlite3
from dataclasses import replace
from datetime import date, timedelta
from decimal import Decimal

import pytest

from michelito import db
from michelito.analysis import (
    catalog,
    categories,
    corrections,
    ledger,
    ledger_store,
    live_store,
    spending,
    vouchers,
)
from michelito.i18n import t
from michelito.migrations_v41 import REFERENCE_MAX
from tests.live_helpers import known_card
from tests.voucher_helpers import CHECKING, SAVINGS, bank_statement, ingest_bank

TODAY = date(2026, 3, 6)
NOW = "2026-03-06T12:00:00+00:00"
CARD = "popular:credit_card"


@pytest.fixture
def conn():
    connection = db.connect(":memory:")
    statements = (
        bank_statement(
            "checking",
            "777-0",
            "2026-02-28",
            [("2026-02-25", "TRANSF DE ANA FICTICIA", "1000.00", "credit")],
            "2026-02-01",
        ),
        bank_statement("savings", "888-1", "2026-02-28", [], "2026-02-01"),
        bank_statement("savings", "888-1", "2026-02-28", [], "2026-02-01", currency="USD"),
    )
    for statement in statements:
        assert ingest_bank(connection, statement) == "parsed"
    known_card(connection)
    yield connection
    connection.close()


def _draft(**fields: object) -> vouchers.Draft:
    base = vouchers.Draft(
        mode="in",
        account=CHECKING,
        day=date(2026, 3, 4),
        amount_cents=250000,
        currency="DOP",
        counterparty="Ana Ficticia",
    )
    return replace(base, **fields)  # type: ignore[arg-type]


def _create(conn: sqlite3.Connection, draft: vouchers.Draft) -> str:
    with conn:
        return vouchers.create(conn, draft, TODAY, NOW)[0]


def _row(conn: sqlite3.Connection, mark: str) -> sqlite3.Row:
    return conn.execute(
        "SELECT * FROM alerts WHERE id = ?", (live_store.alert_id(mark),)
    ).fetchone()


def _code(error: pytest.ExceptionInfo[vouchers.VoucherError]) -> str:
    return error.value.code


def _group(conn: sqlite3.Connection) -> tuple[int, int]:
    """A made-up group where Ana owes the user DOP 1,500.00 (half a dinner the user paid)."""
    with conn:
        me = ledger_store.ensure_me(conn)
        ana = ledger_store.create_contact(conn, "Ana Ficticia")
        group = ledger_store.create_group(conn, "Beach trip", [ana])
        amount = Decimal("3000.00")
        ledger_store.add_entry(
            conn,
            group,
            paid_by=me,
            amount=amount,
            currency="DOP",
            day=date(2026, 3, 1),
            description="Dinner",
            splits=ledger_store.build_splits(amount, me, "equal", [me, ana]),
            mode="equal",
        )
    return group, ana


def _owed(conn: sqlite3.Connection, group: int, contact: int) -> Decimal:
    person = ledger.states(ledger_store.load(conn))[group].person(contact)
    assert person is not None
    return person.net.get("DOP", Decimal(0))


def _payment(conn: sqlite3.Connection, mark: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT p.* FROM ledger_payments p JOIN ledger_links l ON l.payment_id = p.id "
        "WHERE l.fingerprint = ?",
        (mark,),
    ).fetchone()


def _own(conn: sqlite3.Connection, **fields: object) -> tuple[str, str]:
    draft = _draft(mode="own", to_account=SAVINGS, counterparty="", amount_cents=1500000)
    with conn:
        out_fp, in_fp = vouchers.create(conn, replace(draft, **fields), TODAY, NOW)  # type: ignore[arg-type]
    return out_fp, in_fp


@pytest.mark.parametrize(
    ("text", "expected"),
    [("trf-5821 ", "TRF-5821"), (" TRF 58 21", "TRF5821"), ("", None), ("   ", None), (None, None)],
)
def test_normalize_reference(text: str | None, expected: str | None) -> None:
    assert vouchers.normalize_reference(text) == expected


def test_normalize_reference_too_long() -> None:
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.normalize_reference("X" * (vouchers.REFERENCE_MAX + 1))
    assert _code(error) == "reference"


def test_check_cleans_the_draft(conn) -> None:
    clean = vouchers.check(
        conn, _draft(counterparty="  Ana \x00 Ficticia ", reference="trf-1 ", note=" x "), TODAY
    )
    assert (clean.counterparty, clean.reference, clean.note) == ("Ana Ficticia", "TRF-1", "x")


@pytest.mark.parametrize(
    ("fields", "code"),
    [
        ({"mode": "own"}, "same_account"),
        ({"mode": "own", "to_account": CHECKING}, "same_account"),
        ({"mode": "own", "to_account": CARD}, "account"),
        (
            {"mode": "own", "account": SAVINGS, "to_account": CHECKING, "currency": "USD"},
            "pair_currency",
        ),
        ({"mode": "own", "to_account": SAVINGS, "category_id": 1}, "category"),
        ({"mode": "own", "to_account": SAVINGS, "contact_id": 1}, "own_person"),
        ({"to_account": SAVINGS}, "to_account"),
        ({"mode": "out", "to_account": SAVINGS}, "to_account"),
        ({"account": CARD}, "account"),
        ({"account": "ficticio:checking:000-0"}, "account"),
        ({"currency": "USD"}, "currency"),
        ({"currency": "EUR", "account": SAVINGS}, "currency"),
        ({"amount_cents": 0}, "amount"),
        ({"day": TODAY + timedelta(days=vouchers.FUTURE_DAYS + 1)}, "day"),
        ({"day": TODAY - timedelta(days=vouchers.OLDEST_DAYS + 1)}, "day"),
        ({"counterparty": "A" * (vouchers.COUNTERPARTY_MAX + 1)}, "counterparty"),
        ({"note": "n" * (corrections.NOTE_MAX + 1)}, "note"),
        ({"category_id": 999999}, "category"),
        ({"group_id": 1}, "group_needs_person"),
        ({"group_id": 999, "contact_id": 999}, "group_unknown"),
    ],
)
def test_check_refuses(conn, fields: dict[str, object], code: str) -> None:
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.check(conn, _draft(**fields), TODAY)
    assert _code(error) == code


def test_check_day_limits_are_inclusive(conn) -> None:
    for day in (
        TODAY + timedelta(days=vouchers.FUTURE_DAYS),
        TODAY - timedelta(days=vouchers.OLDEST_DAYS),
    ):
        assert vouchers.check(conn, _draft(day=day), TODAY).day == day


def test_check_category_follows_the_direction(conn) -> None:
    restaurants = catalog.resolve_ref(conn, categories.RESTAURANTS)
    salary = catalog.resolve_ref(conn, categories.SALARY)
    own = catalog.resolve_ref(conn, categories.OWN_TRANSFER)
    investment = catalog.resolve_ref(conn, categories.INVESTMENT)
    assert vouchers.check(conn, _draft(mode="out", category_id=restaurants), TODAY)
    assert vouchers.check(conn, _draft(mode="in", category_id=salary), TODAY)
    assert vouchers.check(conn, _draft(mode="in", category_id=own), TODAY)
    for mode, category in (("in", restaurants), ("out", salary), ("out", investment)):
        with pytest.raises(vouchers.VoucherError) as error:
            vouchers.check(conn, _draft(mode=mode, category_id=category), TODAY)
        assert _code(error) == "category"


def test_check_group_needs_a_contact_and_no_category(conn) -> None:
    group, ana = _group(conn)
    assert vouchers.check(conn, _draft(contact_id=ana, group_id=group), TODAY)
    restaurants = catalog.resolve_ref(conn, categories.RESTAURANTS)
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.check(
            conn, _draft(mode="out", contact_id=ana, group_id=group, category_id=restaurants), TODAY
        )
    assert _code(error) == "group"
    me = ledger_store.ensure_me(conn)
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.check(conn, _draft(contact_id=me, group_id=group), TODAY)
    assert _code(error) == "group_unknown"


def test_contact_without_group_is_not_linked(conn) -> None:
    _, ana = _group(conn)
    mark = _create(conn, _draft(contact_id=ana))
    assert (
        conn.execute("SELECT 1 FROM ledger_links WHERE fingerprint = ?", (mark,)).fetchone() is None
    )


def test_create_writes_a_provisional_voucher(conn) -> None:
    mark = _create(conn, _draft(reference="trf-5821", note="cena"))  # spanish-data
    row = _row(conn, mark)
    assert row["source"] == row["parser"] == live_store.VOUCHER_SOURCE
    assert row["message_id"].startswith("voucher-")
    assert (row["status"], row["keeps_identity"], row["direction"]) == ("provisional", 1, "in")
    assert (row["account_key"], row["day"], row["amount_cents"]) == (CHECKING, "2026-03-04", 250000)
    assert (row["merchant"], row["reference"]) == ("Ana Ficticia", "TRF-5821")
    assert corrections.load(conn).note_for(mark) == "cena"  # spanish-data
    moved = {m.fingerprint: m for m in spending.load_all(conn, ())}[mark]
    assert moved.provisional and moved.kind == "income"


def test_create_without_counterparty_names_the_direction(conn) -> None:
    sent = _create(conn, _draft(mode="out", counterparty=""))
    received = _create(conn, _draft(counterparty="", amount_cents=100))
    assert _row(conn, sent)["merchant"] == t("web.vouchers.sent")
    assert _row(conn, received)["merchant"] == t("web.vouchers.received")


def test_create_applies_the_category(conn) -> None:
    restaurants = catalog.resolve_ref(conn, categories.RESTAURANTS)
    mark = _create(conn, _draft(mode="out", category_id=restaurants))
    assert corrections.load(conn).transaction_category(mark) == categories.RESTAURANTS


def test_duplicate_reference_is_a_conflict(conn) -> None:
    first = _create(conn, _draft(reference="TRF-5821"))
    with pytest.raises(vouchers.Conflict) as error:
        _create(conn, _draft(reference=" trf-5821", amount_cents=100))
    assert (error.value.code, error.value.existing) == ("duplicate_reference", first)
    other = _create(conn, _draft(account=SAVINGS, reference="TRF-5821"))
    assert other != first


def test_a_stored_row_is_a_conflict(conn) -> None:
    statement_row = next(
        fp
        for row, fp in spending.bank_fingerprints(conn)
        if row["description"] == "TRANSF DE ANA FICTICIA"
    )
    before = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    with pytest.raises(vouchers.Conflict) as error:
        _create(conn, _draft(day=date(2026, 2, 24), amount_cents=100000))
    assert (error.value.code, error.value.existing) == ("in_statement", statement_row)
    assert conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == before


def test_update_changes_the_row(conn) -> None:
    mark = _create(conn, _draft(reference="TRF-1"))
    patch = vouchers.Patch(day=date(2026, 3, 5), amount_cents=260000, counterparty="Ana F.")
    with conn:
        assert vouchers.update(conn, mark, patch, TODAY, NOW) == (mark,)
    row = _row(conn, mark)
    assert (row["day"], row["amount_cents"], row["merchant"]) == ("2026-03-05", 260000, "Ana F.")
    assert row["reference"] == "TRF-1"
    with conn:
        vouchers.update(conn, mark, vouchers.Patch(reference=""), TODAY, NOW)
    assert _row(conn, mark)["reference"] is None


def test_update_into_a_duplicate_or_a_stored_row_is_refused(conn) -> None:
    first = _create(conn, _draft(reference="TRF-1"))
    second = _create(conn, _draft(reference="TRF-2", amount_cents=100))
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.update(conn, second, vouchers.Patch(reference="trf-1"), TODAY, NOW)
    assert (error.value.code, error.value.existing) == ("duplicate_reference", first)
    # Its own reference is not a duplicate of itself.
    with conn:
        vouchers.update(conn, first, vouchers.Patch(reference="TRF-1"), TODAY, NOW)
    patch = vouchers.Patch(day=date(2026, 2, 24), amount_cents=100000)
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.update(conn, second, patch, TODAY, NOW)
    assert error.value.code == "in_statement"


def test_delete_removes_the_row_and_its_note(conn) -> None:
    mark = _create(conn, _draft(note="cena"))  # spanish-data
    with conn:
        assert vouchers.delete(conn, mark) == (mark,)
    assert _row(conn, mark) is None
    assert corrections.load(conn).note_for(mark) == ""


def test_edit_and_delete_need_a_provisional_voucher(conn) -> None:
    mark = _create(conn, _draft())
    with conn:
        conn.execute(
            "UPDATE alerts SET status = 'confirmed', statement_fingerprint = 'x' WHERE id = ?",
            (live_store.alert_id(mark),),
        )
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.update(conn, mark, vouchers.Patch(amount_cents=1), TODAY, NOW)
    assert error.value.code == "confirmed"
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.delete(conn, mark)
    assert error.value.code == "confirmed"
    with pytest.raises(vouchers.Unknown):
        vouchers.delete(conn, "alert-999")


def test_a_linked_voucher_cannot_be_deleted(conn) -> None:
    mark = _create(conn, _draft(mode="out"))
    with conn:
        cursor = conn.execute(
            "INSERT INTO links (kind, created_at, updated_at) VALUES ('cash_box', ?, ?)",
            (NOW, NOW),
        )
        conn.execute(
            "INSERT INTO link_members (link_id, fingerprint, role, added_at) "
            "VALUES (?, ?, 'stored', ?)",
            (cursor.lastrowid, mark, NOW),
        )
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.delete(conn, mark)
    assert error.value.code == "linked"


def test_bank_accounts_and_their_currencies(conn) -> None:
    found = {a.key: a for a in vouchers.bank_accounts(conn)}
    assert set(found) == {CHECKING, SAVINGS}
    assert found[CHECKING].currencies == ("DOP",)
    assert found[SAVINGS].currencies == ("DOP", "USD")
    assert found[SAVINGS].kind == "savings"


# --- Review fixes ---------------------------------------------------------------------------


def test_update_without_a_new_day_skips_the_day_window(conn) -> None:
    oldest = TODAY - timedelta(days=vouchers.OLDEST_DAYS)
    mark = _create(conn, _draft(day=oldest))
    later = TODAY + timedelta(days=10)
    with conn:
        vouchers.update(conn, mark, vouchers.Patch(amount_cents=260000), later, NOW)
    assert _row(conn, mark)["amount_cents"] == 260000
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.update(conn, mark, vouchers.Patch(day=oldest - timedelta(days=1)), later, NOW)
    assert _code(error) == "day"


@pytest.mark.parametrize(
    ("code", "limit"),
    [
        ("day", vouchers.OLDEST_DAYS),
        ("counterparty", vouchers.COUNTERPARTY_MAX),
        ("reference", REFERENCE_MAX),
        ("note", corrections.NOTE_MAX),
    ],
)
def test_messages_name_the_limits(code: str, limit: int) -> None:
    assert str(limit) in str(vouchers.VoucherError(code))


# --- Own-account transfers ------------------------------------------------------------------


def test_own_transfer_writes_two_linked_legs(conn) -> None:
    out_fp, in_fp = _own(conn, reference="trf-9", note="ahorro")  # spanish-data
    out_row, in_row = _row(conn, out_fp), _row(conn, in_fp)
    assert (out_row["account_key"], out_row["direction"]) == (CHECKING, "out")
    assert (in_row["account_key"], in_row["direction"]) == (SAVINGS, "in")
    assert out_row["pair_id"] == in_row["pair_id"] == out_row["id"]
    for row in (out_row, in_row):
        assert (row["day"], row["amount_cents"], row["currency"]) == ("2026-03-04", 1500000, "DOP")
        assert row["reference"] == "TRF-9"
    labels = {a.key: a.label for a in vouchers.bank_accounts(conn)}
    assert (out_row["merchant"], in_row["merchant"]) == (labels[SAVINGS], labels[CHECKING])
    loaded = corrections.load(conn)
    for mark in (out_fp, in_fp):
        assert loaded.transaction_category(mark) == categories.OWN_TRANSFER
        assert loaded.note_for(mark) == "ahorro"  # spanish-data


def test_own_transfer_refusals_write_nothing(conn) -> None:
    before = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    for fields in (
        {"to_account": CHECKING},
        {"currency": "USD", "account": SAVINGS, "to_account": CHECKING},
    ):
        with pytest.raises(vouchers.VoucherError):
            _own(conn, **fields)
    assert conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == before


def test_each_leg_confirms_with_its_own_statement(conn) -> None:
    out_fp, in_fp = _own(conn)
    statement = bank_statement(
        "checking",
        "777-0",
        "2026-03-31",
        [("2026-03-04", "TRANSF A CUENTA 888-1", "15000.00", "debit")],
        "2026-03-01",
    )
    assert ingest_bank(conn, statement) == "parsed"
    assert _row(conn, out_fp)["status"] == "confirmed"
    assert _row(conn, in_fp)["status"] == "provisional"


def test_update_on_either_leg_changes_both(conn) -> None:
    out_fp, in_fp = _own(conn)
    with conn:
        made = vouchers.update(
            conn, in_fp, vouchers.Patch(amount_cents=1600000, day=date(2026, 3, 5)), TODAY, NOW
        )
    assert made == (out_fp, in_fp)
    for mark in made:
        assert (_row(conn, mark)["amount_cents"], _row(conn, mark)["day"]) == (
            1600000,
            "2026-03-05",
        )
    with conn:
        vouchers.update(
            conn, out_fp, vouchers.Patch(to_account=CHECKING, account=SAVINGS), TODAY, NOW
        )
    swapped_out, swapped_in = _row(conn, in_fp), _row(conn, out_fp)
    assert (swapped_out["account_key"], swapped_out["direction"]) == (SAVINGS, "out")
    assert (swapped_in["account_key"], swapped_in["direction"]) == (CHECKING, "in")
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.update(conn, out_fp, vouchers.Patch(to_account=SAVINGS), TODAY, NOW)
    assert _code(error) == "same_account"


def test_swapping_the_accounts_of_a_pair_with_a_reference(conn) -> None:
    out_fp, in_fp = _own(conn, reference="TRF-7")
    with conn:
        swap = vouchers.Patch(account=SAVINGS, to_account=CHECKING)
        # The rows stay on their accounts and trade roles: the savings row is now the out leg.
        assert vouchers.update(conn, out_fp, swap, TODAY, NOW) == (in_fp, out_fp)
    new_out, new_in = _row(conn, in_fp), _row(conn, out_fp)
    assert (new_out["account_key"], new_out["direction"]) == (SAVINGS, "out")
    assert (new_in["account_key"], new_in["direction"]) == (CHECKING, "in")
    assert new_out["pair_id"] == new_in["pair_id"] == new_out["id"]
    assert new_out["reference"] == new_in["reference"] == "TRF-7"
    labels = {a.key: a.label for a in vouchers.bank_accounts(conn)}
    assert (new_out["merchant"], new_in["merchant"]) == (labels[CHECKING], labels[SAVINGS])


def test_rotating_a_pair_with_a_reference_is_a_conflict(conn) -> None:
    third = "ficticio:savings:999-2"
    assert ingest_bank(conn, bank_statement("savings", "999-2", "2026-02-28", [])) == "parsed"
    out_fp, in_fp = _own(conn, reference="TRF-8")
    before = [tuple(_row(conn, mark)) for mark in (out_fp, in_fp)]
    rotate = vouchers.Patch(account=SAVINGS, to_account=third)
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.update(conn, out_fp, rotate, TODAY, NOW)
    assert (error.value.code, error.value.existing) == ("duplicate_reference", in_fp)
    assert [tuple(_row(conn, mark)) for mark in (out_fp, in_fp)] == before


def test_update_resending_the_same_old_day_skips_the_window(conn) -> None:
    oldest = TODAY - timedelta(days=vouchers.OLDEST_DAYS)
    mark = _create(conn, _draft(day=oldest))
    later = TODAY + timedelta(days=7)
    with conn:
        vouchers.update(conn, mark, vouchers.Patch(day=oldest, amount_cents=1), later, NOW)
    assert _row(conn, mark)["amount_cents"] == 1


def test_own_transfer_without_its_category_is_refused(conn, monkeypatch) -> None:
    def missing(_conn: sqlite3.Connection, _ref: object) -> int:
        raise catalog.CategoryError("missing")

    monkeypatch.setattr(catalog, "resolve_ref", missing)
    before = conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0]
    with pytest.raises(vouchers.VoucherError) as error:
        _own(conn)
    assert _code(error) == "category"
    assert conn.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == before


def test_to_account_is_refused_on_a_single_voucher(conn) -> None:
    mark = _create(conn, _draft())
    with pytest.raises(vouchers.VoucherError) as error:
        vouchers.update(conn, mark, vouchers.Patch(to_account=SAVINGS), TODAY, NOW)
    assert _code(error) == "to_account"


def test_delete_on_either_leg_deletes_both(conn) -> None:
    out_fp, in_fp = _own(conn)
    with conn:
        assert vouchers.delete(conn, in_fp) == (out_fp, in_fp)
    assert _row(conn, out_fp) is None and _row(conn, in_fp) is None
    assert corrections.load(conn).transaction_category(out_fp) is None


# --- The group payment ----------------------------------------------------------------------


def test_received_with_group_records_the_payment(conn) -> None:
    group, ana = _group(conn)
    assert _owed(conn, group, ana) == Decimal("1500.00")
    mark = _create(conn, _draft(amount_cents=100000, contact_id=ana, group_id=group))
    payment = _payment(conn, mark)
    assert payment is not None
    me = ledger_store.me_id(conn)
    assert (payment["from_contact"], payment["to_contact"]) == (ana, me)
    assert (payment["amount_cents"], payment["day"], payment["currency"]) == (
        100000,
        "2026-03-04",
        "DOP",
    )
    assert _owed(conn, group, ana) == Decimal("500.00")


def test_sent_with_group_records_the_payment_to_the_contact(conn) -> None:
    group, ana = _group(conn)
    mark = _create(conn, _draft(mode="out", amount_cents=100000, contact_id=ana, group_id=group))
    payment = _payment(conn, mark)
    assert payment is not None
    assert (payment["from_contact"], payment["to_contact"]) == (ledger_store.me_id(conn), ana)


def test_payment_follows_the_identity_handoff(conn) -> None:
    group, ana = _group(conn)
    mark = _create(conn, _draft(amount_cents=100000, contact_id=ana, group_id=group))
    statement = bank_statement(
        "checking",
        "777-0",
        "2026-03-31",
        [("2026-03-05", "TRANSF DE ANA FICTICIA", "1000.00", "credit")],
        "2026-03-01",
    )
    assert ingest_bank(conn, statement) == "parsed"
    assert _row(conn, mark)["status"] == "confirmed"
    moved = {m.fingerprint: m for m in spending.load_all(conn, ())}[mark]
    assert not moved.provisional
    assert _payment(conn, mark) is not None
    assert _owed(conn, group, ana) == Decimal("500.00")


def test_update_and_delete_keep_the_payment_in_step(conn) -> None:
    group, ana = _group(conn)
    mark = _create(conn, _draft(amount_cents=100000, contact_id=ana, group_id=group))
    with conn:
        vouchers.update(
            conn, mark, vouchers.Patch(amount_cents=120000, day=date(2026, 3, 5)), TODAY, NOW
        )
    payment = _payment(conn, mark)
    assert payment is not None
    assert (payment["amount_cents"], payment["day"]) == (120000, "2026-03-05")
    assert _owed(conn, group, ana) == Decimal("300.00")
    with conn:
        vouchers.delete(conn, mark)
    assert conn.execute("SELECT COUNT(*) FROM ledger_payments").fetchone()[0] == 0
    assert _owed(conn, group, ana) == Decimal("1500.00")


# --- The group hint -------------------------------------------------------------------------


def test_group_hint(conn) -> None:
    group, ana = _group(conn)
    hint = vouchers.group_hint(conn, ana, "in", "DOP")
    assert hint == vouchers.GroupHint(group, "Beach trip", 150000, "DOP")
    assert vouchers.group_hint(conn, ana, "out", "DOP") is None
    assert vouchers.group_hint(conn, ana, "in", "USD") is None


def test_group_hint_picks_the_largest_and_skips_archived_or_written_off(conn) -> None:
    first, ana = _group(conn)
    with conn:
        me = ledger_store.ensure_me(conn)
        second = ledger_store.create_group(conn, "Rent", [ana])
        amount = Decimal("8000.00")
        ledger_store.add_entry(
            conn,
            second,
            paid_by=me,
            amount=amount,
            currency="DOP",
            day=date(2026, 3, 2),
            description="Rent",
            splits=ledger_store.build_splits(amount, me, "equal", [me, ana]),
            mode="equal",
        )
    hint = vouchers.group_hint(conn, ana, "in", "DOP")
    assert hint is not None and (hint.group_id, hint.owed_cents) == (second, 400000)
    with conn:
        ledger_store.set_written_off(conn, second, ana, True)
    hint = vouchers.group_hint(conn, ana, "in", "DOP")
    assert hint is not None and hint.group_id == first
    with conn:
        conn.execute("UPDATE ledger_groups SET archived = 1 WHERE id = ?", (first,))
    assert vouchers.group_hint(conn, ana, "in", "DOP") is None


# --- Not this transaction ------------------------------------------------------------------


def test_unconfirm_puts_it_back_and_excludes_the_row(conn) -> None:
    mark = _create(conn, _draft(amount_cents=100000))
    statement = bank_statement(
        "checking",
        "777-0",
        "2026-03-31",
        [("2026-03-05", "TRANSF DE ANA FICTICIA", "1000.00", "credit")],
        "2026-03-01",
    )
    ingest_bank(conn, statement)
    row = _row(conn, mark)["statement_fingerprint"]
    with conn:
        assert vouchers.unconfirm(conn, mark, NOW) == mark
    after = _row(conn, mark)
    assert (after["status"], after["excluded_fingerprint"], after["statement_fingerprint"]) == (
        "provisional",
        row,
        None,
    )
    assert after["keeps_identity"] == 0
    with pytest.raises(vouchers.Conflict) as error:
        vouchers.unconfirm(conn, mark, NOW)
    assert error.value.code == "not_confirmed"
    with pytest.raises(vouchers.Unknown):
        vouchers.unconfirm(conn, "alert-999", NOW)
