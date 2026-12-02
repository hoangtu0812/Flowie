"""`flowie-agent` commands: login, logout, repos, status, run, install-service, uninstall-service.
VI: Các lệnh `flowie-agent`: login, logout, repos, status, run, install-service, uninstall-service."""

from __future__ import annotations

import argparse
import asyncio
import os
import platform
import sys
import webbrowser
from datetime import datetime

from . import __version__, autostart, config, link, probe


def _log(message: str) -> None:
    print(f"{datetime.now():%Y-%m-%d %H:%M:%S} {message}", flush=True)


def _signed_in() -> tuple[dict, str]:
    settings = config.load()
    token = config.get_token(settings["api"]) if settings.get("api") else None
    if not token:
        raise SystemExit("This machine is not paired. Run `flowie-agent login --api <Flowie API URL>` first.")
    return settings, token


def login(args) -> None:
    api = (args.api or os.environ.get("FLOWIE_API_URL") or config.load().get("api") or "").rstrip("/")
    if not api.startswith(("https://", "http://")):
        raise SystemExit("Give the Flowie API address, for example --api https://flowie.example.com/api/v1")
    name = args.name or platform.node() or "Developer machine"

    def show(pairing: dict) -> None:
        print(f"\nPairing code: {pairing['userCode']}\nApprove it in Flowie: {pairing['verificationUrl']}\n")
        if not args.no_browser:
            webbrowser.open(pairing["verificationUrl"])
        print("Waiting for approval…", flush=True)

    result = link.pair(api, name, probe.os_name(), show)
    config.set_token(api, result["token"])
    config.save({**config.load(), "api": api, "machineId": result["machine"]["id"], "name": result["machine"]["name"]})
    active = "It is your active machine." if result["machine"]["active"] else "Make it active in Flowie to take work."
    print(f"Paired as “{result['machine']['name']}”. {active}")


def logout(_args) -> None:
    settings = config.load()
    if settings.get("api"):
        config.delete_token(settings["api"])
    config.config_path().unlink(missing_ok=True)
    print("Signed out. Revoke the machine in Flowie → Settings → Developer machines if you no longer use it.")


def _mapped(settings: dict) -> dict[str, dict]:
    # Older configs stored only the folder. VI: Cấu hình cũ chỉ lưu thư mục.
    return {
        url: entry if isinstance(entry, dict) else {"path": entry, "tests": []}
        for url, entry in settings.get("repos", {}).items()
    }


def repos(args) -> None:
    """Maps a repository to a local clone and the test commands the agent runs before pushing.
    Tests are declared here, on the developer's machine, never received from Flowie.
    VI: Map repo với clone local và các lệnh test agent chạy trước khi push. Lệnh test khai báo tại đây,
    VI: trên máy developer, không bao giờ nhận từ Flowie."""
    settings = config.load()
    mapped = _mapped(settings)
    if args.action == "add":
        try:
            url = probe.repository_remote(args.folder)
        except ValueError as error:
            raise SystemExit(str(error)) from error
        mapped[url] = {"path": os.path.abspath(os.path.expanduser(args.folder)), "tests": args.test or []}
        print(f"Mapped {url} → {mapped[url]['path']}")
    elif args.action == "remove":
        target = probe.canonical_repo_url(args.folder) or os.path.abspath(os.path.expanduser(args.folder))
        mapped = {url: entry for url, entry in mapped.items() if target not in (url, entry["path"])}
    for url, entry in sorted(mapped.items()):
        tests = "; ".join(entry["tests"]) or "no test commands"
        print(f"{url}\t{entry['path']}\t{tests}")
    if args.action != "list":
        config.save({**settings, "repos": mapped})


def status(_args) -> int:
    """Prints each check with OK/FAIL and returns 1 when anything blocks AI work on this machine.
    VI: In từng mục kiểm tra kèm OK/FAIL và trả 1 khi có điều gì chặn việc chạy AI trên máy này."""
    settings = config.load()
    claude = probe.claude_status()
    checks = [
        ("Claude Code installed", bool(claude["claudeVersion"]), claude["claudeVersion"] or "install Claude Code"),
        ("Claude Code signed in", claude["claudeLoggedIn"], "run `claude` and sign in" if not claude["claudeLoggedIn"] else "ok"),
        ("Repositories mapped", bool(settings.get("repos")), f"{len(settings.get('repos', {}))} mapped" if settings.get("repos") else "run `flowie-agent repos add <folder>`"),
    ]
    token = config.get_token(settings["api"]) if settings.get("api") else None
    if not token:
        checks.append(("Paired with Flowie", False, "run `flowie-agent login --api <Flowie API URL>`"))
    else:
        try:
            machine = link.whoami(settings["api"], token)
            checks.append(("Paired with Flowie", True, f"{machine['name']} ({'active' if machine['active'] else 'not active'})"))
        except link.Revoked as error:
            checks.append(("Paired with Flowie", False, str(error)))
        except Exception as error:  # noqa: BLE001 - report any network failure as a failed check
            checks.append(("Flowie reachable", False, f"{settings['api']}: {type(error).__name__}"))
    for label, ok, detail in checks:
        print(f"[{'OK' if ok else 'FAIL'}] {label}: {detail}")
    return 0 if all(ok for _, ok, _ in checks) else 1


def run(_args) -> None:
    settings, token = _signed_in()
    _log(f"flowie-agent {__version__} connecting to {settings['api']}")
    try:
        async def serve() -> None:
            await link.run_forever(settings["api"], token, sorted(settings.get("repos", {})), _log, link.Jobs(_log))

        asyncio.run(serve())
    except link.Revoked as error:
        _log(str(error))
    except KeyboardInterrupt:
        pass


def main(argv: list[str] | None = None) -> int:
    # Trust the operating system's certificates (company CAs included) instead of Python's own
    # bundle, for HTTPS and the WebSocket alike.
    # VI: Tin chứng chỉ của hệ điều hành (gồm cả CA nội bộ công ty) thay vì bộ chứng chỉ riêng
    # VI: của Python, cho cả HTTPS lẫn WebSocket.
    try:
        import truststore
    except ImportError:  # tests import the package without its dependencies; VI: test import gói không kèm phụ thuộc
        pass
    else:
        truststore.inject_into_ssl()
    parser = argparse.ArgumentParser(prog="flowie-agent", description="Connect this computer to Flowie for AI coding work.")
    parser.add_argument("--version", action="version", version=__version__)
    commands = parser.add_subparsers(dest="command", required=True)
    sign_in = commands.add_parser("login", help="pair this computer with your Flowie account")
    sign_in.add_argument("--api", help="Flowie API address, e.g. https://flowie.example.com/api/v1")
    sign_in.add_argument("--name", help="machine name shown in Flowie (default: host name)")
    sign_in.add_argument("--no-browser", action="store_true", help="print the link instead of opening it")
    commands.add_parser("logout", help="forget the machine token on this computer")
    mapping = commands.add_parser("repos", help="map repositories to the local clones the agent works in")
    mapping.add_argument("action", choices=["add", "remove", "list"])
    mapping.add_argument("folder", nargs="?", default=".")
    mapping.add_argument("--test", action="append", metavar="COMMAND",
                         help="command that must pass before pushing, e.g. --test \"pnpm test\" (repeatable)")
    commands.add_parser("status", aliases=["doctor"], help="check Claude Code, repositories and the Flowie link")
    commands.add_parser("run", help="stay connected to Flowie and send heartbeats")
    commands.add_parser("install-service", help="start `flowie-agent run` when you sign in")
    commands.add_parser("uninstall-service", help="stop starting the agent at sign-in")
    args = parser.parse_args(argv)
    handlers = {
        "login": login, "logout": logout, "repos": repos, "status": status, "doctor": status, "run": run,
        "install-service": lambda _: print(autostart.install(config.config_dir() / "logs")),
        "uninstall-service": lambda _: print(autostart.uninstall()),
    }
    return handlers[args.command](args) or 0


if __name__ == "__main__":
    sys.exit(main())
