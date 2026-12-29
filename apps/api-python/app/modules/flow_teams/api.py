from __future__ import annotations

from typing import Any

from fastapi import Depends, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.errors import ApiError
from ...core.utc_responses import UtcAPIRouter
from ...db.session import get_session
from ..developer_machines.api import _bearer
from ..developer_machines.service import authenticate
from ..identity.auth import current_user
from . import service
from .contracts import Answer, Give, Publish, Settings, Sync

router = UtcAPIRouter(prefix="/api/v1/flow-teams", tags=["flow-teams"])


async def desktop(request: Request, db: AsyncSession = Depends(get_session)) -> dict:
    """The computer behind a machine token, when it is one that runs flows. VI: Máy tính sau machine token, khi đó là máy chạy quy trình."""
    machine = await authenticate(db, _bearer(request))
    if machine["kind"] != "DESKTOP":
        raise ApiError(403, "Only Flowie Desktop can do this.", "Forbidden")
    return machine


# People: `current_user` reads the session cookie of a browser and nothing else, so no MCP connection, API key or machine token can
# give a task, answer or stop. Keep it that way: agents hold such tokens. VI: Người dùng: `current_user` chỉ đọc cookie phiên của trình
# VI: duyệt, nên không kết nối MCP, API key hay machine token nào giao task, trả lời hoặc dừng được. Giữ nguyên như vậy: agent cầm các
# VI: token đó.
@router.get("")
async def read_team(
    workspaceId: str = Query(min_length=1),
    projectId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    data = await service.read_team(db, workspaceId, projectId, user)
    await db.commit()
    return {"data": data}


@router.put("")
async def change_team(
    payload: Settings,
    workspaceId: str = Query(min_length=1),
    projectId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.change_team(db, workspaceId, projectId, user, payload)}


@router.get("/runs")
async def read_issue(
    workspaceId: str = Query(min_length=1),
    issueId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    data = await service.read_issue(db, workspaceId, issueId, user)
    await db.commit()
    return {"data": data}


@router.post("/runs", status_code=201)
async def give(
    payload: Give,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.give(db, workspaceId, user, payload)}


@router.post("/runs/{run_id}/stop")
async def stop(
    run_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.stop(db, workspaceId, run_id, user)}


@router.post("/runs/{run_id}/answers", status_code=201)
async def answer(
    run_id: str,
    payload: Answer,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.answer(db, workspaceId, run_id, user, payload)}


# The computer, with its machine token. VI: Máy tính, bằng machine token.
@router.put("/machine/projects/{project_id}")
async def publish(project_id: str, payload: Publish, machine: dict = Depends(desktop), db: AsyncSession = Depends(get_session)):
    return {"data": await service.publish(db, machine, project_id, payload)}


@router.delete("/machine/projects/{project_id}")
async def withdraw(project_id: str, machine: dict = Depends(desktop), db: AsyncSession = Depends(get_session)):
    await service.withdraw(db, machine, project_id)
    return {"data": {"projectId": project_id, "withdrawn": True}}


@router.post("/machine/sync")
async def sync(payload: Sync, machine: dict = Depends(desktop), db: AsyncSession = Depends(get_session)):
    return {"data": await service.sync(db, machine, payload)}
