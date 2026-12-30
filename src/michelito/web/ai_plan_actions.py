"""What an AI can record of cash, the budget and its reserves, investments, categories and tags,
and the details of single transactions (see `web.ai_route_actions`)."""

from __future__ import annotations

from typing import Any

from michelito.web import (
    budget_schemas,
    cash_box_schemas,
    investment_schemas,
    live_routes,
    payday_routes,
    schemas,
    tag_schemas,
    voucher_schemas,
)
from michelito.web.ai_action import Action, Wait, deletes, rules
from michelito.web.ai_debt_actions import LOAN, PLAN
from michelito.web.ai_route_actions import (
    MonthKey,
    Ref,
    Segment,
    not_there,
    nothing_skipped,
    route_action,
)

CASH = "cash"
BUDGET = "budget"
INVESTMENTS = "investments"
LABELS = "labels"
DETAILS = "details"

_CATEGORY = Ref("category_id", "category", "/api/categories")
_MAYBE_CATEGORY = Ref("category_id", "category", "/api/categories", required=False)
_MOVE_TO = Ref("reassign_to", "move_to", "/api/categories", required=False)
_SCHEDULE = Ref("schedule_id", "schedule", "/api/cash-box", "schedules", label="concept")
_RESERVE = Ref("reserve_id", "reserve", "/api/reserves", "items")
_INVESTMENT = Ref("investment_id", "investment", "/api/investments", "investments")
_TAG = Ref("tag_id", "tag", "/api/tags")
_BOX = "/api/cash-box"
_TX = {"fingerprint": Segment}


def _listed(args: Any) -> int:
    return len(args.fingerprints)


def _discards(args: Any) -> Wait | None:
    return "deletes" if args.decision in ("reverse", "discard") else None


def _writes_off(args: Any) -> Wait | None:
    return "closes_debt" if args.written_off else None


def _new_keywords(args: Any) -> Wait | None:
    return "rules" if args.keywords else None


def _patch_category(args: Any) -> Wait | None:
    """Keywords and the kind of a category change every transaction they reach."""
    return "rules" if args.keywords is not None or args.kind is not None else None


CASH_ACTIONS: tuple[Action, ...] = (
    route_action(
        "withdrawal_to_cash",
        CASH,
        f"PUT {_BOX}/stored/{{fingerprint}}",
        "that withdrawal went to the person's cash: it is not an expense",
        path=_TX,
    ),
    route_action(
        "withdrawal_spent",
        CASH,
        f"DELETE {_BOX}/stored/{{fingerprint}}",
        "that withdrawal was spent directly: an expense again",
        path=_TX,
    ),
    route_action(
        "deposit_from_cash",
        CASH,
        f"PUT {_BOX}/deposits/{{fingerprint}}",
        "that bank deposit came from the person's cash: it is not income. currency and "
        "amount_cents only if it left the cash in another currency",
        body=cash_box_schemas.DepositBody,
        path=_TX,
    ),
    route_action(
        "deposit_not_from_cash",
        CASH,
        f"DELETE {_BOX}/deposits/{{fingerprint}}",
        "that deposit did not come from the cash",
        path=_TX,
    ),
    route_action(
        "update_cash_entry",
        CASH,
        f"PUT {_BOX}/entries/{{entry_id}}",
        "correct a cash entry: give its day, amount and currency even if they stay the same",
        body=cash_box_schemas.EntryPatch,
        refs=(_MAYBE_CATEGORY,),
        path={"entry_id": int},
        clear=("note",),
        hints={"entry_id": "from get_cash_box"},
    ),
    route_action(
        "delete_cash_entry",
        CASH,
        f"DELETE {_BOX}/entries/{{entry_id}}",
        "delete a cash entry",
        path={"entry_id": int},
        waits=deletes,
    ),
    route_action(
        "create_schedule",
        CASH,
        f"POST {_BOX}/schedules",
        "a payment or collection in cash that repeats",
        body=cash_box_schemas.ScheduleBody,
        refs=(_MAYBE_CATEGORY,),
        before=not_there(_BOX, "schedules", "concept", "kind", "currency"),
    ),
    route_action(
        "update_schedule",
        CASH,
        f"PUT {_BOX}/schedules/{{schedule_id}}",
        "change it from its next date: give every field, also the ones that stay the same",
        body=cash_box_schemas.ScheduleBody,
        refs=(_SCHEDULE, _MAYBE_CATEGORY),
        hints={"schedule_id": "schedule is its concept"},
    ),
    route_action(
        "pause_schedule",
        CASH,
        f"PUT {_BOX}/schedules/{{schedule_id}}/paused",
        "pause it or resume it",
        body=cash_box_schemas.PauseBody,
        refs=(_SCHEDULE,),
    ),
    route_action(
        "delete_schedule",
        CASH,
        f"DELETE {_BOX}/schedules/{{schedule_id}}",
        "delete it; its past entries stay",
        refs=(_SCHEDULE,),
        waits=deletes,
    ),
    route_action(
        "answer_scheduled",
        CASH,
        f"POST {_BOX}/occurrences/{{entry_id}}",
        "whether a pending scheduled entry happened: confirm, amount (another amount_cents) or "
        "skip (it did not happen)",
        body=cash_box_schemas.AnswerBody,
        path={"entry_id": int},
        renamed={"answer": "action"},
    ),
    route_action(
        "reconcile_cash",
        CASH,
        f"POST {_BOX}/reconcile",
        "how much cash the person counted now, per currency: the difference is recorded",
        body=cash_box_schemas.ReconcileBody,
        hints={"counts": "[{currency, amount_cents}]"},
    ),
)

BUDGET_ACTIONS: tuple[Action, ...] = (
    route_action(
        "activate_budget",
        BUDGET,
        "POST /api/budget/activate",
        "start the budget: every expense category gets its usual amount",
        waits=rules,
    ),
    route_action(
        "set_cap",
        BUDGET,
        "PUT /api/budget/caps/{category_id}",
        "a category's monthly budget; clear cap_cents for none",
        body=budget_schemas.CapBody,
        refs=(_CATEGORY,),
        clear=("cap_cents",),
    ),
    route_action(
        "answer_usual_changed",
        BUDGET,
        "POST /api/budget/caps/{category_id}/usual",
        "answer the notice that the usual amount changed: accept moves the budget to it",
        body=budget_schemas.WarningBody,
        refs=(_CATEGORY,),
    ),
    route_action(
        "create_reserve",
        BUDGET,
        "POST /api/reserves",
        "set money aside each month for an expense that comes in due_month (YYYY-MM)",
        body=budget_schemas.ReserveBody,
        refs=(_CATEGORY,),
        hints={
            "every_months": "6 or 12; without it, only once",
            "multiple": "several expenses make it up",
            "source": "a suggestion's key, from list_reserves",
        },
        before=not_there("/api/reserves", "items", "name"),
    ),
    route_action(
        "update_reserve",
        BUDGET,
        "PATCH /api/reserves/{reserve_id}",
        "correct it",
        body=budget_schemas.ReservePatch,
        refs=(_RESERVE, _MAYBE_CATEGORY),
        hints={"once": "true: it does not repeat"},
    ),
    route_action(
        "delete_reserve",
        BUDGET,
        "DELETE /api/reserves/{reserve_id}",
        "delete it; its expenses count in their category's budget again",
        refs=(_RESERVE,),
        waits=deletes,
    ),
    route_action(
        "cover_with_reserve",
        BUDGET,
        "POST /api/reserves/{reserve_id}/members",
        "those expenses are what the reserve was for",
        body=budget_schemas.MembersBody,
        refs=(_RESERVE,),
        units=_listed,
        after=nothing_skipped,
    ),
    route_action(
        "uncover_from_reserve",
        BUDGET,
        "DELETE /api/reserves/{reserve_id}/members/{fingerprint}",
        "that expense is not of the reserve",
        refs=(_RESERVE,),
        path=_TX,
    ),
    route_action(
        "dismiss_reserve_suggestion",
        BUDGET,
        "POST /api/reserve-suggestions/dismiss",
        "do not suggest that reserve again (key from list_reserves)",
        body=budget_schemas.DismissBody,
    ),
)

INVESTMENT_ACTIONS: tuple[Action, ...] = (
    route_action(
        "create_investment",
        INVESTMENTS,
        "POST /api/investments",
        "that bank debit is money invested, not spent",
        body=investment_schemas.InvestmentBody,
        hints={"with_whom": "who holds the money"},
    ),
    route_action(
        "update_investment",
        INVESTMENTS,
        "PATCH /api/investments/{investment_id}",
        "its names, or whether the money is given up as lost (written_off)",
        body=investment_schemas.InvestmentPatch,
        refs=(_INVESTMENT,),
        clear=("name", "with_whom"),
        waits=_writes_off,
    ),
    route_action(
        "add_to_investment",
        INVESTMENTS,
        "POST /api/investments/{investment_id}/members",
        "a further contribution (a debit), or money that came back (a credit): return (gain), "
        "capital, or mixed with its capital_cents",
        body=investment_schemas.MemberBody,
        refs=(_INVESTMENT,),
    ),
    route_action(
        "set_credit_role",
        INVESTMENTS,
        "PUT /api/investments/{investment_id}/members/{fingerprint}",
        "what a credit of the investment is: return, capital, or mixed with its capital_cents",
        body=investment_schemas.RoleBody,
        refs=(_INVESTMENT,),
        path=_TX,
    ),
    route_action(
        "remove_from_investment",
        INVESTMENTS,
        "DELETE /api/investments/{investment_id}/members/{fingerprint}",
        "that transaction is not of the investment (deleted with its last contribution)",
        refs=(_INVESTMENT,),
        path=_TX,
        waits=deletes,
    ),
)

LABEL_ACTIONS: tuple[Action, ...] = (
    route_action(
        "create_category",
        LABELS,
        "POST /api/categories",
        "a new category. keywords: words of the bank's descriptions that go to it",
        body=schemas.CategoryBody,
        without=frozenset({"color"}),
        waits=_new_keywords,
    ),
    route_action(
        "update_category",
        LABELS,
        "PATCH /api/categories/{category_id}",
        "rename it, hide it, or change its kind or its keywords (the whole list)",
        body=schemas.CategoryPatch,
        refs=(_CATEGORY,),
        without=frozenset({"color"}),
        waits=_patch_category,
    ),
    route_action(
        "delete_category",
        LABELS,
        "DELETE /api/categories/{category_id}",
        "delete it; what it had goes to the other one",
        refs=(_CATEGORY, _MOVE_TO),
        query=("reassign_to",),
        waits=deletes,
    ),
    route_action(
        "create_tag",
        LABELS,
        "POST /api/tags",
        "a new tag",
        body=tag_schemas.TagBody,
        without=frozenset({"color"}),
    ),
    route_action(
        "update_tag",
        LABELS,
        "PATCH /api/tags/{tag_id}",
        "rename it",
        body=tag_schemas.TagPatch,
        refs=(_TAG,),
        without=frozenset({"color"}),
    ),
    route_action(
        "delete_tag", LABELS, "DELETE /api/tags/{tag_id}", "delete it", refs=(_TAG,), waits=deletes
    ),
    route_action(
        "tag_transactions",
        LABELS,
        "POST /api/tags/{tag_id}/transactions",
        "put the tag on them",
        body=tag_schemas.FingerprintsBody,
        refs=(_TAG,),
        units=_listed,
    ),
    route_action(
        "untag_transactions",
        LABELS,
        "DELETE /api/tags/{tag_id}/transactions",
        "take the tag off them",
        body=tag_schemas.FingerprintsBody,
        refs=(_TAG,),
        units=_listed,
    ),
    route_action(
        "tag_loan",
        LABELS,
        "PUT /api/tags/{tag_id}/loans/{loan_id}",
        "tag a whole loan",
        refs=(_TAG, LOAN),
    ),
    route_action(
        "untag_loan",
        LABELS,
        "DELETE /api/tags/{tag_id}/loans/{loan_id}",
        "take the tag off a loan",
        refs=(_TAG, LOAN),
    ),
    route_action(
        "tag_plan",
        LABELS,
        "PUT /api/tags/{tag_id}/installments/{plan_id}",
        "tag a whole purchase in installments",
        refs=(_TAG, PLAN),
    ),
    route_action(
        "untag_plan",
        LABELS,
        "DELETE /api/tags/{tag_id}/installments/{plan_id}",
        "take the tag off a purchase in installments",
        refs=(_TAG, PLAN),
    ),
    route_action(
        "set_tag_one_off",
        LABELS,
        "POST /api/tags/{tag_id}/one-off",
        "whether every transaction with the tag is a one-off expense",
        body=tag_schemas.OneOffBody,
        refs=(_TAG,),
        waits=rules,
    ),
)

DETAIL_ACTIONS: tuple[Action, ...] = (
    route_action(
        "decide_loose_charge",
        DETAILS,
        "PUT /api/provisional/{fingerprint}",
        "a charge the statement has not brought: keep it, or reverse (it was not charged after "
        "all); clear decision to leave it open",
        body=live_routes.DecisionBody,
        path=_TX,
        clear=("decision",),
        waits=_discards,
    ),
    route_action(
        "match_loose_charge",
        DETAILS,
        "POST /api/provisional/{fingerprint}/link",
        "the statement's row that is that loose charge",
        body=live_routes.LinkBody,
        path=_TX,
        hints={"row": "that transaction's fingerprint"},
    ),
    route_action(
        "update_voucher",
        DETAILS,
        "PUT /api/vouchers/{fingerprint}",
        "correct a transfer voucher",
        body=voucher_schemas.VoucherPatchBody,
        path=_TX,
        hints={"account": "its key, from list_accounts"},
    ),
    route_action(
        "delete_voucher",
        DETAILS,
        "DELETE /api/vouchers/{fingerprint}",
        "delete a transfer voucher",
        path=_TX,
        waits=deletes,
    ),
    route_action(
        "unmatch_voucher",
        DETAILS,
        "POST /api/vouchers/{fingerprint}/unconfirm",
        "the statement's row matched to that voucher is not it",
        path=_TX,
    ),
    route_action(
        "link_receipt",
        DETAILS,
        "PUT /api/receipts/{receipt_id}/transactions/{fingerprint}",
        "that store receipt is of that transaction",
        path={"receipt_id": int, **_TX},
        hints={"receipt_id": "from get_transaction or get_review_items"},
    ),
    route_action(
        "unlink_receipt",
        DETAILS,
        "DELETE /api/receipts/{receipt_id}/transactions/{fingerprint}",
        "that store receipt is not of that transaction",
        path={"receipt_id": int, **_TX},
    ),
    route_action(
        "set_salary",
        DETAILS,
        "PUT /api/transactions/{fingerprint}/salary",
        "whether that income is the person's salary; clear is_salary to let Michelito decide",
        body=payday_routes.SalaryBody,
        path=_TX,
        clear=("is_salary",),
    ),
    route_action(
        "dismiss_one_off_suggestion",
        DETAILS,
        "PUT /api/one-off-suggestions/{fingerprint}",
        "dismissed true: do not suggest again that it is a one-off expense",
        body=schemas.DismissBody,
        path=_TX,
    ),
    route_action(
        "delete_month_reading",
        DETAILS,
        "DELETE /api/insights/{month}",
        "delete the saved analysis of that month",
        path={"month": MonthKey},
        waits=deletes,
    ),
)
