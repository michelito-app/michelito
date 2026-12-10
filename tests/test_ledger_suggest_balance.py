"""The reverse flow's balance match (`analysis.ledger_suggest.reverse_suggestions`): a deposit
that names nobody who owes but is, to the cent, what exactly one person owes in one group.
Made-up names and amounts."""

from __future__ import annotations

from dataclasses import replace
from datetime import date
from decimal import Decimal

from michelito.analysis import ledger, ledger_suggest
from michelito.analysis.ledger import Contact, Entry, Group, Ledger, Member, Payment, Split
from michelito.analysis.links import Links
from tests.test_ledger_suggest import ANA, LUIS, ME, _book, _move

D = Decimal


def _uneven(
    payments: tuple[Payment, ...] = (), archived: bool = False
) -> tuple[Ledger, dict[int, ledger.GroupState]]:
    """A RD$ 3,500 dinner on January 10: Ana owes RD$ 1,000 and Luis RD$ 1,500."""
    splits = (Split(ME, D(1000)), Split(ANA, D(1000)), Split(LUIS, D(1500)))
    entry = Entry(1, 1, ME, D(3500), "DOP", date(2026, 1, 10), "Dinner", splits, "exact")
    members = (Member(ME), Member(ANA), Member(LUIS))
    group = Group(1, "Beach trip", members, (entry,), payments, archived=archived)
    contacts = {
        ME: Contact(ME, "me", True),
        ANA: Contact(ANA, "Ana", aliases=("ANA FICTICIA",)),
        LUIS: Contact(LUIS, "Luis Inventado"),
    }
    book = Ledger(ME, contacts, (group,))
    return book, ledger.states(book, {})


def _found(moves, book_states) -> dict[str, ledger_suggest.ReverseSuggestion]:
    book, states = book_states
    return ledger_suggest.reverse_suggestions(moves, Links(), book, states)


def test_a_deposit_of_exactly_one_balance_is_proposed_as_that_persons_payment() -> None:
    found = _found([_move("2026-01-15", "-1500", "DEPOSITO EN EFECTIVO", "dep")], _uneven())
    assert (found["dep"].contact_id, found["dep"].group_id, found["dep"].amount) == (
        LUIS,
        1,
        D(1500),
    )
    assert found["dep"].payment_id is None


def test_only_to_the_cent_and_not_before_the_debt_started() -> None:
    moves = [
        _move("2026-01-15", "-1499.99", "DEPOSITO EN EFECTIVO", "cent-short"),
        _move("2026-01-05", "-1500", "DEPOSITO EN EFECTIVO", "too-early"),
        _move("2026-01-15", "-1500", "DEPOSITO EN EFECTIVO", "dollars", currency="USD"),
    ]
    assert _found(moves, _uneven()) == {}


def test_the_age_follows_payments_so_an_old_deposit_does_not_match_a_newer_rest() -> None:
    """Luis paid RD$ 1,500 on the 12th; a new RD$ 2,000 expense on the 20th leaves him owing that:
    a deposit of RD$ 2,000 on the 15th is before that debt started."""
    paid = Payment(9, 1, LUIS, ME, D(1500), "DOP", date(2026, 1, 12))
    book, _ = _uneven((paid,))
    group = book.groups[0]
    later = Entry(
        2, 1, ME, D(2000), "DOP", date(2026, 1, 20), "Taxi", (Split(LUIS, D(2000)),), "exact"
    )
    book = replace(book, groups=(replace(group, entries=(*group.entries, later)),))
    states = ledger.states(book, {})
    moves = [
        _move("2026-01-15", "-2000", "DEPOSITO EN EFECTIVO", "before"),
        _move("2026-01-22", "-2000", "DEPOSITO EN EFECTIVO", "after"),
    ]
    assert set(_found(moves, (book, states))) == {"after"}


def test_two_people_owing_the_same_amount_is_no_suggestion() -> None:
    assert _found([_move("2026-01-15", "-1000", "DEPOSITO EN EFECTIVO", "dep")], _book()) == {}


def test_a_deposit_naming_someone_who_owes_is_theirs_or_nobodys() -> None:
    """It names Ana but is Luis's balance: not proposed for Luis."""
    moves = [_move("2026-01-15", "-1500", "TRANSFERENCIA DE ANA FICTICIA", "ana")]
    assert _found(moves, _uneven()) == {}


def test_an_archived_group_is_left_out() -> None:
    moves = [_move("2026-01-15", "-1500", "DEPOSITO EN EFECTIVO", "dep")]
    assert _found(moves, _uneven(archived=True)) == {}


MARTA, ROSA = 4, 5


def _with_marta() -> tuple[Ledger, dict[int, ledger.GroupState]]:
    """`_uneven`, plus Marta: a contact who owes nothing (settled, in no open debt)."""
    book, _ = _uneven()
    contacts = {**book.contacts, MARTA: Contact(MARTA, "Marta Ficticia")}
    book = replace(book, contacts=contacts)
    return book, ledger.states(book, {})


def test_a_deposit_naming_a_contact_who_owes_nothing_is_not_offered_by_balance() -> None:
    """RD$ 1,500 is exactly Luis's balance, but the deposit names Marta: it is hers, not his."""
    moves = [_move("2026-01-15", "-1500", "TRANSFERENCIA DE MARTA FICTICIA", "marta")]
    assert _found(moves, _with_marta()) == {}


def test_a_deposit_naming_the_matched_person_is_still_theirs() -> None:
    moves = [_move("2026-01-15", "-1500", "TRANSFERENCIA DE LUIS INVENTADO", "luis")]
    assert _found(moves, _with_marta())["luis"].contact_id == LUIS


def _ana_and_rosa(payments: tuple[Payment, ...]) -> tuple[Ledger, dict[int, ledger.GroupState]]:
    """A RD$ 3,000 dinner on January 10: Ana and Rosa owe RD$ 1,000 each."""
    splits = (Split(ME, D(1000)), Split(ANA, D(1000)), Split(ROSA, D(1000)))
    entry = Entry(1, 1, ME, D(3000), "DOP", date(2026, 1, 10), "Dinner", splits, "exact")
    members = (Member(ME), Member(ANA), Member(ROSA))
    group = Group(1, "Beach trip", members, (entry,), payments)
    contacts = {
        ME: Contact(ME, "me", True),
        ANA: Contact(ANA, "Ana"),
        ROSA: Contact(ROSA, "Rosa Inventada"),
    }
    book = Ledger(ME, contacts, (group,))
    return book, ledger.states(book, {})


def test_a_deposit_that_may_be_an_unlinked_payment_from_someone_else_is_not_offered() -> None:
    """Ana's RD$ 1,000 was recorded by hand on the 12th with no transaction; a RD$ 1,000 deposit
    on the 25th (past PAYMENT_DAYS) may be that money arriving: not proposed as Rosa's."""
    paid = Payment(9, 1, ANA, ME, D(1000), "DOP", date(2026, 1, 12))
    moves = [_move("2026-01-25", "-1000", "DEPOSITO EN EFECTIVO", "dep")]
    assert _found(moves, _ana_and_rosa((paid,))) == {}


def test_without_such_a_payment_the_only_balance_still_matches() -> None:
    """A recorded payment of another amount does not stand in the way."""
    paid = Payment(9, 1, ANA, ME, D(1000), "DOP", date(2026, 1, 12))
    moves = [_move("2026-01-25", "-1000", "DEPOSITO EN EFECTIVO", "dep")]
    book, _ = _ana_and_rosa((replace(paid, amount=D(400)),))
    # Ana still owes RD$ 600, Rosa RD$ 1,000: only Rosa's balance is RD$ 1,000.
    assert _found(moves, (book, ledger.states(book, {})))["dep"].contact_id == ROSA
