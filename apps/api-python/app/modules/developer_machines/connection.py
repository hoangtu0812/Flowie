"""The live connection of a paired machine: `flowie-agent run` holds one WebSocket open.

The server cannot reach developer computers behind NAT or VPN, so the agent dials out and keeps
the socket. Every heartbeat re-authenticates the machine token, so a revoked machine or a
deactivated user is closed with code 4401 at its next heartbeat; the agent then stops instead of
reconnecting. Messages are small JSON heartbeats: anything oversized, too frequent or malformed
closes the socket with 1008. A socket silent for longer than `idle_timeout` is closed so a
half-open connection does not keep the machine looking online.
VI: Kết nối trực tiếp của máy đã ghép: `flowie-agent run` giữ một WebSocket mở.
VI: Server không gọi vào máy developer sau NAT/VPN được, nên agent chủ động kết nối ra và giữ socket.
VI: Mỗi heartbeat xác thực lại machine token, nên máy bị thu hồi hoặc user bị vô hiệu hoá bị đóng mã
VI: 4401 ở heartbeat kế tiếp; agent khi đó dừng hẳn thay vì kết nối lại. Tin nhắn là heartbeat JSON nhỏ:
VI: tin quá lớn, quá dày hoặc sai định dạng đóng socket với mã 1008. Socket im lặng quá `idle_timeout`
VI: bị đóng để kết nối treo không làm máy trông như vẫn online.
"""

from __future__ import annotations

import asyncio
import json

from fastapi import WebSocketDisconnect
from pydantic import ValidationError

from ...core.clock import utcnow
from ...core.errors import ApiError
from ..agent_jobs import service as agent_jobs
from . import service
from .commands import HEARTBEAT_UPDATE_DEVELOPER_MACHINES

# A job report carries a summary and a log tail of up to 8 KB each.
# VI: Báo cáo job mang tóm tắt và phần cuối log, mỗi phần tối đa 8 KB.
MAX_MESSAGE = 32768
# Heartbeats come every 30 s and a job sends a handful of reports; 20 per minute leaves room for a
# reconnect burst, not for a flood.
# VI: Heartbeat đến mỗi 30 giây và một job gửi vài báo cáo; 20 tin/phút đủ cho lúc kết nối lại,
# VI: không đủ để spam.
MAX_PER_MINUTE = 20


def _token(socket) -> str | None:
    scheme, _, token = socket.headers.get("authorization", "").partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token else None


async def _heartbeat(factory, token: str, payload: service.Heartbeat) -> dict:
    async with factory() as db:
        machine = await service.authenticate(db, token)
        active = (
            await db.execute(
                HEARTBEAT_UPDATE_DEVELOPER_MACHINES,
                {
                    "id": machine["id"], "now": utcnow(), "os": payload.os, "agent": payload.agentVersion,
                    "claude": payload.claudeVersion, "logged_in": payload.claudeLoggedIn,
                    "repos": json.dumps([{"url": url} for url in payload.repo_urls()]),
                },
            )
        ).scalar_one_or_none()
        work = await agent_jobs.on_heartbeat(
            db,
            {
                **machine, "active_slot": active, "agent_version": payload.agentVersion,
                "repos": [{"url": url} for url in payload.repo_urls()],
            },
            [job[:40] for job in payload.jobs], payload.canRun,
        )
        await db.commit()
    return {"type": "ack", "machineId": machine["id"], "active": active is not None, **work}


async def _job_report(factory, token: str, update: agent_jobs.JobUpdate) -> dict:
    """Applies one job report. A rejected report answers `ok: false` with the reason instead of
    closing the socket; only a refused token (401) ends the connection.
    VI: Áp dụng một báo cáo job. Báo cáo bị từ chối trả `ok: false` kèm lý do thay vì đóng socket;
    VI: chỉ token bị từ chối (401) mới kết thúc kết nối."""
    async with factory() as db:
        machine = await service.authenticate(db, token)
        try:
            held = await agent_jobs.apply_update(db, machine, update)
        except ApiError as error:
            await db.rollback()
            return {"type": "job-ack", "id": update.id, "ok": False, "error": error.message}
        await db.commit()
    return {"type": "job-ack", "id": update.id, "ok": held}


async def serve_machine(socket, *, idle_timeout: float = 120) -> None:
    token = _token(socket)
    factory = socket.app.state.session_factory
    try:
        if not token:
            raise ApiError(401, "A machine token is required.", "Unauthorized")
        async with factory() as db:
            machine = await service.authenticate(db, token)
        # Flowie Desktop asks over HTTP (`flow_teams`) and is never handed a job here.
        # VI: Flowie Desktop hỏi qua HTTP (`flow_teams`) và không bao giờ được giao job ở đây.
        if machine["kind"] != "AGENT":
            raise ApiError(403, "This machine runs flows, not agent jobs.", "Forbidden")
    except ApiError:
        await socket.close(code=4401)
        return
    await socket.accept()
    clock = asyncio.get_running_loop()
    window, count = clock.time(), 0
    try:
        while True:
            try:
                message = await asyncio.wait_for(socket.receive_text(), idle_timeout)
            except TimeoutError:
                await socket.close(code=1001)
                return
            if clock.time() - window >= 60:
                window, count = clock.time(), 0
            count += 1
            if count > MAX_PER_MINUTE or len(message) > MAX_MESSAGE:
                await socket.close(code=1008)
                return
            try:
                kind = json.loads(message).get("type")
                if kind == "job":
                    reply = await _job_report(factory, token, agent_jobs.JobUpdate.model_validate_json(message))
                else:
                    reply = await _heartbeat(factory, token, service.Heartbeat.model_validate_json(message))
            except (ValidationError, ValueError, AttributeError):
                await socket.close(code=1008)
                return
            await socket.send_text(json.dumps(reply))
    except WebSocketDisconnect:
        pass
    except ApiError as error:
        await socket.close(code=4401 if error.status_code == 401 else 1011)
