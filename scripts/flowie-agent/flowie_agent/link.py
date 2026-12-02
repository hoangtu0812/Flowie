"""Talking to Flowie: device-code pairing over HTTPS and the live WebSocket that sends heartbeats.
VI: Giao tiếp với Flowie: ghép máy kiểu device code qua HTTPS và WebSocket gửi heartbeat."""

from __future__ import annotations

import asyncio
import json
import random
import time
from collections import deque
from collections.abc import Callable

import httpx

from . import __version__, probe

HEARTBEAT_SECONDS = 30
# `claude auth status` starts a Node process; re-reading it every 5 minutes is fresh enough.
# VI: `claude auth status` khởi động tiến trình Node; đọc lại 5 phút một lần là đủ mới.
CLAUDE_REFRESH_SECONDS = 300
REVOKED = 4401


class Revoked(Exception):
    """Flowie refused the machine token: the machine was revoked or its owner deactivated.
    VI: Flowie từ chối machine token: máy đã bị thu hồi hoặc chủ máy bị vô hiệu hoá."""


def pair(api: str, name: str, os_name: str, show: Callable[[dict], None], client: httpx.Client | None = None) -> dict:
    """Starts a pairing, lets `show` present the code, then polls until approved or expired.
    VI: Mở phiên ghép, để `show` hiển thị mã, rồi poll đến khi được duyệt hoặc hết hạn."""
    http = client or httpx.Client(timeout=30)
    started = http.post(f"{api}/developer-machines/pairings", json={"name": name, "os": os_name})
    started.raise_for_status()
    pairing = started.json()["data"]
    show(pairing)
    deadline = time.monotonic() + pairing["expiresIn"]
    while time.monotonic() < deadline:
        time.sleep(pairing["interval"])
        try:
            answer = http.post(f"{api}/developer-machines/pairings/token", json={"deviceCode": pairing["deviceCode"]})
        except httpx.TransportError:
            # A proxy may drop an idle keep-alive connection between polls; poll again.
            # VI: Proxy có thể ngắt kết nối keep-alive nhàn rỗi giữa hai lần poll; poll lại.
            continue
        if answer.status_code == 410:
            break
        if answer.status_code >= 500:
            continue
        answer.raise_for_status()
        result = answer.json()["data"]
        if result["status"] == "approved":
            return result
    raise TimeoutError("The pairing code expired before it was approved. Run `flowie-agent login` again.")


def whoami(api: str, token: str, client: httpx.Client | None = None) -> dict:
    http = client or httpx.Client(timeout=30)
    answer = http.get(f"{api}/developer-machines/self", headers={"Authorization": f"Bearer {token}"})
    if answer.status_code == 401:
        raise Revoked("Flowie no longer accepts this machine. Run `flowie-agent login` again.")
    answer.raise_for_status()
    return answer.json()["data"]


def socket_url(api: str) -> str:
    scheme, rest = api.split("://", 1)
    return f"{'wss' if scheme == 'https' else 'ws'}://{rest}/developer-machines/connect"


def heartbeat(repos: list[str], claude: dict, can_run: bool = False, held: list[str] | None = None) -> str:
    return json.dumps({
        "type": "heartbeat", "os": probe.os_name(), "agentVersion": __version__,
        "claudeVersion": claude["claudeVersion"], "claudeLoggedIn": claude["claudeLoggedIn"], "repos": repos,
        "canRun": can_run, "jobs": held or [],
    })


class Jobs:
    """The job this machine is running and the reports waiting to be sent. It outlives a single
    connection: a job keeps running through network drops, its reports wait in the outbox, and the
    next heartbeat after reconnecting renews its lease.
    VI: Job máy đang chạy và các báo cáo chờ gửi. Đối tượng sống lâu hơn một kết nối: job vẫn chạy khi
    VI: rớt mạng, báo cáo chờ trong outbox, và heartbeat đầu tiên sau khi kết nối lại gia hạn lease."""

    def __init__(self, log: Callable[[str], None], runner: Callable | None = None):
        from .worker import run_job

        self.log, self.runner = log, runner or run_job
        self.outbox: deque[dict] = deque()
        self.ready = asyncio.Event()
        self.current: tuple[str, asyncio.Task] | None = None

    def held(self) -> list[str]:
        return [self.current[0]] if self.current and not self.current[1].done() else []

    async def report(self, message: dict) -> None:
        self.outbox.append(message)
        self.ready.set()

    def accept(self, job: dict) -> None:
        if self.held():
            return
        self.log(f"{job['identifier']}: received “{job['title']}”.")
        self.current = (job["id"], asyncio.create_task(self.runner(job, self.report, self.log)))

    def release(self, ids: list[str]) -> None:
        if self.current and self.current[0] in ids and not self.current[1].done():
            self.current[1].cancel()
            # Reports of a job Flowie took back are pointless. VI: Báo cáo của job đã bị lấy lại là vô ích.
            self.outbox = deque(item for item in self.outbox if item.get("id") not in ids)


async def connect_once(
    api: str, token: str, repos: list[str], log: Callable[[str], None], jobs: Jobs | None = None
) -> None:
    """One WebSocket session: a heartbeat at once and every 30 s, job reports as they come, until the
    socket drops. Each message gets exactly one reply; a report leaves the outbox only once answered.
    VI: Một phiên WebSocket: heartbeat ngay và mỗi 30 giây, báo cáo job khi có, đến khi socket rớt. Mỗi
    VI: tin nhận đúng một phản hồi; báo cáo chỉ rời outbox khi đã được trả lời."""
    import websockets

    claude, checked = probe.claude_status(), time.monotonic()
    try:
        async with websockets.connect(
            socket_url(api), additional_headers={"Authorization": f"Bearer {token}"}, open_timeout=30,
            max_size=2**20,
        ) as socket:
            log("Connected to Flowie.")
            active = None
            while True:
                if time.monotonic() - checked > CLAUDE_REFRESH_SECONDS:
                    claude, checked = await asyncio.to_thread(probe.claude_status), time.monotonic()
                await socket.send(heartbeat(repos, claude, jobs is not None, jobs.held() if jobs else []))
                ack = json.loads(await asyncio.wait_for(socket.recv(), 30))
                if ack.get("active") != active:
                    active = ack.get("active")
                    log(f"This machine is {'active' if active else 'not active'} in Flowie.")
                if jobs is not None:
                    jobs.release(ack.get("release") or [])
                    if ack.get("job"):
                        jobs.accept(ack["job"])
                deadline = time.monotonic() + HEARTBEAT_SECONDS
                while (left := deadline - time.monotonic()) > 0:
                    if jobs is None or not jobs.outbox:
                        if jobs is not None:
                            jobs.ready.clear()
                        try:
                            await asyncio.wait_for(jobs.ready.wait() if jobs else asyncio.sleep(left), left)
                        except TimeoutError:
                            break
                        continue
                    message = jobs.outbox[0]
                    await socket.send(json.dumps(message))
                    reply = json.loads(await asyncio.wait_for(socket.recv(), 30))
                    if jobs.outbox and jobs.outbox[0] is message:
                        jobs.outbox.popleft()
                    if reply.get("ok") is False:
                        log(f"Flowie did not accept a job report: {reply.get('error') or 'the job is no longer held'}.")
                        if message.get("status") == "RUNNING":
                            jobs.release([message["id"]])
    except websockets.ConnectionClosed as closed:
        if closed.rcvd and closed.rcvd.code == REVOKED:
            raise Revoked("Flowie revoked this machine. Run `flowie-agent login` to pair it again.") from closed
        raise
    except websockets.InvalidStatus as refused:
        # The server closes before accepting when the token is refused, which arrives as HTTP 403.
        # VI: Server đóng trước khi chấp nhận khi token bị từ chối, phía agent nhận là HTTP 403.
        if refused.response.status_code in (401, 403):
            raise Revoked("Flowie refused this machine token. Run `flowie-agent login` again.") from refused
        raise


async def run_forever(
    api: str, token: str, repos: list[str], log: Callable[[str], None], jobs: Jobs | None = None
) -> None:
    """Reconnects after any drop with jittered backoff from 1 s to 60 s; stops only when revoked.
    VI: Kết nối lại sau mỗi lần rớt với backoff ngẫu nhiên từ 1 đến 60 giây; chỉ dừng khi bị thu hồi."""
    delay = 1.0
    while True:
        started = time.monotonic()
        try:
            await connect_once(api, token, repos, log, jobs)
        except Revoked:
            if jobs is not None:
                jobs.release(jobs.held())
            raise
        except Exception as error:  # noqa: BLE001 - any network failure means "retry later"
            log(f"Connection lost ({type(error).__name__}); retrying in {delay:.0f}s.")
        if time.monotonic() - started > 120:
            delay = 1.0
        await asyncio.sleep(delay * random.uniform(0.8, 1.2))
        delay = min(delay * 2, 60.0)
