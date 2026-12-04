"""Reading what the notification collectors need from one account (hosted mode).

`load(conn, api, today, chosen)` gives the pending `Item`s of the kinds that are on:

- cards, payments and statements come from SQL on the account's database;
- Review, recurring charges, installment plans and loans come from the app's own read routes
  (`api`, a call in the same process: `web.internal`, as the AI connector reads), so the email
  agrees with what the person sees on those screens.

A payment to a card is seen in two places: a credit row of the card itself that reads as a
payment, and a bank account's debit whose text talks about paying a card and names its last
four digits. Bank alerts and provisional rows only carry purchases, so they show none.

A route that fails is skipped (its kind says nothing today); the caller logs nothing about the
content.
"""

from __future__ import annotations

import re
import sqlite3
from collections.abc import Callable, Mapping
from datetime import date, datetime, timedelta
from typing import Any

from michelito import config
from michelito.analysis import transfers
from michelito.analysis.categories import is_payment
from michelito.hosted import notify_collect as collect
from michelito.hosted import notify_store
from michelito.hosted.notify_collect import Arrival, Card, Failure, Item, Payment, Upcoming
from michelito.web.accounts import account_views

# `api(path)`: the decoded JSON of `GET path` for this account, or None if it failed.
Api = Callable[[str], Any]
FAILED_OUTCOME = "invalid"  # `uploads.INVALID`: read, but it does not square
REVIEW_PATH = "/api/review/history"
RECURRING_PATH = "/api/recurring"
INSTALLMENTS_PATH = "/api/installments"
LOANS_PATH = "/api/loans"
MAX_PLANS = 50  # installment plans looked at per account
_FINGERPRINT = re.compile(r"[A-Za-z0-9_-]{1,64}")


def _local_day(text: str | None) -> date | None:
    """The person's local day of a stored timestamp (UTC when it names no zone)."""
    if not text:
        return None
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    return config.local_today(moment) if moment.tzinfo else moment.date()


def _day(text: object) -> date | None:
    try:
        return date.fromisoformat(text) if isinstance(text, str) else None
    except ValueError:
        return None


def cards(conn: sqlite3.Connection, today: date) -> list[Card]:
    """Each credit card's latest statement (portal printouts are not one)."""
    ids = {row[0]: int(row[1]) for row in conn.execute("SELECT key, id FROM accounts")}
    found = []
    for view in account_views(conn, today):
        if view.kind != "credit_card" or not view.latest or view.key not in ids:
            continue
        due = view.to_pay.due_date if view.to_pay is not None else None
        found.append(
            Card(ids[view.key], view.label, view.latest[0].period_end, due, view.to_pay is not None)
        )
    return found


def payments(conn: sqlite3.Connection, since: date) -> list[Payment]:
    """Payments to a card dated after `since` (see the module)."""
    own = conn.execute(
        "SELECT s.account_id, t.transacted_on, t.description FROM transactions t "
        "JOIN statements s ON s.id = t.statement_id JOIN accounts a ON a.id = s.account_id "
        "WHERE a.kind = 'credit_card' AND t.direction = 'credit' AND t.transacted_on > ?",
        (since.isoformat(),),
    ).fetchall()
    found = [Payment(int(row[0]), date.fromisoformat(row[1])) for row in own if is_payment(row[2])]
    last4: dict[str, set[int]] = {}
    for account_id, digits in conn.execute("SELECT account_id, last4 FROM cards"):
        last4.setdefault(digits, set()).add(int(account_id))
    if not last4:
        return found
    bank = conn.execute(
        "SELECT t.transacted_on, t.description FROM transactions t "
        "JOIN statements s ON s.id = t.statement_id JOIN accounts a ON a.id = s.account_id "
        "WHERE a.kind != 'credit_card' AND t.direction = 'debit' AND t.transacted_on > ?",
        (since.isoformat(),),
    ).fetchall()
    for day, description in bank:
        if not transfers.names_card_payment(description):
            continue
        for digits in set(re.findall(r"(?<!\d)\d{4}(?!\d)", description)) & last4.keys():
            # Digits shared by two cards say nothing about which one was paid.
            if len(last4[digits]) == 1:
                found.append(Payment(next(iter(last4[digits])), date.fromisoformat(day)))
    return found


def arrivals(conn: sqlite3.Connection, today: date) -> list[Arrival]:
    """Statements stored in the last `STATEMENT_DAYS` days, one per document and account."""
    since = (today - timedelta(days=collect.STATEMENT_DAYS + 1)).isoformat()
    labels = {view.key: view.label for view in account_views(conn, today)}
    rows = conn.execute(
        "SELECT d.id, d.processed_at, a.key, MAX(s.period_end) FROM documents d "
        "JOIN statements s ON s.document_id = d.id JOIN accounts a ON a.id = s.account_id "
        "WHERE d.status = 'parsed' AND d.processed_at >= ? GROUP BY d.id, a.id ORDER BY d.id",
        (since,),
    ).fetchall()
    found = []
    for document_id, processed_at, key, period_end in rows:
        day = _local_day(processed_at)
        if day is not None:
            found.append(
                Arrival(int(document_id), labels.get(key, ""), date.fromisoformat(period_end), day)
            )
    return found


def failures(conn: sqlite3.Connection, today: date) -> list[Failure]:
    """Forwarded statements that did not square (the inbox's events; none without an inbox)."""
    exists = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'inbox_events'"
    ).fetchone()
    if exists is None:
        return []
    since = (today - timedelta(days=collect.STATEMENT_DAYS + 1)).isoformat()
    rows = conn.execute(
        "SELECT id, at FROM inbox_events WHERE kind = 'statement' AND outcome = ? AND at >= ?",
        (FAILED_OUTCOME, since),
    ).fetchall()
    found = []
    for event_id, at in rows:
        day = _local_day(at)
        if day is not None:
            found.append(Failure(str(event_id), day))
    return found


def review_keys(api: Api) -> list[str]:
    """The pending Review entries, as `kind:fingerprint`."""
    body = api(REVIEW_PATH)
    if not isinstance(body, list):
        return []
    return [
        f"{entry.get('kind')}:{entry.get('fingerprint')}"
        for entry in body
        if isinstance(entry, dict) and entry.get("reviewed") is False
    ]


def _recurring(api: Api, today: date) -> list[Upcoming]:
    body = api(RECURRING_PATH)
    items = body.get("items") if isinstance(body, dict) else None
    found = []
    for item in items if isinstance(items, list) else []:
        if not isinstance(item, dict) or item.get("status") != "active":
            continue
        first, last = _day(item.get("first_day")), _day(item.get("last_day"))
        if first is None or last is None:
            continue
        cadence = str(item.get("cadence"))
        ref = f"{item.get('merchant')}|{item.get('currency')}"
        found.append(
            Upcoming("recurring", ref, collect.next_charge_day(first, last, cadence, today))
        )
    return found


def _installments(api: Api, today: date) -> list[Upcoming]:
    """Each plan's next pending installment, on the day of the month its last one was charged
    (a plan with none charged yet has no day to name)."""
    body = api(INSTALLMENTS_PATH)
    found = []
    for plan in (body if isinstance(body, list) else [])[:MAX_PLANS]:
        parts = plan.get("installments") if isinstance(plan, dict) else None
        if not isinstance(parts, list):
            continue
        charged = [p for p in parts if isinstance(p, dict) and p.get("fingerprint")]
        waiting = [p for p in parts if isinstance(p, dict) and p.get("state") == "pending"]
        if not charged or not waiting:
            continue
        month = str(waiting[0].get("month"))
        if month not in (today.strftime("%Y-%m"), _next_month(today)):
            continue
        fingerprint = str(charged[-1]["fingerprint"])
        if _FINGERPRINT.fullmatch(fingerprint) is None:  # it goes into a path
            continue
        row = api(f"/api/transactions/{fingerprint}")
        last = _day(row.get("day")) if isinstance(row, dict) else None
        first = _day(f"{month}-01")
        if last is None or first is None:
            continue
        day = collect.next_charge_day(last, last, "monthly", first)
        if day.strftime("%Y-%m") == month:
            found.append(
                Upcoming("installment", f"{plan.get('id')}:{waiting[0].get('number')}", day)
            )
    return found


def _next_month(today: date) -> str:
    year, month = divmod(today.year * 12 + today.month, 12)
    return f"{year:04d}-{month + 1:02d}"


def _loans(api: Api) -> list[Upcoming]:
    body = api(LOANS_PATH)
    found = []
    for loan in body if isinstance(body, list) else []:
        due = _day(loan.get("next_due")) if isinstance(loan, dict) else None
        if due is not None:
            found.append(Upcoming("loan", str(loan.get("id")), due))
    return found


def upcoming(api: Api, today: date) -> list[Upcoming]:
    return [*_recurring(api, today), *_installments(api, today), *_loans(api)]


def load(
    conn: sqlite3.Connection, api: Api, today: date, chosen: Mapping[str, bool] | None = None
) -> list[Item]:
    """The items of every kind that is on, before the sent log is looked at."""
    on = notify_store.preferences(conn) if chosen is None else chosen
    since = {k: config.local_today(when) for k, (_, when) in notify_store.chosen(conn).items()}
    items: list[Item] = []
    if on.get("card_due"):
        found = cards(conn, today)
        cut = min((card.cut_off for card in found), default=None)
        seen = payments(conn, cut) if cut is not None else []
        items += collect.card_due_items(found, seen, notify_store.paid_marks(conn), today)
    if on.get("statement"):
        items += collect.statement_items(
            arrivals(conn, today), failures(conn, today), since.get("statement"), today
        )
    if on.get("review"):
        items += collect.review_items(review_keys(api))
    if on.get("upcoming"):
        items += collect.upcoming_items(upcoming(api, today), today)
    return items
