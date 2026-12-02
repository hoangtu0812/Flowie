from __future__ import annotations

from typing import Any

from fastapi import Depends, Request, WebSocket
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.errors import ApiError
from ...core.utc_responses import UtcAPIRouter
from ...db.session import get_session
from ..identity.auth import current_user
from . import service
from .connection import serve_machine
from .service import MachineRename, PairingCode, PairingExchange, PairingStart

router = UtcAPIRouter(prefix="/api/v1/developer-machines", tags=["developer-machines"])


def _bearer(request: Request) -> str:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise ApiError(401, "A machine token is required.", "Unauthorized")
    return token.strip()


@router.get("")
async def list_machines(user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return {"data": await service.list_machines(db, user)}


# Agent endpoints: called by `flowie-agent` without a browser session.
# VI: Endpoint cho agent: `flowie-agent` gọi mà không có phiên trình duyệt.
@router.post("/pairings", status_code=201)
async def start_pairing(payload: PairingStart, request: Request, db: AsyncSession = Depends(get_session)):
    settings = request.app.state.settings
    ip = request.client.host if request.client else "unknown"
    return {"data": await service.start_pairing(db, settings.auth_jwt_secret, ip, settings.app_url, payload)}


@router.post("/pairings/token")
async def exchange_pairing(payload: PairingExchange, db: AsyncSession = Depends(get_session)):
    return {"data": await service.exchange_pairing(db, payload.deviceCode)}


@router.websocket("/connect")
async def machine_connection(websocket: WebSocket) -> None:
    await serve_machine(websocket)


@router.get("/self")
async def machine_self(request: Request, db: AsyncSession = Depends(get_session)):
    return {"data": service.present(await service.authenticate(db, _bearer(request)))}


# Browser endpoints: the signed-in user reviews and approves a pairing code.
# VI: Endpoint cho trình duyệt: user đã đăng nhập xem và duyệt mã ghép.
@router.post("/pairings/lookup")
async def lookup_pairing(
    payload: PairingCode, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)
):
    return {"data": await service.lookup_pairing(db, request.app.state.settings.auth_jwt_secret, user, payload.userCode)}


@router.post("/pairings/approve")
async def approve_pairing(
    payload: PairingCode, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)
):
    await service.approve_pairing(db, request.app.state.settings.auth_jwt_secret, user, payload.userCode)
    return {"data": {"approved": True}}


@router.patch("/{machine_id}")
async def rename_machine(
    machine_id: str, payload: MachineRename, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)
):
    return {"data": await service.rename(db, user, machine_id, payload)}


@router.post("/{machine_id}/activate")
async def activate_machine(machine_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)):
    return {"data": await service.activate(db, user, machine_id)}


@router.delete("/{machine_id}")
async def revoke_machine(machine_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)):
    await service.revoke(db, user, machine_id)
    return {"data": {"id": machine_id, "revoked": True}}
