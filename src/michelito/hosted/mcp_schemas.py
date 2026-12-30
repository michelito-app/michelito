"""JSON schemas of the connector's tools, from the pydantic models that check their arguments
(pure).

Only what every AI takes: no `$ref`, `anyOf` or `null` (Gemini refuses them). A field that may be
null shows its other type; emptying it is said with the action's own `clear`.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

from pydantic import BaseModel

_KEPT = (
    "type",
    "enum",
    "pattern",
    "minimum",
    "maximum",
    "minLength",
    "maxLength",
    "minItems",
    "maxItems",
)
_DAY = {"type": "string", "pattern": r"^\d{4}-\d{2}-\d{2}$", "description": "YYYY-MM-DD"}


def plain(schema: Mapping[str, Any], defs: Mapping[str, Any]) -> dict[str, Any]:
    if "$ref" in schema:
        return plain(defs[schema["$ref"].rsplit("/", 1)[1]], defs)
    if "anyOf" in schema:
        options = [o for o in schema["anyOf"] if o.get("type") != "null"]
        # A decimal is a number or its text: the number.
        numbers = [o for o in options if o.get("type") == "number"]
        return plain((numbers or options)[0], defs)
    if schema.get("format") == "date":
        return dict(_DAY)
    found = {key: schema[key] for key in _KEPT if key in schema}
    if "const" in schema:
        found["enum"] = [schema["const"]]
    if found.get("type") == "integer" and "exclusiveMinimum" in schema:
        found["minimum"] = int(schema["exclusiveMinimum"]) + 1
    if "items" in schema:
        found["items"] = plain(schema["items"], defs)
    if schema.get("type") == "object":
        properties = schema.get("properties", {})
        found["properties"] = {k: plain(v, defs) for k, v in properties.items()}
        if schema.get("required"):
            found["required"] = list(schema["required"])
        found["additionalProperties"] = False
    return found


def fields_of(body: type[BaseModel]) -> dict[str, dict[str, Any]]:
    schema = body.model_json_schema()
    defs = schema.get("$defs", {})
    return {k: plain(v, defs) for k, v in schema.get("properties", {}).items()}


def _joined(name: str, one: dict[str, Any], other: dict[str, Any]) -> dict[str, Any]:
    """A field two actions of a tool take: what holds for both (each checks its own limits)."""
    if one == other:
        return one
    if one.get("type") != other.get("type"):
        raise ValueError(f"{name}: two actions of a tool give it different types")
    both = {k: v for k, v in one.items() if other.get(k) == v}
    if "enum" in one and "enum" in other:
        both["enum"] = list(dict.fromkeys([*one["enum"], *other["enum"]]))
    if "items" in one and "items" in other:
        both["items"] = _joined(name, one["items"], other["items"])
    return both


def merged(bodies: Iterable[type[BaseModel]]) -> dict[str, dict[str, Any]]:
    """Every field any of the actions takes (a tool lists them once for all its actions)."""
    found: dict[str, dict[str, Any]] = {}
    for body in bodies:
        for name, schema in fields_of(body).items():
            found[name] = _joined(name, found[name], schema) if name in found else schema
    return found


def _unknown(schema: Mapping[str, Any], value: Any, place: str) -> str | None:
    if isinstance(value, list) and "items" in schema:
        for index, item in enumerate(value):
            if found := _unknown(schema["items"], item, f"{place}[{index}]"):
                return found
    if isinstance(value, dict) and "properties" in schema:
        for name, item in value.items():
            inner = schema["properties"].get(name)
            if inner is None:
                return f"{place}.{name}"
            if found := _unknown(inner, item, f"{place}.{name}"):
                return found
    return None


def unknown_field(body: type[BaseModel], given: Mapping[str, Any]) -> str | None:
    """The first field inside a field that its model does not have (the web's own models drop
    them; what an AI misspells must not be lost in silence)."""
    for name, schema in fields_of(body).items():
        if name in given and (found := _unknown(schema, given[name], name)):
            return found
    return None
