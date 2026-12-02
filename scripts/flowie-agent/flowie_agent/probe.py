"""Facts the agent reports about this computer: OS, Claude Code version and sign-in, repositories.
VI: Thông tin agent báo về máy: hệ điều hành, phiên bản và trạng thái đăng nhập Claude Code, các repo."""

from __future__ import annotations

import json
import platform
import re
import shutil
import subprocess
from pathlib import Path


def run(args: list[str], cwd: str | None = None, timeout: float = 30) -> tuple[int, str]:
    """Runs a short command and returns (exit code, stdout); a missing program or timeout is 127.
    VI: Chạy lệnh ngắn và trả (mã thoát, stdout); thiếu chương trình hoặc quá thời gian trả 127."""
    program = shutil.which(args[0])
    if not program:
        return 127, ""
    try:
        done = subprocess.run([program, *args[1:]], cwd=cwd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return 127, ""
    return done.returncode, done.stdout


def os_name() -> str:
    if platform.system() == "Darwin":
        return f"macOS {platform.mac_ver()[0]}".strip()
    return f"{platform.system()} {platform.release()}".strip()[:40]


def claude_status() -> dict:
    """`claude --version` and `claude auth status --json`; the CLI login is separate from Claude Desktop.
    VI: `claude --version` và `claude auth status --json`; đăng nhập CLI tách khỏi Claude Desktop."""
    code, version = run(["claude", "--version"])
    if code:
        return {"claudeVersion": None, "claudeLoggedIn": False}
    code, status = run(["claude", "auth", "status", "--json"])
    try:
        logged_in = not code and json.loads(status).get("loggedIn") is True
    except ValueError:
        logged_in = False
    return {"claudeVersion": version.strip()[:80] or None, "claudeLoggedIn": logged_in}


def canonical_repo_url(value: str) -> str | None:
    """Same rules as the server's `developer_machines.service.canonical_repo_url`: `host/path`
    without scheme, credentials or `.git`, Azure SSH mapped to its HTTPS form, None for local paths.
    VI: Cùng quy tắc với `developer_machines.service.canonical_repo_url` phía server: `host/path` bỏ
    VI: scheme, thông tin đăng nhập và `.git`, SSH Azure đổi về dạng HTTPS, None với đường dẫn local."""
    match = re.fullmatch(r"(?:[a-z+]+://)?(?:[^@/]+@)?([A-Za-z0-9.-]+\.[A-Za-z]{2,})(?::\d+)?[:/](.+)", value.strip())
    if not match:
        return None
    host, path = match.group(1).lower(), match.group(2).strip("/")
    path = path[:-4] if path.endswith(".git") else path
    if host == "ssh.dev.azure.com" and path.startswith("v3/") and path.count("/") == 3:
        _, org, project, repo = path.split("/")
        host, path = "dev.azure.com", f"{org}/{project}/_git/{repo}"
    return f"{host}/{path}" if path and ".." not in path else None


def repository_remote(folder: str) -> str:
    """The canonical `origin` remote of a git checkout, or ValueError with what is wrong.
    VI: Remote `origin` đã chuẩn hoá của một git checkout, hoặc ValueError nói rõ lỗi."""
    path = Path(folder).expanduser().resolve()
    if not (path / ".git").exists():
        raise ValueError(f"{path} is not a git checkout.")
    code, remote = run(["git", "remote", "get-url", "origin"], cwd=str(path))
    url = canonical_repo_url(remote) if not code else None
    if not url:
        raise ValueError(f"{path} has no usable `origin` remote.")
    return url
