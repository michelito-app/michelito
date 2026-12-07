"""Automatic category colours: the server hands each used expense category a palette colour on its
first use and stores it (`categories.auto_color`, schema 37), so a category keeps one colour on
every screen and the ones in use do not share a hue while the palette lasts.

Pure: `assign` decides and `new_colors` reads the usage off the flow; `catalog.set_auto_colors`
writes the result (`web.app` on every read of the categories, `demo.generate` on the template).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import date
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from michelito.analysis.catalog import Catalog
    from michelito.analysis.spending import Movement

# The frontend's `CATEGORY_PALETTE` (frontend/src/lib/categories.ts), same order;
# `tests/test_category_colors.py` keeps the two equal.
PALETTE: tuple[str, ...] = (
    "#1F4FD8",
    "#0596A8",
    "#E0A100",
    "#7A3FC2",
    "#B5651D",
    "#D9488F",
    "#7C8A1E",
    "#A3267A",
    "#E8590C",
    "#9CCC1F",
)


def assign(
    existing: Mapping[int, str],
    pending: Sequence[tuple[int, date]],
    months: Mapping[int, frozenset[str]] | None = None,
) -> dict[int, str]:
    """New automatic colours, by category id.

    `existing`: the colours the used categories already show (the user's or an automatic one).
    `pending`: the used categories without a colour, each with the day of its first movement.
    `months`: the months ("YYYY-MM") each used category has movements in.

    The ones seen in more months go first (then by first use, then by id), so the categories that
    show up together most get distinct colours while the palette lasts. Each takes the palette
    colour whose current holders share the fewest months with it, then the least used, then the
    first in palette order. A colour outside the palette takes no slot."""
    seen = months or {}
    holders: dict[str, list[int]] = {color: [] for color in PALETTE}
    for category_id, color in existing.items():
        if color.upper() in holders:
            holders[color.upper()].append(category_id)

    def overlap(category_id: int, color: str) -> int:
        mine = seen.get(category_id, frozenset())
        return sum(len(mine & seen.get(other, frozenset())) for other in holders[color])

    found: dict[int, str] = {}
    order = sorted(pending, key=lambda item: (-len(seen.get(item[0], ())), item[1], item[0]))
    for category_id, _day in order:
        color = min(
            PALETTE,
            key=lambda c: (overlap(category_id, c), len(holders[c]), PALETTE.index(c)),
        )
        found[category_id] = color
        holders[color].append(category_id)
    return found


def new_colors(known: Catalog, movements: Sequence[Movement]) -> dict[int, str]:
    """Automatic colours to store for the expense categories used for the first time: those with
    a movement (any day) and neither the user's colour nor an automatic one. The colours the
    other used ones show are taken, and the months each one is used in steer the choice."""
    # Most reads have nothing to hand out: check that before walking the whole flow twice.
    refs = {item.ref for item in movements}
    if not any(
        c.kind == "expense" and c.ref in refs and c.color is None and c.auto_color is None
        for c in known.items
    ):
        return {}
    first: dict[str, date] = {}
    in_months: dict[str, set[str]] = {}
    for item in movements:
        if item.ref not in first or item.day < first[item.ref]:
            first[item.ref] = item.day
        in_months.setdefault(item.ref, set()).add(item.day.isoformat()[:7])
    used = [(c, first[c.ref]) for c in known.items if c.kind == "expense" and c.ref in first]
    taken = {c.id: color for c, _ in used if (color := c.color or c.auto_color) is not None}
    pending = [(c.id, day) for c, day in used if c.id not in taken]
    months = {c.id: frozenset(in_months[c.ref]) for c, _ in used}
    return assign(taken, pending, months)
