import asyncio
import json
import os
import plistlib
import socket
import subprocess
import sys
import time
from pathlib import Path
from uuid import uuid4

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts" / "flowie-agent"))

from app.modules.developer_machines.service import canonical_repo_url  # noqa: E402
from flowie_agent import autostart, cli, link, probe, worker  # noqa: E402
from tests.test_developer_machines import REMOTE_CASES  # noqa: E402


@pytest.mark.parametrize(("remote", "expected"), REMOTE_CASES)
def test_agent_and_server_canonicalize_remotes_the_same_way(remote, expected):
    assert probe.canonical_repo_url(remote) == canonical_repo_url(remote) == expected


def test_claude_status_reads_version_and_cli_sign_in(monkeypatch):
    answers = {
        ("claude", "--version"): (0, "2.1.3 (Claude Code)\n"),
        ("claude", "auth", "status", "--json"): (0, json.dumps({"loggedIn": True})),
    }
    monkeypatch.setattr(probe, "run", lambda args, **_: answers[tuple(args)])
    assert probe.claude_status() == {"claudeVersion": "2.1.3 (Claude Code)", "claudeLoggedIn": True}
    answers[("claude", "auth", "status", "--json")] = (1, "not json")
    assert probe.claude_status()["claudeLoggedIn"] is False
    monkeypatch.setattr(probe, "run", lambda args, **_: (127, ""))
    assert probe.claude_status() == {"claudeVersion": None, "claudeLoggedIn": False}


def test_pair_polls_until_approved_and_stops_on_expired_codes():
    polls = []

    def handler(request):
        if request.url.path.endswith("/pairings"):
            return httpx.Response(201, json={"data": {
                "deviceCode": "d" * 40, "userCode": "ABCD-EFGH", "verificationUrl": "http://web/pair-machine?code=ABCD-EFGH",
                "expiresIn": 5, "interval": 0,
            }})
        polls.append(json.loads(request.content)["deviceCode"])
        if len(polls) < 3:
            return httpx.Response(200, json={"data": {"status": "pending"}})
        return httpx.Response(200, json={"data": {"status": "approved", "token": "flowie_machine_x", "machine": {"id": "m"}}})

    shown, dropped = [], []

    def flaky(request):
        # The first poll is cut by the proxy and the second gets a 502; pairing still completes.
        # VI: Lần poll đầu bị proxy cắt và lần hai nhận 502; việc ghép vẫn hoàn tất.
        if request.url.path.endswith("/token") and len(dropped) < 2:
            dropped.append(request)
            if len(dropped) == 1:
                raise httpx.RemoteProtocolError("Server disconnected without sending a response.")
            return httpx.Response(502)
        return handler(request)

    client = httpx.Client(transport=httpx.MockTransport(flaky))
    result = link.pair("http://api/api/v1", "Mac", "macOS", shown.append, client)
    assert result["token"] == "flowie_machine_x" and len(polls) == 3 and shown[0]["userCode"] == "ABCD-EFGH"

    def expired(request):
        if request.url.path.endswith("/pairings"):
            return handler(request)
        return httpx.Response(410, json={"detail": "gone"})

    with pytest.raises(TimeoutError):
        link.pair("http://api/api/v1", "Mac", "macOS", lambda _: None, httpx.Client(transport=httpx.MockTransport(expired)))


def test_repos_command_maps_clean_remotes_and_never_sends_paths(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("FLOWIE_AGENT_HOME", str(tmp_path / "home"))
    clone = tmp_path / "clone"
    (clone / ".git").mkdir(parents=True)
    monkeypatch.setattr(probe, "run", lambda args, **_: (0, "https://me:token@github.com/hoangtu0812/Flowie.git\n"))
    cli.main(["repos", "add", str(clone)])
    saved = json.loads((tmp_path / "home" / "config.json").read_text())
    assert saved["repos"] == {"github.com/hoangtu0812/Flowie": {"path": str(clone), "tests": []}}
    beat = json.loads(link.heartbeat(sorted(saved["repos"]), {"claudeVersion": "2", "claudeLoggedIn": True}))
    assert beat["repos"] == ["github.com/hoangtu0812/Flowie"] and str(clone) not in json.dumps(beat)
    cli.main(["repos", "remove", str(clone)])
    assert json.loads((tmp_path / "home" / "config.json").read_text())["repos"] == {}
    with pytest.raises(SystemExit):
        cli.main(["repos", "add", str(tmp_path)])
    assert "token" not in capsys.readouterr().out


def test_autostart_definitions_restart_only_after_a_crash(tmp_path):
    loaded = plistlib.loads(autostart.plist(["/opt/bin/flowie-agent", "run"], tmp_path, "/opt/homebrew/bin:/usr/bin").encode())
    assert loaded["EnvironmentVariables"] == {"PATH": "/opt/homebrew/bin:/usr/bin"}
    assert loaded["ProgramArguments"] == ["/opt/bin/flowie-agent", "run"]
    assert loaded["KeepAlive"] == {"SuccessfulExit": False} and loaded["RunAtLoad"] is True
    task = autostart.windows_task([r"C:\Program Files\uv\flowie-agent.exe", "run"])
    assert task[-1] == '"C:\\Program Files\\uv\\flowie-agent.exe" run' and "ONLOGON" in task
    assert link.socket_url("https://x.test/flowie/api/v1") == "wss://x.test/flowie/api/v1/developer-machines/connect"


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_agent_connects_over_a_real_websocket_and_stops_when_revoked(monkeypatch):
    import uvicorn
    from fastapi import FastAPI

    from app.modules.developer_machines import service
    from app.modules.developer_machines.api import router
    from tests.seeded_workspace import seeded_workspace

    monkeypatch.setattr(probe, "claude_status", lambda: {"claudeVersion": "2.1.3", "claudeLoggedIn": True})
    secret = "agent-test-secret-at-least-32-characters-" + uuid4().hex

    async def run():
        async with seeded_workspace() as (factory, workspace, _member):
            async with factory() as db:
                _seed, owner = await workspace(db)
                await db.commit()
                started = await service.start_pairing(db, secret, "ip", "http://web", service.PairingStart(name="Mac"))
                await service.approve_pairing(db, secret, owner, started["userCode"])
                token = (await service.exchange_pairing(db, started["deviceCode"]))["token"]

            app = FastAPI()
            app.include_router(router)
            app.state.session_factory = factory
            with socket.socket() as probe_socket:
                probe_socket.bind(("127.0.0.1", 0))
                port = probe_socket.getsockname()[1]
            server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", ws="websockets"))
            serving = asyncio.create_task(server.serve())
            api = f"http://127.0.0.1:{port}/api/v1"
            logs: list[str] = []
            try:
                while not server.started:
                    await asyncio.sleep(0.02)
                agent = asyncio.create_task(link.connect_once(api, token, ["github.com/hoangtu0812/Flowie"], logs.append))
                for _ in range(100):
                    async with factory() as db:
                        machines = await service.list_machines(db, owner)
                    if machines and machines[0]["online"]:
                        break
                    await asyncio.sleep(0.05)
                agent.cancel()
                await asyncio.gather(agent, return_exceptions=True)
                [machine] = machines
                assert machine["online"] and machine["claudeVersion"] == "2.1.3"
                assert machine["repos"] == [{"url": "github.com/hoangtu0812/Flowie"}]
                assert any("active" in line for line in logs)

                async with factory() as db:
                    await service.revoke(db, owner, machine["id"])
                with pytest.raises(link.Revoked):
                    await asyncio.wait_for(link.connect_once(api, token, [], logs.append), 5)
                with pytest.raises(link.Revoked):
                    await asyncio.wait_for(link.run_forever(api, token, [], logs.append), 5)
            finally:
                server.should_exit = True
                await serving
                async with factory() as db:
                    from sqlalchemy import text

                    await db.execute(text("DELETE FROM audit_logs WHERE actor_id=:user"), {"user": owner["id"]})
                    await db.commit()

    asyncio.run(run())


FAKE_CLAUDE = """#!/usr/bin/env python3
import json, os, sys, time
prompt = sys.stdin.read()
mode = open(os.environ["FAKE_MODE"]).read().strip()
if mode == "slow":
    time.sleep(60)
if mode == "resolve":
    for name in json.loads(prompt.split("CONFLICTS (JSON):\\n", 1)[1]):
        with open(name, "w") as handle:
            handle.write("both sides\\n")
elif mode != "nochange":
    with open("CHANGE.md", "a") as handle:
        handle.write("fixed\\n")
print(json.dumps({"type": "assistant"}))
print(json.dumps({"type": "result", "subtype": "success", "is_error": False,
                  "structured_output": {"summary": "Fixed totals." if "AIR-1" in prompt else "?"}}))
"""

FAKE_GH = """#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
with open(os.environ["FAKE_GH_LOG"], "a") as handle:
    handle.write(" ".join(args) + "\\n" + ("" if args[0] == "api" or "--json" in args else sys.stdin.read()) + "\\n")
if "headRefName,baseRefName,state" in args:
    print(json.dumps({"headRefName": "feature/air-1", "baseRefName": "main", "state": "OPEN"}))
elif "reviews,comments" in args:
    print(json.dumps({"reviews": [{"author": {"login": "rev"}, "body": "Rename the total", "state": "CHANGES_REQUESTED"}],
                      "comments": [{"author": {"login": "rev"}, "body": ""}]}))
elif args[0] == "api":
    print(json.dumps(["rev", "README.md", 1, "Use Decimal"]))
else:
    print("https://github.com/acme/web/pull/9")
"""


def _fake_tools(tmp_path, monkeypatch, mode):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for name, body in (("claude", FAKE_CLAUDE), ("gh", FAKE_GH)):
        (bin_dir / name).write_text(body)
        (bin_dir / name).chmod(0o755)
    (tmp_path / "mode").write_text(mode)
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv("FAKE_MODE", str(tmp_path / "mode"))
    monkeypatch.setenv("FAKE_GH_LOG", str(tmp_path / "gh.log"))
    monkeypatch.setenv("FLOWIE_AGENT_HOME", str(tmp_path / "home"))


def _git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def _repository(tmp_path, tests):
    origin, clone = tmp_path / "origin.git", tmp_path / "clone"
    _git(tmp_path, "init", "-q", "--bare", "-b", "main", str(origin))
    _git(tmp_path, "clone", "-q", str(origin), str(clone))
    for key, value in (("user.email", "dev@example.test"), ("user.name", "Dev")):
        _git(clone, "config", key, value)
    (clone / "README.md").write_text("shop\n")
    _git(clone, "add", "README.md")
    _git(clone, "commit", "-q", "-m", "init")
    _git(clone, "push", "-q", "origin", "main")
    from flowie_agent import config

    config.save({"repos": {"github.com/acme/web": {"path": str(clone), "tests": tests}}})
    return origin, clone


JOB = {
    "id": "job1", "attempt": 1, "workspaceId": "w", "issueId": "i", "identifier": "AIR-1", "title": "Sửa tổng tiền checkout",
    "project": "Shop", "description": "Totals are wrong", "comments": [],
    "repository": {"name": "web", "url": "github.com/acme/web", "baseBranch": "main"},
}


def _run_job(job=JOB):
    reports, logs = [], []

    async def report(message):
        reports.append(message)

    asyncio.run(worker.run_job(job, report, logs.append))
    return reports, logs


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_run_job_commits_tests_pushes_and_opens_a_pull_request(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "change")
    origin, clone = _repository(tmp_path, ["test -f CHANGE.md"])
    reports, _ = _run_job()
    assert [r.get("step") for r in reports[:-1]] == ["received", "branch", "implementing", "testing", "pull_request"]
    assert reports[-1] == {"type": "job", "id": "job1", "status": "SUCCEEDED", "prUrl": "https://github.com/acme/web/pull/9", "summary": "Fixed totals."}
    branch = "feature/air-1-sua-tong-tien-checkout"
    assert _git(origin, "log", "-1", "--format=%s", branch) == "AIR-1: Sửa tổng tiền checkout"
    gh = (tmp_path / "gh.log").read_text()
    assert f"--base main --head {branch}" in gh and "Fixed totals." in gh and "AIR-1" in gh
    assert not (tmp_path / "home" / "worktrees" / "job1").exists()
    # The developer's own checkout is untouched. VI: Thư mục code của developer không bị đụng tới.
    assert _git(clone, "status", "--porcelain") == "" and _git(clone, "branch", "--show-current") == "main"


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_run_job_fails_without_changes_or_when_tests_fail(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "nochange")
    origin, _ = _repository(tmp_path, ["echo checking; exit 3"])
    reports, _ = _run_job()
    assert reports[-1]["status"] == "FAILED" and "no changes" in reports[-1]["error"]
    (tmp_path / "mode").write_text("change")
    reports, logs = _run_job()
    assert reports[-1]["status"] == "FAILED" and "Test command failed" in reports[-1]["error"]
    assert "checking" in reports[-1]["log"] and str(tmp_path) not in reports[-1]["log"]
    assert "feature/air-1" not in _git(origin, "branch", "--list")
    assert "worktree kept" in logs[-1]


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_cancelling_a_job_stops_claude_and_reports_nothing(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "slow")
    _repository(tmp_path, [])
    reports = []

    async def report(message):
        reports.append(message)

    async def scenario():
        task = asyncio.create_task(worker.run_job(JOB, report, lambda _: None))
        while not any(r.get("step") == "implementing" for r in reports):
            await asyncio.sleep(0.05)
        await asyncio.sleep(0.3)
        task.cancel()
        started = time.monotonic()
        with pytest.raises(asyncio.CancelledError):
            await task
        return time.monotonic() - started

    assert asyncio.run(scenario()) < 10
    assert all(r["status"] == "RUNNING" for r in reports)


def test_branch_names_carry_the_task_and_an_ascii_slug():
    assert worker.branch_name("DTD-12", "Đăng ký máy: ghép & chọn 1 máy active!") == "feature/dtd-12-dang-ky-may-ghep-chon-1-may-active"
    assert worker.branch_name("DTD-12", "!!!") == "feature/dtd-12"


@pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")
def test_job_travels_from_flowie_to_the_agent_and_back(monkeypatch):
    import uvicorn
    from fastapi import FastAPI
    from sqlalchemy import text

    from app.core.clock import utcnow
    from app.core.identifiers import cuid
    from app.modules.agent_jobs import service as jobs
    from app.modules.developer_machines import service
    from app.modules.developer_machines.api import router
    from tests.seeded_workspace import seeded_workspace

    monkeypatch.setattr(probe, "claude_status", lambda: {"claudeVersion": "2.1.3", "claudeLoggedIn": True})
    secret = "agent-test-secret-at-least-32-characters-" + uuid4().hex
    seen = []

    async def fake_runner(job, report, _log):
        seen.append(job)
        await report({"type": "job", "id": job["id"], "status": "RUNNING", "step": "branch"})
        await report({"type": "job", "id": job["id"], "status": "SUCCEEDED", "prUrl": "https://github.com/acme/web/pull/3", "summary": "Done."})

    async def run():
        async with seeded_workspace() as (factory, workspace, member):
            async with factory() as db:
                seed, owner = await workspace(db)
                ws, team = seed["workspace_id"], seed["team_id"]
                dev = await member(db, ws, team=team, name="Dev")
                now = utcnow()
                project, repo, issue = cuid(), cuid(), cuid()
                await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:w,:t,'P','P',:now,:now)"),
                                 {"id": project, "w": ws, "t": team, "now": now})
                await db.execute(text("""INSERT INTO project_repositories(id,workspace_id,project_id,name,repository_url,base_branch)
                    VALUES (:id,:w,:p,'web','git@github.com:acme/web.git','main')"""), {"id": repo, "w": ws, "p": project})
                state = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:w LIMIT 1"), {"w": ws})).scalar_one()
                await db.execute(text("""INSERT INTO issues(id,workspace_id,team_id,status_id,identifier,number,title,project_id,assignee_id,creator_id,created_at,updated_at)
                    VALUES (:id,:w,:t,:s,'E2E-1',1,'Task',:p,:a,:u,:now,:now)"""),
                                 {"id": issue, "w": ws, "t": team, "s": state, "p": project, "a": dev["id"], "u": owner["id"], "now": now})
                await db.commit()
                started = await service.start_pairing(db, secret, "ip", "http://web", service.PairingStart(name="Mac"))
                await service.approve_pairing(db, secret, dev, started["userCode"])
                token = (await service.exchange_pairing(db, started["deviceCode"]))["token"]

            app = FastAPI()
            app.include_router(router)
            app.state.session_factory = factory
            with socket.socket() as probe_socket:
                probe_socket.bind(("127.0.0.1", 0))
                port = probe_socket.getsockname()[1]
            server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", ws="websockets"))
            serving = asyncio.create_task(server.serve())
            api = f"http://127.0.0.1:{port}/api/v1"
            try:
                while not server.started:
                    await asyncio.sleep(0.02)
                monkeypatch.setattr(link, "HEARTBEAT_SECONDS", 0.2)
                agent = asyncio.create_task(link.connect_once(api, token, ["github.com/acme/web"], lambda _: None, link.Jobs(lambda _: None, fake_runner)))
                await asyncio.sleep(0.5)
                async with factory() as db:
                    job = await jobs.create_job(db, ws, dev, jobs.JobInput(issueId=issue))
                for _ in range(100):
                    async with factory() as db:
                        last = (await jobs.readiness(db, ws, issue, dev))["lastJob"]
                    if last["status"] == "SUCCEEDED":
                        break
                    await asyncio.sleep(0.05)
                agent.cancel()
                await asyncio.gather(agent, return_exceptions=True)
                assert seen and seen[0]["id"] == job["id"] and seen[0]["repository"]["url"] == "github.com/acme/web"
                assert last["status"] == "SUCCEEDED" and last["prUrl"] == "https://github.com/acme/web/pull/3"
            finally:
                server.should_exit = True
                await serving
                async with factory() as db:
                    await db.execute(text("DELETE FROM audit_logs WHERE actor_id = ANY(:ids)"), {"ids": [owner["id"], dev["id"]]})
                    await db.commit()

    asyncio.run(run())


def _pull_request_branch(tmp_path, origin, clone):
    """`feature/air-1` on origin edits README.md; then main edits the same line, so merging conflicts.
    VI: `feature/air-1` trên origin sửa README.md; rồi main sửa cùng dòng đó, nên merge sẽ conflict."""
    _git(clone, "checkout", "-q", "-b", "feature/air-1")
    (clone / "README.md").write_text("shop branch\n")
    _git(clone, "commit", "-qam", "branch")
    _git(clone, "push", "-q", "origin", "feature/air-1")
    _git(clone, "checkout", "-q", "main")
    (clone / "README.md").write_text("shop main\n")
    _git(clone, "commit", "-qam", "main")
    _git(clone, "push", "-q", "origin", "main")


FOLLOW_UP = {**JOB, "pullRequest": "https://github.com/acme/web/pull/7"}


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_fix_conflicts_merges_the_base_into_the_pull_request_branch(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "resolve")
    origin, clone = _repository(tmp_path, ["! grep -q '<<<<<<<' README.md"])
    _pull_request_branch(tmp_path, origin, clone)
    reports, _ = _run_job({**FOLLOW_UP, "kind": "FIX_CONFLICTS"})
    assert reports[-1] == {"type": "job", "id": "job1", "status": "SUCCEEDED", "prUrl": FOLLOW_UP["pullRequest"], "summary": "Fixed totals."}
    # Pushed onto the same branch as a merge commit on top of both sides; no new pull request.
    # VI: Đẩy lên đúng branch cũ thành merge commit trên cả hai phía; không có pull request mới.
    assert _git(origin, "show", "feature/air-1:README.md") == "both sides"
    assert len(_git(origin, "log", "-1", "--format=%P", "feature/air-1").split()) == 2
    assert "pr create" not in (tmp_path / "gh.log").read_text()
    assert _git(clone, "branch", "--show-current") == "main" and _git(clone, "status", "--porcelain") == ""
    # Nothing left to merge now. VI: Giờ không còn gì để merge.
    reports, _ = _run_job({**FOLLOW_UP, "kind": "FIX_CONFLICTS"})
    assert reports[-1]["status"] == "FAILED" and "nothing to resolve" in reports[-1]["error"]


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_fix_conflicts_fails_when_markers_remain(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "nochange")
    origin, clone = _repository(tmp_path, [])
    _pull_request_branch(tmp_path, origin, clone)
    reports, _ = _run_job({**FOLLOW_UP, "kind": "FIX_CONFLICTS"})
    assert reports[-1]["status"] == "FAILED" and "README.md" in reports[-1]["error"]
    assert _git(origin, "log", "-1", "--format=%s", "feature/air-1") == "branch"


@pytest.mark.skipif(sys.platform == "win32", reason="fake tools are POSIX scripts")
def test_address_review_gives_claude_the_feedback_and_pushes_to_the_branch(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "change")
    origin, clone = _repository(tmp_path, [])
    _pull_request_branch(tmp_path, origin, clone)
    seen = []
    real = worker.claude

    async def spy(cwd, job, task_prompt=None):
        seen.append(task_prompt)
        return await real(cwd, job, task_prompt)

    monkeypatch.setattr(worker, "claude", spy)
    reports, _ = _run_job({**FOLLOW_UP, "kind": "ADDRESS_REVIEW"})
    assert reports[-1]["status"] == "SUCCEEDED" and reports[-1]["prUrl"] == FOLLOW_UP["pullRequest"]
    assert "Rename the total" in seen[0] and "Use Decimal" in seen[0] and '"file": "README.md"' in seen[0]
    assert _git(origin, "log", "-1", "--format=%s", "feature/air-1") == "AIR-1: address review comments"
    assert _git(origin, "show", "feature/air-1:CHANGE.md") == "fixed"


def test_comment_request_continues_on_the_pull_request(tmp_path, monkeypatch):
    _fake_tools(tmp_path, monkeypatch, "change")
    origin, clone = _repository(tmp_path, [])
    _pull_request_branch(tmp_path, origin, clone)
    seen = []
    real = worker.claude

    async def spy(cwd, job, task_prompt=None):
        seen.append(task_prompt)
        return await real(cwd, job, task_prompt)

    monkeypatch.setattr(worker, "claude", spy)
    request = {"author": "Dev", "content": "@Claude rename total to grandTotal"}
    reports, _ = _run_job({**FOLLOW_UP, "kind": "REQUEST", "request": request})
    assert reports[-1]["status"] == "SUCCEEDED" and reports[-1]["prUrl"] == FOLLOW_UP["pullRequest"]
    assert "rename total to grandTotal" in seen[0] and "REQUEST is the comment" in seen[0]
    assert _git(origin, "log", "-1", "--format=%s", "feature/air-1") == "AIR-1: follow up on a comment"
