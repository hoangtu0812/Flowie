"""What the receiving team does with a request, and with the items other departments read (DTD-1880).

VI: Những gì team tiếp nhận làm với một yêu cầu, và với các việc mà phòng ban khác đọc (DTD-1880).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Literal

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..access.projects import workspace_access
from ..audit.write import record_change
from ..identity.auth import current_user
from .access import may_publish, may_triage, not_found, same_origin
from .commands import (
    SET_VISIBILITY_UPDATE_INTAKE_ITEMS,
)
from .files import read_draft, record_files, stored_files
from .manage_api import PAGE, WorkspaceId, get_submission
from .present import item_fields, item_files, needs_note
from .queries import (
    ISSUE_OF_ITEM_SELECT_ISSUES,
    ITEM_OF_READ_ISSUE_SELECT_INTAKE_ITEMS,
    ITEM_PICTURES_SELECT_ATTACHMENTS,
    ITEM_REQUESTS_SELECT_INTAKE_SUBMISSIONS,
    LIST_MANAGED_ITEMS_SELECT_INTAKE_ITEMS,
    LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS,
    MANAGED_ITEMS_SELECT_INTAKE_ITEMS,
    RESULTS_SELECT_INTAKE_RESULTS,
    SUBMISSION_SELECT_INTAKE_SUBMISSIONS,
)
from .thread import add_event, add_message, set_state
from .triage import ItemChange, TriageInput, copies, prepare, record, save_item

router = APIRouter(prefix="/api/v1/intake/manage", tags=["intake"], dependencies=[Depends(same_origin)])
CLOSED_STATES = ("resolved", "withdrawn")


def _changed() -> ApiError:
    return ApiError(409, "Someone changed this request. Reload and try again.", "Conflict")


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


async def _locked_state(db: AsyncSession, submission_id: str) -> str:
    return (await db.execute(LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS, {"submission_id": submission_id})).mappings().one()["state"]


@router.post("/submissions/{submission_id}/take")
async def take(submission_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await triaged_submission(db, workspaceId, submission_id, user["id"])
    if await _locked_state(db, submission_id) != "new":
        raise _changed()
    now = utcnow()
    await add_event(db, submission_id, user["id"], "taken", now)
    await set_state(db, submission_id, "reviewing", now)
    await record_change(db, workspaceId, user["id"], "intake_submission.taken", "intake_submission", submission_id)
    await db.commit()
    return await get_submission(submission_id, workspaceId, user, db)


@router.post("/submissions/{submission_id}/reopen")
async def reopen(submission_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Puts a decided request back in line. Its results and issues stay as they are.
    VI: Đưa yêu cầu đã quyết định về hàng chờ. Kết quả và issue của nó giữ nguyên.
    """
    await triaged_submission(db, workspaceId, submission_id, user["id"])
    if await _locked_state(db, submission_id) not in CLOSED_STATES:
        raise _changed()
    now = utcnow()
    await add_event(db, submission_id, user["id"], "reopened", now)
    await set_state(db, submission_id, "new", now, reopened=True)
    await record_change(db, workspaceId, user["id"], "intake_submission.reopened", "intake_submission", submission_id)
    await db.commit()
    return await get_submission(submission_id, workspaceId, user, db)


@router.post("/submissions/{submission_id}/messages", status_code=201)
async def write(submission_id: str, request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Writes to the sender. A `question` makes the request wait for them, an `explanation` closes a
    reopened request again with the results it had, and a `reply` changes nothing else.
    VI: Viết cho người gửi. `question` khiến yêu cầu chờ họ trả lời, `explanation` đóng lại yêu cầu đã
    VI: mở lại với các kết quả sẵn có, còn `reply` không đổi gì thêm.
    """
    await triaged_submission(db, workspaceId, submission_id, user["id"])
    await db.rollback()
    draft = await read_draft(request, workspaceId, user["id"])
    kind = draft.text.get("kind", "reply")
    if kind not in ("reply", "question", "explanation"):
        raise ApiError(400, "Choose what this message is for.", "Bad Request")
    if kind != "reply" and not draft.text["content"].strip():
        raise ApiError(400, "Write an explanation for the sender.", "Bad Request")
    async with stored_files(request.app.state.settings, draft.uploads):
        state = await _locked_state(db, submission_id)
        now = utcnow()
        if kind != "reply" and state in CLOSED_STATES:
            raise ApiError(409, "Reopen this request first.", "Conflict")
        await record_files(db, workspaceId, user["id"], submission_id, draft.uploads, now)
        await add_message(db, submission_id, user["id"], kind, draft.text["content"], {"files": [item.id for item in draft.uploads]}, now)
        if kind == "question":
            state = "waiting"
        elif kind == "explanation":
            results = (await db.execute(RESULTS_SELECT_INTAKE_RESULTS, {"submission_ids": [submission_id]})).mappings().all()
            if not results or any(row["proposed"] for row in results):
                raise ApiError(409, "Decide every part before closing this request.", "Conflict")
            state = "resolved"
            await add_event(db, submission_id, user["id"], "closed", now + timedelta(milliseconds=1))
        if kind == "reply":
            # A request that waits keeps its waiting date. VI: Yêu cầu đang chờ giữ nguyên mốc chờ.
            await record_change(db, workspaceId, user["id"], "intake_submission.replied", "intake_submission", submission_id)
        else:
            await set_state(db, submission_id, state, now)
            await record_change(db, workspaceId, user["id"], f"intake_submission.{'asked' if kind == 'question' else 'closed'}", "intake_submission", submission_id)
        await db.commit()
    return await get_submission(submission_id, workspaceId, user, db)


@router.post("/submissions/{submission_id}/triage")
async def triage(submission_id: str, payload: TriageInput, request: Request, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    plan = await prepare(db, await triaged_submission(db, workspaceId, submission_id, user["id"]), payload, user)
    # The connection goes back to the pool while the files are copied.
    # VI: Trả kết nối về pool trong lúc chép tệp.
    await db.rollback()
    settings = request.app.state.settings
    try:
        async with stored_files(settings, await copies(settings, plan, user["id"])):
            await record(db, plan, user)
            await db.commit()
    except IntegrityError as error:
        raise _changed() from error
    return await get_submission(submission_id, workspaceId, user, db)


class VisibilityChange(BaseModel):
    itemIds: list[str] = Field(min_length=1, max_length=100)
    visibility: Literal["published", "hidden"]


def _item(row: Any, files: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "id": row["id"], **item_fields(row), "body": row["body"], "visibility": row["visibility"], "closeNote": row["own_note"], "needsNote": needs_note(row), "version": row["version"],
        "files": files, "portal": {"id": row["portal_id"], "name": row["portal_name"]}, "issue": {"id": row["issue_id"], "identifier": row["issue_identifier"], "title": row["issue_title"]},
        "archived": row["issue_archived_at"] is not None, "canEdit": may_triage(row), "canPublish": may_publish(row),
    }


async def _items(db: AsyncSession, workspace_id: str, item_ids: list[str], user_id: str) -> list[Any]:
    rows = (await db.execute(MANAGED_ITEMS_SELECT_INTAKE_ITEMS, {"workspace_id": workspace_id, "user_id": user_id, "item_ids": item_ids})).mappings().all()
    if len(rows) != len(set(item_ids)):
        raise not_found()
    return list(rows)


@router.get("/items")
async def list_items(workspaceId: str = WorkspaceId, portalId: str | None = None, visibility: Literal["draft", "published", "hidden"] | None = None,
                     page: int = Query(default=1, ge=1, le=1000), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await workspace_access(db, workspaceId, user["id"])
    rows = (
        await db.execute(
            LIST_MANAGED_ITEMS_SELECT_INTAKE_ITEMS,
            {"workspace_id": workspaceId, "user_id": user["id"], "portal_id": portalId, "visibility": visibility, "limit": PAGE, "offset": (page - 1) * PAGE},
        )
    ).mappings().all()
    files = await item_files(db, [row["id"] for row in rows])
    return {"data": [_item(row, files[row["id"]]) for row in rows], "meta": {"total": rows[0]["total"] if rows else 0, "pageSize": PAGE}}


@router.get("/items/{item_id}")
async def get_item(item_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """One item, with every picture of its requests to choose from.
    VI: Một việc, kèm mọi ảnh của các yêu cầu liên quan để chọn.
    """
    (row,) = await _items(db, workspaceId, [item_id], user["id"])
    submissions = (await db.execute(ITEM_REQUESTS_SELECT_INTAKE_SUBMISSIONS, {"item_id": item_id})).mappings()
    pictures = (await db.execute(ITEM_PICTURES_SELECT_ATTACHMENTS, {"item_id": item_id})).mappings().all()
    return {
        "data": {**_item(row, (await item_files(db, [item_id]))[item_id]),
                 "pictures": [{"id": item["id"], "filename": item["filename"], "mimeType": item["mime_type"], "size": item["size"]} for item in pictures],
                 "submissions": [{"id": item["id"], "number": item["number"]} for item in submissions]}
    }


@router.get("/issues/{issue_id}/item")
async def item_of_issue(issue_id: str, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """The public item of an issue, for the issue page; null when there is none the caller may read.
    VI: Việc công khai của một issue, cho trang issue; null khi không có hoặc người gọi không được đọc.
    """
    item_id = (await db.execute(ITEM_OF_READ_ISSUE_SELECT_INTAKE_ITEMS, {"workspace_id": workspaceId, "user_id": user["id"], "issue_id": issue_id})).scalar_one_or_none()
    return await get_item(item_id, workspaceId, user, db) if item_id else {"data": None}


@router.get("/portals/{portal_id}/items/{number}/issue")
async def issue_of_item(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Where the team opens the issue of a public item. Everyone else gets null, whether or not the
    item exists.
    VI: Nơi team mở issue của một việc công khai. Người khác luôn nhận null, dù việc đó có hay không.
    """
    row = (await db.execute(ISSUE_OF_ITEM_SELECT_ISSUES, {"portal_id": portal_id, "number": number, "user_id": user["id"]})).mappings().first()
    return {"data": {"identifier": row["identifier"], "path": f"/{row['slug']}/issue/{row['identifier']}"} if row else None}


@router.patch("/items/{item_id}")
async def update_item(item_id: str, payload: ItemChange, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    (row,) = await _items(db, workspaceId, [item_id], user["id"])
    # Changing what everybody already reads is publishing, so it needs the same right.
    # VI: Sửa nội dung mọi người đang đọc cũng là công khai, nên cần cùng quyền đó.
    if not (may_publish(row) if row["visibility"] == "published" else may_triage(row)):
        raise ApiError(403, "Only members of the receiving team can change this item.", "Forbidden")
    await save_item(db, workspaceId, item_id, payload, user["id"], attachment_ids=payload.attachmentIds)
    await db.commit()
    return await get_item(item_id, workspaceId, user, db)


@router.post("/items/visibility")
async def set_visibility(payload: VisibilityChange, workspaceId: str = WorkspaceId, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Publishes or hides several items at once; a person does this, never a bot account.
    VI: Công khai hoặc ẩn nhiều việc cùng lúc; việc này do người làm, không bao giờ là tài khoản bot.
    """
    rows = await _items(db, workspaceId, payload.itemIds, user["id"])
    if not all(may_publish(row) for row in rows):
        raise ApiError(403, "Only people in the receiving team can publish or hide items.", "Forbidden")
    await db.execute(SET_VISIBILITY_UPDATE_INTAKE_ITEMS, {"item_ids": payload.itemIds, "visibility": payload.visibility, "user_id": user["id"], "now": utcnow()})
    for row in rows:
        await record_change(db, workspaceId, user["id"], f"intake_item.{payload.visibility}", "intake_item", row["id"])
    await db.commit()
    return {"data": {"itemIds": payload.itemIds, "visibility": payload.visibility}}
