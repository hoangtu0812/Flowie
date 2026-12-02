from __future__ import annotations

from typing import Any

from fastapi import Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.utc_responses import UtcAPIRouter
from ...db.session import get_session
from ..identity.auth import current_user
from . import service
from .service import JobInput

router = UtcAPIRouter(prefix="/api/v1/agent-jobs", tags=["agent-jobs"])


@router.get("/readiness")
async def readiness(
    workspaceId: str = Query(min_length=1),
    issueId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    data = await service.readiness(db, workspaceId, issueId, user)
    await db.commit()
    return {"data": data}


@router.get("")
async def list_jobs(
    workspaceId: str = Query(min_length=1),
    issueId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    data = await service.list_jobs(db, workspaceId, issueId, user)
    await db.commit()
    return {"data": data}


@router.post("", status_code=201)
async def create_job(
    payload: JobInput,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.create_job(db, workspaceId, user, payload)}


@router.post("/{job_id}/cancel")
async def cancel_job(
    job_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
):
    return {"data": await service.cancel_job(db, workspaceId, job_id, user)}
