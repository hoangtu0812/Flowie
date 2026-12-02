"""Talking to Flowie: device-code pairing over HTTPS and the live WebSocket that sends heartbeats.
VI: Giao tiếp với Flowie: ghép máy kiểu device code qua HTTPS và WebSocket gửi heartbeat."""

from __future__ import annotations

import asyncio
import json
import random
import time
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
        answer = http.post(f"{api}/developer-machines/pairings/token", json={"deviceCode": pairing["deviceCode"]})
        if answer.status_code == 410:
            break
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


def heartbeat(repos: list[str], claude: dict) -> str:
    return json.dumps({
        "type": "heartbeat", "os": probe.os_name(), "agentVersion": __version__,
        "claudeVersion": claude["claudeVersion"], "claudeLoggedIn": claude["claudeLoggedIn"], "repos": repos,
    })


async def connect_once(api: str, token: str, repos: list[str], log: Callable[[str], None]) -> None:
    """One WebSocket session: a heartbeat at once and every 30 s, until the socket drops.
    VI: Một phiên WebSocket: gửi heartbeat ngay và mỗi 30 giây, đến khi socket rớt."""
    import websockets

    claude, checked = probe.claude_status(), time.monotonic()
    try:
        async with websockets.connect(
            socket_url(api), additional_headers={"Authorization": f"Bearer {token}"}, open_timeout=30
        ) as socket:
            log("Connected to Flowie.")
            while True:
                if time.monotonic() - checked > CLAUDE_REFRESH_SECONDS:
                    claude, checked = await asyncio.to_thread(probe.claude_status), time.monotonic()
                await socket.send(heartbeat(repos, claude))
                ack = json.loads(await asyncio.wait_for(socket.recv(), 30))
                log(f"Heartbeat sent; this machine is {'active' if ack.get('active') else 'not active'}.")
                await asyncio.sleep(HEARTBEAT_SECONDS)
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


async def run_forever(api: str, token: str, repos: list[str], log: Callable[[str], None]) -> None:
    """Reconnects after any drop with jittered backoff from 1 s to 60 s; stops only when revoked.
    VI: Kết nối lại sau mỗi lần rớt với backoff ngẫu nhiên từ 1 đến 60 giây; chỉ dừng khi bị thu hồi."""
    delay = 1.0
    while True:
        started = time.monotonic()
        try:
            await connect_once(api, token, repos, log)
        except Revoked:
            raise
        except Exception as error:  # noqa: BLE001 - any network failure means "retry later"
            log(f"Connection lost ({type(error).__name__}); retrying in {delay:.0f}s.")
        if time.monotonic() - started > 120:
            delay = 1.0
        await asyncio.sleep(delay * random.uniform(0.8, 1.2))
        delay = min(delay * 2, 60.0)
