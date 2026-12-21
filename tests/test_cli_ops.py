"""The operations commands end to end through `michelito …`: export → import → verify-import,
backups to a folder and to a fake R2, restore, the daily check, and which commands the hosted
container accepts. Synthetic data, throwaway keys and loopback only."""

from __future__ import annotations

import sqlite3
from datetime import date
from pathlib import Path

import pytest

from michelito import cli, cli_ops, db
from michelito.demo import generate
from michelito.hosted import s3
from tests.fake_s3 import ACCESS, BUCKET, SECRET, fake_s3
from tests.hosted_helpers import master_file

TODAY = date(2026, 11, 19)
MONTHS = "2026-08,2026-09,2026-10"
RUN = "import sys; from michelito import cli; sys.exit(cli.main(sys.argv[1:]))"


@pytest.fixture
def env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, Path]:
    local = tmp_path / "local"
    local.mkdir()
    generate.fill(local / "michelito.db", TODAY)
    (local / "holders.txt").write_text("# synthetic\n")
    monkeypatch.setenv("MICHELITO_DATA_DIR", str(local))
    for name in ("MICHELITO_MODE", "MICHELITO_HOSTED_SECRET_FILE", "MICHELITO_MASTER_KEY_FILE"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setattr(cli_ops, "_keyring_secrets", lambda: (["synthetic-password"], True))
    master = master_file(tmp_path)
    monkeypatch.setenv("MICHELITO_MASTER_KEY_FILE", str(master))
    return {"local": local, "hosted": tmp_path / "hosted", "master": master, "tmp": tmp_path}


def _import(env: dict[str, Path], capsys: pytest.CaptureFixture[str]) -> None:
    export = env["tmp"] / "import" / "export.db"
    assert cli.main(["export-account", "--out", str(export)]) == 0
    assert "no keyring secret" in capsys.readouterr().out
    argv = ["import-account", "--email", "owner@example.com", "--from", str(export)]
    assert cli.main([*argv, "--data", str(env["hosted"])]) == 0
    out = capsys.readouterr().out
    assert "Created the account" in out and "may survive" in out
    assert not export.exists()


def _secrets(env: dict[str, Path]) -> list[str]:
    hex_key = env["master"].read_text().strip()
    return [hex_key, SECRET, ACCESS]


def test_export_import_and_the_same_figures(env, capsys) -> None:  # noqa: ANN001
    _import(env, capsys)
    today = ["--today", TODAY.isoformat()]
    assert cli.main(["verify-import", "--months", MONTHS, *today]) == 0
    local = capsys.readouterr().out
    hosted = ["--email", "owner@example.com", "--data", str(env["hosted"])]
    assert cli.main(["verify-import", "--months", MONTHS, *today, *hosted]) == 0
    server = capsys.readouterr().out
    assert local == server
    assert len(local.splitlines()) == 6  # three months, shared, investments, all
    assert cli.main(["verify-import", "--months", MONTHS, *today, *hosted, "--exact"]) == 0
    assert "total_cents" in capsys.readouterr().out
    for value in _secrets(env):
        assert value not in local


def test_import_refuses_replace_without_confirmation(env, capsys) -> None:  # noqa: ANN001
    _import(env, capsys)
    export = env["tmp"] / "again.db"
    assert cli.main(["export-account", "--out", str(export)]) == 0
    base = ["import-account", "--email", "owner@example.com", "--from", str(export)]
    base += ["--data", str(env["hosted"])]
    assert cli.main(base) == 1
    assert "already has an account" in capsys.readouterr().err
    assert cli.main([*base, "--replace"]) == 2
    assert "--confirm-replace" in capsys.readouterr().err
    assert export.exists()
    assert cli.main([*base, "--replace", "--confirm-replace", "OWNER@example.com"]) == 0
    assert "Replaced the account" in capsys.readouterr().out
    assert not export.exists()


def test_backup_to_a_folder_and_restore(env, capsys) -> None:  # noqa: ANN001
    _import(env, capsys)
    backups = env["tmp"] / "deploy-backups"
    data = ["--data", str(env["hosted"])]
    for label in ("aaa", "bbb"):
        argv = ["backup", "--to", str(backups), "--keep", "1", "--label", label, *data]
        assert cli.main(argv) == 0
    assert len([p for p in backups.iterdir() if p.is_dir()]) == 1
    clean = env["tmp"] / "clean"
    restore = ["restore", "--from-dir", str(backups), "--date", "latest", "--data", str(clean)]
    assert cli.main(restore) == 0
    assert "1 account(s)" in capsys.readouterr().out
    assert cli.main(restore) == 1  # not empty any more
    assert "not empty" in capsys.readouterr().err


def test_backup_to_r2_records_the_status_and_restores(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    _import(env, capsys)
    data = ["--data", str(env["hosted"])]
    with fake_s3() as fake:
        monkeypatch.setenv(s3.ENDPOINT_ENV, fake.endpoint)
        monkeypatch.setenv(s3.BUCKET_ENV, BUCKET)
        monkeypatch.setenv(s3.ACCESS_KEY_ENV, ACCESS)
        monkeypatch.setenv(s3.SECRET_KEY_ENV, SECRET)
        assert cli.main(["backup", *data]) == 0
        assert cli.main(["ops-check", *data]) == 0
        assert "Nothing failed" in capsys.readouterr().out
        clean = ["--data", str(env["tmp"] / "clean")]
        assert cli.main(["restore", "--from-r2", "--date", "latest", *clean]) == 0
        fake.fail_puts = True
        assert cli.main(["backup", *data]) == 1
    output = capsys.readouterr()
    assert "backup failed" in output.err
    for value in _secrets(env):
        assert value not in output.out + output.err
    assert cli.main(["ops-check", *data]) == 1  # the failure, and no address to email it to
    output = capsys.readouterr()
    assert "backup" in output.out and "MICHELITO_OPS_EMAIL" in output.err


def test_a_second_r2_backup_on_the_same_day_does_not_hit_the_bucket_lock(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    _import(env, capsys)
    data = ["--data", str(env["hosted"])]
    with fake_s3() as fake:
        fake.object_lock = True
        monkeypatch.setenv(s3.ENDPOINT_ENV, fake.endpoint)
        monkeypatch.setenv(s3.BUCKET_ENV, BUCKET)
        monkeypatch.setenv(s3.ACCESS_KEY_ENV, ACCESS)
        monkeypatch.setenv(s3.SECRET_KEY_ENV, SECRET)
        assert cli.main(["backup", *data]) == 0
        assert cli.main(["backup", *data]) == 0, capsys.readouterr().err
        assert len({k.split("/")[1] for k in fake.objects}) == 2
        assert cli.main(["ops-check", *data]) == 0
        assert "Nothing failed" in capsys.readouterr().out


def test_ops_check_emails_the_owner_only_on_failure(env, capsys) -> None:  # noqa: ANN001
    data = ["--data", str(env["hosted"]), "--mailer", "outbox"]
    assert cli.main(["ops-check", *data, "--to", "owner@example.com"]) == 1  # never backed up
    outbox = list((env["hosted"] / "outbox").glob("*.json"))
    assert len(outbox) == 1
    assert "owner was emailed" in capsys.readouterr().out


def test_check_accounts_opens_every_database(env, capsys) -> None:  # noqa: ANN001
    data = ["--data", str(env["hosted"])]
    assert cli.main(["check-accounts", *data]) == 0
    assert "No accounts yet" in capsys.readouterr().out
    _import(env, capsys)

    assert cli.main(["check-accounts", *data]) == 0

    output = capsys.readouterr()
    assert f"Opened 1 account database(s) at schema {db.SCHEMA_VERSION}" in output.out
    for value in _secrets(env):
        assert value not in output.out + output.err


def test_check_accounts_names_the_account_that_does_not_open(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    _import(env, capsys)
    # As after going back to an earlier version: the database is newer than the code.
    monkeypatch.setattr(db, "SCHEMA_VERSION", db.SCHEMA_VERSION - 1)

    assert cli.main(["check-accounts", "--data", str(env["hosted"])]) == 1

    output = capsys.readouterr()
    assert "- account 1: NewerSchemaError" in output.err
    assert "1 account database(s) could not be opened (0 opened" in output.err
    for value in _secrets(env):
        assert value not in output.out + output.err


def test_check_accounts_tries_again_when_a_database_is_busy(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    _import(env, capsys)
    connect = db.connect
    busy = [sqlite3.OperationalError("database is locked")]

    def sometimes_busy(*args: object, **kwargs: object) -> sqlite3.Connection:
        if busy:
            raise busy.pop()
        return connect(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(db, "connect", sometimes_busy)

    assert cli.main(["check-accounts", "--data", str(env["hosted"])]) == 0
    assert not busy


def test_check_accounts_needs_the_master_key(env, capsys, monkeypatch: pytest.MonkeyPatch) -> None:  # noqa: ANN001
    _import(env, capsys)
    monkeypatch.delenv("MICHELITO_MASTER_KEY_FILE")

    assert cli.main(["check-accounts", "--data", str(env["hosted"])]) == 4


def test_the_hosted_container_only_runs_server_commands(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    monkeypatch.setenv("MICHELITO_MODE", "hosted")
    for argv in (["board"], ["export-account", "--out", "x.db"], ["report"], ["demo"]):
        assert cli.main(argv) == 2
        assert "only the server commands" in capsys.readouterr().err
    assert cli.main(["verify-import", "--months", MONTHS]) == 2
    assert "--email" in capsys.readouterr().err
    data = ["--data", str(env["hosted"]), "--mailer", "outbox"]
    assert cli.main(["invite", "a@example.com", *data]) == 0


def test_verify_import_refuses_a_regular_file(env, tmp_path: Path) -> None:  # noqa: ANN001
    import subprocess
    import sys

    out = tmp_path / "figures.txt"
    with out.open("w") as handle:
        done = subprocess.run(
            [sys.executable, "-c", RUN, "verify-import", "--months", "2026-10"],
            stdout=handle,
            stderr=subprocess.PIPE,
            text=True,
            check=False,
            env={"MICHELITO_DATA_DIR": str(env["local"]), "PATH": "/usr/bin:/bin"},
        )
    assert done.returncode == 2 and "only go to the terminal" in done.stderr
    assert out.read_text() == ""


def test_import_fails_loudly_when_the_plaintext_stays(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    from michelito.hosted import transfer

    export = env["tmp"] / "import" / "export.db"
    assert cli.main(["export-account", "--out", str(export)]) == 0
    monkeypatch.setattr(transfer, "secure_delete", lambda path: transfer.SecureDelete((), ""))
    argv = ["import-account", "--email", "owner@example.com", "--from", str(export)]
    assert cli.main([*argv, "--data", str(env["hosted"])]) == 1
    err = capsys.readouterr().err
    assert "was NOT removed" in err and f"shred -u {export}" in err
    assert export.exists()


def test_backup_skip_empty_has_nothing_to_do(env, capsys) -> None:  # noqa: ANN001
    argv = ["backup", "--to", str(env["tmp"] / "b"), "--data", str(env["tmp"] / "empty")]
    assert cli.main([*argv, "--skip-empty"]) == 0
    assert "nothing to back up" in capsys.readouterr().out
    assert cli.main(argv) == 1


def test_the_hosted_api_is_never_cached(tmp_path: Path) -> None:
    from tests.hosted_helpers import hosted

    env = hosted(tmp_path)
    client = env.client()
    assert client.get("/api/summary").headers["cache-control"] == "no-store"  # 401 too
    assert client.get("/api/health").headers["cache-control"] == "no-store"
    signed = env.sign_in("a@example.com")
    assert signed.get("/api/categories").headers["cache-control"] == "no-store"
    assert "no-store" not in client.get("/").headers.get("cache-control", "")


def test_forwarding_check_emails_late_statements_once(env, capsys) -> None:  # noqa: ANN001
    from michelito.hosted import forwarding
    from michelito.hosted.store import FILENAME, Store

    _import(env, capsys)
    store = Store(env["hosted"] / FILENAME)
    account = store.account_by_email("owner@example.com")
    assert account is not None
    store.set_forwarding(account.id, forwarding.token_hash(forwarding.new_token()), 0)
    data = ["--data", str(env["hosted"]), "--mailer", "outbox"]
    assert cli.main(["forwarding-check", *data, "--today", TODAY.isoformat()]) == 0
    assert "sent: 0" in capsys.readouterr().out
    late = ["--today", "2027-03-01"]
    assert cli.main(["forwarding-check", *data, *late]) == 0
    assert "sent: 1" in capsys.readouterr().out  # one email a day, whatever the late accounts
    outbox = list((env["hosted"] / "outbox").glob("*.json"))
    assert len(outbox) == 1
    text = outbox[0].read_text()
    assert "owner@example.com" in text and "RD$" not in text
    assert cli.main(["forwarding-check", *data, *late]) == 0
    assert "sent: 0" in capsys.readouterr().out  # already told


def test_notify_digest_emails_a_card_reminder_once(env, capsys) -> None:  # noqa: ANN001
    import json
    import re
    from datetime import timedelta

    _import(env, capsys)
    data = ["--data", str(env["hosted"]), "--mailer", "outbox"]
    sent_on = None
    for ahead in range(45):
        day = (TODAY + timedelta(days=ahead)).isoformat()
        assert cli.main(["notify-digest", *data, "--today", day]) == 0
        if "sent: 1 of 1" in capsys.readouterr().out:
            sent_on = day
            break
    assert sent_on is not None  # the made-up card has a due date in the weeks ahead
    (written,) = (env["hosted"] / "outbox").glob("*.json")
    email = json.loads(written.read_text())
    assert email["to"] == "owner@example.com" and email["html"]
    assert dict(email["headers"])["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"
    words = re.sub(r"https?://\S+", "", email["text"])  # signed links may hold "0.37"
    assert "RD$" not in words and not re.search(r"\d[\d,]*\.\d{2}", words)
    assert cli.main(["notify-digest", *data, "--today", sent_on]) == 0
    assert "sent: 0 of 1" in capsys.readouterr().out  # already told
    assert cli.main(["notify-digest", *data, "--max-emails", "-1"]) == 2


def test_an_existing_account_is_never_marked_or_seeded(env, capsys) -> None:  # noqa: ANN001
    _import(env, capsys)
    data = ["--data", str(env["hosted"])]
    seed = ["seed-test-account", "--email", "owner@example.com", "--stage", "first-statement"]
    today = ["--today", TODAY.isoformat()]

    assert cli.main([*seed, *today, *data]) == 1
    assert "not marked as a test account" in capsys.readouterr().err

    mark = ["invite", "owner@example.com", "--test", "--mailer", "outbox", *data]
    assert cli.main(mark) == 1
    assert "already has an account" in capsys.readouterr().err
    assert cli.main([*seed, *today, *data]) == 1
    assert "not marked as a test account" in capsys.readouterr().err


def test_a_test_account_is_seeded_through_the_cli(env, capsys) -> None:  # noqa: ANN001
    from tests.hosted_helpers import hosted

    h = hosted(env["tmp"])  # the same hosted folder and master key as the CLI's
    h.service.store.mark_test_email("tester@example.com", 1)
    h.sign_in("tester@example.com")
    seed = ["seed-test-account", "--email", "tester@example.com", "--data", str(env["hosted"])]

    for stage in ("injected", "injected", "empty"):
        assert cli.main([*seed, "--stage", stage, "--today", TODAY.isoformat()]) == 0
        assert f"stage {stage} (made-up data)" in capsys.readouterr().out


def test_a_misspelled_stage_is_refused_before_anything_runs(env, capsys) -> None:  # noqa: ANN001
    from michelito.hosted import seeding

    argv = ["seed-test-account", "--email", "tester@example.com", "--stage", "frist-statement"]

    with pytest.raises(SystemExit) as stopped:
        cli.main([*argv, "--data", str(env["hosted"])])
    assert stopped.value.code == 2
    assert "invalid choice" in capsys.readouterr().err
    assert not (env["hosted"]).exists()  # refused by the parser: no folder, no key touched
    assert cli_ops.SEED_STAGES == seeding.STAGES  # cli_ops imports seeding lazily


def test_a_new_invitation_can_be_a_test_account(env, capsys) -> None:  # noqa: ANN001
    from michelito.hosted.store import FILENAME, Store

    data = ["--data", str(env["hosted"])]
    mark = ["invite", "tester@example.com", "--test", "--mailer", "outbox", *data]

    assert cli.main(mark) == 0
    assert "test account" in capsys.readouterr().out
    assert Store(env["hosted"] / FILENAME).is_test_email("tester@example.com")


def test_notify_digest_push_can_be_turned_off(env, capsys, monkeypatch) -> None:  # noqa: ANN001
    from michelito.hosted import notify_digest, webpush

    _import(env, capsys)
    seen: list[object] = []
    real = notify_digest.run

    def spy(*args, post=webpush.post, **kwargs):  # noqa: ANN002, ANN003, ANN202
        seen.append(post)
        return real(*args, post=post, **kwargs)

    monkeypatch.setattr(notify_digest, "run", spy)
    data = ["--data", str(env["hosted"]), "--mailer", "outbox"]
    assert cli.main(["notify-digest", *data, "--push", "off"]) == 0
    assert cli.main(["notify-digest", *data]) == 0
    assert seen == [None, webpush.post]  # off: no request leaves for a push service


def test_notify_digest_takes_another_daily_mail_limit(env, capsys, monkeypatch) -> None:  # noqa: ANN001
    from michelito.hosted import notify_digest

    _import(env, capsys)
    limits: list[int] = []
    real = notify_digest.run

    def spy(service, *args, **kwargs):  # noqa: ANN001, ANN002, ANN003, ANN202
        limits.append(service.dispatcher.daily_limit)
        return real(service, *args, **kwargs)

    monkeypatch.setattr(notify_digest, "run", spy)
    data = ["--data", str(env["hosted"]), "--mailer", "outbox", "--push", "off"]
    assert cli.main(["notify-digest", *data]) == 0
    assert cli.main(["notify-digest", *data, "--daily-mail-limit", "10000"]) == 0
    assert limits == [100, 10_000]  # the end-to-end server's codes would use up Resend's 100


# rates-refresh

BCRD_ANSWER = (
    b'{"result": {"items": ['
    b'{"date": "2030-01-01T00:00:00", "sellingValueFormatted": "62.4321"},'
    b'{"date": "2026-10-01T00:00:00", "sellingValueFormatted": "61.2123"}]}}'
)


def _account_rates(env: dict[str, Path]) -> dict[str, tuple[str, str]]:
    from contextlib import closing

    from michelito.hosted import auth, keys
    from michelito.hosted.store import FILENAME, Store

    master = keys.load_master(env["master"], env["hosted"])
    (item,) = Store(env["hosted"] / FILENAME).data_keys()
    data_key = keys.unwrap(master, item.wrapped, item.account_id, item.folder)
    path = env["hosted"] / auth.USERS / item.folder / auth.DATABASE
    with closing(db.connect(path, data_key)) as conn:
        rows = conn.execute("SELECT month, dop_per_usd, source FROM exchange_rates").fetchall()
    return {r["month"]: (r["dop_per_usd"], r["source"]) for r in rows}


def test_rates_refresh_stores_the_central_bank_rates_in_every_account(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    from michelito.analysis import bcrd

    data = ["--data", str(env["hosted"])]
    monkeypatch.setattr(bcrd, "fetch", lambda: BCRD_ANSWER)
    assert cli.main(["rates-refresh", *data]) == 0
    assert "No accounts yet" in capsys.readouterr().out
    _import(env, capsys)
    assert "2030-01" not in _account_rates(env)  # a month the import did not bring

    assert cli.main(["rates-refresh", *data]) == 0

    output = capsys.readouterr()
    assert "Dollar rates up to January 2030 stored in 1 account database(s)." in output.out
    assert _account_rates(env)["2030-01"] == ("62.4321", "bcrd")
    for value in _secrets(env):
        assert value not in output.out + output.err


def test_rates_refresh_keeps_a_rate_set_by_hand(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    from michelito.analysis import bcrd

    assert cli.main(["rates", "--set", "2026-10", "70"]) == 0
    _import(env, capsys)
    monkeypatch.setattr(bcrd, "fetch", lambda: BCRD_ANSWER)

    assert cli.main(["rates-refresh", "--data", str(env["hosted"])]) == 0

    assert _account_rates(env)["2026-10"] == ("70.0000", "manual")


@pytest.mark.parametrize("answer", [OSError("no network"), b'{"result": {"items": []}}'])
def test_rates_refresh_reports_when_the_central_bank_does_not_answer(
    answer: object, env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    from michelito.analysis import bcrd

    _import(env, capsys)
    before = _account_rates(env)

    def fetch() -> bytes:
        if isinstance(answer, Exception):
            raise answer
        return answer  # type: ignore[return-value]

    monkeypatch.setattr(bcrd, "fetch", fetch)

    assert cli.main(["rates-refresh", "--data", str(env["hosted"])]) == 1

    assert "could not download the Central Bank's dollar rates" in capsys.readouterr().err
    assert _account_rates(env) == before


def test_rates_refresh_names_the_account_that_does_not_open(
    env, capsys, monkeypatch: pytest.MonkeyPatch
) -> None:  # noqa: ANN001
    from michelito.analysis import bcrd

    _import(env, capsys)
    monkeypatch.setattr(bcrd, "fetch", lambda: BCRD_ANSWER)
    monkeypatch.setattr(db, "SCHEMA_VERSION", db.SCHEMA_VERSION - 1)

    assert cli.main(["rates-refresh", "--data", str(env["hosted"])]) == 1

    output = capsys.readouterr()
    assert "- account 1: NewerSchemaError" in output.err
    for value in _secrets(env):
        assert value not in output.out + output.err
