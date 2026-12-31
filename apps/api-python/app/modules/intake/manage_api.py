"""Portals and their requests, as the receiving team sees them inside Flowie (DTD-1880).

Every route names the workspace in the query: the app-wide read-only check needs it, and a portal of
another workspace is a 404.
VI: Các cổng và bài gửi, theo góc nhìn của team tiếp nhận trong Flowie (DTD-1880). Mọi route đều ghi
VI: workspace trên query: lớp chặn chỉ đọc toàn app cần nó, và cổng của workspace khác trả 404.
"""

from __future__ import annotations

from secrets import token_urlsafe
from typing import Annotated, Any, Literal

from fastapi import Depends, Query, Request
from pydantic import AfterValidator, BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..access.projects import workspace_access
from ..audit.write import record_change
from ..identity.auth import _microsoft_client, current_user
from .access import (
    managed_portal,
    may_manage,
    may_publish,
    may_triage,
    not_found,
    same_origin,
)
from .commands import (
    CREATE_PORTAL_INSERT_INTAKE_PORTALS,
    DROP_FILES_DELETE_ATTACHMENTS,
    REMOVE_PARTICIPANT_UPDATE_INTAKE_PARTICIPANTS,
    SAVE_INTRO_UPDATE_INTAKE_PORTALS,
    SET_PROJECTS_DELETE_INTAKE_PORTAL_PROJECTS,
    SET_PROJECTS_INSERT_INTAKE_PORTAL_PROJECTS,
    UPDATE_PORTAL_UPDATE_INTAKE_PORTALS,
)
from .files import (
    CHANGED,
    MAX_INTRO,
    excerpt,
    read_draft,
    record_files,
    remove_files,
    stored_files,
)
from .present import conversation, portal_intro, results_of, team_part
from .queries import (
    LIST_MANAGED_SELECT_INTAKE_PORTALS,
    LIST_SUBMISSIONS_SELECT_INTAKE_SUBMISSIONS,
    LOCK_PORTAL_SELECT_INTAKE_PORTALS,
    MANAGEABLE_TEAMS_SELECT_TEAMS,
    PARTICIPANTS_SELECT_INTAKE_PARTICIPANTS,
    PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS,
    SUBMISSION_SELECT_INTAKE_SUBMISSIONS,
    TEAM_PROJECTS_SELECT_PROJECTS,
)
from .revisions import edit, history
from .status import CLOSED, request_status

router = APIRouter(prefix="/api/v1/intake/manage", tags=["intake"], dependencies=[Depends(same_origin)])
PAGE = 50
WorkspaceId = Query(min_length=1)


def _one_line(value: str | None) -> str | None:
    return " ".join((value or "").split()) or None


Department = Annotated[str | None, Field(max_length=120), AfterValidator(_one_line)]


class PortalInput(BaseModel):
    teamId: str = Field(min_length=1)
    name: str = Field(min_length=2, max_length=120)
    defaultDepartment: Department = None
    projectIds: list[str] = Field(min_length=1, max_length=50)


class PortalChange(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    defaultDepartment: Department = None
    projectIds: list[str] | None = Field(default=None, min_length=1, max_length=50)
    status: Literal["open", "paused", "closed"] | None = None
    archived: Literal[True] | None = None


class ParticipantChange(BaseModel):
    removed: bool


async def _portals(db: AsyncSession, workspace_id: str, user_id: str) -> list[dict[str, Any]]:
    rows = (await db.execute(LIST_MANAGED_SELECT_INTAKE_PORTALS, {"workspace_id": workspace_id, "user_id": user_id})).mappings().all()
    projects: dict[str, list[dict[str, str]]] = {row["id"]: [] for row in rows}
    for item in (await db.execute(PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS, {"portal_ids": list(projects)})).mappings():
        projects[item["portal_id"]].append({"id": item["id"], "name": item["name"]})
    return [
        {"id": row["id"], "name": row["name"], "defaultDepartment": row["default_department"], "status": row["status"], "sharePath": f"/intake/join/{row['share_token']}",
         "team": {"id": row["team_id"], "name": row["team_name"]}, "projects": projects[row["id"]], "submissions": row["submissions"], "waiting": row["waiting"],
         "participants": row["participants"], "canManage": may_manage(row), "createdAt": row["created_at"]}
        for row in rows
    ]


async def _portal(db: AsyncSession, workspace_id: str, portal_id: str, user_id: str) -> dict[str, Any]:
    return {"data": next(item for item in await _portals(db, workspace_id, user_id) if item["id"] == portal_id)}


async def _set_projects(db: AsyncSession, workspace_id: str, team_id: str, portal_id: str, project_ids: list[str]) -> None:
    wanted = sorted(set(project_ids))
    found = (await db.execute(TEAM_PROJECTS_SELECT_PROJECTS, {"workspace_id": workspace_id, "team_id": team_id, "project_ids": wanted})).scalars().all()
    if len(found) != len(wanted):
        raise ApiError(400, "Every project must belong to the receiving team.", "Bad Request")
    await db.execute(SET_PROJECTS_DELETE_INTAKE_PORTAL_PROJECTS, {"portal_id": portal_id})
    await db.execute(SET_PROJECTS_INSERT_INTAKE_PORTAL_PROJECTS, {"portal_id": portal_id, "project_ids": wanted})


async def _teams(db: AsyncSession, workspace_id: str, user_id: str) -> list[dict[str, Any]]:
    teams: dict[str, dict[str, Any]] = {}
    for row in (await db.execute(MANAGEABLE_TEAMS_SELECT_TEAMS, {"workspace_id": workspace_id, "user_id": user_id})).mappings():
        team = teams.setdefault(row["id"], {"id": row["id"], "name": row["name"], "projects": []})
        if row["project_id"]:
            team["projects"].append({"id": row["project_id"], "name": row["project_name"]})
    return list(teams.values())


@router.get("/portals")
async def list_portals(request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """The caller's portals, and in `meta` the teams they may open one for.
    VI: Các cổng của người gọi, và trong `meta` là các team mà họ được mở cổng.
    """
    await workspace_access(db, workspaceId, user["id"])
    return {
        "data": await _portals(db, workspaceId, user["id"]),
        "meta": {"teams": await _teams(db, workspaceId, user["id"]), "microsoft": _microsoft_client(request.app.state.settings).enabled},
    }


@router.post("/portals", status_code=201)
async def create_portal(payload: PortalInput, request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    if not any(team["id"] == payload.teamId for team in await _teams(db, workspaceId, user["id"])):
        raise ApiError(403, "Only a team lead or a workspace administrator can open a portal.", "Forbidden")
    if not _microsoft_client(request.app.state.settings).enabled:
        raise ApiError(409, "Set up Microsoft sign-in on the server before opening a portal.", "Conflict")
    portal_id = cuid()
    await db.execute(
        CREATE_PORTAL_INSERT_INTAKE_PORTALS,
        {"id": portal_id, "workspace_id": workspaceId, "team_id": payload.teamId, "name": payload.name.strip(), "default_department": payload.defaultDepartment, "share_token": token_urlsafe(32), "user_id": user["id"], "now": utcnow()},
    )
    await _set_projects(db, workspaceId, payload.teamId, portal_id, payload.projectIds)
    await record_change(db, workspaceId, user["id"], "intake_portal.created", "intake_portal", portal_id)
    await db.commit()
    return await _portal(db, workspaceId, portal_id, user["id"])


async def _save(db: AsyncSession, portal: Any, user_id: str, fields: tuple[str, ...], **changes: Any) -> None:
    kept = {key: portal[key] for key in ("id", "name", "default_department", "status", "share_token", "archived_at")}
    await db.execute(UPDATE_PORTAL_UPDATE_INTAKE_PORTALS, {**kept, **changes, "now": utcnow()})
    await record_change(db, portal["workspace_id"], user_id, "intake_portal.updated", "intake_portal", portal["id"], fields=fields)


@router.patch("/portals/{portal_id}")
async def update_portal(portal_id: str, payload: PortalChange, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await managed_portal(db, workspaceId, portal_id, user["id"])
    changes: dict[str, Any] = {}
    if payload.name is not None:
        changes["name"] = payload.name.strip()
    if "defaultDepartment" in payload.model_fields_set:
        changes["default_department"] = payload.defaultDepartment
    if payload.status:
        changes["status"] = payload.status
    if payload.archived:
        changes["archived_at"] = utcnow()
    if payload.projectIds is not None:
        await _set_projects(db, workspaceId, portal["team_id"], portal_id, payload.projectIds)
    await _save(db, portal, user["id"], tuple(payload.model_dump(exclude_unset=True)), **changes)
    await db.commit()
    return {"data": {"id": portal_id, "archived": True}} if payload.archived else await _portal(db, workspaceId, portal_id, user["id"])


@router.get("/portals/{portal_id}/intro")
async def get_intro(portal_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await managed_portal(db, workspaceId, portal_id, user["id"])
    return {"data": await portal_intro(db, portal_id)}


@router.put("/portals/{portal_id}/intro")
async def save_intro(portal_id: str, request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Replaces the description of a portal, text and files together. Files it no longer uses go.
    VI: Thay mô tả của cổng, chữ cùng tệp trong một lần. Tệp không còn dùng thì bị xoá.
    """
    await managed_portal(db, workspaceId, portal_id, user["id"])
    stored = {item["id"] for item in (await portal_intro(db, portal_id))["files"]}
    # The connection goes back to the pool while the files arrive.
    # VI: Trả kết nối về pool trong lúc tệp đang tới.
    await db.rollback()
    draft = await read_draft(request, workspaceId, user["id"], max_content=MAX_INTRO, stored=stored, may_be_empty=True)
    settings = request.app.state.settings
    async with stored_files(settings, draft.uploads):
        await db.execute(LOCK_PORTAL_SELECT_INTAKE_PORTALS, {"portal_id": portal_id})
        # Rights and files may have changed while the body arrived.
        # VI: Quyền và tệp có thể đã đổi trong lúc nhận body.
        await managed_portal(db, workspaceId, portal_id, user["id"])
        if not draft.kept <= {item["id"] for item in (await portal_intro(db, portal_id))["files"]}:
            raise ApiError(409, CHANGED, "Conflict")
        now = utcnow()
        dropped = (await db.execute(DROP_FILES_DELETE_ATTACHMENTS, {"portal_id": portal_id, "kept": list(draft.kept)})).scalars().all()
        await record_files(db, workspaceId, user["id"], portal_id, draft.uploads, now, entity_type="intake-portal")
        await db.execute(SAVE_INTRO_UPDATE_INTAKE_PORTALS, {"id": portal_id, "intro": draft.text["content"] or None, "now": now})
        await record_change(db, workspaceId, user["id"], "intake_portal.updated", "intake_portal", portal_id, fields=("intro",))
        await db.commit()
    await remove_files(settings, dropped)
    return {"data": await portal_intro(db, portal_id)}


@router.post("/portals/{portal_id}/rotate-link")
async def rotate_link(portal_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await managed_portal(db, workspaceId, portal_id, user["id"])
    await _save(db, portal, user["id"], ("shareToken",), share_token=token_urlsafe(32))
    await db.commit()
    return await _portal(db, workspaceId, portal_id, user["id"])


@router.get("/portals/{portal_id}/participants")
async def list_participants(portal_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await managed_portal(db, workspaceId, portal_id, user["id"])
    rows = (await db.execute(PARTICIPANTS_SELECT_INTAKE_PARTICIPANTS, {"portal_id": portal_id})).mappings().all()
    return {
        "data": [
            {"id": row["id"], "name": row["name"], "email": row["email"], "joinedAt": row["joined_at"], "removed": row["removed_at"] is not None, "submissions": row["submissions"]}
            for row in rows
        ]
    }


@router.patch("/portals/{portal_id}/participants/{user_id}")
async def change_participant(portal_id: str, user_id: str, payload: ParticipantChange, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await managed_portal(db, workspaceId, portal_id, user["id"])
    changed = await db.execute(
        REMOVE_PARTICIPANT_UPDATE_INTAKE_PARTICIPANTS,
        {"portal_id": portal_id, "user_id": user_id, "removed_at": utcnow() if payload.removed else None, "removed_by": user["id"] if payload.removed else None},
    )
    if changed.first() is None:
        raise ApiError(404, "This person has not joined the portal.", "Not Found")
    action = "intake_participant.removed" if payload.removed else "intake_participant.restored"
    await record_change(db, workspaceId, user["id"], action, "intake_portal", portal_id, fields=(user_id,))
    await db.commit()
    return {"data": {"id": user_id, "removed": payload.removed}}


async def triaged_submission(db: AsyncSession, workspace_id: str, submission_id: str, user_id: str) -> Any:
    """A request the caller may act on: a member of the receiving team with a writing role.
    VI: Yêu cầu mà người gọi được xử lý: thành viên team tiếp nhận có vai trò được ghi.
    """
    row = (await db.execute(SUBMISSION_SELECT_INTAKE_SUBMISSIONS, {"workspace_id": workspace_id, "user_id": user_id, "submission_id": submission_id})).mappings().first()
    if not row:
        raise not_found()
    if not may_triage(row):
        raise ApiError(403, "Only members of the receiving team can work on this request.", "Forbidden")
    return row


def _submission(row: Any, results: list[Any]) -> dict[str, Any]:
    return {
        "id": row["id"], "number": row["number"], "portal": {"id": row["portal_id"], "name": row["portal_name"]}, "department": row["department"],
        "revision": row["revision"], "editedAt": row["edited_at"],
        "editedAfterTriage": bool(row["edited_at"] and results and row["edited_at"] > max(item["decided_at"] for item in results)),
        "status": request_status(row["state"], results), "waitingSince": row["waiting_since"], "submitter": {"id": row["submitter_id"], "name": row["submitter_name"], "email": row["submitter_email"]},
        "onBehalfOf": {"id": row["on_behalf_id"], "name": row["on_behalf_name"], "email": row["on_behalf_email"]} if row["on_behalf_id"] else None,
        "createdAt": row["created_at"], "updatedAt": row["updated_at"],
    }


@router.get("/submissions")
async def list_submissions(workspaceId: str = WorkspaceId, portalId: str | None = None, state: Literal["new", "reviewing", "waiting", "resolved", "withdrawn"] | None = None,
                           page: int = Query(default=1, ge=1, le=1000), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await workspace_access(db, workspaceId, user["id"])
    rows = (
        await db.execute(
            LIST_SUBMISSIONS_SELECT_INTAKE_SUBMISSIONS,
            {"workspace_id": workspaceId, "user_id": user["id"], "portal_id": portalId, "state": state, "limit": PAGE, "offset": (page - 1) * PAGE},
        )
    ).mappings().all()
    results = await results_of(db, [row["id"] for row in rows])
    return {"data": [{**_submission(row, results[row["id"]]), "excerpt": excerpt(row["content"])} for row in rows], "meta": {"total": rows[0]["total"] if rows else 0, "pageSize": PAGE}}


@router.get("/submissions/{submission_id}")
async def get_submission(submission_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    row = (await db.execute(SUBMISSION_SELECT_INTAKE_SUBMISSIONS, {"workspace_id": workspaceId, "user_id": user["id"], "submission_id": submission_id})).mappings().first()
    if not row:
        raise not_found()
    results = (await results_of(db, [submission_id]))[submission_id]
    projects = (await db.execute(PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS, {"portal_ids": [row["portal_id"]]})).mappings().all()
    return {
        "data": {**_submission(row, results), "content": row["content"], "state": row["state"], "version": row["version"], "reopenedAt": row["reopened_at"], "teamId": row["team_id"],
                 "canTriage": may_triage(row), "canEdit": may_triage(row) and request_status(row["state"], results) not in CLOSED, "canPublish": may_publish(row), "projects": [{"id": item["id"], "name": item["name"]} for item in projects],
                 "parts": [team_part(item) for item in results], **await conversation(db, submission_id, user["id"], team=True)}
    }


@router.put("/submissions/{submission_id}")
async def edit_submission(submission_id: str, request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    row = dict(await triaged_submission(db, workspaceId, submission_id, user["id"]))
    portal = {"id": row["portal_id"], "name": row["portal_name"], "workspace_id": workspaceId, "team_id": row["team_id"]}
    await edit(db, request, portal, submission_id, user, lambda: triaged_submission(db, workspaceId, submission_id, user["id"]), by_team=True)
    return await get_submission(submission_id, workspaceId, user, db)


@router.get("/submissions/{submission_id}/revisions")
async def list_revisions(submission_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await get_submission(submission_id, workspaceId, user, db)
    return {"data": await history(db, submission_id, user["id"], team=True)}
