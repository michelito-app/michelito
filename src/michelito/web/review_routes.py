"""Routes of "To review": the month's items, the history and "I already reviewed it"."""

from __future__ import annotations

import sqlite3
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from datetime import date
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query

from michelito.analysis import accounts as account_data
from michelito.analysis import (
    catalog,
    categories,
    changelog,
    changelog_rules,
    installment_match,
    installment_store,
    ledger_store,
    links,
    live_near,
    live_store,
    loan_review,
    loan_store,
    rates,
    receipt_match,
    receipt_store,
    reversible,
    review_marks,
    vouchers,
)
from michelito.analysis import one_off_dismissals as dismissals
from michelito.analysis import recurring_marks as marks
from michelito.analysis.report import money
from michelito.analysis.review import Kind
from michelito.analysis.spending import Movement
from michelito.i18n import t
from michelito.web import budget as budget_view
from michelito.web import (
    edit_log,
    installment_routes,
    log_routes,
    receipt_routes,
    review_exchange,
    summary,
)
from michelito.web import review as review_view
from michelito.web.budget_routes import load_inputs
from michelito.web.review_schemas import ReviewBody, ReviewItemOut, ReviewMarkOut

_MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"

Connection = Callable[[], AbstractContextManager[sqlite3.Connection]]
LoadFlow = Callable[[sqlite3.Connection], Sequence[Movement]]
ParseAccounts = Callable[[str | None, Sequence[account_data.AccountInfo]], frozenset[str] | None]


def register(
    app: FastAPI, connection: Connection, load_flow: LoadFlow, parse_accounts: ParseAccounts
) -> None:
    def context(
        conn: sqlite3.Connection, flow: Sequence[Movement], accounts: str | None
    ) -> review_view.Context:
        infos = account_data.account_infos(conn)
        known = catalog.load(conn)
        linked = links.load(conn)
        rules = [
            (s, found.name)
            for s in log_routes.rule_suggestions(conn, flow)
            if (found := known.by_id(s.category_id)) is not None
        ]
        return review_view.Context(
            flow=flow,
            accounts=infos,
            rates=rates.load(conn),
            marks=marks.load_for(conn, flow),
            unions=marks.load_unions(conn),
            reviewed=review_marks.load(conn),
            dismissed=dismissals.load(conn),
            selected=parse_accounts(accounts, infos),
            links=linked,
            rules=rules,
            **_near(conn),
            # Link suggestions do not depend on today's date (only on the due dates).
            reserve_hints=budget_view.link_hints(
                load_inputs(conn, flow, date.today(), with_marks=True), linked.fingerprints
            ),
            book=ledger_store.load(conn),
            unmatched=live_store.unmatched(conn),
            decisions=live_store.decisions(conn),
            unreversible=reversible.unreversible(conn, flow),
            reversals=live_store.reversals(conn),
            receipts=_receipt_proposals(conn, flow),
            vouchers={mark: tag.mode for mark, tag in vouchers.tags(conn).items()},
            **_installments(conn, flow),
            **_loans(conn, flow),
        )

    @app.get("/api/review")
    def get_review(
        month: Annotated[str, Query(pattern=_MONTH_PATTERN)],
        accounts: Annotated[str | None, Query(max_length=2000)] = None,
        reviewed: bool = False,
    ) -> list[ReviewItemOut]:
        """The month's items to review; with `reviewed=true` also the ones already reviewed."""
        with connection() as conn:
            flow = load_flow(conn)
            views = review_view.month_items(context(conn, flow, accounts), month)
        return [ReviewItemOut.of(v) for v in views if reviewed or not v.item.reviewed]

    review_exchange.register(app, connection, load_flow)

    @app.get("/api/review/history")
    def get_review_history(
        accounts: Annotated[str | None, Query(max_length=2000)] = None,
        kind: Kind | None = None,
    ) -> list[ReviewItemOut]:
        """Pending and reviewed items of the latest months with data, most recent first."""
        with connection() as conn:
            flow = load_flow(conn)
            ctx = context(conn, flow, accounts)
            options = summary.month_options(flow, ctx.accounts, ctx.selected)
            months = [o.month for o in options[: review_view.HISTORY_MONTHS]]
            views = review_view.history(ctx, months, kind)
        return [ReviewItemOut.of(v) for v in views]

    @app.put("/api/review/{kind}/{fingerprint}")
    def put_review(kind: Kind, fingerprint: str, body: ReviewBody) -> ReviewMarkOut:
        """Marks "I already reviewed it" (or undoes it). On a one-off it is "Not a one-off"; on a
        possible rule, "Dismiss" (forever: that category is not proposed for the merchant
        again). It goes into the change log."""
        with connection() as conn:
            flow = load_flow(conn)
            target = next((m for m in flow if m.fingerprint == fingerprint), None)
            if target is None and kind == "unconfirmed":
                # Shadowed by a near statement row (`live_near`): not in the flow, still Keep-able.
                keep_shadowed(conn, fingerprint, body.reviewed)
                return ReviewMarkOut(kind=kind, fingerprint=fingerprint, reviewed=body.reviewed)
            if target is None:
                raise HTTPException(404, t("web.unknown_transaction"))
            if kind == "possible_rule":
                discard_rule(conn, target, body.reviewed, flow)
                return ReviewMarkOut(kind=kind, fingerprint=fingerprint, reviewed=body.reviewed)
            if kind == "installment_off_script":
                # "Reviewed" is "it is not part of the plan" (undone from its history).
                if body.reviewed:
                    refuse_installment(conn, target, flow)
                return ReviewMarkOut(kind=kind, fingerprint=fingerprint, reviewed=body.reviewed)
            if kind == "possible_receipt":
                # "Reviewed" is "it is not this one"; there is nothing to un-review (the
                # refusal is undone from the transaction's history).
                if body.reviewed:
                    refuse_receipt(conn, target, flow)
                return ReviewMarkOut(kind=kind, fingerprint=fingerprint, reviewed=body.reviewed)
            with (
                conn,
                changelog.track(
                    conn,
                    "reviewed",
                    "transaction",
                    fingerprint,
                    edit_log.subject(target),
                    before=t("web.review.reviewed") if not body.reviewed else t("web.to_review"),
                    after=t("web.review.reviewed") if body.reviewed else t("web.to_review"),
                    merchant=target.merchant,
                    fingerprints=[fingerprint],
                ),
            ):
                if kind == "one_off":
                    dismissals.set_dismissed(conn, fingerprint, body.reviewed)
                elif kind in ("unconfirmed", "reversal"):  # "Already reviewed" is "Keep"
                    now = changelog.now().isoformat()
                    live_store.decide(conn, fingerprint, "keep" if body.reviewed else None, now)
                else:
                    review_marks.set_reviewed(conn, fingerprint, kind, body.reviewed)
        return ReviewMarkOut(kind=kind, fingerprint=fingerprint, reviewed=body.reviewed)

    def keep_shadowed(conn: sqlite3.Connection, fingerprint: str, reviewed: bool) -> None:
        """ "Keep" (or forget it) on a provisional a near row shadows, logged like any other."""
        alert = live_near.load(conn).alerts.get(fingerprint)
        if alert is None:
            raise HTTPException(404, t("web.unknown_transaction"))
        with (
            conn,
            changelog.track(
                conn,
                "reviewed",
                "transaction",
                fingerprint,
                alert.merchant,
                before=t("web.review.reviewed") if not reviewed else t("web.to_review"),
                after=t("web.review.reviewed") if reviewed else t("web.to_review"),
                merchant=alert.merchant,
                fingerprints=[fingerprint],
            ),
        ):
            now = changelog.now().isoformat()
            live_store.decide(conn, fingerprint, "keep" if reviewed else None, now)

    def refuse_installment(
        conn: sqlite3.Connection, target: Movement, flow: Sequence[Movement]
    ) -> None:
        """The off-script charge is not part of the plan it looks like (logged, undoable)."""
        found = _installments(conn, flow).get("off_script", {}).get(target.fingerprint)
        if found is None:
            raise HTTPException(404, t("web.installments.unknown"))
        with (
            conn,
            changelog.track(
                conn,
                installment_routes.LOG_KIND,
                "transaction",
                target.fingerprint,
                edit_log.subject(target),
                before=t("web.to_review"),
                after=t("web.installments.none"),
                merchant=target.merchant,
                fingerprints=[target.fingerprint],
            ),
        ):
            installment_store.unlink(
                conn, found[0], target.fingerprint, changelog.now().isoformat()
            )

    def refuse_receipt(
        conn: sqlite3.Connection, target: Movement, flow: Sequence[Movement]
    ) -> None:
        """ "It is not this one": the receipt proposed for the transaction is refused for it
        (logged, undoable); if one candidate is left, it is linked on its own."""
        proposed = _receipt_proposals(conn, flow).get(target.fingerprint)
        receipt = (
            None
            if proposed is None
            else next((r for r in receipt_store.load(conn) if r.id == proposed[0]), None)
        )
        if receipt is None:
            raise HTTPException(404, t("web.receipt.unknown"))
        receipt_routes.decide(conn, receipt, target, False, flow)

    def discard_rule(
        conn: sqlite3.Connection, target: Movement, reviewed: bool, flow: Sequence[Movement]
    ) -> None:
        """Dismisses the rule proposed for the merchant (or, with `reviewed=false`, allows
        proposing all of them again)."""
        merchant = target.merchant
        found = next(
            (s for s in log_routes.rule_suggestions(conn, flow) if s.merchant == merchant), None
        )
        brand = None if found is None else found.brand
        if reviewed and found is None:
            raise HTTPException(404, t("web.review.no_rule"))
        with (
            conn,
            changelog.track(
                conn,
                "reviewed",
                "merchant",
                merchant,
                merchant,
                before=t("web.review.rule_proposed")
                if reviewed
                else t("web.review.rule_discarded"),
                after=t("web.review.rule_discarded") if reviewed else t("web.review.rule_allowed"),
                merchant=merchant,
                fingerprints=() if found is None else found.fingerprints,
            ),
        ):
            if found is not None and reviewed:
                key = merchant if brand is None else changelog_rules.brand_dismissal(brand)
                changelog.dismiss_rule(conn, key, found.category_id)
            elif not reviewed:
                conn.execute("DELETE FROM rule_dismissals WHERE merchant = ?", (merchant,))
                word = categories.brand_word(merchant)
                if word is not None:
                    conn.execute(
                        "DELETE FROM rule_dismissals WHERE merchant = ?",
                        (changelog_rules.brand_dismissal(word),),
                    )


def _receipt_proposals(
    conn: sqlite3.Connection, flow: Sequence[Movement]
) -> dict[str, tuple[int, str]]:
    """Fingerprint -> (receipt id, what the item says), for every transaction a merchant
    receipt with several candidates may be about. A transaction two receipts want shows the
    older receipt first; the other one comes up once that is settled."""
    proposed = receipt_match.proposals(conn, flow)
    if not proposed:
        return {}
    stored = {receipt.id: receipt for receipt in receipt_store.load(conn)}
    found: dict[str, tuple[int, str]] = {}
    for receipt_id in sorted(proposed):
        receipt = stored[receipt_id]
        reason = t(
            "web.review.receipt_reason",
            merchant=receipt.merchant,
            order=receipt.orders[0] if receipt.orders else "",
        )
        for fingerprint in proposed[receipt_id]:
            found.setdefault(fingerprint, (receipt_id, reason))
    return found


def _installments(conn: sqlite3.Connection, flow: Sequence[Movement]) -> dict:
    """The installments linked and the off-script charges, with what each item says."""
    plans = installment_store.load(conn)
    if not plans:
        return {}
    found = installment_match.match(
        [p.terms for p in plans],
        installment_store.charges(flow),
        installment_store.taken(conn),
        installment_store.dismissed(conn),
    )
    names = {p.id: p.name for p in plans}
    return {
        "installments": frozenset(fp for p in plans for fp in p.links.values()),
        "off_script": {
            fp: (
                off.plan_id,
                off.number,
                t(
                    f"web.review.installment_{off.reason}",
                    name=names[off.plan_id],
                    number=off.number,
                ),
            )
            for fp, off in found.off_script.items()
        },
    }


def _loans(conn: sqlite3.Connection, flow: Sequence[Movement]) -> dict:
    """The loans' linked payments and the months whose statement disagrees."""
    loans = loan_store.load(conn)
    if not loans:
        return {}
    by_fp = {m.fingerprint: m for m in flow}
    differences: dict[str, tuple[int, str]] = {}
    for loan in loans:
        paid = [
            loan_review.Payment(fp, by_fp[fp].day, loan_store.payment_amount(by_fp[fp]))
            for fp in loan.links
            if fp in by_fp
        ]
        found = loan_review.differences(
            loan.contract,
            loan.rates,
            loan.anchors,
            loan.statement_lines,
            paid,
            loan.installments,
        )
        for difference in found:
            if not difference.fingerprints:
                continue
            reason = t(
                f"web.review.loan_{difference.kind}",
                name=loan.name,
                expected=money(difference.expected, loan.currency),
                found=money(difference.found, loan.currency),
            )
            differences.setdefault(difference.fingerprints[0], (loan.id, reason))
    return {
        "loans": frozenset(fp for loan in loans for fp in loan.links),
        "loan_differences": differences,
    }


def _near(conn: sqlite3.Connection) -> dict:
    """The near rows of the unmatched provisionals and the shadowed ones (out of the flow)."""
    found = live_near.load(conn)
    if not found.rows:
        return {}
    hidden = [p for p in live_store.load(conn).provisionals if p.fingerprint in found.shadows]
    return {"near": found.rows, "shadowed": hidden}
