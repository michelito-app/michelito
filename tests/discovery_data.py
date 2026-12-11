"""A made-up newcomer whose data fires every feature discovery card (`web.discovery.CARDS`).

Shared by the discovery tests, the e2e server (`--discovery`) and the demo checks. The person
uses no feature yet: no installment plans, recurring marks, groups, one-offs, investments,
reserves or budget caps. Synthetic Spanish merchant descriptions are data (upper case, like
bank text).
"""

from __future__ import annotations

import sqlite3
from datetime import date
from decimal import Decimal

from michelito.analysis import categories, corrections, spending
from michelito.parsers.common import Statement
from tests.e2e_server import DEMO_TODAY, _bank_section, _purchase, _section
from tests.helpers import store

TODAY = DEMO_TODAY  # the e2e server's "today" (`--discovery` serves this data)
FIRST_MONTH = (2024, 1)
MONTH_COUNT = 25  # January 2024 to January 2026, all complete
GROCERIES = "SUPERMERCADO FICTICIO"
STREAMING = "STREAMING FICTICIO"
INSTALLMENT = "TIENDA FICTICIA CUOTA 03/12"
DINNER = "RESTAURANTE FICTICIO"  # a round RD$ 4,000 dinner: looks shared
BIG_ONE_OFF = "AGENCIA FICTICIA VIAJES"
FUN_PEAK = "FERIA NAVIDENA FICTICIA"  # December peaks: a reserve suggestion
YIELD = "CR RENDIMIENTO CERTIFICADO FICTICIO"
# A large transfer to a third party (may be an investment) and a card payment of the same size
# (never one).
BIG_TRANSFER = "MB a 0000000055 PERSONA FICTICIA"
CARD_PAYMENT = "PAGO TARJETA CREDITO FICTICIA"


def months(first: tuple[int, int] = FIRST_MONTH, count: int = MONTH_COUNT) -> list[str]:
    year, month = first
    found = []
    for _ in range(count):
        found.append(f"{year:04d}-{month:02d}")
        year, month = (year, month + 1) if month < 12 else (year + 1, 1)
    return found


def _card_rows() -> tuple:
    rows = []
    for month in months():
        rows.append(_purchase(f"{month}-05", GROCERIES, "10000.00", mcc="5411"))
        rows.append(_purchase(f"{month}-08", STREAMING, "650.00", mcc="4899"))
    rows.append(_purchase("2024-12-15", FUN_PEAK, "15000.00", mcc="7832"))
    rows.append(_purchase("2025-12-15", FUN_PEAK, "15000.00", mcc="7832"))
    for day in ("2025-11-10", "2025-12-10", "2026-01-10"):
        rows.append(_purchase(day, INSTALLMENT, "2500.00", mcc="5732"))
    rows.append(_purchase("2026-01-28", DINNER, "4000.00", mcc="5812"))
    rows.append(_purchase("2026-01-25", BIG_ONE_OFF, "45000.00", mcc="4722"))
    return tuple(rows)


def card() -> Statement:
    return Statement(
        parser="demo",
        institution="ficticio",
        kind="credit_card",
        product="VISA FICTICIA 1111",
        identifier="1111",
        period_end=date(2026, 1, 31),
        due_date=date(2026, 2, 25),
        sections=(_section("DOP", _card_rows(), "500.00", Decimal("900000.00")),),
    )


def savings() -> Statement:
    rows = (
        _purchase("2026-01-15", BIG_TRANSFER, "60000.00"),
        _purchase("2026-01-20", CARD_PAYMENT, "30000.00"),
        _purchase("2026-01-30", YIELD, "1800.00", direction="credit"),
    )
    return Statement(
        parser="demo",
        institution="ficticio",
        kind="savings",
        product="Cuenta de ahorro",  # spanish-data
        identifier="777-1",
        period_start=date(2026, 1, 1),
        period_end=date(2026, 1, 31),
        due_date=None,
        sections=(_bank_section("DOP", Decimal("200000.00"), rows),),
    )


def fill(conn: sqlite3.Connection) -> None:
    """Store the newcomer's statements; the yield credit is categorized by hand as an
    investment return (nothing sets that category on its own)."""
    store(conn, card())
    store(conn, savings())
    found = next(m for m in spending.load_all(conn, ()) if m.description == YIELD)
    with conn:
        corrections.set_transaction_category(conn, found.fingerprint, categories.INVESTMENT_RETURN)
