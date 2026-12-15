"""Request and response bodies of the transfer voucher API (`web.voucher_routes`)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from michelito.analysis.corrections import NOTE_MAX
from michelito.analysis.vouchers import COUNTERPARTY_MAX
from michelito.migrations_v29 import AMOUNT_MAX_CENTS
from michelito.migrations_v41 import REFERENCE_MAX

DAY_PATTERN = r"^\d{4}-\d{2}-\d{2}$"
KEY_MAX = 80  # `alerts.account_key`
CURRENCY_MAX = 3
# The reference is typed with spaces at times; `vouchers.normalize_reference` removes them and
# enforces REFERENCE_MAX on what is left.
REFERENCE_TYPED_MAX = 2 * REFERENCE_MAX


class VoucherBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["out", "in", "own"]
    account: str = Field(min_length=1, max_length=KEY_MAX)
    to_account: str | None = Field(default=None, max_length=KEY_MAX)
    day: str = Field(pattern=DAY_PATTERN)
    amount_cents: int = Field(ge=1, le=AMOUNT_MAX_CENTS)
    currency: str = Field(min_length=1, max_length=CURRENCY_MAX)
    counterparty: str = Field(default="", max_length=COUNTERPARTY_MAX)
    reference: str | None = Field(default=None, max_length=REFERENCE_TYPED_MAX)
    note: str | None = Field(default=None, max_length=NOTE_MAX)
    category_id: int | None = None
    contact_id: int | None = None
    group_id: int | None = None


class VoucherPatchBody(BaseModel):
    """What an edit changes (absent or null: unchanged; `reference: ""` clears it). The mode is
    not editable: anything else is refused."""

    model_config = ConfigDict(extra="forbid")

    account: str | None = Field(default=None, min_length=1, max_length=KEY_MAX)
    to_account: str | None = Field(default=None, max_length=KEY_MAX)
    day: str | None = Field(default=None, pattern=DAY_PATTERN)
    amount_cents: int | None = Field(default=None, ge=1, le=AMOUNT_MAX_CENTS)
    currency: str | None = Field(default=None, min_length=1, max_length=CURRENCY_MAX)
    counterparty: str | None = Field(default=None, max_length=COUNTERPARTY_MAX)
    reference: str | None = Field(default=None, max_length=REFERENCE_TYPED_MAX)


class VoucherOut(BaseModel):
    fingerprints: list[str]


class VoucherAccountOut(BaseModel):
    key: str
    label: str
    kind: str
    currencies: list[str]


class GroupHintOut(BaseModel):
    """The group a voucher with that person most likely settles (`vouchers.group_hint`)."""

    group_id: int
    name: str
    owed_cents: int
    currency: str
