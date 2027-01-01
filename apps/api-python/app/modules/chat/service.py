"""Conversations and messages as one reader sees them, and the writes that need more than one statement.

VI: Cuộc trò chuyện và tin nhắn theo góc nhìn của một người đọc, cùng các thao tác ghi cần nhiều câu lệnh.
"""

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...services.notification_events import (
    create_notification_batch,
    notification_hub,
)
from ..notifications.outbox import stage_notifications
from .access import audience, conversation_for, draft_key, message_for, writable
from .commands import (
    ADD_INSERT_CHAT_MEMBERS,
    ATTACH_UPDATE_ATTACHMENTS,
    CREATE_INSERT_CHAT_CONVERSATIONS,
    DIRECT_LOCK,
    EDIT_UPDATE_CHAT_MESSAGES,
    LINK_TEXT_INSERT_CHAT_MESSAGE_ISSUES,
    MOVE_DELETE_CHAT_CONVERSATIONS,
    MOVE_UPDATE_ATTACHMENTS,
    MOVE_UPDATE_CHAT_CONVERSATIONS,
    NEXT_UPDATE_CHAT_CONVERSATIONS,
    PLACE_INSERT_CHAT_CONVERSATIONS,
    READ_UPDATE_CHAT_MEMBERS,
    REMOVE_DELETE_ATTACHMENTS,
    REMOVE_DELETE_CHAT_REACTIONS,
    REMOVE_UPDATE_CHAT_MESSAGES,
    SEND_INSERT_CHAT_MESSAGES,
    UNLINK_TEXT_DELETE_CHAT_MESSAGE_ISSUES,
)
from .queries import (
    ACTIVE_SELECT_WORKSPACE_MEMBERS,
    BY_CLIENT_KEY_SELECT_CHAT_MESSAGES,
    DIRECT_SELECT_CHAT_CONVERSATIONS,
    MEMBERS_SELECT_CHAT_MEMBERS,
    MESSAGE_FILES_SELECT_ATTACHMENTS,
    MESSAGE_ISSUES_SELECT_CHAT_MESSAGE_ISSUES,
    ONE,
    ONE_SELECT_CHAT_MESSAGES,
    REACTIONS_SELECT_CHAT_REACTIONS,
    conversations_select_chat_conversations_sql,
)

ONLINE_WINDOW = timedelta(minutes=2)
EXCERPT = 200
LIST_MEMBERS = 4
# A code such as DTD-2300, alone or inside a link. VI: Mã như DTD-2300, đứng riêng hoặc nằm trong link.
ISSUE_CODE = re.compile(r"(?<![\w-])[A-Za-z][A-Za-z0-9_]{0,11}-\d{1,9}(?!\w)")


async def emit(workspace_id: str, users: Any, event: str, **data: Any) -> None:
    """Sends an event to the open apps of `users`, who must come from `audience`. Events carry ids and
    never text: the app reads the change through the API, which checks access again.
    VI: Gửi sự kiện tới các app đang mở của `users`, phải lấy từ `audience`. Sự kiện chỉ mang id, không
    VI: bao giờ mang nội dung: app đọc thay đổi qua API, nơi quyền được kiểm tra lại.
    """
    await notification_hub.send_everywhere(users, {"type": event, "workspaceId": workspace_id, **data})


def _person(identifier: str, name: str, avatar: str | None = None) -> dict[str, Any]:
    return {"id": identifier, "name": name, "avatarUrl": avatar}


def _member(row: Any) -> dict[str, Any]:
    seen = row["last_seen_at"]
    return {
        **_person(row["user_id"], row["name"], row["avatar_url"]),
        "active": row["active"],
        "isOnline": bool(row["active"] and seen and seen >= utcnow() - ONLINE_WINDOW),
        "lastSeenAt": seen,
        "joinedAt": row["joined_at"],
        "lastReadSeq": row["last_read_seq"],
        "lastReadAt": row["last_read_at"],
    }


async def conversations(db: AsyncSession, user_id: str, clause: str, *, all_members: bool = False, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Conversations of one person in all their workspaces, newest first; `all_members` lists everyone instead of a few faces.
    VI: Các cuộc trò chuyện của một người ở mọi workspace của họ, mới nhất trước; `all_members` trả đủ mọi người thay vì vài gương mặt.
    """
    rows = (await db.execute(conversations_select_chat_conversations_sql(clause), {"user": user_id, **(params or {})})).mappings().all()
    members: dict[str, list[dict[str, Any]]] = {row["id"]: [] for row in rows}
    for member in (await db.execute(MEMBERS_SELECT_CHAT_MEMBERS, {"ids": list(members)})).mappings():
        members[member["conversation_id"]].append(_member(member))
    result = []
    for row in rows:
        direct = row["kind"] == "direct"
        # A direct chat keeps the name of someone who left the workspace; a group drops them.
        # VI: Chat riêng vẫn giữ tên người đã rời workspace; nhóm thì bỏ họ ra.
        people = [member for member in members[row["id"]] if direct or member["active"]]
        if not row["shared"]:
            # Whether someone is online is for those who still share a workspace of the chat with them.
            # VI: Việc ai đó có đang online không chỉ dành cho người còn chung một workspace của cuộc này với họ.
            people = [member if member["id"] == user_id else {**member, "active": False, "isOnline": False, "lastSeenAt": None} for member in people]
        result.append({
            "id": row["id"],
            "workspaceId": row["seat_workspace_id"],
            "workspaceSlug": row["workspace_slug"],
            "kind": row["kind"],
            "readOnly": not row["shared"],
            "name": row["name"],
            "createdBy": {"id": row["created_by"], "name": row["creator_name"]},
            "ownerId": None if direct or not people else people[0]["id"],
            "createdAt": row["created_at"],
            "lastMessageAt": row["last_message_at"],
            "lastSeq": row["last_seq"],
            "lastReadSeq": row["last_read_seq"],
            "unread": row["unread"],
            "mentioned": row["mentioned"],
            "muted": row["muted"],
            "memberCount": len(people),
            "onlineCount": sum(member["isOnline"] for member in people),
            "members": people if all_members else [member for member in people if member["id"] != user_id][:LIST_MEMBERS],
            "lastMessage": {
                "id": row["last_id"],
                "authorId": row["last_author_id"],
                "authorName": row["last_author_name"],
                "excerpt": row["last_content"][:EXCERPT],
                "filename": row["last_filename"],
                "deleted": row["last_deleted_at"] is not None,
                "createdAt": row["last_created_at"],
            } if row["last_id"] else None,
        })
    return result


async def conversation_detail(db: AsyncSession, conversation: Any, user_id: str) -> dict[str, Any]:
    """One conversation, everyone in it included. Asked for by the id of a chat merged into it, it answers under
    that id and names its own in `mergedIntoId`: apps keep what they show by the id they asked for.
    VI: Một cuộc trò chuyện, đủ mọi người. Khi được hỏi bằng id của một cuộc đã nhập vào nó, câu trả lời mang id
    VI: đó và nêu id thật ở `mergedIntoId`: app giữ những gì đang hiện theo id mà nó đã hỏi.
    """
    data = (await conversations(db, user_id, ONE, all_members=True, params={"id": conversation["id"]}))[0]
    asked = conversation["asked_id"]
    return {**data, "id": asked, "mergedIntoId": None if asked == data["id"] else data["id"]}


def present_issue(row: Any) -> dict[str, Any]:
    """The card of a task. Someone who may not open the task gets its code and nothing else.
    VI: Thẻ của một task. Người không được mở task chỉ nhận mã, không gì khác.
    """
    if not row["readable"]:
        return {"identifier": row["identifier"], "accessible": False}
    return {
        "id": row["id"],
        "workspaceSlug": row["workspace_slug"],
        "identifier": row["identifier"],
        "accessible": True,
        "title": row["title"],
        "dueDate": row["due_date"],
        "status": {"name": row["status_name"], "category": row["status_category"], "color": row["status_color"]},
        "assignee": _person(row["assignee_id"], row["assignee_name"], row["assignee_avatar_url"]) if row["assignee_id"] else None,
    }


async def present_messages(db: AsyncSession, rows: list[Any], user_id: str) -> list[dict[str, Any]]:
    ids = [row["id"] for row in rows]
    reactions: dict[str, list[dict[str, Any]]] = {key: [] for key in ids}
    files: dict[str, list[dict[str, Any]]] = {key: [] for key in ids}
    issues: dict[str, list[dict[str, Any]]] = {key: [] for key in ids}
    if ids:
        for item in (await db.execute(REACTIONS_SELECT_CHAT_REACTIONS, {"ids": ids})).mappings():
            users = list(item["user_ids"])
            reactions[item["message_id"]].append({"emoji": item["emoji"], "count": len(users), "reacted": user_id in users, "userIds": users})
        for item in (await db.execute(MESSAGE_FILES_SELECT_ATTACHMENTS, {"ids": ids})).mappings():
            files[item["entity_id"]].append({"id": item["id"], "filename": item["filename"], "mimeType": item["mime_type"], "size": item["size"]})
        for item in (await db.execute(MESSAGE_ISSUES_SELECT_CHAT_MESSAGE_ISSUES, {"ids": ids, "user": user_id})).mappings():
            issues[item["message_id"]].append(present_issue(item))
    return [
        {
            "id": row["id"],
            "conversationId": row["conversation_id"],
            "seq": row["seq"],
            "author": _person(row["author_id"], row["author_name"], row["author_avatar_url"]),
            "content": row["content"],
            "mentionIds": row["mention_ids"],
            "replyTo": {
                "id": row["reply_to_id"],
                "seq": row["reply_seq"],
                "authorId": row["reply_author_id"],
                "authorName": row["reply_author_name"],
                "excerpt": row["reply_content"][:EXCERPT],
                "filename": row["reply_filename"],
                "deleted": row["reply_deleted_at"] is not None,
            } if row["reply_to_id"] else None,
            "reactions": reactions[row["id"]],
            "attachments": files[row["id"]],
            # A task made from a message stays among the conversation's tasks after the message is deleted.
            # VI: Task tạo từ tin nhắn vẫn nằm trong danh sách task của cuộc trò chuyện sau khi tin bị xoá.
            "issues": [] if row["deleted_at"] else issues[row["id"]],
            "clientKey": row["client_key"] if row["author_id"] == user_id else None,
            "createdAt": row["created_at"],
            "editedAt": row["edited_at"],
            "deletedAt": row["deleted_at"],
        }
        for row in rows
    ]


async def message_detail(db: AsyncSession, message_id: str, user_id: str) -> dict[str, Any]:
    row = (await db.execute(ONE_SELECT_CHAT_MESSAGES, {"id": message_id})).mappings().one()
    return (await present_messages(db, [row], user_id))[0]


async def workspace_people(db: AsyncSession, workspace_id: str, user_ids: list[str]) -> list[str]:
    """The same ids without repeats, all active members of the workspace, or 400.
    VI: Chính các id đó, bỏ trùng, đều là thành viên đang hoạt động của workspace, hoặc 400.
    """
    unique = list(dict.fromkeys(user_ids))
    active = set((await db.execute(ACTIVE_SELECT_WORKSPACE_MEMBERS, {"workspace": workspace_id, "users": unique})).scalars())
    if set(unique) - active:
        raise ApiError(400, "Choose active members of this workspace.", "Bad Request")
    return unique


async def create_conversation(db: AsyncSession, workspace_id: str, user_id: str, user_ids: list[str], name: str | None) -> tuple[str, bool, bool]:
    """One other person gives the direct chat of the two, which from now on belongs to this workspace too, or a new one; more give a new group.
    Answers with its id, whether it is new, and whether its people have something to hear about.
    VI: Một người khác thì trả chat riêng của hai người, từ nay cũng thuộc workspace này, hoặc tạo mới; nhiều người thì tạo nhóm mới.
    VI: Trả về id, cuộc này có mới không, và người tham gia có gì cần được báo không.
    """
    others = [person for person in await workspace_people(db, workspace_id, user_ids) if person != user_id]
    if not others:
        raise ApiError(400, "Choose at least one other person.", "Bad Request")
    direct_key = ":".join(sorted((user_id, others[0]))) if len(others) == 1 else None
    now, created = utcnow(), cuid()
    if direct_key:
        await db.execute(DIRECT_LOCK, {"direct_key": direct_key})
        if existing := (await db.execute(DIRECT_SELECT_CHAT_CONVERSATIONS, {"direct_key": direct_key})).scalar_one_or_none():
            placed = await db.execute(PLACE_INSERT_CHAT_CONVERSATIONS, {
                "id": created, "workspace": workspace_id, "direct_key": direct_key, "conversation": existing, "user": user_id, "now": now,
            })
            return existing, False, placed.first() is not None
    await db.execute(CREATE_INSERT_CHAT_CONVERSATIONS, {
        "id": created, "workspace": workspace_id, "kind": "direct" if direct_key else "group", "name": None if direct_key else name,
        "direct_key": direct_key, "user": user_id, "now": now,
    })
    # The creator joins one millisecond before the others, which makes them the owner.
    # VI: Người tạo vào trước những người khác một mili giây, nhờ vậy là chủ nhóm.
    await db.execute(ADD_INSERT_CHAT_MEMBERS, {"id": created, "users": [user_id], "joined_at": now})
    await db.execute(ADD_INSERT_CHAT_MEMBERS, {"id": created, "users": others, "joined_at": now + timedelta(milliseconds=1)})
    return created, True, True


async def keep_direct_chats(db: AsyncSession, workspace_id: str) -> None:
    """Moves the direct chats of a workspace about to be deleted to another workspace they belong to. The
    conversation is changed before its files, so a message being sent is waited for and its files move too.
    VI: Chuyển các chat riêng của một workspace sắp bị xoá sang workspace khác mà chúng thuộc về. Cuộc trò chuyện
    VI: được đổi trước tệp của nó, nên tin đang gửi dở được chờ xong và tệp của tin đó cũng được chuyển.
    """
    for row in (await db.execute(MOVE_DELETE_CHAT_CONVERSATIONS, {"workspace": workspace_id})).mappings().all():
        await db.execute(MOVE_UPDATE_CHAT_CONVERSATIONS, dict(row))
        await db.execute(MOVE_UPDATE_ATTACHMENTS, dict(row))


async def _link_codes(db: AsyncSession, conversation: Any, message_id: str, content: str, user_id: str) -> None:
    codes = {code.upper() for code in ISSUE_CODE.findall(content)}
    if codes:
        await db.execute(LINK_TEXT_INSERT_CHAT_MESSAGE_ISSUES, {
            "message": message_id, "workspace": conversation["seat_workspace_id"], "identifiers": sorted(codes), "user": user_id, "now": utcnow(),
        })


async def _notify_mentions(db: AsyncSession, conversation: Any, message_id: str, user: Any, people: set[str]) -> None:
    """Inbox only and without the text: shared Teams and Discord channels reach people outside the chat.
    VI: Chỉ vào Inbox và không kèm nội dung: kênh Teams và Discord chung tới cả người ngoài cuộc trò chuyện.
    """
    if not people:
        return
    batch = await create_notification_batch(
        db, workspace_id=conversation["seat_workspace_id"], recipient_ids=people, actor=user, event_type="chat.mention", entity_type="chat",
        entity_id=conversation["id"], title=conversation["name"] or "Chat", message="mentioned you in a chat",
        entity_path=f"/chat/{conversation['id']}?message={message_id}", discord=False,
    )
    await stage_notifications(db, batch, workspace_id=conversation["seat_workspace_id"])


async def send_message(db: AsyncSession, conversation_id: str, user: Any, payload: Any) -> tuple[dict[str, Any], dict[str, bool] | None]:
    """Stores a message; returns it with the people to tell, or None when this send was a retry.
    VI: Lưu tin nhắn; trả tin kèm những người cần báo, hoặc None khi lần gửi này là gửi lại.
    """
    conversation = await conversation_for(db, conversation_id, user["id"], lock=True)
    conversation_id, workspace_id = conversation["id"], conversation["workspace_id"]
    if payload.clientKey:
        sent = (await db.execute(BY_CLIENT_KEY_SELECT_CHAT_MESSAGES, {"conversation": conversation_id, "user": user["id"], "key": payload.clientKey})).scalar_one_or_none()
        if sent:
            return await message_detail(db, sent, user["id"]), None
    writable(conversation)
    content = payload.content.strip()
    if not content and not payload.attachmentIds:
        raise ApiError(400, "Write a message or attach a file.", "Bad Request")
    now, message_id = utcnow(), cuid()
    seq = (await db.execute(NEXT_UPDATE_CHAT_CONVERSATIONS, {"id": conversation_id, "now": now})).scalar_one()
    people = await audience(db, conversation_id)
    mentions = sorted(set(payload.mentionIds) - {user["id"]})
    if set(mentions) - set(people):
        raise ApiError(400, "Mentions must be people in this conversation.", "Bad Request")
    if payload.replyToId:
        quoted, _ = await message_for(db, payload.replyToId, user["id"])
        if quoted["conversation_id"] != conversation_id or quoted["deleted_at"]:
            raise ApiError(400, "This message can no longer be replied to.", "Bad Request")
    await db.execute(SEND_INSERT_CHAT_MESSAGES, {
        "id": message_id, "conversation": conversation_id, "seq": seq, "user": user["id"], "content": content, "reply_to": payload.replyToId,
        "mentions": json.dumps(mentions), "key": payload.clientKey, "now": now,
    })
    if files := set(payload.attachmentIds):
        attached = await db.execute(ATTACH_UPDATE_ATTACHMENTS, {
            "message": message_id, "ids": sorted(files), "workspace": workspace_id, "draft": draft_key(conversation_id, user["id"]),
        })
        if len(attached.all()) != len(files):
            raise ApiError(400, "Upload the files to this conversation before sending.", "Bad Request")
    await _link_codes(db, conversation, message_id, content, user["id"])
    await db.execute(READ_UPDATE_CHAT_MEMBERS, {"id": conversation_id, "user": user["id"], "seq": seq, "now": now})
    await _notify_mentions(db, conversation, message_id, user, set(mentions))
    return await message_detail(db, message_id, user["id"]), people


async def own_message(db: AsyncSession, message_id: str, user_id: str) -> tuple[Any, Any]:
    message, conversation = await message_for(db, message_id, user_id, lock=True)
    if message["author_id"] != user_id:
        raise ApiError(403, "Only the sender can change this message.", "Forbidden")
    return message, conversation


async def edit_message(db: AsyncSession, message_id: str, user: Any, payload: Any) -> Any:
    message, conversation = await own_message(db, message_id, user["id"])
    writable(conversation)
    content = payload.content.strip()
    current = await message_detail(db, message_id, user["id"])
    if message["deleted_at"] or not (content or current["attachments"]):
        raise ApiError(400, "This message cannot be edited like that.", "Bad Request")
    before = set(message["mention_ids"])
    mentions = before if payload.mentionIds is None else set(payload.mentionIds) - {user["id"]}
    # People who have left since stay named; anyone added must be in the conversation.
    # VI: Người đã rời từ đó vẫn được giữ tên; ai được thêm mới phải đang tham gia.
    added = mentions - before
    if added - set(await audience(db, conversation["id"])):
        raise ApiError(400, "Mentions must be people in this conversation.", "Bad Request")
    await db.execute(EDIT_UPDATE_CHAT_MESSAGES, {"id": message_id, "content": content, "mentions": json.dumps(sorted(mentions)), "now": utcnow()})
    await db.execute(UNLINK_TEXT_DELETE_CHAT_MESSAGE_ISSUES, {"message": message_id})
    await _link_codes(db, conversation, message_id, content, user["id"])
    await _notify_mentions(db, conversation, message_id, user, added)
    return conversation


async def delete_message(db: AsyncSession, message_id: str, user_id: str) -> tuple[Any, list[str]]:
    """Empties the message for good, files included; returns the stored objects to remove after commit.
    VI: Xoá hẳn nội dung tin, gồm cả tệp; trả các object trong kho cần xoá sau khi commit.
    """
    _, conversation = await own_message(db, message_id, user_id)
    await db.execute(REMOVE_UPDATE_CHAT_MESSAGES, {"id": message_id, "now": utcnow()})
    await db.execute(REMOVE_DELETE_CHAT_REACTIONS, {"id": message_id})
    await db.execute(UNLINK_TEXT_DELETE_CHAT_MESSAGE_ISSUES, {"message": message_id})
    keys = (await db.execute(REMOVE_DELETE_ATTACHMENTS, {"workspace": conversation["workspace_id"], "id": message_id})).scalars().all()
    return conversation, list(keys)
