"""Near statement matches: the statement rows that are probably an unconfirmed provisional with
another amount (`.superpowers/sdd/near-statement-matches.md`).

Only exact cents confirm a provisional on their own (`live_match`). For each *unmatched* one
(`live_store.unmatched`: its statement window is covered and nothing confirmed it; never a
reversed or discarded) this module finds its **near rows**: statement rows of the same account,
currency and direction, dated in the matching window (`DAYS_BEFORE` before to `DAYS_AFTER`
after), not claimed by another alert nor in its `excluded_fingerprint` list, with a similar
merchant (`similar`) and an amount within `TOLERANCE_PERCENT` of the alert's (but not equal:
equal is an exact match). A row that carries the user's state (`live_match.USER_STATE`: a note,
a category, a review mark...) is a near row of a card or bank alert too, so editing the row that
shadows an alert does not bring the alert back; but never of a voucher (it always hands its
identity to its row; it also only looks at rows of statements stored after it,
`after_statement`) nor of an alert in a link (its identity must reach the row, or the link would
point at nothing). A row may be near several alerts. Near rows are listed for a kept
alert too ("Keep"), so the user can still say "it is this one" after keeping it.

**Shadowing**: an undecided unmatched alert with near rows stops counting and its best row
counts instead (`spending.load_all` leaves it out), so there is no double expense while the user
decides. Each row shadows one alert at most and each alert is shadowed by one row at most, best
pair first: merchant similarity, then the smallest amount difference, then the closest date,
then the oldest alert. A kept alert is never shadowed (the user said it is a separate charge),
and neither is one in a link (a shared group, an exchange, a group payment...): hiding it would
leave the link pointing at nothing, so it keeps counting until the user decides.

`link` ("it is this one") confirms the alert with that row and clears its Keep; the caller
records it in the change log, so undo restores it. The alert keeps its identity
(`keeps_identity = 1`: its category, note and links move to the row) unless the row already
carries the user's state: then the row keeps its own fingerprint and state (`keeps_identity = 0`)
and the alert simply stops counting.

Nothing is stored: it is computed on each read, so alerts already unmatched get it at once. It
stays cheap: nothing is read when no provisional is unmatched (or, for the shadows alone, when
none is undecided and unlinked), and then only the rows of those alerts' accounts within their
windows (`live_match.unclaimed_between`), and the user's state of those rows alone.
"""

from __future__ import annotations

import sqlite3
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta

from michelito.analysis import categories, live_match, live_store
from michelito.analysis.live_match import ROW_DIRECTION, Candidate, Open
from michelito.analysis.live_store import DAYS_AFTER, DAYS_BEFORE

SIMILARITY = 0.6  # `live_match.similarity` from which two merchants are alike
WORD_LETTERS = 4  # a shared word this long (or longer) makes two merchants alike
NAME_LETTERS = 4  # without a word of this many letters, what is left of a name says little
TOLERANCE_PERCENT = 30  # how far (in % of the alert's amount) a near row's amount may be
# Place, noise and generic words: they never make two merchants alike (they are left out of
# both the similarity and the shared-word rule): cities, web addresses, the status words
# processors add ("PENDING", "TRIP") and words many different merchants or transfers carry.
# spanish-data: begin (bank text words)
STOPLIST = frozenset(
    {
        "SANTO",
        "DOMINGO",
        "DISTRITO",
        "NACIONAL",
        "NACI",
        "SANTIAGO",
        "REPUBLICA",
        "DOMINICANA",
        "COM",
        "WWW",
        "HTTP",
        "HTTPS",
        "HELP",
        "PENDING",
        "TRIP",
        "RIDES",
        "EATS",
        "MALL",
        "PLAZA",
        "STORE",
        "ONLINE",
        "PAYPAL",
        "SUPERMERCADO",
        "FARMACIA",
        "TRANSFERENCIA",
        "TRANSF",
        "PAGO",
        "PAGOS",
        "COMPRA",
        "RETIRO",
        "DEPOSITO",
        "CREDITO",
        "DEBITO",
        "DESDE",
        "VIA",
        "BANCO",
        "TIENDA",
        "SERVICIO",
        "SERVICIOS",
    }
)
# Kinds of shop, left out the same way (two stationers are two merchants), except when little else
# is left of the name (`_same_name`).
TRADES = frozenset(
    {
        "BARBERIA",
        "CAFETERIA",
        "CLINICA",
        "COLMADO",
        "ESTACION",
        "FARM",
        "FERRETERIA",
        "GASOLINERA",
        "HELADERIA",
        "HOTEL",
        "LABORATORIO",
        "LAVANDERIA",
        "LIBRERIA",
        "MARKET",
        "MINIMARKET",
        "OPTICA",
        "PANADERIA",
        "PAPELERIA",
        "PELUQUERIA",
        "PIZZERIA",
        "PROPINA",
        "REPOSTERIA",
        "RESTAURANT",
        "RESTAURANTE",
        "SALON",
        "SUPERMARKET",
        "TALLER",
        "ZAPATERIA",
    }
)
# spanish-data: end


class NotNear(Exception):  # noqa: N818 (the API's name for a 409)
    """The row is not (or no longer) a near row of that alert."""


def _without(text: str, left_out: Collection[str]) -> list[str]:
    return [word for word in categories.clean(text).split() if word not in left_out]


def _distinctive(words: Sequence[str]) -> bool:
    return any(len(word) >= NAME_LETTERS and word.isalpha() for word in words)


def _same_name(left: Sequence[str], right: Sequence[str]) -> bool:
    """Two names (their trade kept) word by word: equal, one starting with the other, or two words
    or more of one whole inside the other ("PAY*FERRETERIA QX"). A trade alone
    only takes a branch number."""
    short, long = sorted((left, right), key=len)
    if not short or short == long:
        return bool(short)
    if len(short) == 1:
        branch = all(word.isdigit() for word in long[1:])
        return long[0] == short[0] and (branch or short[0] not in TRADES)
    return any(
        long[start : start + len(short)] == short for start in range(len(long) - len(short) + 1)
    )


def similar(alert_merchant: str, description: str) -> bool:
    """The alert's merchant and the row's description name the same merchant, once place,
    noise, generic and trade words are left out: alike enough (`live_match.similarity`) or sharing
    a word of `WORD_LETTERS` letters or more. When next to nothing is left of either name, a loose
    comparison would match anything: `_same_name` decides."""
    left = _without(alert_merchant, STOPLIST | TRADES)
    right = _without(description, STOPLIST | TRADES)
    if not (_distinctive(left) and _distinctive(right)):
        return _same_name(_without(alert_merchant, STOPLIST), _without(description, STOPLIST))
    if live_match.similarity(" ".join(left), " ".join(right)) >= SIMILARITY:
        return True
    return any(len(w) >= WORD_LETTERS and w.isalpha() and w in right for w in left)


def _is_near(alert: Open, row: Candidate, excluded: Collection[str]) -> bool:
    offset = (row.day - alert.day).days
    difference = abs(row.amount_cents - alert.amount_cents)
    return (
        row.account == alert.account
        and row.currency == alert.currency
        and row.direction == ROW_DIRECTION[alert.direction]
        and -DAYS_BEFORE <= offset <= DAYS_AFTER
        and 0 < difference * 100 <= TOLERANCE_PERCENT * alert.amount_cents
        and row.fingerprint not in excluded
        and (not alert.voucher or row.statement_id > alert.after_statement)
        and similar(alert.merchant, row.description)
    )


def _score(alert: Open, row: Candidate) -> tuple[float, int, int, date, int, int]:
    """Best first: similarity, amount difference, date distance, the oldest alert, load order."""
    return (
        -live_match.similarity(alert.merchant, row.description),
        abs(row.amount_cents - alert.amount_cents),
        abs((row.day - alert.day).days),
        alert.day,
        alert.id,
        row.order,
    )


def find(
    opens: Iterable[Open],
    candidates: Sequence[Candidate],
    blocked: Collection[str] = (),
    linked: Collection[int] = (),
) -> dict[int, tuple[Candidate, ...]]:
    """Pure: alert id -> its near rows, best first (alerts without any are left out).
    `candidates` are the unclaimed rows; `blocked`, the ones that carry the user's state, which
    a voucher or a `linked` alert (by id) never takes."""
    found: dict[int, tuple[Candidate, ...]] = {}
    for alert in opens:
        excluded = live_match.excluded_rows(alert.excluded)
        strict = alert.voucher or alert.id in linked
        rows = [
            row
            for row in candidates
            if not (strict and row.fingerprint in blocked) and _is_near(alert, row, excluded)
        ]
        if rows:
            found[alert.id] = tuple(sorted(rows, key=lambda row: _score(alert, row)))
    return found


def shadow(
    opens: Iterable[Open],
    near: Mapping[int, Sequence[Candidate]],
    eligible: Collection[int],
) -> dict[int, Candidate]:
    """Pure: alert id -> the row that shadows it, among the `eligible` alerts (undecided and not
    linked). One row per alert and one alert per row, best pair first (see the module)."""
    by_id = {alert.id: alert for alert in opens}
    pairs = sorted(
        (_score(by_id[alert_id], row), alert_id, row)
        for alert_id, rows in near.items()
        if alert_id in eligible and alert_id in by_id
        for row in rows
    )
    chosen: dict[int, Candidate] = {}
    used: set[str] = set()
    for _, alert_id, row in pairs:
        if alert_id in chosen or row.fingerprint in used:
            continue
        chosen[alert_id] = row
        used.add(row.fingerprint)
    return chosen


@dataclass(frozen=True)
class Nearness:
    """The unmatched alerts with near rows (by fingerprint), their rows and the shadows."""

    alerts: Mapping[str, Open] = field(default_factory=dict)
    rows: Mapping[str, tuple[Candidate, ...]] = field(default_factory=dict)
    shadows: Mapping[str, str] = field(default_factory=dict)  # alert -> the row shadowing it

    def shadowing(self) -> dict[str, str]:
        """Row fingerprint -> the alert it shadows."""
        return {row: mark for mark, row in self.shadows.items()}


NONE = Nearness()


def _windows(opens: Iterable[Open]) -> dict[str, tuple[date, date]]:
    """Account -> the first and last day any of its alerts' near rows may have."""
    found: dict[str, tuple[date, date]] = {}
    for alert in opens:
        first = alert.day - timedelta(days=DAYS_BEFORE)
        last = alert.day + timedelta(days=DAYS_AFTER)
        if alert.account in found:
            low, high = found[alert.account]
            first, last = min(first, low), max(last, high)
        found[alert.account] = (first, last)
    return found


def load(conn: sqlite3.Connection, *, kept: bool = True) -> Nearness:
    """Near rows and shadows now. `kept=False`: only what shadowing needs (`shadowed`): the kept
    and linked alerts are left out before any statement row is read."""
    pending = live_store.unmatched(conn)
    if not pending:
        return NONE
    decided = live_store.decisions(conn)
    opens = [
        o for o in live_match.open_provisionals(conn) if live_store.fingerprint(o.id) in pending
    ]
    linked = {o.id for o in opens if live_store.is_linked(conn, live_store.fingerprint(o.id))}
    if not kept:
        opens = [
            o for o in opens if o.id not in linked and live_store.fingerprint(o.id) not in decided
        ]
    if not opens:
        return NONE
    candidates = live_match.unclaimed_between(conn, _windows(opens))
    blocked = live_match.with_user_state(conn, [c.fingerprint for c in candidates])
    near = find(opens, candidates, blocked, linked)
    if not near:
        return NONE
    eligible = {
        alert_id
        for alert_id in near
        if alert_id not in linked and live_store.fingerprint(alert_id) not in decided
    }
    shadows = shadow(opens, near, eligible)
    return Nearness(
        alerts={live_store.fingerprint(o.id): o for o in opens if o.id in near},
        rows={live_store.fingerprint(alert_id): rows for alert_id, rows in near.items()},
        shadows={live_store.fingerprint(a): row.fingerprint for a, row in shadows.items()},
    )


def near_rows(conn: sqlite3.Connection) -> dict[str, tuple[Candidate, ...]]:
    """Alert fingerprint -> its near rows, best first (kept alerts included)."""
    return dict(load(conn).rows)


def shadowed(conn: sqlite3.Connection) -> dict[str, str]:
    """Alert fingerprint -> the fingerprint of the statement row that shadows it."""
    return dict(load(conn, kept=False).shadows)


def link(conn: sqlite3.Connection, mark: str, row: str, now: str) -> None:
    """ "It is this one": the alert is confirmed by that near row, keeping its identity unless
    the row carries the user's state (see the module); its Keep, if any, is cleared. In the
    caller's transaction and change-log entry. `NotNear` if the row is not a near row of the
    alert now."""
    alert_id = live_store.alert_id(mark)
    rows = load(conn).rows.get(mark, ())
    if alert_id is None or not any(found.fingerprint == row for found in rows):
        raise NotNear(mark)
    conn.execute(
        "UPDATE alerts SET status = 'confirmed', statement_fingerprint = ?, keeps_identity = ?, "
        "updated_at = ? WHERE id = ?",
        (row, 0 if live_match.with_user_state(conn, [row]) else 1, now, alert_id),
    )
    if live_store.decisions(conn).get(mark) == "keep":
        live_store.decide(conn, mark, None, now)
