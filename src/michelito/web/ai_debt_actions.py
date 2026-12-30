"""What an AI can record of loans, purchases in installments, recurring payments and currency
exchanges (see `web.ai_route_actions`)."""

from __future__ import annotations

from datetime import date
from typing import Any

from michelito.web import (
    home_routes,
    installment_routes,
    loan_routes,
    recurring_schemas,
    review_schemas,
    schemas,
)
from michelito.web.ai_action import Action, Wait, deletes
from michelito.web.ai_route_actions import MonthKey, Ref, Segment, not_there, route_action

LOANS = "loans"
INSTALLMENTS = "installments"
RECURRING = "recurring"
EXCHANGES = "exchanges"

LOAN = Ref("loan_id", "loan", "/api/loans")
PLAN = Ref("plan_id", "plan", "/api/installments")
_LOAN = "/api/loans/{loan_id}"
_PLAN = "/api/installments/{plan_id}"
_EXCHANGE = "/api/exchanges/{exchange_id}"
_RATE = {"rate_bp": "yearly rate in hundredths of a percent: 1250 is 12.50%"}
_OWNERS = (
    Ref("group_id", "group", "/api/shared", "groups", required=False),
    Ref("contact_id", "person", "/api/shared/contacts", "contacts", required=False),
)


def _legs(args: Any) -> int:
    return len(args.fingerprints)


def _closing(args: Any) -> Wait | None:
    return "closes_debt" if args.closed else None


LOAN_ACTIONS: tuple[Action, ...] = (
    route_action(
        "create_loan",
        LOANS,
        "POST /api/loans",
        "a loan the person owes. installment_cents: the bank's, if it is not the calculated one",
        body=loan_routes.LoanBody,
        hints={**_RATE, "term": "months", "charge_cents": "fixed charge in every installment"},
        before=not_there("/api/loans", "", "name", "currency"),
    ),
    route_action(
        "update_loan",
        LOANS,
        f"PATCH {_LOAN}",
        "correct the loan's data",
        body=loan_routes.EditBody,
        refs=(LOAN,),
        clear=("installment_cents",),
        hints={"has_payout": "its money reached one of the person's accounts"},
    ),
    route_action(
        "delete_loan", LOANS, f"DELETE {_LOAN}", "delete the loan", refs=(LOAN,), waits=deletes
    ),
    route_action(
        "set_loan_balance",
        LOANS,
        f"PUT {_LOAN}/balances/{{day}}",
        "what the bank says is owed on that day",
        body=loan_routes.BalanceBody,
        refs=(LOAN,),
        path={"day": date},
    ),
    route_action(
        "delete_loan_balance",
        LOANS,
        f"DELETE {_LOAN}/balances/{{day}}",
        "delete that day's balance",
        refs=(LOAN,),
        path={"day": date},
        waits=deletes,
    ),
    route_action(
        "set_loan_rate",
        LOANS,
        f"PUT {_LOAN}/rates/{{effective}}",
        "the rate changed from that day",
        body=loan_routes.RateBody,
        refs=(LOAN,),
        path={"effective": date},
        hints=_RATE,
    ),
    route_action(
        "delete_loan_rate",
        LOANS,
        f"DELETE {_LOAN}/rates/{{effective}}",
        "delete that change of rate",
        refs=(LOAN,),
        path={"effective": date},
        waits=deletes,
    ),
    route_action(
        "set_loan_installment",
        LOANS,
        f"PUT {_LOAN}/installments/{{effective}}",
        "the installment changed from that day",
        body=loan_routes.InstallmentBody,
        refs=(LOAN,),
        path={"effective": date},
    ),
    route_action(
        "delete_loan_installment",
        LOANS,
        f"DELETE {_LOAN}/installments/{{effective}}",
        "delete that change of installment",
        refs=(LOAN,),
        path={"effective": date},
        waits=deletes,
    ),
    route_action(
        "link_loan_payment",
        LOANS,
        f"PUT {_LOAN}/transactions/{{fingerprint}}",
        "that transaction is a payment of the loan",
        refs=(LOAN,),
        path={"fingerprint": Segment},
    ),
    route_action(
        "unlink_loan_payment",
        LOANS,
        f"DELETE {_LOAN}/transactions/{{fingerprint}}",
        "that transaction is not a payment of the loan",
        refs=(LOAN,),
        path={"fingerprint": Segment},
    ),
)

INSTALLMENT_ACTIONS: tuple[Action, ...] = (
    route_action(
        "create_plan",
        INSTALLMENTS,
        "POST /api/installments",
        "a purchase paid in installments, from one of its charges. If someone else pays it: "
        "contact_id, person (existing) or new_person, and the Shared group to use",
        body=installment_routes.PlanBody,
        refs=_OWNERS,
        hints={
            "count": "how many installments",
            "number": "which one this charge is",
            "earlier": "fingerprints of the earlier charges; by default the ones found",
        },
        units=lambda args: 1 + len(args.earlier or ()),
    ),
    route_action(
        "update_plan",
        INSTALLMENTS,
        f"PATCH {_PLAN}",
        "correct the plan. owner: {contact_id} or {new_person}, or {} for the person themself",
        body=installment_routes.EditBody,
        refs=(PLAN,),
    ),
    route_action(
        "delete_plan",
        INSTALLMENTS,
        f"DELETE {_PLAN}",
        "delete the plan",
        refs=(PLAN,),
        waits=deletes,
    ),
    route_action(
        "link_installment",
        INSTALLMENTS,
        f"PUT {_PLAN}/transactions/{{fingerprint}}",
        "that charge is that installment of the plan",
        body=installment_routes.LinkBody,
        refs=(PLAN,),
        path={"fingerprint": Segment},
    ),
    route_action(
        "unlink_installment",
        INSTALLMENTS,
        f"DELETE {_PLAN}/transactions/{{fingerprint}}",
        "that charge is not of the plan",
        refs=(PLAN,),
        path={"fingerprint": Segment},
    ),
)

RECURRING_ACTIONS: tuple[Action, ...] = (
    route_action(
        "mark_recurring",
        RECURRING,
        "PUT /api/recurring/mark",
        "what a merchant's payments are, by its key in list_recurring. status: confirmed, "
        "dismissed (not recurring) or cancelled; clear it to let Michelito decide",
        body=schemas.MarkBody,
        clear=("status", "installments_left", "group"),
    ),
    route_action(
        "mark_transaction_recurring",
        RECURRING,
        "POST /api/transactions/{fingerprint}/recurring",
        "that transaction's merchant is a recurring payment",
        body=recurring_schemas.TxRecurringBody,
        path={"fingerprint": Segment},
    ),
    route_action(
        "join_recurring",
        RECURRING,
        "POST /api/recurring/join",
        "both merchants are the same recurring payment (keys from list_recurring)",
        body=recurring_schemas.JoinBody,
    ),
    route_action(
        "separate_recurring",
        RECURRING,
        "POST /api/recurring/separate",
        "the merchant is its own recurring payment again",
        body=recurring_schemas.SeparateBody,
    ),
    route_action(
        "mark_card_paid",
        RECURRING,
        "PUT /api/today/cards/{key}/paid",
        "whether the person already paid that card's statement due on due_date (a reminder "
        "only: the payment itself comes with the bank's statement)",
        body=home_routes.PaidBody,
        path={"key": Segment},
        hints={"key": "the account's key, from list_accounts"},
    ),
)

EXCHANGE_ACTIONS: tuple[Action, ...] = (
    route_action(
        "create_exchange",
        EXCHANGES,
        "POST /api/exchanges",
        "those transactions are one currency exchange, at least one in each currency",
        body=schemas.ExchangeBody,
        hints={"agreed_rate": "RD$ per US$"},
        units=_legs,
    ),
    route_action(
        "mark_income_as_exchange",
        EXCHANGES,
        "POST /api/review/unusual_income/{fingerprint}/exchange",
        "that income was a currency exchange, with its other side if it is there",
        body=review_schemas.ExchangeAnswerBody,
        path={"fingerprint": Segment},
    ),
    route_action(
        "add_exchange_legs",
        EXCHANGES,
        f"POST {_EXCHANGE}/legs",
        "add transactions to an exchange",
        body=schemas.LegsBody,
        path={"exchange_id": int},
        hints={"exchange_id": "from get_transaction"},
        units=_legs,
    ),
    route_action(
        "update_exchange",
        EXCHANGES,
        f"PATCH {_EXCHANGE}",
        "the agreed rate, or whether it is complete although something is missing",
        body=schemas.ExchangePatch,
        path={"exchange_id": int},
        clear=("agreed_rate",),
        waits=_closing,
    ),
    route_action(
        "remove_exchange_leg",
        EXCHANGES,
        f"DELETE {_EXCHANGE}/legs/{{fingerprint}}",
        "take a transaction out of the exchange (it is undone if a side is left empty)",
        path={"exchange_id": int, "fingerprint": Segment},
        waits=deletes,
    ),
    route_action(
        "delete_exchange",
        EXCHANGES,
        f"DELETE {_EXCHANGE}",
        "undo the exchange: its transactions go back to their categories",
        path={"exchange_id": int},
        waits=deletes,
    ),
    route_action(
        "set_month_rate",
        EXCHANGES,
        "PUT /api/rates/{month}",
        "the RD$ per US$ to convert that month with, instead of the Central Bank's",
        body=schemas.RateBody,
        path={"month": MonthKey},
        hints={"month": "YYYY-MM", "value": "RD$ per US$"},
    ),
)
