"""One AI recording, or answer to a proposal, at a time per account.

Two equal requests at once (or a retry) must not both find that nothing is repeated, and nothing
an AI records may slip in between checking what the person approved and doing it."""

from __future__ import annotations

import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from weakref import WeakValueDictionary

import anyio

from michelito.web.workspace import CURRENT

WAIT_SECONDS = 60.0
_POLL_SECONDS = 0.05
_turns: WeakValueDictionary[str, threading.Lock] = WeakValueDictionary()


@asynccontextmanager
async def one_at_a_time() -> AsyncIterator[bool]:
    """Wait for this account's turn; False if the one before did not end in time. It waits
    without holding a thread, which the one before may need."""
    workspace = CURRENT.get()
    if workspace is None:  # no database: the route answers that itself
        yield True
        return
    lock = _turns.setdefault(str(workspace.database), threading.Lock())
    deadline = anyio.current_time() + WAIT_SECONDS
    while not lock.acquire(blocking=False):
        if anyio.current_time() > deadline:
            yield False
            return
        await anyio.sleep(_POLL_SECONDS)
    try:
        yield True
    finally:
        lock.release()
