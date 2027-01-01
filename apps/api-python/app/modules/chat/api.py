"""Chat between people: one-to-one and group conversations (DTD-2333).

A conversation belongs to one workspace, but a person sees theirs of every workspace at once: the lists
take `workspaceId`, the one that is open, only to check access to it (DTD-2434).
VI: Chat giữa người với người: riêng và nhóm (DTD-2333).

VI: Một cuộc trò chuyện thuộc một workspace, nhưng mỗi người thấy cuộc của mình ở mọi workspace cùng lúc:
VI: các danh sách nhận `workspaceId`, là workspace đang mở, chỉ để kiểm tra quyền vào nó (DTD-2434).
"""

from __future__ import annotations

import logging
from typing import Annotated, Any

from fastapi import Depends, File, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.pagination import literal_search
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ...storage.minio import MinioStorage
from ..access.projects import workspace_access
from ..attachments.api import MAX_ATTACHMENT_BYTES, store_attachment
from ..identity.auth import current_user
from ..search.service import marked_pattern, normalized_text
from ..work_items.issue_search import NORMALIZED, VIETNAMESE
from .access import audience, conversation_for, draft_key, message_for, writable
from .commands import (
    ADD_INSERT_CHAT_MEMBERS,
    LINK_INSERT_CHAT_MESSAGE_ISSUES,
    MUTE_UPDATE_CHAT_MEMBERS,
    READ_UPDATE_CHAT_MEMBERS,
    READ_UPDATE_NOTIFICATIONS,
    REMOVE_DELETE_CHAT_MEMBERS,
    RENAME_UPDATE_CHAT_CONVERSATIONS,
    TOGGLE_DELETE_CHAT_REACTIONS,
    TOGGLE_INSERT_CHAT_REACTIONS,
)
from .queries import (
    CONVERSATION_ISSUES_SELECT_CHAT_MESSAGE_ISSUES,
    FILES_SELECT_ATTACHMENTS,
    LISTED,
    MATCHING,
    SEARCH_SELECT_CHAT_MESSAGES,
    SHARED,
    UNREAD_SELECT_CHAT_MESSAGES,
    page_select_chat_messages_sql,
)
from .service import (
    conversation_detail,
    conversations,
    create_conversation,
    delete_message,
    edit_message,
    emit,
    message_detail,
    present_issue,
    present_messages,
    send_message,
    workspace_people,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/chat", tags=["chat"])
LAST_SEQ = 2_147_483_647
Seq = Annotated[int, Field(ge=0, lt=LAST_SEQ)]
Ids = Annotated[list[str], Field(max_length=100)]


class CreateInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    userIds: Ids
    name: str | None = Field(default=None, max_length=80)


class RenameInput(BaseModel):
    name: str | None = Field(max_length=80)


class MuteInput(BaseModel):
    muted: bool


class MembersInput(BaseModel):
    userIds: Ids


class ReadInput(BaseModel):
    seq: Seq


class MessageInput(BaseModel):
    content: str = Field(default="", max_length=10_000)
    mentionIds: Ids = []
    replyToId: str | None = None
    attachmentIds: list[str] = Field(default=[], max_length=10)
    clientKey: str | None = Field(default=None, min_length=8, max_length=128)


class EditInput(BaseModel):
    content: str = Field(max_length=10_000)
    mentionIds: Ids | None = None


class ReactionInput(BaseModel):
    emoji: str = Field(min_length=1, max_length=32)


class IssueInput(BaseModel):
    issueId: str = Field(min_length=1)


def _group(conversation: Any) -> None:
    if conversation["kind"] != "group":
        raise ApiError(400, "This can only be done in a group.", "Bad Request")


@router.get("/conversations")
async def list_conversations(
    workspaceId: str = Query(min_length=1), withUserId: str | None = None, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """The caller's conversations; `withUserId` keeps the groups that person is in too.
    VI: Các cuộc trò chuyện của người gọi; `withUserId` chỉ giữ các nhóm có cả người đó.
    """
    # shortcut: every conversation in one answer, add pages when people have several hundred.
    # VI: shortcut: trả mọi cuộc trò chuyện một lần, thêm phân trang khi có người có vài trăm cuộc.
    await workspace_access(db, workspaceId, user["id"])
    return {"data": await conversations(db, user["id"], SHARED if withUserId else LISTED, params={"other": withUserId} if withUserId else None)}


@router.post("/conversations")
async def open_conversation(payload: CreateInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await workspace_access(db, payload.workspaceId, user["id"])
    identifier, created, changed = await create_conversation(db, payload.workspaceId, user["id"], payload.userIds, (payload.name or "").strip() or None)
    conversation = await conversation_for(db, identifier, user["id"])
    data = await conversation_detail(db, conversation, user["id"])
    people = await audience(db, identifier)
    await db.commit()
    if changed:
        await emit(payload.workspaceId, people, "chat.conversation.changed", conversationId=identifier)
    return {"data": data, "meta": {"created": created}}


@router.get("/unread")
async def unread(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await workspace_access(db, workspaceId, user["id"])
    row = (await db.execute(UNREAD_SELECT_CHAT_MESSAGES, {"user": user["id"]})).mappings().one()
    return {"data": dict(row)}


@router.get("/search")
async def search_chat(
    workspaceId: str = Query(min_length=1), q: str = Query(min_length=1, max_length=200), conversationId: str | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Conversations by name or by person, and messages by text, ignoring case and Vietnamese marks.
    VI: Cuộc trò chuyện theo tên hoặc theo người, và tin nhắn theo nội dung, không phân biệt hoa thường và dấu.
    """
    await workspace_access(db, workspaceId, user["id"])
    query = normalized_text(q)
    if not query:
        return {"data": {"conversations": [], "messages": []}, "meta": {"hasMore": False}}
    rows = (await db.execute(SEARCH_SELECT_CHAT_MESSAGES, {
        "user": user["id"], "id": conversationId, "limit": limit + 1, "pattern": marked_pattern(query),
    })).mappings().all()
    messages = await present_messages(db, list(rows[:limit]), user["id"])
    found = [] if conversationId else await conversations(db, user["id"], MATCHING, params={
        "pattern": literal_search(query), "accents": VIETNAMESE, "normalized": NORMALIZED,
    })
    return {"data": {"conversations": found, "messages": messages}, "meta": {"hasMore": len(rows) > limit}}


@router.get("/conversations/{conversation_id}")
async def get_conversation(conversation_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    return {"data": await conversation_detail(db, conversation, user["id"])}


async def _changed(db: AsyncSession, conversation: Any, user_id: str) -> dict[str, Any]:
    """Commits a change of the conversation itself, tells its people and answers with the new state.
    VI: Commit một thay đổi của chính cuộc trò chuyện, báo cho người tham gia và trả trạng thái mới.
    """
    data = await conversation_detail(db, conversation, user_id)
    people = await audience(db, conversation["id"])
    await db.commit()
    await emit(conversation["workspace_id"], people, "chat.conversation.changed", conversationId=conversation["id"])
    return {"data": data}


@router.patch("/conversations/{conversation_id}")
async def rename_conversation(conversation_id: str, payload: RenameInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"], lock=True)
    _group(conversation)
    await db.execute(RENAME_UPDATE_CHAT_CONVERSATIONS, {"id": conversation["id"], "name": (payload.name or "").strip() or None})
    return await _changed(db, conversation, user["id"])


@router.put("/conversations/{conversation_id}/mute")
async def mute_conversation(conversation_id: str, payload: MuteInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    await db.execute(MUTE_UPDATE_CHAT_MEMBERS, {"id": conversation["id"], "user": user["id"], "muted": payload.muted})
    data = await conversation_detail(db, conversation, user["id"])
    await db.commit()
    # Muting is private: only the person's own other apps hear about it.
    # VI: Tắt thông báo là việc riêng: chỉ các app khác của chính người đó được báo.
    await emit(conversation["workspace_id"], [user["id"]], "chat.conversation.changed", conversationId=conversation["id"])
    return {"data": data}


@router.post("/conversations/{conversation_id}/members")
async def add_members(conversation_id: str, payload: MembersInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"], lock=True)
    _group(conversation)
    people = await workspace_people(db, conversation["workspace_id"], payload.userIds)
    await db.execute(ADD_INSERT_CHAT_MEMBERS, {"id": conversation_id, "users": people, "joined_at": utcnow()})
    return await _changed(db, conversation, user["id"])


@router.delete("/conversations/{conversation_id}/members/{user_id}")
async def remove_member(conversation_id: str, user_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Leaves the group when `user_id` is the caller; only the owner removes someone else.
    VI: Rời nhóm khi `user_id` là người gọi; chỉ chủ nhóm được bớt người khác.
    """
    conversation = await conversation_for(db, conversation_id, user["id"], lock=True)
    _group(conversation)
    if user_id != user["id"] and (await conversation_detail(db, conversation, user["id"]))["ownerId"] != user["id"]:
        raise ApiError(403, "Only the owner of the group can remove people.", "Forbidden")
    if (await db.execute(REMOVE_DELETE_CHAT_MEMBERS, {"id": conversation_id, "user": user_id})).first() is None:
        raise ApiError(404, "This person is not in the group.", "Not Found")
    people = await audience(db, conversation_id)
    await db.commit()
    await emit(conversation["workspace_id"], people, "chat.conversation.changed", conversationId=conversation_id)
    await emit(conversation["workspace_id"], [user_id], "chat.conversation.removed", conversationId=conversation_id)
    return {"data": {"conversationId": conversation_id, "userId": user_id, "removed": True}}


@router.get("/conversations/{conversation_id}/messages")
async def list_messages(
    conversation_id: str, before: Annotated[int | None, Query(ge=0, lt=LAST_SEQ)] = None, after: Annotated[int | None, Query(ge=0, lt=LAST_SEQ)] = None,
    around: Annotated[int | None, Query(ge=0, lt=LAST_SEQ)] = None, limit: Annotated[int, Query(ge=1, le=100)] = 50,
    user: Any = Depends(current_user), db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Messages in reading order: the newest page, the page before or after a number, or the page around one.
    VI: Tin nhắn theo thứ tự đọc: trang mới nhất, trang trước hoặc sau một số, hoặc trang quanh một số.
    """
    if sum(value is not None for value in (before, after, around)) > 1:
        raise ApiError(400, "Use only one of before, after and around.", "Bad Request")
    conversation = await conversation_for(db, conversation_id, user["id"])

    async def page(size: int, *, newest_first: bool, low: int = 0, high: int = LAST_SEQ) -> tuple[list[Any], bool]:
        rows = (await db.execute(page_select_chat_messages_sql(newest_first=newest_first), {
            "conversation": conversation["id"], "after": low, "before": high, "limit": size + 1,
        })).mappings().all()
        return list(rows[:size]), len(rows) > size

    older: list[Any] = []
    newer: list[Any] = []
    has_older = has_newer = False
    if after is not None:
        newer, has_newer = await page(limit, newest_first=False, low=after)
        has_older = after > 0
    elif around is not None:
        older, has_older = await page(limit // 2 + 1, newest_first=True, high=around + 1)
        newer, has_newer = await page(limit // 2 + 1, newest_first=False, low=around)
    else:
        older, has_older = await page(limit, newest_first=True, high=LAST_SEQ if before is None else before)
        has_newer = before is not None and before <= conversation["last_seq"]
    rows = older[::-1] + newer
    return {"data": await present_messages(db, rows, user["id"]), "meta": {"hasOlder": has_older, "hasNewer": has_newer}}


@router.post("/conversations/{conversation_id}/messages")
async def post_message(conversation_id: str, payload: MessageInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    data, people = await send_message(db, conversation_id, user, payload)
    conversation = await conversation_for(db, conversation_id, user["id"])
    await db.commit()
    # `muted` and `mentioned` differ per person: they tell each app whether to alert.
    # VI: `muted` và `mentioned` khác nhau theo từng người: chúng cho app biết có nên báo hay không.
    for person, muted in (people or {}).items():
        await emit(
            conversation["workspace_id"], [person], "chat.message.created", conversationId=conversation["id"], messageId=data["id"], seq=data["seq"],
            authorId=user["id"], muted=muted, mentioned=person in data["mentionIds"],
        )
    return {"data": data}


@router.post("/conversations/{conversation_id}/read")
async def mark_read(conversation_id: str, payload: ReadInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    now = utcnow()
    row = (await db.execute(READ_UPDATE_CHAT_MEMBERS, {"id": conversation["id"], "user": user["id"], "seq": payload.seq, "now": now})).mappings().first()
    if row is None:
        return {"data": {"lastReadSeq": conversation["last_read_seq"]}}
    if row["last_read_seq"] == row["last_seq"]:
        await db.execute(READ_UPDATE_NOTIFICATIONS, {"user": user["id"], "id": conversation["id"], "now": now})
    people = await audience(db, conversation["id"])
    await db.commit()
    await emit(conversation["workspace_id"], people, "chat.read", conversationId=conversation["id"], userId=user["id"], seq=row["last_read_seq"])
    return {"data": {"lastReadSeq": row["last_read_seq"]}}


@router.post("/conversations/{conversation_id}/typing")
async def typing(conversation_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    writable(conversation)
    people = set(await audience(db, conversation["id"])) - {user["id"]}
    await emit(conversation["workspace_id"], people, "chat.typing", conversationId=conversation["id"], userId=user["id"])
    return {"data": {"sent": True}}


@router.get("/conversations/{conversation_id}/files")
async def list_files(
    conversation_id: str, before: str | None = None, limit: Annotated[int, Query(ge=1, le=100)] = 30,
    user: Any = Depends(current_user), db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    rows = (await db.execute(FILES_SELECT_ATTACHMENTS, {
        "workspace": conversation["workspace_id"], "conversation": conversation["id"], "before": before, "limit": limit + 1,
    })).mappings().all()
    return {
        "data": [
            {
                "id": row["id"], "filename": row["filename"], "mimeType": row["mime_type"], "size": row["size"], "createdAt": row["created_at"],
                "messageId": row["message_id"], "seq": row["seq"], "uploadedBy": {"id": row["user_id"], "name": row["user_name"]},
            }
            for row in rows[:limit]
        ],
        "meta": {"hasMore": len(rows) > limit},
    }


@router.post("/conversations/{conversation_id}/files")
async def upload_file(
    conversation_id: str, request: Request, file: UploadFile = File(), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    """Uploads a file only its sender can open until a message carries it.
    VI: Tải lên một tệp mà chỉ người gửi mở được cho tới khi có tin nhắn mang nó.
    """
    conversation = await conversation_for(db, conversation_id, user["id"])
    writable(conversation)
    body = await file.read(MAX_ATTACHMENT_BYTES + 1)
    stored = await store_attachment(
        db, request.app.state.settings, conversation["workspace_id"], user["id"], "chat-draft", draft_key(conversation["id"], user["id"]),
        file.filename, file.content_type, body,
    )
    await db.commit()
    return {"data": {key: stored[key] for key in ("id", "filename", "mimeType", "size")}}


@router.get("/conversations/{conversation_id}/issues")
async def list_linked_issues(conversation_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await conversation_for(db, conversation_id, user["id"])
    rows = (await db.execute(CONVERSATION_ISSUES_SELECT_CHAT_MESSAGE_ISSUES, {"conversation": conversation["id"], "user": user["id"]})).mappings()
    return {"data": [{**present_issue(row), "messageId": row["message_id"]} for row in rows]}


@router.get("/messages/{message_id}")
async def get_message(message_id: str, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await message_for(db, message_id, user["id"])
    return {"data": await message_detail(db, message_id, user["id"])}


async def _message_updated(db: AsyncSession, conversation: Any, message_id: str, user_id: str) -> dict[str, Any]:
    data = await message_detail(db, message_id, user_id)
    people = await audience(db, conversation["id"])
    await db.commit()
    await emit(conversation["workspace_id"], people, "chat.message.updated", conversationId=conversation["id"], messageId=message_id, seq=data["seq"])
    return {"data": data}


@router.patch("/messages/{message_id}")
async def update_message(message_id: str, payload: EditInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation = await edit_message(db, message_id, user, payload)
    return await _message_updated(db, conversation, message_id, user["id"])


@router.delete("/messages/{message_id}")
async def remove_message(message_id: str, request: Request, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    conversation, object_keys = await delete_message(db, message_id, user["id"])
    result = await _message_updated(db, conversation, message_id, user["id"])
    for key in object_keys:
        try:
            await MinioStorage(request.app.state.settings).delete(key)
        except Exception:
            # No row points to the object any more, so nobody can open it; only its space is lost.
            # VI: Không còn dòng nào trỏ tới object nên không ai mở được; chỉ tốn chỗ lưu.
            logger.warning("Could not remove a stored file of deleted chat message %s", message_id)
    return result


@router.post("/messages/{message_id}/reactions/toggle")
async def toggle_reaction(message_id: str, payload: ReactionInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    message, conversation = await message_for(db, message_id, user["id"], lock=True)
    writable(conversation)
    if message["deleted_at"]:
        raise ApiError(400, "This message was deleted.", "Bad Request")
    params = {"id": message_id, "user": user["id"], "emoji": payload.emoji.strip()}
    if (await db.execute(TOGGLE_DELETE_CHAT_REACTIONS, params)).first() is None:
        await db.execute(TOGGLE_INSERT_CHAT_REACTIONS, {**params, "now": utcnow()})
    return await _message_updated(db, conversation, message_id, user["id"])


@router.post("/messages/{message_id}/issues")
async def link_issue(message_id: str, payload: IssueInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    """Puts the card of a task under a message, for a task just created from it.
    VI: Đặt thẻ của một task dưới tin nhắn, dùng cho task vừa tạo từ tin đó.
    """
    message, conversation = await message_for(db, message_id, user["id"], lock=True)
    writable(conversation)
    if message["deleted_at"]:
        raise ApiError(400, "This message was deleted.", "Bad Request")
    linked = await db.execute(LINK_INSERT_CHAT_MESSAGE_ISSUES, {
        "message": message_id, "issue": payload.issueId, "user": user["id"], "now": utcnow(),
    })
    if linked.first() is None:
        raise ApiError(404, "Issue not found or inaccessible.", "Not Found")
    return await _message_updated(db, conversation, message_id, user["id"])
