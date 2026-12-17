"""Which provisionals "Reversed" refuses: the ones in a link, the shared ledger or a voucher's
group payment. Shared by the board's Review and the dossier, so both hide the same questions."""

from __future__ import annotations

import sqlite3
from collections.abc import Sequence

from michelito.analysis import live_store, vouchers
from michelito.analysis.spending import Movement


def unreversible(conn: sqlite3.Connection, flow: Sequence[Movement]) -> frozenset[str]:
    """The provisionals `PUT /api/provisional` would refuse to reverse (the same check)."""
    found = set()
    for move in flow:
        if not move.provisional:
            continue
        mark = move.fingerprint
        voucher = vouchers.find(conn, mark) is not None
        if vouchers.linked(conn, mark) if voucher else live_store.is_linked(conn, mark):
            found.add(mark)
    return frozenset(found)
