"""The connector's tool table: arguments become the route's query; the voucher tool's schema
and argument checks."""

from typing import Any

import pytest

from michelito.hosted import mcp_tools, mcp_voucher_tool
from michelito.hosted.mcp_tools import ToolInputError

CHECKING = "ficticio:checking:777-0"


def test_list_transactions_pages_by_default() -> None:
    tool = mcp_tools.BY_NAME["list_transactions"]
    checked = mcp_tools.check_arguments(tool, {"from": "2026-01", "to": "2026-03"})
    path, query = mcp_tools.request_of(tool, checked)
    assert path == "/api/transactions"
    assert query == {"from": "2026-01", "to": "2026-03", "limit": "200"}


def test_a_given_limit_wins_over_the_default() -> None:
    tool = mcp_tools.BY_NAME["list_transactions"]
    checked = mcp_tools.check_arguments(tool, {"month": "2026-01", "limit": 50, "offset": 100})
    _, query = mcp_tools.request_of(tool, checked)
    assert query == {"month": "2026-01", "limit": "50", "offset": "100"}


def test_list_transactions_schema_offers_range_and_paging() -> None:
    props = mcp_tools.BY_NAME["list_transactions"].schema()["properties"]
    assert {"month", "from", "to", "limit", "offset"} <= set(props)
    assert props["limit"]["maximum"] == 500


def test_billing_requires_the_account() -> None:
    schema = mcp_tools.BY_NAME["get_account_billing"].schema()
    assert schema["required"] == ["account"]
    assert {"from", "to"} <= set(schema["properties"])


# Transfer vouchers.


def _item(**fields: Any) -> dict[str, Any]:
    return {
        "mode": "in",
        "account": CHECKING,
        "day": "2026-03-04",
        "amount_cents": 250000,
        "currency": "DOP",
        "counterparty": "Ana Ficticia",
        "reference": "TRF-5821",
        "concept": "Beach trip share",
        **fields,
    }


def _fields(schema: Any) -> list[tuple[str, dict[str, Any]]]:
    """Every property in a schema, nested, with its own schema."""
    if not isinstance(schema, dict):
        return []
    found = []
    for name, value in schema.get("properties", {}).items():
        found += [(name, value), *_fields(value)]
    return found + _fields(schema.get("items"))


def test_tool_is_listed_without_image_fields() -> None:
    descriptor = mcp_voucher_tool.descriptor()
    assert descriptor["name"] == mcp_voucher_tool.NAME == "import_transfer_vouchers"
    item = descriptor["inputSchema"]["properties"]["vouchers"]["items"]
    assert set(item["properties"]) == {
        "mode",
        "account",
        "to_account",
        "day",
        "amount_cents",
        "currency",
        "counterparty",
        "reference",
        "concept",
        "contact_id",
        "group_id",
        "reason",
    }
    for name, field in _fields(descriptor["inputSchema"]):
        assert not any(word in name for word in ("image", "file", "data", "content")), name
        assert field["type"] in ("string", "integer", "array", "object"), name
        assert not {"contentEncoding", "contentMediaType", "format"} & set(field), name
        if field["type"] == "string":
            assert "maxLength" in field or "enum" in field or "pattern" in field, name


def test_arguments_become_voucher_dicts() -> None:
    title, explanation, found = mcp_voucher_tool.vouchers_of(
        {"title": "Comprobante", "vouchers": [_item(reason="Ana's share")]}
    )
    assert (title, explanation) == ("Comprobante", "")
    (item,) = found
    change = mcp_voucher_tool.change_of(item, CHECKING, None)
    assert change.reason == "Ana's share"
    assert change.plan.note == "Beach trip share"  # the concept is the note
    assert change.plan.reference == "TRF-5821"


@pytest.mark.parametrize(
    ("arguments", "message"),
    [
        ({"title": "x", "vouchers": [_item()], "image": "data:"}, "unknown argument image"),
        ({"title": "x", "vouchers": [_item(image="aGk=")]}, "vouchers[0]: unknown field image"),
        ({"title": "x", "vouchers": [_item(note="x")]}, "vouchers[0]: unknown field note"),
        ({"title": "x", "vouchers": [_item(mode="card")]}, "vouchers[0].mode"),
        ({"title": "x", "vouchers": [_item(amount_cents=0)]}, "vouchers[0].amount_cents"),
        ({"title": "x", "vouchers": [_item(), _item(day="03/04")]}, "vouchers[1].day"),
        ({"title": "x", "vouchers": []}, "vouchers must have 1 to 20"),
        ({"title": " ", "vouchers": [_item()]}, "title"),
        ({"title": "x", "vouchers": [_item(reason="x" * 301)]}, "vouchers[0].reason"),
        ("nope", "arguments must be an object"),
    ],
)
def test_bad_arguments_are_refused(arguments: Any, message: str) -> None:
    with pytest.raises(ToolInputError) as refused:
        mcp_voucher_tool.vouchers_of(arguments)
    assert str(refused.value).startswith(message)
    assert "card" not in str(refused.value) and "aGk=" not in str(refused.value)  # no values
