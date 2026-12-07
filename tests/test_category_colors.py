"""Automatic category colours (`analysis.category_colors`): each used expense category takes the
palette colour least used so far, in first-use order. Made-up ids and days."""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path

from michelito.analysis import category_colors
from michelito.analysis.category_colors import PALETTE, assign

FRONTEND_PALETTE = Path(__file__).parent.parent / "frontend" / "src" / "lib" / "categories.ts"


def test_the_palette_is_the_frontends_in_the_same_order() -> None:
    source = FRONTEND_PALETTE.read_text(encoding="utf-8")
    block = re.search(r"CATEGORY_PALETTE = \[(.*?)\]", source, re.DOTALL)
    assert block is not None
    assert tuple(re.findall(r"'(#[0-9A-Fa-f]{6})'", block.group(1))) == PALETTE
    assert len(set(PALETTE)) == len(PALETTE) == 10  # noqa: PLR2004


def test_first_use_order_takes_the_palette_in_order() -> None:
    got = assign({}, [(5, date(2026, 2, 1)), (3, date(2026, 1, 9)), (8, date(2026, 3, 4))])
    assert got == {3: PALETTE[0], 5: PALETTE[1], 8: PALETTE[2]}


def test_ties_on_the_day_go_by_id() -> None:
    day = date(2026, 1, 1)
    assert assign({}, [(9, day), (2, day)]) == {2: PALETTE[0], 9: PALETTE[1]}


def test_colours_already_taken_are_skipped() -> None:
    taken = {1: PALETTE[0], 2: PALETTE[2]}
    got = assign(taken, [(7, date(2026, 1, 1)), (8, date(2026, 1, 2))])
    assert got == {7: PALETTE[1], 8: PALETTE[3]}


def test_a_colour_outside_the_palette_does_not_take_a_slot() -> None:
    assert assign({1: "#123456"}, [(2, date(2026, 1, 1))]) == {2: PALETTE[0]}


def test_beyond_ten_the_least_used_colour_is_reused() -> None:
    first = [(i, date(2026, 1, i)) for i in range(1, 11)]
    got = assign({}, first)
    assert sorted(got.values()) == sorted(PALETTE)
    # Two categories already share the first colour: the eleventh takes the second.
    taken = {**got, 99: PALETTE[0]}
    assert assign(taken, [(11, date(2026, 2, 1))]) == {11: PALETTE[1]}


def test_nothing_to_colour_gives_nothing() -> None:
    assert assign({1: PALETTE[0]}, []) == {}


def test_it_is_deterministic() -> None:
    uses = [(i, date(2026, 1, 1 + i % 3)) for i in range(1, 25)]
    assert assign({}, uses) == assign({}, list(reversed(uses)))
    assert category_colors.assign({}, uses) == assign({}, uses)


def test_a_new_category_takes_the_colour_whose_holders_share_fewest_months() -> None:
    # The whole palette is held: 1..10 one colour each. Category 11 shows up in March and April;
    # only the holder of the last colour (10) was never used in those months.
    existing = {i: category_colors.PALETTE[i - 1] for i in range(1, 11)}
    months = {i: frozenset({"2026-03", "2026-04"}) for i in range(1, 10)}
    months[10] = frozenset({"2025-01"})
    months[11] = frozenset({"2026-03", "2026-04"})
    found = category_colors.assign(existing, [(11, date(2026, 3, 2))], months)
    assert found == {11: category_colors.PALETTE[9]}


def test_the_categories_seen_in_more_months_get_distinct_colours_first() -> None:
    # Eleven categories; 1..10 appear every month, 11 only once and first of all. The ten
    # frequent ones must not share a colour: the rare one is the one left sharing.
    every = frozenset(f"2026-{m:02d}" for m in range(1, 13))
    months = {i: every for i in range(1, 11)} | {11: frozenset({"2026-01"})}
    pending = [(11, date(2025, 1, 1))] + [(i, date(2026, 1, i)) for i in range(1, 11)]
    found = category_colors.assign({}, pending, months)
    assert len({found[i] for i in range(1, 11)}) == 10
