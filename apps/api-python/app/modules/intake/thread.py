"""Writes shared by the sender's pages and the team's: a message, a change of state.

VI: Các thao tác ghi dùng chung cho trang của người gửi và của team: một tin nhắn, một lần đổi trạng thái.
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ...core.identifiers import cuid
from ...services.notification_events import (
    create_notification_batch,
    team_recipient_ids,
)
from ..notifications.outbox import stage_notifications
from .commands import (
    ADD_MESSAGE_INSERT_INTAKE_MESSAGES,
    SET_STATE_UPDATE_INTAKE_SUBMISSIONS,
)


async def add_message(db: AsyncSession, submission_id: str, author_id: str | None, kind: str, content: str, data: dict[str, Any], now: Any, *, result_id: str | None = None) -> None:
    # MCP marks its session, so words an agent wrote are always told apart from a person's.
    # VI: MCP đánh dấu session của nó, nên chữ do agent viết luôn phân biệt được với chữ của người.
    await db.execute(
        ADD_MESSAGE_INSERT_INTAKE_MESSAGES,
        {"via_mcp": db.info.get("lifecycle_source") == "AI", "id": cuid(), "submission_id": submission_id, "author_id": author_id, "kind": kind, "content": content, "data": json.dumps(data), "result_id": result_id, "now": now},
    )


async def add_event(db: AsyncSession, submission_id: str, author_id: str | None, event: str, now: Any) -> None:
    await add_message(db, submission_id, author_id, "event", "", {"event": event}, now)


async def set_state(db: AsyncSession, submission_id: str, state: str, now: Any, *, reopened: bool = False) -> None:
    await db.execute(
        SET_STATE_UPDATE_INTAKE_SUBMISSIONS,
        {"id": submission_id, "state": state, "waiting_since": now if state == "waiting" else None, "reopened_at": now if reopened else None, "now": now},
    )


async def notify_team(db: AsyncSession, portal: Any, user: Any, event_type: str, message: str, path: str) -> None:
    """Tells the receiving team in the Inbox only: the text of a post never goes to a shared channel.
    VI: Chỉ báo team tiếp nhận trong Inbox: nội dung bài không bao giờ lên kênh chung.
    """
    batch = await create_notification_batch(
        db, workspace_id=portal["workspace_id"], recipient_ids=await team_recipient_ids(db, portal["team_id"]), actor=user, event_type=event_type,
        entity_type="intake", entity_id=portal["id"], title=portal["name"], message=message, entity_path=path, discord=False,
    )
    await stage_notifications(db, batch, workspace_id=portal["workspace_id"])
