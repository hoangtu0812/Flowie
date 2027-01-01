"""Who may read a conversation: its members who are active in a workspace of it, and nobody else, administrators included.

Every route and every event of this package goes through this file, so there is one rule to check.
VI: Ai được đọc một cuộc trò chuyện: người tham gia còn hoạt động ở một workspace của nó, ngoài ra không ai, kể cả admin.

VI: Mọi route và mọi sự kiện của package này đều đi qua file này, nên chỉ có một quy tắc để kiểm tra.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ...core.errors import ApiError
from .queries import (
    ACCESS_SELECT_CHAT_CONVERSATIONS,
    AUDIENCE_SELECT_CHAT_MEMBERS,
    LOCK_SELECT_CHAT_CONVERSATIONS,
    MESSAGE_SELECT_CHAT_MESSAGES,
)


def not_found() -> ApiError:
    # One answer for a wrong id and for someone else's chat, so nobody can tell which chats exist.
    # VI: Một câu trả lời cho id sai và chat của người khác, để không ai dò được chat nào có thật.
    return ApiError(404, "This conversation is not available.", "Not Found")


async def conversation_for(db: AsyncSession, conversation_id: str, user_id: str, *, lock: bool = False) -> Any:
    """The conversation with the caller's own mute and read state, or 404. Use the `id` of the answer from
    there on: the one given may be that of a chat merged into it.

    `lock` is for writes: it queues them per conversation, and the membership is read in a second
    statement so someone removed while waiting is refused.
    VI: Cuộc trò chuyện kèm trạng thái tắt thông báo và đã đọc của chính người gọi, hoặc 404. Từ đó trở đi dùng
    VI: `id` của câu trả lời: id đưa vào có thể là của một cuộc đã nhập vào nó. `lock` dùng
    VI: cho thao tác ghi: xếp chúng lần lượt theo từng cuộc trò chuyện, và tư cách tham gia được đọc ở câu
    VI: lệnh thứ hai để người bị bớt trong lúc chờ sẽ bị từ chối.
    """
    if lock:
        await db.execute(LOCK_SELECT_CHAT_CONVERSATIONS, {"id": conversation_id})
    row = (await db.execute(ACCESS_SELECT_CHAT_CONVERSATIONS, {"id": conversation_id, "user": user_id})).mappings().first()
    if not row:
        raise not_found()
    return row


def writable(conversation: Any) -> None:
    """Refuses (403) to write in a direct chat whose two people are no longer together in any workspace of it.
    VI: Từ chối (403) việc viết vào chat riêng khi hai người không còn cùng ở một workspace nào của nó.
    """
    if not conversation["shared"]:
        raise ApiError(403, "You can only read this chat: the other person is no longer in a workspace of it with you.", "Forbidden")


async def message_for(db: AsyncSession, message_id: str, user_id: str, *, lock: bool = False) -> tuple[Any, Any]:
    """The message and its conversation, or 404. VI: Tin nhắn và cuộc trò chuyện của nó, hoặc 404."""
    message = (await db.execute(MESSAGE_SELECT_CHAT_MESSAGES, {"id": message_id})).mappings().first()
    if not message:
        raise not_found()
    conversation = await conversation_for(db, message["conversation_id"], user_id, lock=lock)
    if lock:
        # Read again under the lock: it may have been edited or deleted while waiting.
        # VI: Đọc lại khi đã khoá: tin có thể đã bị sửa hoặc xoá trong lúc chờ.
        message = (await db.execute(MESSAGE_SELECT_CHAT_MESSAGES, {"id": message_id})).mappings().one()
    return message, conversation


async def audience(db: AsyncSession, conversation_id: str) -> dict[str, bool]:
    """Who receives the conversation's events now, with whether each one muted it.
    VI: Những người nhận sự kiện của cuộc trò chuyện lúc này, kèm việc mỗi người có tắt thông báo không.
    """
    rows = await db.execute(AUDIENCE_SELECT_CHAT_MEMBERS, {"id": conversation_id})
    return {row["user_id"]: row["muted"] for row in rows.mappings()}


def draft_key(conversation_id: str, user_id: str) -> str:
    """Parent id of a file uploaded but not sent yet; it names the uploader, the only one who may open it.
    VI: Id cha của tệp đã tải lên nhưng chưa gửi; nó nêu người tải lên, người duy nhất mở được tệp.
    """
    return f"{conversation_id}:{user_id}"


async def authorize_file(db: AsyncSession, entity_type: str, entity_id: str, user_id: str) -> None:
    """Refuses (404) a chat file the caller may not open.
    VI: Từ chối (404) tệp chat mà người gọi không được mở.
    """
    if entity_type == "chat-message":
        await message_for(db, entity_id, user_id)
        return
    conversation_id, _, uploader = entity_id.partition(":")
    if uploader != user_id:
        raise not_found()
    await conversation_for(db, conversation_id, user_id)
