"""How old a shared balance is (`analysis.ledger` rule 6): the day the oldest claim still open
with a person started, each way, with payments settling the oldest claims first. Made-up people
and amounts."""

from datetime import date

from michelito.analysis import ledger
from tests.test_ledger import ANA, LUIS, ME, _entry, _pay, _state

JAN_10 = date(2026, 1, 10)
JAN_20 = date(2026, 1, 20)


def _ana(state: ledger.GroupState) -> ledger.PersonBalance:
    found = state.person(ANA)
    assert found is not None
    return found


def _two_dinners() -> tuple[ledger.Entry, ...]:
    """Ana owes RD$ 1,000 from January 10 and RD$ 1,000 from January 20."""
    return (_entry(1, "3000", day="2026-01-10"), _entry(2, "3000", day="2026-01-20"))


def test_an_unpaid_balance_is_as_old_as_its_oldest_entry() -> None:
    ana = _ana(_state(_two_dinners()))
    assert (ana.owes_me_since, ana.i_owe_since) == (JAN_10, None)


def test_a_payment_settles_the_oldest_entry_first_so_the_age_moves_on() -> None:
    ana = _ana(_state(_two_dinners(), (_pay(1, "1000", day="2026-01-25"),)))
    assert ana.net == {"DOP": 1000}
    assert ana.owes_me_since == JAN_20


def test_a_partial_payment_leaves_the_oldest_entry_open() -> None:
    ana = _ana(_state(_two_dinners(), (_pay(1, "600", day="2026-01-25"),)))
    assert ana.owes_me_since == JAN_10


def test_two_payments_in_any_order_settle_by_day() -> None:
    payments = (_pay(2, "500", day="2026-01-28"), _pay(1, "1000", day="2026-01-25"))
    ana = _ana(_state(_two_dinners(), payments))
    assert (ana.net, ana.owes_me_since) == ({"DOP": 500}, JAN_20)


def test_a_settled_person_has_no_age() -> None:
    ana = _ana(_state(_two_dinners(), (_pay(1, "2000", day="2026-01-25"),)))
    assert (ana.settled, ana.owes_me_since, ana.i_owe_since) == (True, None, None)


def test_an_overpayment_turned_into_a_debt_starts_on_the_payment_day() -> None:
    ana = _ana(_state(_two_dinners(), (_pay(1, "2500", day="2026-01-25"),)))
    assert ana.net == {"DOP": -500}
    assert (ana.owes_me_since, ana.i_owe_since) == (None, date(2026, 1, 25))


def test_what_the_user_owes_is_as_old_as_the_entry_someone_else_paid() -> None:
    state = _state((_entry(1, "3000", paid_by=ANA, day="2026-01-12"),))
    assert (_ana(state).owes_me_since, _ana(state).i_owe_since) == (None, date(2026, 1, 12))


def test_an_unattributed_payment_does_not_make_anyone_younger() -> None:
    state = _state(_two_dinners(), (_pay(1, "2000", from_contact=None, day="2026-01-25"),))
    assert _ana(state).owes_me_since == JAN_10


def test_a_written_off_person_owes_nothing_so_has_no_age() -> None:
    state = _state(_two_dinners(), written_off=(ANA,))
    assert _ana(state).owes_me_since is None
    luis = state.person(LUIS)
    assert luis is not None and luis.owes_me_since == JAN_10


def test_the_user_is_never_a_person_of_the_group() -> None:
    assert _state(_two_dinners()).person(ME) is None
