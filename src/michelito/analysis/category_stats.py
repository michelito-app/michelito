"""How well categories work on their own: how many card category fixes each month still needed
a hand, the person's or an AI's (`michelito report`). The goal is that card categories almost
never need the AI."""

from __future__ import annotations

from collections import Counter
from collections.abc import Collection, Iterable
from dataclasses import dataclass

from michelito.analysis.changelog import Entry

# Change-log kinds that set a category: one transaction, several at once, a merchant rule and
# a category's keywords (also a brand rule).
CATEGORY_KINDS = frozenset({"category", "category_batch", "merchant_rule", "keywords"})
PERSON = "user"
MONTHS = 6


@dataclass(frozen=True)
class MonthFixes:
    month: str  # YYYY-MM of the change
    by_person: int
    by_ai: int


def card_fixes(
    entries: Iterable[Entry],
    undone: Collection[int],
    cards: Collection[str],
    months: int = MONTHS,
) -> list[MonthFixes]:
    """Category changes that touched a card transaction (`cards`: their fingerprints), per
    month, newest first, the last `months` with any. Undone entries and the undos themselves do
    not count."""
    person: Counter[str] = Counter()
    ai: Counter[str] = Counter()
    for entry in entries:
        if (
            entry.kind not in CATEGORY_KINDS
            or entry.id in undone
            or entry.undoes is not None
            or not any(fp in cards for fp in entry.fingerprints)
        ):
            continue
        month = entry.at.strftime("%Y-%m")
        (person if entry.author == PERSON else ai)[month] += 1
    newest = sorted(set(person) | set(ai), reverse=True)[:months]
    return [MonthFixes(m, by_person=person[m], by_ai=ai[m]) for m in newest]
