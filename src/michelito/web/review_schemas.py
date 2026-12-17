"""JSON models of "To review" (money in whole cents, ISO dates)."""

from __future__ import annotations

from pydantic import BaseModel, Field, StrictBool

from michelito.analysis.review import Kind, NearRow
from michelito.analysis.vouchers import Mode
from michelito.web.review import ReviewView
from michelito.web.schemas import LinkedTxOut, _cents, to_cents


class NearRowOut(BaseModel):
    """Unconfirmed: a statement row that is probably the provisional with another amount;
    `difference_cents` is the row's amount minus the provisional's (signed)."""

    fingerprint: str
    day: str
    description: str
    amount_cents: int
    currency: str
    difference_cents: int

    @classmethod
    def of(cls, row: NearRow) -> NearRowOut:
        return cls(
            fingerprint=row.fingerprint,
            day=row.day.isoformat(),
            description=row.description,
            amount_cents=row.amount_cents,
            currency=row.currency,
            difference_cents=row.difference_cents,
        )


class ReviewItemOut(BaseModel):
    kind: Kind
    fingerprint: str
    day: str
    month: str
    merchant: str
    description: str
    account_label: str
    amount_cents: int  # in the original currency, positive
    currency: str
    amount_dop_cents: int | None  # None: US$ with no rate
    reason: str
    reviewed: bool
    investment_id: int | None = None  # possible contribution or return: the proposed investment
    category_id: int | None = None  # possible rule: the proposed category
    # Possible rule for every branch of a brand (scope "brand"); null: for the merchant.
    brand: str | None = None
    reserve_id: int | None = None  # possible reserve: the proposed reserve
    group_id: int | None = None  # possible payment: the group
    contact_id: int | None = None  # possible payment: who pays (null: unattributed)
    payment_id: int | None = None  # possible payment: the unlinked payment it reconciles
    payment_ids: list[int] = Field(default_factory=list)  # possible cover: all its payments
    provisional: bool = False  # still provisional (from a bank alert): "Reversed" applies
    receipt_id: int | None = None  # possible receipt: the merchant receipt proposed for it
    plan_id: int | None = None  # installment off script: the plan it looks like
    installment_number: int | None = None  # ... and the installment it would be (if any)
    loan_id: int | None = None  # loan difference: the loan whose statement disagrees
    # Unusual income: the outgoing transaction in the other currency that makes it look like a
    # currency exchange, and the RD$ per US$ the two imply (4 decimals).
    exchange_with: LinkedTxOut | None = None
    exchange_rate: str | None = None
    # Unconfirmed: the transfer voucher's mode; null for a bank alert or another kind.
    voucher_mode: Mode | None = None
    # Unconfirmed: the statement rows that are probably it ("it is this one"), best first.
    near: list[NearRowOut] = Field(default_factory=list)
    # Possible reversal: the later charge of the same merchant with another amount.
    other_fingerprint: str | None = None

    @classmethod
    def of(cls, view: ReviewView) -> ReviewItemOut:
        item, pair = view.item, view.exchange_pair
        return cls(
            kind=item.kind,
            fingerprint=item.fingerprint,
            day=item.day.isoformat(),
            month=item.day.strftime("%Y-%m"),
            merchant=item.merchant,
            description=item.description,
            account_label=view.account_label,
            amount_cents=to_cents(item.amount),
            currency=item.currency,
            amount_dop_cents=_cents(item.amount_dop),
            reason=item.reason,
            reviewed=item.reviewed,
            investment_id=item.investment_id,
            category_id=item.category_id,
            brand=item.brand,
            reserve_id=item.reserve_id,
            group_id=item.group_id,
            contact_id=item.contact_id,
            payment_id=item.payment_id,
            payment_ids=list(item.payment_ids),
            provisional=item.provisional,
            receipt_id=item.receipt_id,
            plan_id=item.plan_id,
            installment_number=item.installment_number,
            loan_id=item.loan_id,
            exchange_with=None if pair is None else LinkedTxOut.of(pair.leg),
            exchange_rate=None if pair is None else str(pair.rate),
            voucher_mode=item.voucher_mode,
            near=[NearRowOut.of(row) for row in item.near],
            other_fingerprint=item.other_fingerprint,
        )


class ReviewBody(BaseModel):
    reviewed: StrictBool


class ReviewMarkOut(BaseModel):
    kind: Kind
    fingerprint: str
    reviewed: bool


class ExchangeAnswerBody(BaseModel):
    """ "It is a currency exchange": the other leg to pair it with (usually the item's
    `exchange_with`); null when there is none (the transaction alone becomes a currency
    exchange)."""

    with_fingerprint: str | None = Field(default=None, max_length=200)


class ExchangeAnswerOut(BaseModel):
    fingerprint: str
    exchange_id: int | None  # the exchange made with the other leg (null: no pair)
    log_id: int | None  # the change-log entry: `POST /api/log/{id}/undo` undoes it
