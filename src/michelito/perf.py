"""Where a request's time goes: its trace, made of a few named parts.

The web app starts a `Trace` for each request when its mode has a recorder (the hosted app;
`perf_store.Recorder`) and records it once the answer is ready. Code that may be slow marks its
work with `span(name)`; without a trace (the local board, the CLI, most tests) a span does
nothing. The parts (`PARTS`) overlap on purpose: an internal call's own database opening counts
in `db` and in `internal`. They say how much of the request went to each thing, not a partition.

The trace lives in a context variable, so the threads a request starts with its context
(`run_in_threadpool`, `anyio.to_thread`) add to the same one; adding is guarded by a lock.
Nothing here holds personal data: part names, counts and milliseconds.
"""

from __future__ import annotations

import threading
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

# db: opening an account's database. cash: the cash pass before a request reads anything.
# flow: computing the flow (not a kept one). lock: waiting for another request's flow load of the
# same database. internal: calls to the app's own API in the same process.
PARTS = ("db", "cash", "flow", "lock", "internal")
MS_PER_SECOND = 1000


@dataclass
class Part:
    """A part's time (milliseconds) and how many times it ran in the request."""

    ms: float = 0.0
    n: int = 0


class Trace:
    def __init__(self, clock: Callable[[], float] = time.perf_counter) -> None:
        self.clock = clock
        self.parts = {name: Part() for name in PARTS}
        self.label: str | None = None  # a name for the request more precise than its route
        self._guard = threading.Lock()

    def add(self, name: str, seconds: float) -> None:
        with self._guard:
            part = self.parts[name]
            part.ms += seconds * MS_PER_SECOND
            part.n += 1

    def server_timing(self, total_ms: float) -> str:
        """The `Server-Timing` header: the parts that ran, then the total."""
        with self._guard:
            shown = [
                f'{name};dur={part.ms:.1f};desc="{part.n}x"'
                for name, part in self.parts.items()
                if part.n
            ]
        return ", ".join([*shown, f"total;dur={total_ms:.1f}"])


class Sink(Protocol):
    """Where a finished request's trace goes (`perf_store.Recorder`)."""

    def record(
        self,
        trace: Trace,
        route: str,
        method: str,
        status: int,
        total_ms: float,
        database: Path | None,
    ) -> None: ...


_CURRENT: ContextVar[Trace | None] = ContextVar("michelito_perf_trace", default=None)


def current() -> Trace | None:
    return _CURRENT.get()


@contextmanager
def tracing(clock: Callable[[], float] = time.perf_counter) -> Iterator[Trace]:
    """A new trace for the code in the block (one request)."""
    trace = Trace(clock)
    token = _CURRENT.set(trace)
    try:
        yield trace
    finally:
        _CURRENT.reset(token)


@contextmanager
def span(name: str) -> Iterator[None]:
    """Count the block's time in the part `name` of the current trace, if there is one."""
    if name not in PARTS:
        raise ValueError(f"unknown part {name!r}")
    trace = _CURRENT.get()
    if trace is None:
        yield
        return
    started = trace.clock()
    try:
        yield
    finally:
        trace.add(name, trace.clock() - started)


def label(text: str) -> None:
    """Name the current request more precisely than its route (`mcp:<tool>`)."""
    trace = _CURRENT.get()
    if trace is not None:
        trace.label = text
