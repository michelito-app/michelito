"""The expensive parts of the flow (`spending.load_all`), kept between loads of a database.

Reading the flow's rows takes a few milliseconds; classifying them takes most of the load, and
a save almost never changes what decides it. So each load reads everything again and hands each
expensive step (`FlowParts.get`) *all* that step depends on: a kept value is given back only
when those inputs are equal to the ones that made it. There is nothing to invalidate and nothing
to forget to invalidate: a changed row, correction or category is another input, whoever wrote
it and however recently (unlike `web.flow_cache`, which goes by the file and cannot keep one
just written).

What a step must respect: its `compute` is a pure function of the inputs given (it reads no
database), and its value is never changed afterwards (several requests share it).

It holds a person's rows, in memory only: `web.flow_cache.FlowCache` owns them, one per
database, and drops them with the loaded flow.
"""

from __future__ import annotations

import threading
from collections.abc import Callable
from typing import TypeVar

# States of each step kept: the current one and the one before, so an action tried on a copy
# (`web.ai_records.rehearse`) and then done for real, or done and undone, computes it once.
KEPT = 2

Value = TypeVar("Value")


class FlowParts:
    """The last `KEPT` values of each step. Safe to call from several threads: the requests that
    follow a save at once wait for one computation instead of each doing its own."""

    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._kept: dict[str, list[tuple[object, object]]] = {}  # newest first

    def get(self, step: str, inputs: object, compute: Callable[[], Value]) -> Value:
        """`compute()`, or the value kept for equal `inputs`. `compute` must not call `get`."""
        with self._guard:
            kept = self._kept.setdefault(step, [])
            for index, (known, value) in enumerate(kept):
                if known == inputs:
                    kept.insert(0, kept.pop(index))
                    return value  # type: ignore[return-value]
            made = compute()
            kept.insert(0, (inputs, made))
            del kept[KEPT:]
            return made
