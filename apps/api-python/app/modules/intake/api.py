"""Portal pages for people outside the team: join by link, send a request, follow one's own (DTD-1880).

VI: Các trang cổng cho người ngoài team: vào bằng link, gửi yêu cầu, theo dõi bài của mình (DTD-1880).
"""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ...services.notification_events import (
    create_notification_batch,
    team_recipient_ids,
)
from ..audit.write import record_change
from ..identity.auth import current_user
from ..identity.password_reset import limit_request
from ..notifications.outbox import stage_notifications
from .access import not_found, open_portal, same_origin
from .commands import (
    ADD_MESSAGE_INSERT_INTAKE_MESSAGES,
    JOIN_INSERT_INTAKE_PARTICIPANTS,
    NEXT_NUMBER_UPDATE_INTAKE_PORTALS,
    SET_STATE_UPDATE_INTAKE_SUBMISSIONS,
    SUBMIT_INSERT_INTAKE_SUBMISSIONS,
)
from .files import UPLOAD_KEY, read_draft, record_files, stored_files
from .present import STATUS, conversation, mine_row
from .queries import (
    BY_CLIENT_KEY_SELECT_INTAKE_SUBMISSIONS,
    HAS_MICROSOFT_IDENTITY_SELECT_USER_IDENTITIES,
    HAS_WORK_SELECT_INTAKE_RESULTS,
    JOIN_SELECT_INTAKE_PORTALS,
    LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS,
    LIST_MINE_SELECT_INTAKE_SUBMISSIONS,
    LIST_PENDING_SELECT_INTAKE_SUBMISSIONS,
    LIST_PORTALS_SELECT_INTAKE_PORTALS,
    LOCK_MINE_SELECT_INTAKE_SUBMISSIONS,
    MINE_SELECT_INTAKE_SUBMISSIONS,
    RECENT_NOTICE_SELECT_NOTIFICATIONS,
)

router = APIRouter(prefix="/api/v1/intake", tags=["intake"], dependencies=[Depends(same_origin)])
PAGE = 50
NOTICE_GAP = timedelta(seconds=60)
SUBMISSIONS_PER_HOUR = 20
REPLIES_PER_HOUR = 60


class JoinInput(BaseModel):
    token: str = Field(min_length=1, max_length=200)


async def _notify_team(db: AsyncSession, portal: Any, user: Any, event_type: str, message: str, path: str) -> None:
    """Tells the receiving team in the Inbox only: the text of a post never goes to a shared channel.
    VI: Chỉ báo team tiếp nhận trong Inbox: nội dung bài không bao giờ lên kênh chung.
    """
    batch = await create_notification_batch(
        db, workspace_id=portal["workspace_id"], recipient_ids=await team_recipient_ids(db, portal["team_id"]), actor=user, event_type=event_type,
        entity_type="intake", entity_id=portal["id"], title=portal["name"], message=message, entity_path=path, discord=False,
    )
    await stage_notifications(db, batch, workspace_id=portal["workspace_id"])


@router.post("/join")
async def join(payload: JoinInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    if (await db.execute(HAS_MICROSOFT_IDENTITY_SELECT_USER_IDENTITIES, {"user_id": user["id"]})).first() is None:
        raise ApiError(403, "Sign in with your company Microsoft account to open this link.", "Forbidden")
    portal = (await db.execute(JOIN_SELECT_INTAKE_PORTALS, {"token": payload.token})).mappings().first()
    if not portal:
        raise not_found()
    joined = await db.execute(JOIN_INSERT_INTAKE_PARTICIPANTS, {"portal_id": portal["id"], "user_id": user["id"], "now": utcnow()})
    if joined.first():
        await record_change(db, portal["workspace_id"], user["id"], "intake_portal.joined", "intake_portal", portal["id"])
    # Someone the team removed keeps their row, so the link does not let them back in.
    # VI: Người bị team gỡ vẫn còn dòng của mình, nên link không cho họ vào lại.
    await open_portal(db, portal["id"], user["id"])
    await db.commit()
    return {"data": {"portalId": portal["id"]}}


@router.get("/portals")
async def list_portals(user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (await db.execute(LIST_PORTALS_SELECT_INTAKE_PORTALS, {"user_id": user["id"]})).mappings().all()
    return {"data": [{"id": row["id"], "name": row["name"], "accepting": row["status"] == "open"} for row in rows]}


@router.get("/portals/{portal_id}")
async def get_portal(portal_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await open_portal(db, portal_id, user["id"])
    department = (await db.execute(LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS, {"user_id": user["id"]})).scalar_one_or_none()
    return {
        "data": {"id": portal["id"], "name": portal["name"], "intro": portal["intro"], "accepting": portal["status"] == "open",
                 "sharePath": f"/intake/join/{portal['share_token']}", "department": department}
    }


@router.get("/portals/{portal_id}/items")
async def list_items(portal_id: str, before: int | None = Query(default=None, ge=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Requests still waiting, as short rows: other people learn that one exists, not what it says.
    VI: Các yêu cầu đang chờ, dạng dòng rút gọn: người khác biết là có, không biết nội dung.
    """
    await open_portal(db, portal_id, user["id"])
    rows = (await db.execute(LIST_PENDING_SELECT_INTAKE_SUBMISSIONS, {"portal_id": portal_id, "user_id": user["id"], "before": before, "limit": PAGE + 1})).mappings().all()
    pending = [
        {"number": row["number"], "department": row["department"], "status": STATUS[row["state"]], "createdAt": row["created_at"], "mine": row["mine"]}
        for row in rows[:PAGE]
    ]
    return {"data": {"pending": pending, "before": pending[-1]["number"] if len(rows) > PAGE else None}}


@router.post("/portals/{portal_id}/submissions", status_code=201)
async def submit(portal_id: str, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Stores one post: text and files together, once per `clientKey` however often it is retried.
    VI: Lưu một bài: chữ và tệp cùng lúc, đúng một lần cho mỗi `clientKey` dù gửi lại bao nhiêu lần.
    """
    portal = dict(await open_portal(db, portal_id, user["id"]))
    if portal["status"] != "open":
        raise ApiError(409, "This portal is not taking new requests.", "Conflict")
    # The connection goes back to the pool while the person's files arrive.
    # VI: Trả kết nối về pool trong lúc tệp của người gửi đang tới.
    await db.rollback()
    draft = await read_draft(request, portal["workspace_id"], user["id"])
    department = " ".join(draft.text.get("department", "").split())
    if not 1 <= len(department) <= 120:
        raise ApiError(400, "Enter your department, at most 120 characters.", "Bad Request")
    client_key = draft.text.get("clientKey", "")
    if not UPLOAD_KEY.fullmatch(client_key):
        raise ApiError(400, "This post has no valid key. Reload the page and send it again.", "Bad Request")

    async def sent_before() -> dict[str, Any] | None:
        row = (await db.execute(BY_CLIENT_KEY_SELECT_INTAKE_SUBMISSIONS, {"user_id": user["id"], "client_key": client_key})).mappings().first()
        if row and row["portal_id"] != portal_id:
            raise ApiError(409, "This post was already sent to another portal.", "Conflict")
        return {"data": {"number": row["number"]}} if row else None

    if existing := await sent_before():
        return existing
    settings = request.app.state.settings
    await limit_request(db, settings.auth_jwt_secret, "intake-submission", user["id"], SUBMISSIONS_PER_HOUR)
    try:
        async with stored_files(settings, draft.uploads):
            number = (await db.execute(NEXT_NUMBER_UPDATE_INTAKE_PORTALS, {"portal_id": portal_id})).scalar_one_or_none()
            if number is None:
                raise ApiError(409, "This portal is not taking new requests.", "Conflict")
            submission_id, now = cuid(), utcnow()
            await db.execute(
                SUBMIT_INSERT_INTAKE_SUBMISSIONS,
                {"id": submission_id, "portal_id": portal_id, "number": number, "user_id": user["id"], "department": department,
                 "content": draft.text["content"], "client_key": client_key, "now": now},
            )
            await record_files(db, portal["workspace_id"], user["id"], submission_id, draft.uploads, now)
            await record_change(db, portal["workspace_id"], user["id"], "intake_submission.created", "intake_submission", submission_id)
            notice = {"workspace_id": portal["workspace_id"], "portal_id": portal_id, "since": now - NOTICE_GAP}
            if (await db.execute(RECENT_NOTICE_SELECT_NOTIFICATIONS, notice)).first() is None:
                await _notify_team(db, portal, user, "intake.submitted", "sent a request", f"/intake?portal={portal_id}")
            await db.commit()
    except IntegrityError:
        # Two requests with one key at the same moment: the first one won.
        # VI: Hai request cùng khoá trong cùng một lúc: request đầu đã thắng.
        await db.rollback()
        if existing := await sent_before():
            return existing
        raise
    return {"data": {"number": number}}


@router.get("/portals/{portal_id}/mine")
async def list_mine(portal_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await open_portal(db, portal_id, user["id"])
    rows = (await db.execute(LIST_MINE_SELECT_INTAKE_SUBMISSIONS, {"portal_id": portal_id, "user_id": user["id"]})).mappings().all()
    return {"data": [mine_row(row) for row in rows]}


async def _mine(db: AsyncSession, portal_id: str, number: int, user_id: str, *, lock: bool = False) -> Any:
    query = LOCK_MINE_SELECT_INTAKE_SUBMISSIONS if lock else MINE_SELECT_INTAKE_SUBMISSIONS
    row = (await db.execute(query, {"portal_id": portal_id, "number": number, "user_id": user_id})).mappings().first()
    if not row:
        raise not_found()
    return row


async def _has_work(db: AsyncSession, submission_id: str) -> bool:
    return (await db.execute(HAS_WORK_SELECT_INTAKE_RESULTS, {"submission_id": submission_id})).first() is not None


@router.get("/portals/{portal_id}/mine/{number}")
async def get_mine(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await open_portal(db, portal_id, user["id"])
    row = await _mine(db, portal_id, number, user["id"])
    return {
        "data": {"number": row["number"], "department": row["department"], "content": row["content"], "status": STATUS[row["state"]], "createdAt": row["created_at"],
                 "canWithdraw": row["state"] not in ("resolved", "withdrawn") and not await _has_work(db, row["id"]), **await conversation(db, row["id"], user["id"])}
    }


async def _event(db: AsyncSession, submission_id: str, user_id: str, event: str, now: Any) -> None:
    await db.execute(
        ADD_MESSAGE_INSERT_INTAKE_MESSAGES,
        {"id": cuid(), "submission_id": submission_id, "author_id": user_id, "kind": "event", "content": "", "data": json.dumps({"event": event}), "now": now},
    )


@router.post("/portals/{portal_id}/mine/{number}/messages", status_code=201)
async def reply(portal_id: str, number: int, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Adds to one's own request. Answering a question, or writing on a closed one, puts it back in
    line; a paused portal still takes answers.
    VI: Bổ sung vào bài của mình. Trả lời câu hỏi, hoặc viết vào bài đã đóng, đưa bài về hàng chờ; cổng
    VI: ngừng nhận bài vẫn nhận câu trả lời.
    """
    portal = dict(await open_portal(db, portal_id, user["id"]))
    submission_id = (await _mine(db, portal_id, number, user["id"]))["id"]
    await db.rollback()
    draft = await read_draft(request, portal["workspace_id"], user["id"])
    settings = request.app.state.settings
    await limit_request(db, settings.auth_jwt_secret, "intake-reply", user["id"], REPLIES_PER_HOUR)
    async with stored_files(settings, draft.uploads):
        state = (await _mine(db, portal_id, number, user["id"], lock=True))["state"]
        now = utcnow()
        await record_files(db, portal["workspace_id"], user["id"], submission_id, draft.uploads, now)
        await db.execute(
            ADD_MESSAGE_INSERT_INTAKE_MESSAGES,
            {"id": cuid(), "submission_id": submission_id, "author_id": user["id"], "kind": "reply", "content": draft.text["content"],
             "data": json.dumps({"files": [item.id for item in draft.uploads]}), "now": now},
        )
        reopened = state in ("resolved", "withdrawn")
        if reopened:
            await _event(db, submission_id, user["id"], "reopened", now)
            await record_change(db, portal["workspace_id"], user["id"], "intake_submission.reopened", "intake_submission", submission_id)
        await db.execute(
            SET_STATE_UPDATE_INTAKE_SUBMISSIONS,
            {"id": submission_id, "state": "reviewing" if state == "reviewing" else "new", "reopened_at": now if reopened else None, "now": now},
        )
        await _notify_team(db, portal, user, "intake.replied", "reopened a request" if reopened else "replied on a request", f"/intake?submission={submission_id}")
        await db.commit()
    return await get_mine(portal_id, number, user, db)


@router.post("/portals/{portal_id}/mine/{number}/withdraw")
async def withdraw(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await open_portal(db, portal_id, user["id"])
    row = await _mine(db, portal_id, number, user["id"], lock=True)
    if row["state"] in ("resolved", "withdrawn") or await _has_work(db, row["id"]):
        raise ApiError(409, "This request can no longer be withdrawn.", "Conflict")
    now = utcnow()
    await db.execute(SET_STATE_UPDATE_INTAKE_SUBMISSIONS, {"id": row["id"], "state": "withdrawn", "reopened_at": None, "now": now})
    await _event(db, row["id"], user["id"], "withdrawn", now)
    await record_change(db, portal["workspace_id"], user["id"], "intake_submission.withdrawn", "intake_submission", row["id"])
    await db.commit()
    return await get_mine(portal_id, number, user, db)
