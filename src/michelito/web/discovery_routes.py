"""Routes of feature discovery (`web.discovery`).

- `GET /api/discovery`: the cards the person's data fires, in priority order (the Summary shows
  the first), and the state of every card and intro met so far.
- `PUT /api/discovery/{item_id}`: moves a card or intro forward (seen, opened, dismissed).
- `DELETE /api/discovery/{item_id}`: forgets it (shown again as new).

Writes need `X-Michelito: 1` (checked by `web.app`). The state is screen state, not an edit of
the person's data, so it does not go to the change log.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import date

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel

from michelito.analysis import discovery_store, installment_store, ledger_store, links
from michelito.analysis import one_off_dismissals as dismissals
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import discovery
from michelito.web.budget_routes import load_inputs

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]


class CardOut(BaseModel):
    id: str
    count: int
    amount_dop_cents: int | None
    target: str | None

    @classmethod
    def of(cls, card: discovery.Card) -> CardOut:
        cents = None if card.amount_dop is None else int((card.amount_dop * 100).to_integral())
        return cls(id=card.id, count=card.count, amount_dop_cents=cents, target=card.target)


class DiscoveryOut(BaseModel):
    cards: list[CardOut]
    states: dict[str, discovery_store.State]


class StateBody(BaseModel):
    state: discovery_store.State


class StateOut(BaseModel):
    id: str
    state: discovery_store.State


def context(conn: sqlite3.Connection, flow: Sequence[Movement], today: date) -> discovery.Context:
    return discovery.Context(
        budget=load_inputs(conn, flow, today, with_marks=True),
        links=links.load(conn),
        has_plans=bool(installment_store.load(conn)),
        planned=frozenset(installment_store.taken(conn)),
        has_groups=bool(ledger_store.load(conn).groups),
        one_off_dismissed=dismissals.load(conn),
    )


def _known(item_id: str) -> str:
    if item_id not in discovery.IDS:
        raise HTTPException(404, t("web.discovery.unknown"))
    return item_id


def register(
    app: FastAPI, connection: Connection, load_flow: LoadFlow, today: Callable[[], date]
) -> None:
    @app.get("/api/discovery")
    def get_discovery() -> DiscoveryOut:
        with connection() as conn:
            states = discovery_store.load(conn)
            if discovery.all_gone(states):
                return DiscoveryOut(cards=[], states=states)
            cards = discovery.queue(context(conn, load_flow(conn), today()), states)
        return DiscoveryOut(cards=[CardOut.of(c) for c in cards], states=states)

    @app.put("/api/discovery/{item_id}")
    def put_discovery(item_id: str, body: StateBody) -> StateOut:
        """Move the state forward; the answer is the state kept, which may be a later one."""
        with connection() as conn, conn:
            kept = discovery_store.advance(conn, _known(item_id), body.state)
        return StateOut(id=item_id, state=kept)

    @app.delete("/api/discovery/{item_id}", status_code=204)
    def delete_discovery(item_id: str) -> Response:
        with connection() as conn, conn:
            discovery_store.reset(conn, _known(item_id))
        return Response(status_code=204)
