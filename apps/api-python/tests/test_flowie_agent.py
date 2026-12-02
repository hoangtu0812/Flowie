import asyncio
import json
import os
import plistlib
import socket
import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts" / "flowie-agent"))

from app.modules.developer_machines.service import canonical_repo_url  # noqa: E402
from flowie_agent import autostart, cli, link, probe  # noqa: E402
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

    shown = []
    client = httpx.Client(transport=httpx.MockTransport(handler))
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
    assert saved["repos"] == {"github.com/hoangtu0812/Flowie": str(clone)}
    beat = json.loads(link.heartbeat(sorted(saved["repos"]), {"claudeVersion": "2", "claudeLoggedIn": True}))
    assert beat["repos"] == ["github.com/hoangtu0812/Flowie"] and str(clone) not in json.dumps(beat)
    cli.main(["repos", "remove", str(clone)])
    assert json.loads((tmp_path / "home" / "config.json").read_text())["repos"] == {}
    with pytest.raises(SystemExit):
        cli.main(["repos", "add", str(tmp_path)])
    assert "token" not in capsys.readouterr().out


def test_autostart_definitions_restart_only_after_a_crash(tmp_path):
    loaded = plistlib.loads(autostart.plist(["/opt/bin/flowie-agent", "run"], tmp_path).encode())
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
    secret = "agent-test-secret-at-least-32-characters"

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
