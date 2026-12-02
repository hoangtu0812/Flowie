"""Starting `flowie-agent run` with the user's session: launchd on macOS, Task Scheduler on Windows.
VI: Khởi động `flowie-agent run` cùng phiên đăng nhập: launchd trên macOS, Task Scheduler trên Windows."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from xml.sax.saxutils import escape

LABEL = "vn.com.bsr.flowie-agent"
TASK = "FlowieAgent"


def agent_command() -> list[str]:
    program = shutil.which("flowie-agent")
    return [program, "run"] if program else [sys.executable, "-m", "flowie_agent", "run"]


def plist(command: list[str], log_dir: Path, path: str = "") -> str:
    """A LaunchAgent that starts at login and restarts the agent if it exits.
    VI: LaunchAgent chạy khi đăng nhập và khởi động lại agent nếu nó thoát."""
    arguments = "".join(f"<string>{escape(part)}</string>" for part in command)
    log = escape(str(log_dir / "agent.log"))
    # launchd starts agents with a bare PATH (/usr/bin:/bin:…), so `claude`, `gh` and Homebrew tools
    # would be missing; the PATH of the shell that ran install-service is kept instead.
    # VI: launchd khởi động agent với PATH tối giản (/usr/bin:/bin:…), nên `claude`, `gh` và công cụ
    # VI: Homebrew sẽ không tìm thấy; giữ PATH của shell đã chạy install-service.
    environment = f"<key>EnvironmentVariables</key><dict><key>PATH</key><string>{escape(path)}</string></dict>" if path else ""
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
        '<plist version="1.0"><dict>'
        f"<key>Label</key><string>{LABEL}</string>"
        f"<key>ProgramArguments</key><array>{arguments}</array>"
        f"{environment}<key>RunAtLoad</key><true/>"
        # Exit 0 means the machine was revoked; restart only after a crash.
        # VI: Thoát mã 0 nghĩa là máy đã bị thu hồi; chỉ khởi động lại khi bị lỗi.
        "<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>"
        "<key>ThrottleInterval</key><integer>30</integer>"
        f"<key>StandardOutPath</key><string>{log}</string>"
        f"<key>StandardErrorPath</key><string>{log}</string>"
        "</dict></plist>\n"
    )


def windows_task(command: list[str]) -> list[str]:
    action = subprocess.list2cmdline(command)
    return ["schtasks", "/Create", "/F", "/SC", "ONLOGON", "/RL", "LIMITED", "/TN", TASK, "/TR", action]


def install(log_dir: Path) -> str:
    command = agent_command()
    if sys.platform == "darwin":
        target = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
        target.parent.mkdir(parents=True, exist_ok=True)
        log_dir.mkdir(parents=True, exist_ok=True)
        target.write_text(plist(command, log_dir, os.environ.get("PATH", "")), encoding="utf-8")
        domain = f"gui/{os.getuid()}"
        subprocess.run(["launchctl", "bootout", domain, str(target)], capture_output=True)
        subprocess.run(["launchctl", "bootstrap", domain, str(target)], check=True)
        return f"Installed {target}; logs in {log_dir / 'agent.log'}."
    if os.name == "nt":
        subprocess.run(windows_task(command), check=True, capture_output=True)
        subprocess.run(["schtasks", "/Run", "/TN", TASK], capture_output=True)
        return f"Installed the {TASK} task; it starts when you sign in to Windows."
    raise RuntimeError("Automatic start is supported on macOS and Windows. Run `flowie-agent run` yourself.")


def uninstall() -> str:
    if sys.platform == "darwin":
        target = Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}", str(target)], capture_output=True)
        target.unlink(missing_ok=True)
        return "Removed the LaunchAgent."
    if os.name == "nt":
        subprocess.run(["schtasks", "/Delete", "/F", "/TN", TASK], capture_output=True)
        return f"Removed the {TASK} task."
    return "Nothing to remove on this platform."
