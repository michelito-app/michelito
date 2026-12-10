""" "It is a currency exchange" on an unusual income (Review).

`POST /api/review/unusual_income/{fingerprint}/exchange` with `{"with_fingerprint": …}`:
- With the other leg (usually the item's `exchange_with`): a currency exchange with the two,
  the same link `POST /api/exchanges` makes. Its legs are the currency-exchange category, so the
  income stops counting and the item leaves the list.
- Without one (`null`): the transaction alone gets the currency-exchange category (this
  transaction only), as a category edit would.

Either way it is one change-log entry; the response names it (`log_id`) so the interface can
offer "Undo" through `POST /api/log/{id}/undo`, which brings the item back.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager

from fastapi import FastAPI, HTTPException

from michelito.analysis import accounts as account_data
from michelito.analysis import catalog, categories, changelog, links, rates
from michelito.analysis.changelog_rules import CATEGORY_KIND
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import edit_log, transactions
from michelito.web import links as links_view
from michelito.web.review_schemas import ExchangeAnswerBody, ExchangeAnswerOut

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]


def register(app: FastAPI, connection: Connection, load_flow: LoadFlow) -> None:
    @app.post("/api/review/unusual_income/{fingerprint}/exchange")
    def post_exchange_answer(fingerprint: str, body: ExchangeAnswerBody) -> ExchangeAnswerOut:
        """Marks an income as a currency exchange: paired with `with_fingerprint` or alone.
        404 for an unknown transaction, 422 when it no longer counts as income or the pair
        does not form an exchange, 409 when the other leg is already linked."""
        with connection() as conn:
            flow = load_flow(conn)
            by_fp = {m.fingerprint: m for m in flow}
            target = _find(by_fp, fingerprint)
            if target.kind != "income" or target.amount >= 0:
                raise HTTPException(422, t("web.review.not_income"))
            if body.with_fingerprint is None:
                log_id = _alone(conn, target)
                return ExchangeAnswerOut(fingerprint=fingerprint, exchange_id=None, log_id=log_id)
            other = _find(by_fp, body.with_fingerprint)
            made, log_id = _paired(conn, flow, target, other)
        return ExchangeAnswerOut(fingerprint=fingerprint, exchange_id=made, log_id=log_id)


def _find(by_fp: dict[str, Movement], fingerprint: str) -> Movement:
    found = by_fp.get(fingerprint)
    if found is None:
        raise HTTPException(404, t("web.unknown_transaction"))
    return found


def _paired(
    conn: sqlite3.Connection, flow: Sequence[Movement], target: Movement, other: Movement
) -> tuple[int, int | None]:
    """The exchange of the two legs, checked like `POST /api/exchanges` does."""
    ctx = links_view.context(
        flow,
        links.load(conn),
        account_data.account_infos(conn),
        rates.load(conn),
        suggest=False,
    )
    legs = [target, other]
    try:
        links_view.check_legs(ctx, legs)
        with (
            conn,
            changelog.track(conn, "exchange", "link", "0", edit_log.subject(target)) as draft,
        ):
            made = links.create_exchange(conn, [m.fingerprint for m in legs])
            draft.target = str(made)
    except links.AlreadyLinked as exc:
        raise HTTPException(409, str(exc)) from None
    except sqlite3.IntegrityError:  # another tab linked it at the same time
        raise HTTPException(409, t("web.already_linked")) from None
    except links.LinkError as exc:
        raise HTTPException(422, str(exc)) from None
    return made, draft.entry_id


def _alone(conn: sqlite3.Connection, target: Movement) -> int | None:
    """The currency-exchange category on this transaction only, logged as a category edit."""
    found = catalog.load(conn).by_ref(categories.CURRENCY_EXCHANGE)
    if found is None:  # the catalog always has its system categories
        raise HTTPException(500, t("web.unknown_category"))
    fp = target.fingerprint
    with (
        conn,
        changelog.track(
            conn,
            CATEGORY_KIND,
            "transaction",
            fp,
            edit_log.subject(target),
            before=target.category,
            after=found.name,
            merchant=target.merchant,
            fingerprints=[fp],
        ) as draft,
    ):
        transactions.apply_edit(conn, target, found.id, None, "transaction")
    return draft.entry_id
