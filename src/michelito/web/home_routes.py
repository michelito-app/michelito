"""Routes of what the Summary opens with (see `web.home`): the room left in the month, the cards
about to fall due and what arrived since the last visit, plus the two marks the person leaves
there ("I saw these", "I already paid this card")."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable
from datetime import date
from typing import Annotated

from fastapi import FastAPI, HTTPException, Path, Query
from pydantic import BaseModel, Field, StrictBool

from michelito.analysis import accounts as account_data
from michelito.analysis import changelog, home_store, rates, salary_marks
from michelito.hosted import notify_load, notify_store
from michelito.i18n import t
from michelito.web import accounts as accounts_view
from michelito.web import budget as budget_view
from michelito.web import budget_routes, home
from michelito.web import pace as pace_view
from michelito.web import payday as payday_view
from michelito.web.review_routes import Connection, LoadFlow, ParseAccounts
from michelito.web.schemas import CurrencyCentsOut, to_cents

_MONTH_PATTERN = r"^[1-9]\d{3}-(0[1-9]|1[0-2])$"
# A list this long stays well under the hosted body limit (64 KiB); past it, the client marks
# everything (`fingerprints: null`).
MAX_FINGERPRINTS = 500
Fingerprint = Annotated[str, Field(min_length=1, max_length=128)]


class RoomOut(BaseModel):
    basis: home.Basis  # what the month is measured against
    reference_cents: int  # the budget's caps, or what is usual for the whole month (no one-offs)
    spent_cents: int  # so far, measured the same way
    left_cents: int  # negative: already past the reference
    days_left: int  # days of the month after today
    per_day_cents: int | None  # null: no room left, or today is the last day
    set_aside_cents: int  # this month's one-off expenses, left out of the figures


class CardDueOut(BaseModel):
    key: str
    label: str
    due_date: str  # ISO
    days_left: int  # negative: the due date passed
    amounts: list[CurrencyCentsOut]
    minimums: list[CurrencyCentsOut]


class ArrivalOut(BaseModel):
    fingerprint: str
    day: str  # ISO
    merchant: str
    amount_cents: int  # RD$


class SinceOut(BaseModel):
    visited_at: str | None  # ISO; null: first visit, nothing to compare with
    count: int
    total_cents: int  # RD$
    largest: ArrivalOut | None
    # The newest day first, at most `MAX_FINGERPRINTS` (`count` says how many there are): what to
    # send back to `/api/today/seen`.
    fingerprints: list[str]


class PaydayOut(BaseModel):
    """The next pay (`analysis.payday`): from every account, whatever the filter."""

    next_day: str  # ISO
    days_until: int  # 0: today is the day; negative: the pay is late (a few days at most)
    last_day: str | None  # ISO: the latest pay received, where the current stretch starts
    days: list[int]  # the usual day(s) of the month
    amount_cents: int  # the usual pay, in RD$
    in_month: bool  # it falls in the month in progress, which is the one on screen
    per_day_cents: int | None  # the room left over the days until the pay; null: not in_month,
    # no room left, or the pay is today


class HomeOut(BaseModel):
    month: str
    today: str  # ISO: the server's today
    room: RoomOut | None  # null: not the month in progress, or nothing to measure against
    cards_due: list[CardDueOut]
    since: SinceOut
    payday: PaydayOut | None = None  # null: no salary series detected


class SeenBody(BaseModel):
    # null: everything there is now (the first visit, or "mark all as seen").
    fingerprints: Annotated[list[Fingerprint], Field(max_length=MAX_FINGERPRINTS)] | None = None


class SeenOut(BaseModel):
    marked: int


class PaidBody(BaseModel):
    due_date: date
    paid: StrictBool


class PaidOut(BaseModel):
    key: str
    due_date: str
    paid: bool


def _money(pairs: list[tuple[str, object]]) -> list[CurrencyCentsOut]:
    return [CurrencyCentsOut(currency=c, cents=to_cents(v)) for c, v in pairs]  # type: ignore[arg-type]


def _room_out(found: home.Room | None) -> RoomOut | None:
    if found is None:
        return None
    return RoomOut(
        basis=found.basis,
        reference_cents=to_cents(found.reference),
        spent_cents=to_cents(found.spent),
        left_cents=to_cents(found.left),
        days_left=found.days_left,
        per_day_cents=None if found.per_day is None else to_cents(found.per_day),
        set_aside_cents=to_cents(found.set_aside),
    )


def _payday_out(found: payday_view.NextPay | None) -> PaydayOut | None:
    if found is None:
        return None
    pay = found.found
    return PaydayOut(
        next_day=pay.next_day.isoformat(),
        days_until=found.days_until,
        last_day=None if pay.last_day is None else pay.last_day.isoformat(),
        days=list(pay.days),
        amount_cents=to_cents(pay.amount),
        in_month=found.in_month,
        per_day_cents=None if found.per_day is None else to_cents(found.per_day),
    )


def _since_out(found: home.Since) -> SinceOut:
    top = found.largest
    return SinceOut(
        visited_at=None if found.visited_at is None else found.visited_at.isoformat(),
        count=found.count,
        total_cents=to_cents(found.total),
        largest=None
        if top is None
        else ArrivalOut(
            fingerprint=top.fingerprint,
            day=top.day.isoformat(),
            merchant=top.merchant,
            amount_cents=to_cents(top.amount),
        ),
        fingerprints=found.fingerprints[:MAX_FINGERPRINTS],
    )


def _card_ids(conn: sqlite3.Connection) -> dict[str, int]:
    rows = conn.execute("SELECT key, id FROM accounts WHERE kind = 'credit_card'")
    return {row[0]: int(row[1]) for row in rows}


def register(
    app: FastAPI,
    connection: Connection,
    load_flow: LoadFlow,
    parse_accounts: ParseAccounts,
    today: Callable[[], date],
) -> None:
    def due_cards(
        conn: sqlite3.Connection, now: date, selected: frozenset[str] | None
    ) -> list[home.CardDue]:
        ids = _card_ids(conn)
        keys = {account_id: key for key, account_id in ids.items()}
        shown = notify_load.payments(conn, home.payments_since(now))
        marked = {
            (keys[account_id], due)
            for account_id, due in notify_store.paid_marks(conn)
            if account_id in keys
        }
        return home.cards_due(
            accounts_view.account_views(conn, now),
            home.latest_payments(
                (keys[p.account_id], p.day) for p in shown if p.account_id in keys
            ),
            marked,
            now,
            selected,
        )

    @app.get("/api/today")
    def get_home(
        month: Annotated[str | None, Query(pattern=_MONTH_PATTERN)] = None,
        accounts: Annotated[str | None, Query(max_length=2000)] = None,
    ) -> HomeOut:
        """What the Summary opens with: the room left in the month (against the budget, else
        what is usual), the cards about to fall due and the expenses not shown there yet."""
        now = today()
        wanted = month or f"{now.year:04d}-{now.month:02d}"
        with connection() as conn:
            flow = load_flow(conn)
            infos = account_data.account_infos(conn)
            selected = parse_accounts(accounts, infos)
            by_month = rates.load(conn)
            built = pace_view.build_pace(flow, infos, by_month, wanted, now, selected)
            budget = None
            if not built.finished and built.through_day:
                inputs = budget_routes.load_inputs(conn, flow, now, selected)
                found = budget_view.budget_view(inputs, wanted)
                # With an account filter the caps are everyone's and the spending only the chosen
                # accounts': not a pair to subtract, so the month is measured against what is usual.
                budget = found.totals if found.active and not found.filtered else None
            room = home.room(built, budget)
            pay = payday_view.detect(flow, by_month, salary_marks.load(conn), now)
            return HomeOut(
                month=wanted,
                today=now.isoformat(),
                room=_room_out(room),
                payday=_payday_out(payday_view.next_pay(pay, room, wanted, now)),
                cards_due=[
                    CardDueOut(
                        key=card.key,
                        label=card.label,
                        due_date=card.due_date.isoformat(),
                        days_left=card.days_left,
                        amounts=_money(list(card.amounts)),
                        minimums=_money(list(card.minimums)),
                    )
                    for card in due_cards(conn, now, selected)
                ],
                since=_since_out(
                    home.since(
                        flow,
                        by_month,
                        home_store.seen(conn),
                        home_store.visited_at(conn),
                        selected,
                    )
                ),
            )

    @app.post("/api/today/seen")
    def post_seen(body: SeenBody) -> SeenOut:
        """Records what the Summary showed, so it stops counting as new. Without a list, or on the
        first visit: every expense there is now. Fingerprints of nothing on record are ignored."""
        with connection() as conn:
            known = {m.fingerprint for m in load_flow(conn) if m.kind == "expense"}
            with conn:
                # The first visit starts the record with everything: nothing was new before it.
                first = home_store.visited_at(conn) is None
                everything = body.fingerprints is None or first
                chosen = known if everything else known & set(body.fingerprints or ())
                return SeenOut(marked=home_store.mark(conn, chosen))

    @app.put("/api/today/cards/{key}/paid")
    def put_card_paid(key: Annotated[str, Path(max_length=200)], body: PaidBody) -> PaidOut:
        """ "I already paid this card": takes it off the list (and off the reminders) for that
        due date. `paid: false` undoes it."""
        with connection() as conn:
            account_id = _card_ids(conn).get(key)
            views = accounts_view.account_views(conn, today())
            view = next((v for v in views if v.key == key), None)
            if account_id is None or view is None:
                raise HTTPException(404, t("web.home.unknown_card"))
            if view.to_pay is None or view.to_pay.due_date != body.due_date:
                raise HTTPException(409, t("web.home.not_due"))
            notify_store.ensure(conn)  # outside the change: it may create the table
            due = body.due_date.isoformat()
            target = f"card-paid-{account_id}-{due}"
            with (
                conn,
                changelog.track(conn, "card_paid", "link", target, f"{view.label} · {due}"),
            ):
                if body.paid:
                    notify_store.mark_paid(conn, account_id, body.due_date)
                else:
                    notify_store.unmark_paid(conn, account_id, body.due_date)
            return PaidOut(key=key, due_date=body.due_date.isoformat(), paid=body.paid)
