"""`POST /api/shared/batch`: a new or existing group with expenses and payments, in ONE
transaction and ONE change of the log (`group_new` for a new group, `group_entry` for an
existing one), so it is all or nothing and a single undo takes it back. See `web.ledger_batch`
for what it accepts; an approved AI proposal of kind `shared` comes through here as `claude`.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager

from fastapi import FastAPI

from michelito.analysis.spending import Movement
from michelito.web import ledger_batch
from michelito.web.ledger_batch import BatchBody
from michelito.web.ledger_schemas import GroupOut

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]
Tracked = Callable[..., AbstractContextManager[None]]


def register(
    app: FastAPI,
    connection: Connection,
    load_flow: LoadFlow,
    tracked: Tracked,
    group_response: Callable[[sqlite3.Connection, int], GroupOut],
    group_name: Callable[[sqlite3.Connection, int], str],
    errors: Callable[[], AbstractContextManager[None]],
) -> None:
    @app.post("/api/shared/batch", status_code=201)
    def post_batch(body: BatchBody) -> GroupOut:
        with errors():
            linked = ledger_batch.fingerprints(body)
        with connection() as conn:
            flow = load_flow(conn)
            if body.new_group is not None:
                kind, target, subject = "group_new", "group-new", body.new_group.name
            else:
                group = int(body.group_id or 0)
                kind, target, subject = "group_entry", f"group-{group}", group_name(conn, group)
            with tracked(conn, kind, target, subject, linked):
                done = ledger_batch.apply(conn, flow, body)
            return group_response(conn, done.group_id)
