"""The request's trace: parts, label and the `Server-Timing` header."""

from __future__ import annotations

import threading

from michelito import perf


def test_a_span_without_a_trace_does_nothing() -> None:
    with perf.span("db"):
        pass
    assert perf.current() is None


def test_spans_add_up_time_and_count_per_part() -> None:
    clock = iter([1.0, 1.25, 2.0, 2.5])
    with perf.tracing(clock=lambda: next(clock)) as trace:
        with perf.span("db"):
            pass
        with perf.span("db"):
            pass
    assert trace.parts["db"].ms == 750
    assert trace.parts["db"].n == 2
    assert trace.parts["flow"].n == 0


def test_a_thread_started_inside_the_request_adds_to_the_same_trace() -> None:
    import contextvars

    with perf.tracing() as trace:
        context = contextvars.copy_context()

        def work() -> None:
            with perf.span("flow"):
                pass

        thread = threading.Thread(target=context.run, args=(work,))
        thread.start()
        thread.join()
    assert trace.parts["flow"].n == 1


def test_a_trace_ends_with_the_block() -> None:
    with perf.tracing():
        assert perf.current() is not None
    assert perf.current() is None


def test_a_label_names_the_request_only_while_traced() -> None:
    perf.label("mcp:list_transactions")  # no trace: nothing to name
    with perf.tracing() as trace:
        perf.label("mcp:list_transactions")
    assert trace.label == "mcp:list_transactions"


def test_server_timing_lists_the_parts_that_ran_and_the_total() -> None:
    clock = iter([0.010, 0.050])
    with perf.tracing(clock=lambda: next(clock)) as trace, perf.span("flow"):
        pass
    assert trace.server_timing(total_ms=123.4) == 'flow;dur=40.0;desc="1x", total;dur=123.4'


def test_an_unknown_part_is_refused() -> None:
    import pytest

    with perf.tracing(), pytest.raises(ValueError, match="unknown part"), perf.span("disk"):
        pass
