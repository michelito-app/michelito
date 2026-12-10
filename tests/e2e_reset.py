"""The e2e test server's reset route (`tests.e2e_server`, made-up data only).

`POST /e2e/reset` rebuilds the database, so a spec starts from the same state whatever ran before
it (the Playwright fixture in `frontend/e2e/fixtures.ts` calls it before each spec file, and the
live and receipts specs before each test). It waits for the requests still in flight (a page the
previous spec left loading) and holds new ones until the database is whole again: deleting the
file under them gave `disk I/O error`, and a request in between created an empty one.

It exists only in this server; the board never has it.
"""

from __future__ import annotations

import threading
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from starlette.concurrency import run_in_threadpool

RESET_PATH = "/e2e/reset"


def register(app: FastAPI, path: Path, build: Callable[[Path], None]) -> None:
    """Add the reset route: it deletes `path` (and its journal files) and calls `build(path)`."""
    gate = _Gate()

    @app.middleware("http")
    async def through_gate(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.url.path == RESET_PATH:
            return await call_next(request)
        await run_in_threadpool(gate.enter)
        try:
            return await call_next(request)
        finally:
            gate.leave()

    @app.post(RESET_PATH)
    def post_reset() -> dict[str, str]:
        with gate.alone():
            for leftover in path.parent.glob(f"{path.name}*"):
                leftover.unlink()
            build(path)
        return {"status": "ok"}


class _Gate:
    """Requests share the database; a reset has it alone (requests wait, with threads, since the
    test client may run each request on an event loop of its own)."""

    def __init__(self) -> None:
        self._changed = threading.Condition()
        self._inside = 0
        self._resetting = False

    def enter(self) -> None:
        with self._changed:
            self._changed.wait_for(lambda: not self._resetting)
            self._inside += 1

    def leave(self) -> None:
        with self._changed:
            self._inside -= 1
            self._changed.notify_all()

    @contextmanager
    def alone(self) -> Iterator[None]:
        with self._changed:
            self._changed.wait_for(lambda: not self._resetting)
            self._resetting = True
            self._changed.wait_for(lambda: self._inside == 0)
        try:
            yield
        finally:
            with self._changed:
                self._resetting = False
                self._changed.notify_all()
