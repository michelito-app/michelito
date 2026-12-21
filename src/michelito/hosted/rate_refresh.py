"""The Central Bank's monthly dollar rates in every account (`michelito rates-refresh`).

Each account keeps its own rates (`exchange_rates`, in its encrypted database), and nothing on
the server downloaded them: an account had only what its import brought, so a month after that
was converted with the last rate on record. This downloads the public averages once and stores
them in every account. A rate the person set by hand is kept (`rates.store_bcrd`).

Nothing about an account is printed or logged beyond its number and the class of the error.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Mapping
from decimal import Decimal
from pathlib import Path

from michelito.analysis import rates
from michelito.hosted.keys import MasterKey
from michelito.hosted.schema_check import Checked, each_account
from michelito.hosted.store import Store


def store_everywhere(
    store: Store, master: MasterKey, root: Path, values: Mapping[str, Decimal]
) -> Checked:
    """Store `values` (`{"YYYY-MM": RD$ per US$}`) in every account's database."""

    def save(conn: sqlite3.Connection) -> None:
        with conn:
            rates.store_bcrd(conn, values)

    return each_account(store, master, root, save)
