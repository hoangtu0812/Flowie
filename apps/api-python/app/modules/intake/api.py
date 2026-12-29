"""Portal pages for people outside the team: join by link, send a request, follow one's own (DTD-1880).

VI: Các trang cổng cho người ngoài team: vào bằng link, gửi yêu cầu, theo dõi bài của mình (DTD-1880).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from fastapi import Depends, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..attachments.api import INLINE_IMAGE_MIME_TYPES
from ..audit.write import record_change
from ..identity.auth import current_user
from ..identity.password_reset import limit_request
from ..identity.reset_delivery import delivery_enabled
from . import directory
from .access import not_found, open_portal, same_origin
from .commands import (
    JOIN_INSERT_INTAKE_PARTICIPANTS,
    NEXT_NUMBER_UPDATE_INTAKE_PORTALS,
    SET_EMAIL_UPDATE_INTAKE_PARTICIPANTS,
    SUBMIT_INSERT_INTAKE_SUBMISSIONS,
)
from .files import (
    UPLOAD_KEY,
    department_of,
    excerpt,
    load_file,
    read_draft,
    record_files,
    stored_files,
)
from .present import (
    conversation,
    item_fields,
    item_files,
    mine_row,
    own_part,
    portal_intro,
    results_of,
)
from .queries import (
    BY_CLIENT_KEY_SELECT_INTAKE_SUBMISSIONS,
    HAS_MICROSOFT_IDENTITY_SELECT_USER_IDENTITIES,
    HAS_WORK_SELECT_INTAKE_RESULTS,
    ITEM_FILES_SELECT_INTAKE_ITEM_FILES,
    JOIN_SELECT_INTAKE_PORTALS,
    LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS,
    LIST_MINE_SELECT_INTAKE_SUBMISSIONS,
    LIST_PENDING_SELECT_INTAKE_SUBMISSIONS,
    LIST_PORTALS_SELECT_INTAKE_PORTALS,
    LIST_PUBLISHED_SELECT_INTAKE_ITEMS,
    LOCK_MINE_SELECT_INTAKE_SUBMISSIONS,
    MINE_OF_ITEM_SELECT_INTAKE_SUBMISSIONS,
    MINE_SELECT_INTAKE_SUBMISSIONS,
    PARTICIPANT_SELECT_INTAKE_PARTICIPANTS,
    PUBLISHED_ITEM_SELECT_INTAKE_ITEMS,
    RECENT_NOTICE_SELECT_NOTIFICATIONS,
    REMOVED_ACCOUNTS_SELECT_USER_IDENTITIES,
    REVISION_NUMBER_SELECT_INTAKE_REVISIONS,
)
from .revisions import edit, history
from .status import CLOSED, STATUS, request_status
from .thread import add_event, add_message, notify_team, set_state

router = APIRouter(prefix="/api/v1/intake", tags=["intake"], dependencies=[Depends(same_origin)])
PAGE = 50
NOTICE_GAP = timedelta(seconds=60)
SUBMISSIONS_PER_HOUR = 20
REPLIES_PER_HOUR = 60
SEARCHES_PER_HOUR = 300


class JoinInput(BaseModel):
    token: str = Field(min_length=1, max_length=200)


@router.post("/join")
async def join(payload: JoinInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    if (await db.execute(HAS_MICROSOFT_IDENTITY_SELECT_USER_IDENTITIES, {"user_id": user["id"]})).first() is None:
        raise ApiError(403, "Sign in with your company Microsoft account to open this link.", "Forbidden")
    portal = (await db.execute(JOIN_SELECT_INTAKE_PORTALS, {"token": payload.token})).mappings().first()
    if not portal:
        raise not_found()
    is_new = (await db.execute(JOIN_INSERT_INTAKE_PARTICIPANTS, {"portal_id": portal["id"], "user_id": user["id"], "now": utcnow()})).first() is not None
    if is_new:
        await record_change(db, portal["workspace_id"], user["id"], "intake_portal.joined", "intake_portal", portal["id"])
    # Someone the team removed keeps their row, so the link does not let them back in.
    # VI: Người bị team gỡ vẫn còn dòng của mình, nên link không cho họ vào lại.
    opened = await open_portal(db, portal["id"], user["id"])
    await db.commit()
    return {"data": {"portalId": portal["id"], "showIntro": is_new and opened["has_intro"]}}


@router.get("/portals")
async def list_portals(user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    rows = (await db.execute(LIST_PORTALS_SELECT_INTAKE_PORTALS, {"user_id": user["id"]})).mappings().all()
    return {"data": [{"id": row["id"], "name": row["name"], "accepting": row["status"] == "open"} for row in rows]}


@router.get("/portals/{portal_id}")
async def get_portal(portal_id: str, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await open_portal(db, portal_id, user["id"])
    department = portal["default_department"] or (await db.execute(LAST_DEPARTMENT_SELECT_INTAKE_SUBMISSIONS, {"user_id": user["id"]})).scalar_one_or_none()
    return {
        "data": {"id": portal["id"], "name": portal["name"], "hasIntro": portal["has_intro"], "accepting": portal["status"] == "open",
                 "sharePath": f"/intake/join/{portal['share_token']}", "department": department,
                 "emailEnabled": await _email_enabled(db, request, portal_id, user["id"])}
    }


@router.get("/portals/{portal_id}/intro")
async def get_intro(portal_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await open_portal(db, portal_id, user["id"])
    return {"data": await portal_intro(db, portal_id)}


async def _email_enabled(db: AsyncSession, request: Request, portal_id: str, user_id: str) -> bool | None:
    """None when this person gets no email here: they opened the portal as a team member, or the
    server sends none.
    VI: None khi người này không nhận email ở đây: họ mở cổng với tư cách thành viên team, hoặc server
    VI: không gửi email.
    """
    if not delivery_enabled(request.app.state.settings):
        return None
    return (await db.execute(PARTICIPANT_SELECT_INTAKE_PARTICIPANTS, {"portal_id": portal_id, "user_id": user_id})).scalar_one_or_none()


class EmailChoice(BaseModel):
    emailEnabled: bool


@router.patch("/portals/{portal_id}/me")
async def set_email(portal_id: str, payload: EmailChoice, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await open_portal(db, portal_id, user["id"])
    saved = (await db.execute(SET_EMAIL_UPDATE_INTAKE_PARTICIPANTS, {"portal_id": portal_id, "user_id": user["id"], "enabled": payload.emailEnabled})).first()
    if not saved:
        raise not_found()
    await db.commit()
    return {"data": {"emailEnabled": payload.emailEnabled}}


@router.get("/portals/{portal_id}/items")
async def list_items(portal_id: str, before: int | None = Query(default=None, ge=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """What the team published, and requests still waiting as short rows: other people learn that one
    exists, not what it says. Later pages (`before`) carry waiting rows only.
    VI: Các việc team đã công khai, và các yêu cầu đang chờ dạng dòng rút gọn: người khác biết là có,
    VI: không biết nội dung. Các trang sau (`before`) chỉ có dòng đang chờ.
    """
    await open_portal(db, portal_id, user["id"])
    rows = (await db.execute(LIST_PENDING_SELECT_INTAKE_SUBMISSIONS, {"portal_id": portal_id, "user_id": user["id"], "before": before, "limit": PAGE + 1})).mappings().all()
    pending = [
        {"number": row["number"], "department": row["department"], "status": STATUS[row["state"]], "createdAt": row["created_at"], "mine": row["mine"]}
        for row in rows[:PAGE]
    ]
    items = [] if before else (await db.execute(LIST_PUBLISHED_SELECT_INTAKE_ITEMS, {"portal_id": portal_id, "user_id": user["id"]})).mappings().all()
    return {
        "data": {"items": [{**item_fields(row), "excerpt": excerpt(row["body"]), "mine": row["mine"]} for row in items],
                 "pending": pending, "before": pending[-1]["number"] if len(rows) > PAGE else None}
    }


@router.get("/portals/{portal_id}/people")
async def find_people(portal_id: str, request: Request, q: str = Query(min_length=2, max_length=100), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Colleagues a request can be sent for, from the company directory; not those the team removed.
    VI: Đồng nghiệp có thể được gửi hộ, lấy từ danh bạ công ty; trừ người team đã gỡ khỏi cổng.
    """
    settings = request.app.state.settings
    await open_portal(db, portal_id, user["id"])
    # This commits, so no connection is held while Microsoft answers.
    # VI: Lệnh này commit, nên không giữ kết nối nào trong lúc chờ Microsoft trả lời.
    await limit_request(db, settings.auth_jwt_secret, "intake-people", user["id"], SEARCHES_PER_HOUR)
    accounts = {directory.account_key(settings, person.object_id): person for person in await directory.search(settings, q)}
    removed = set((await db.execute(REMOVED_ACCOUNTS_SELECT_USER_IDENTITIES, {"portal_id": portal_id, "accounts": list(accounts)})).scalars())
    return {"data": [{"id": person.object_id, "name": person.name, "email": person.email} for key, person in accounts.items() if key not in removed and person.email != user["email"].lower()]}


async def _add_person(db: AsyncSession, settings: Any, portal: Any, person: directory.Person, user: Any) -> str | None:
    """Lets the person into this portal and returns their account; None when it is the sender.
    VI: Cho người đó vào cổng này và trả về tài khoản của họ; None khi đó chính là người gửi.
    """
    person_id = await directory.account_of(db, settings, person)
    if person_id == user["id"]:
        return None
    if (await db.execute(JOIN_INSERT_INTAKE_PARTICIPANTS, {"portal_id": portal["id"], "user_id": person_id, "now": utcnow()})).first():
        await record_change(db, portal["workspace_id"], user["id"], "intake_participant.added", "intake_portal", portal["id"], fields=(person_id,))
    elif (await db.execute(PARTICIPANT_SELECT_INTAKE_PARTICIPANTS, {"portal_id": portal["id"], "user_id": person_id})).first() is None:
        raise ApiError(409, "The team removed this person from the portal. Choose someone else.", "Conflict")
    return person_id


async def _published(db: AsyncSession, portal_id: str, number: int, user_id: str) -> Any:
    await open_portal(db, portal_id, user_id)
    row = (await db.execute(PUBLISHED_ITEM_SELECT_INTAKE_ITEMS, {"portal_id": portal_id, "number": number})).mappings().first()
    if not row:
        raise not_found()
    return row


@router.get("/portals/{portal_id}/items/{number}")
async def get_item(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    row = await _published(db, portal_id, number, user["id"])
    fields = item_fields(row)
    mine = (await db.execute(MINE_OF_ITEM_SELECT_INTAKE_SUBMISSIONS, {"item_id": row["id"], "user_id": user["id"]})).scalars().all()
    return {
        "data": {**fields, "body": row["body"], "closeNote": row["close_note"] if fields["status"] == "declined" else None,
                 "files": (await item_files(db, [row["id"]]))[row["id"]], "mine": list(mine)}
    }


@router.get("/portals/{portal_id}/items/{number}/files/{attachment_id}")
async def get_item_file(portal_id: str, number: int, attachment_id: str, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> Response:
    """A picture the team chose for a published item. The request it came from stays closed to others.
    VI: Một ảnh team đã chọn cho việc công khai. Bài gửi gốc của ảnh vẫn đóng với người khác.
    """
    item = await _published(db, portal_id, number, user["id"])
    files = (await db.execute(ITEM_FILES_SELECT_INTAKE_ITEM_FILES, {"item_ids": [item["id"]]})).mappings()
    row = next((file for file in files if file["id"] == attachment_id and file["mime_type"] in INLINE_IMAGE_MIME_TYPES), None)
    if row is None:
        raise not_found()
    body = await load_file(request.app.state.settings, row["object_key"])
    return Response(body, media_type=row["mime_type"], headers={"content-disposition": f'inline; filename="{row["filename"]}"', "x-content-type-options": "nosniff", "cache-control": "private, max-age=3600"})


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
    department = department_of(draft)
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
    chosen = draft.text.get("onBehalfOf")
    person = await directory.member(settings, chosen) if chosen else None
    try:
        async with stored_files(settings, draft.uploads):
            number = (await db.execute(NEXT_NUMBER_UPDATE_INTAKE_PORTALS, {"portal_id": portal_id})).scalar_one_or_none()
            if number is None:
                raise ApiError(409, "This portal is not taking new requests.", "Conflict")
            on_behalf_id = await _add_person(db, settings, portal, person, user) if person else None
            submission_id, now = cuid(), utcnow()
            await db.execute(
                SUBMIT_INSERT_INTAKE_SUBMISSIONS,
                {"id": submission_id, "portal_id": portal_id, "number": number, "user_id": user["id"], "on_behalf_id": on_behalf_id, "department": department,
                 "content": draft.text["content"], "client_key": client_key, "now": now},
            )
            await record_files(db, portal["workspace_id"], user["id"], submission_id, draft.uploads, now)
            await record_change(db, portal["workspace_id"], user["id"], "intake_submission.created", "intake_submission", submission_id)
            notice = {"workspace_id": portal["workspace_id"], "portal_id": portal_id, "since": now - NOTICE_GAP}
            if (await db.execute(RECENT_NOTICE_SELECT_NOTIFICATIONS, notice)).first() is None:
                await notify_team(db, portal, user, "intake.submitted", "sent a request", f"/intake?portal={portal_id}")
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
    results = await results_of(db, [row["id"] for row in rows])
    return {"data": [mine_row(row, results[row["id"]]) for row in rows]}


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
    results = (await results_of(db, [row["id"]]))[row["id"]]
    status = request_status(row["state"], results)
    return {
        "data": {"number": row["number"], "department": row["department"], "content": row["content"], "status": status, "canEdit": status not in CLOSED,
                 "revision": (await db.execute(REVISION_NUMBER_SELECT_INTAKE_REVISIONS, {"submission_id": row["id"]})).scalar_one(), "createdAt": row["created_at"],
                 "parts": [own_part(item) for item in results],
                 "people": {"sender": row["submitter_name"], "onBehalfOf": row["on_behalf_name"]} if row["on_behalf_id"] else None,
                 "canWithdraw": row["state"] not in ("resolved", "withdrawn") and not await _has_work(db, row["id"]),
                 **await conversation(db, row["id"], user["id"], senders=(row["submitter_id"], row["on_behalf_id"]))}
    }


@router.put("/portals/{portal_id}/mine/{number}")
async def edit_mine(portal_id: str, number: int, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = dict(await open_portal(db, portal_id, user["id"]))
    submission_id = (await _mine(db, portal_id, number, user["id"]))["id"]

    async def check() -> None:
        await limit_request(db, request.app.state.settings.auth_jwt_secret, "intake-reply", user["id"], REPLIES_PER_HOUR)
        await open_portal(db, portal_id, user["id"])
        await _mine(db, portal_id, number, user["id"])

    await edit(db, request, portal, submission_id, user, check, by_team=False)
    return await get_mine(portal_id, number, user, db)


@router.get("/portals/{portal_id}/mine/{number}/revisions")
async def list_my_revisions(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await open_portal(db, portal_id, user["id"])
    return {"data": await history(db, (await _mine(db, portal_id, number, user["id"]))["id"], user["id"])}


@router.post("/portals/{portal_id}/mine/{number}/messages", status_code=201)
async def reply(portal_id: str, number: int, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Adds to one's own request. Answering a question, or writing on a closed one, puts it back in
    line; while its work goes on, the words only join the conversation. A paused portal still takes
    answers.
    VI: Bổ sung vào bài của mình. Trả lời câu hỏi, hoặc viết vào bài đã đóng, đưa bài về hàng chờ; khi
    VI: việc đang được làm thì chỉ thêm vào phần trao đổi. Cổng ngừng nhận bài vẫn nhận câu trả lời.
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
        await add_message(db, submission_id, user["id"], "reply", draft.text["content"], {"files": [item.id for item in draft.uploads]}, now)
        reopened = request_status(state, (await results_of(db, [submission_id]))[submission_id]) in CLOSED
        if reopened:
            await add_event(db, submission_id, user["id"], "reopened", now)
            await record_change(db, portal["workspace_id"], user["id"], "intake_submission.reopened", "intake_submission", submission_id)
        await set_state(db, submission_id, "new" if reopened or state == "waiting" else state, now, reopened=reopened)
        await notify_team(db, portal, user, "intake.replied", "reopened a request" if reopened else "replied on a request", f"/intake?submission={submission_id}")
        await db.commit()
    return await get_mine(portal_id, number, user, db)


@router.post("/portals/{portal_id}/mine/{number}/withdraw")
async def withdraw(portal_id: str, number: int, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    portal = await open_portal(db, portal_id, user["id"])
    row = await _mine(db, portal_id, number, user["id"], lock=True)
    if row["state"] in ("resolved", "withdrawn") or await _has_work(db, row["id"]):
        raise ApiError(409, "This request can no longer be withdrawn.", "Conflict")
    now = utcnow()
    await set_state(db, row["id"], "withdrawn", now)
    await add_event(db, row["id"], user["id"], "withdrawn", now)
    await record_change(db, portal["workspace_id"], user["id"], "intake_submission.withdrawn", "intake_submission", row["id"])
    await db.commit()
    return await get_mine(portal_id, number, user, db)
