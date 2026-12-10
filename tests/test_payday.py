from datetime import date
from decimal import Decimal

from michelito.analysis import payday
from michelito.analysis.payday import Pay


def pay(day: str, amount: str = "78000", fingerprint: str = "") -> Pay:
    return Pay(fingerprint or f"fp-{day}", date.fromisoformat(day), Decimal(amount))


MONTHLY = [
    pay("2026-08-25"),
    pay("2026-09-24", "78500"),
    pay("2026-10-25"),
    pay("2026-11-26", "77000"),
]


def test_a_monthly_series_gives_the_next_pay_and_the_last_one():
    found = payday.detect(MONTHLY, {}, date(2026, 12, 10))
    assert found is not None
    assert found.days == (25,)
    assert found.amount == Decimal(78000)
    assert found.next_day == date(2026, 12, 25)
    assert found.last_day == date(2026, 11, 26)
    assert found.members == frozenset(p.fingerprint for p in MONTHLY)


def test_fewer_than_three_pays_is_not_a_series():
    assert payday.detect(MONTHLY[:2], {}, date(2026, 12, 10)) is None


def test_irregular_deposits_stay_out():
    crypto = [pay("2026-09-03", "45000", "c1"), pay("2026-10-17", "12000", "c2")]
    odd_amount = pay("2026-12-02", "45000", "c3")  # near no pay day
    found = payday.detect([*MONTHLY, *crypto, odd_amount], {}, date(2026, 12, 10))
    assert found is not None
    assert found.members == frozenset(p.fingerprint for p in MONTHLY)


def test_an_amount_far_from_the_usual_on_the_pay_day_stays_out():
    bonus = pay("2026-12-24", "200000", "bonus")
    found = payday.detect([*MONTHLY, bonus], {}, date(2026, 12, 26))
    assert found is not None
    assert "bonus" not in found.members
    assert found.next_day == date(2026, 12, 25)  # the bonus is not the pay: still awaited, late


def test_twice_a_month():
    pays = [pay(d, "39000") for d in ("2026-09-15", "2026-09-30", "2026-10-15", "2026-10-30")]
    pays += [pay(d, "39000") for d in ("2026-11-14", "2026-11-30", "2026-12-15")]
    found = payday.detect(pays, {}, date(2026, 12, 16))
    assert found is not None
    assert found.days == (15, 30)
    assert found.next_day == date(2026, 12, 30)
    assert found.last_day == date(2026, 12, 15)


def test_a_pay_that_came_early_moves_the_next_one_to_next_month():
    early = pay("2026-12-23")
    found = payday.detect([*MONTHLY, early], {}, date(2026, 12, 24))
    assert found is not None
    assert found.next_day == date(2027, 1, 25)
    assert found.last_day == date(2026, 12, 23)


def test_today_on_the_pay_day_before_it_arrives_is_still_the_next_pay():
    found = payday.detect(MONTHLY, {}, date(2026, 12, 25))
    assert found is not None
    assert found.next_day == date(2026, 12, 25)


def test_the_day_is_clamped_to_short_months():
    pays = [pay("2026-10-31"), pay("2026-11-30"), pay("2026-12-31")]
    found = payday.detect(pays, {}, date(2027, 2, 7))
    assert found is not None
    assert found.next_day == date(2027, 2, 28)


def test_old_pays_do_not_count():
    old = [pay("2025-11-10"), pay("2025-12-10"), pay("2026-01-10")]
    assert payday.detect(old, {}, date(2026, 12, 10)) is None


def test_the_users_marks_win():
    # Turned off: no longer a series of three.
    off = {MONTHLY[1].fingerprint: False, MONTHLY[2].fingerprint: False}
    assert payday.detect(MONTHLY, off, date(2026, 12, 10)) is None
    # Turned on: a pay with an unusual amount joins the series.
    big = pay("2026-12-25", "90000", "big")
    found = payday.detect([*MONTHLY, big], {"big": True}, date(2026, 12, 26))
    assert found is not None
    assert "big" in found.members
    assert found.last_day == date(2026, 12, 25)


def test_marking_two_pays_by_hand_is_enough():
    pays = [pay("2026-10-05", "50000", "a"), pay("2026-11-05", "52000", "b")]
    found = payday.detect(pays, {"a": True, "b": True}, date(2026, 11, 20))
    assert found is not None
    assert found.next_day == date(2026, 12, 5)


def test_a_stray_deposit_a_few_days_before_does_not_split_the_series():
    # Grouping from the lowest day would take 7, 12 and 13 together and leave the 14s short.
    pays = [
        pay("2026-07-07", "45000", "stray"),
        pay("2026-08-12"),
        pay("2026-09-13"),
        pay("2026-10-14"),
        pay("2026-11-14"),
    ]
    late = [pay(d, "70000") for d in ("2026-08-24", "2026-09-29", "2026-10-29", "2026-11-28")]
    late += [pay("2026-10-31", "150000", "crypto")]
    found = payday.detect([*pays, *late], {}, date(2026, 12, 10))
    assert found is not None
    assert found.days == (14, 29)
    assert {"stray", "crypto"}.isdisjoint(found.members)
    assert found.next_day == date(2026, 12, 14)


def test_two_series_on_the_same_day_are_one_pay_day_with_both_amounts():
    # A pay in RD$ on the 29th and a dollar transfer (already in RD$) on the 30th.
    peso_pays = [pay(d, "70000") for d in ("2026-08-28", "2026-09-29", "2026-10-29", "2026-11-27")]
    dollars = [
        pay(d, "4200", f"u{d}") for d in ("2026-08-31", "2026-09-30", "2026-10-30", "2026-11-30")
    ]
    mid = [pay(d, "60000") for d in ("2026-09-14", "2026-10-14", "2026-11-13")]
    found = payday.detect([*peso_pays, *dollars, *mid], {}, date(2026, 12, 20))
    assert found is not None
    assert found.days == (14, 29)
    assert found.next_day == date(2026, 12, 29)
    assert found.amount == Decimal(74200)  # what arrives that day: both series
    assert all(p.fingerprint in found.members for p in [*peso_pays, *dollars])


def test_a_pay_that_changed_keeps_its_newest_amount_series():
    old = [pay("2026-05-14", "70000"), pay("2026-06-12", "70000")]
    new = [pay(d, "58000") for d in ("2026-09-14", "2026-10-14", "2026-11-13")]
    found = payday.detect([*old, *new], {}, date(2026, 12, 1))
    assert found is not None
    assert found.amount == Decimal(58000)
    assert found.next_day == date(2026, 12, 14)


def test_a_month_end_pay_that_slips_to_the_first_is_the_same_pay():
    pays = [pay(d) for d in ("2026-07-30", "2026-08-31", "2026-10-01", "2026-10-30", "2026-12-02")]
    found = payday.detect(pays, {}, date(2026, 12, 10))
    assert found is not None
    assert found.days == (31,)
    assert len(found.members) == len(pays)
    assert found.next_day == date(2026, 12, 31)


def test_a_late_pay_stays_the_next_one_for_a_few_days():
    found = payday.detect(MONTHLY, {}, date(2026, 12, 28))
    assert found is not None
    assert found.next_day == date(2026, 12, 25)  # three days late: still the one awaited
    gone = payday.detect(MONTHLY, {}, date(2026, 12, 31))
    assert gone is not None and gone.next_day == date(2027, 1, 25)


def test_a_pay_on_one_day_does_not_settle_the_other():
    tenth = [pay(d, "30000") for d in ("2026-09-10", "2026-10-10", "2026-11-10", "2026-12-10")]
    fifteenth = [pay(d, "50000") for d in ("2026-09-15", "2026-10-15", "2026-11-15")]
    found = payday.detect([*tenth, *fifteenth], {}, date(2026, 12, 11))
    assert found is not None
    assert found.days == (10, 15)
    assert found.next_day == date(2026, 12, 15)
    assert found.amount == Decimal(50000)
