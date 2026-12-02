"""Child processes for a job: hard timeouts, whole-tree stop on cancel, and a short output tail.
VI: Tiến trình con của job: timeout cứng, dừng cả cây tiến trình khi huỷ, và giữ phần cuối output."""

from __future__ import annotations

import asyncio
import os
import shutil
import signal
import subprocess
from collections import deque
from collections.abc import Callable

# Stream-JSON events can carry whole files, so one line may exceed asyncio's 64 KiB default.
# VI: Sự kiện stream-JSON có thể chứa nguyên file nên một dòng có thể vượt mặc định 64 KiB của asyncio.
LINE_LIMIT = 16 * 1024 * 1024


class ProcessError(RuntimeError):
    def __init__(self, message: str, tail: str = ""):
        super().__init__(message)
        self.tail = tail


def child_environment() -> dict[str, str]:
    """The agent's environment minus Flowie settings; tests and git need the rest (PATH, proxies, SSH agent).
    VI: Môi trường của agent bỏ các biến Flowie; test và git cần phần còn lại (PATH, proxy, SSH agent)."""
    return {key: value for key, value in os.environ.items() if not key.upper().startswith("FLOWIE_")}


async def _stop(process: asyncio.subprocess.Process) -> None:
    if process.returncode is not None:
        return
    if os.name == "nt":
        killer = await asyncio.create_subprocess_exec(
            "taskkill", "/PID", str(process.pid), "/T", "/F", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        await killer.wait()
    else:
        try:
            os.killpg(process.pid, signal.SIGTERM)
        except ProcessLookupError:
            return
    try:
        await asyncio.wait_for(process.wait(), 5)
    except TimeoutError:
        if os.name != "nt":
            os.killpg(process.pid, signal.SIGKILL)
        await process.wait()


async def run(
    argv: list[str],
    cwd: str,
    timeout: float,
    *,
    stdin: str | None = None,
    shell: bool = False,
    on_line: Callable[[str], None] | None = None,
    tail_lines: int = 60,
) -> tuple[int, str]:
    """Runs one command in its own process group and returns (exit code, last lines of stdout+stderr).
    A timeout or cancellation stops the whole group, so test runners and Claude subprocesses die too.
    VI: Chạy một lệnh trong nhóm tiến trình riêng, trả (mã thoát, các dòng cuối stdout+stderr). Hết giờ
    VI: hoặc bị huỷ thì dừng cả nhóm, nên tiến trình con của test runner và Claude cũng dừng."""
    options: dict = (
        {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
    )
    if shell:
        process = await asyncio.create_subprocess_shell(
            argv[0], cwd=cwd, env=child_environment(), stdin=subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT, limit=LINE_LIMIT, **options,
        )
    else:
        program = shutil.which(argv[0])
        if not program:
            raise ProcessError(f"`{argv[0]}` is not installed or not on PATH.")
        process = await asyncio.create_subprocess_exec(
            program, *argv[1:], cwd=cwd, env=child_environment(),
            stdin=asyncio.subprocess.PIPE if stdin is not None else subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT if on_line is None else subprocess.DEVNULL,
            limit=LINE_LIMIT, **options,
        )
    tail: deque[str] = deque(maxlen=tail_lines)

    async def pump() -> None:
        if stdin is not None and process.stdin:
            process.stdin.write(stdin.encode("utf-8"))
            await process.stdin.drain()
            process.stdin.close()
        assert process.stdout
        async for raw in process.stdout:
            line = raw.decode("utf-8", errors="replace").rstrip("\r\n")
            if on_line:
                on_line(line)
            else:
                tail.append(line[:500])
        await process.wait()

    try:
        await asyncio.wait_for(pump(), timeout)
    except TimeoutError as error:
        await _stop(process)
        raise ProcessError(f"`{argv[0].split()[0]}` took longer than {int(timeout // 60)} minutes.", "\n".join(tail)) from error
    except BaseException:
        await _stop(process)
        raise
    return process.returncode or 0, "\n".join(tail)
