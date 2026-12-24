"""Tells senders by email, and the team in the Inbox, what an issue's progress means for a request.

VI: Báo cho người gửi qua email, và cho team trong Inbox, khi tiến độ của issue ảnh hưởng tới yêu cầu.
"""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ...core.clock import utcnow
from ...core.identifiers import cuid
from ...services.notification_events import (
    create_notification_batch,
    team_recipient_ids,
)
from ..notifications.outbox import stage_notifications
from ..operations.heartbeats import progress
from .commands import (
    NOTICES_LOCK,
    QUEUE_EMAIL_INSERT_NOTIFICATIONS,
    REACHED_UPDATE_INTAKE_SUBMISSIONS,
)
from .email import milestone
from .present import results_of
from .queries import (
    ANSWERED_SELECT_INTAKE_SUBMISSIONS,
    UNEXPLAINED_SELECT_INTAKE_ITEMS,
)
from .thread import add_event

logger = logging.getLogger(__name__)
FLOWIE = {"id": "system", "name": "Flowie", "avatarUrl": None}


async def send_notices(factory: async_sessionmaker[AsyncSession]) -> int:
    """One pass. Issues change from the web app, MCP, code reviews and jobs, so this compares what a
    request has reached with what was last announced instead of hooking every writer.
    VI: Một lượt. Issue được đổi từ web, MCP, code review và job, nên hàm này so mốc hiện tại của yêu
    VI: cầu với mốc đã báo thay vì móc vào từng nơi ghi.
    """
    async with factory() as db:
        if not (await db.execute(NOTICES_LOCK)).scalar_one():
            return 0
        count = await _email_senders(db) + await _remind_teams(db)
        await db.commit()
        return count


async def _email_senders(db: AsyncSession) -> int:
    rows = (await db.execute(ANSWERED_SELECT_INTAKE_SUBMISSIONS)).mappings().all()
    results = await results_of(db, [row["id"] for row in rows])
    now, sent = utcnow(), 0
    for row in rows:
        reached, seen = milestone(row["state"], results[row["id"]], row["waiting_since"]), row["notified_status"]
        if reached is None or reached == seen:
            continue
        await db.execute(REACHED_UPDATE_INTAKE_SUBMISSIONS, {"id": row["id"], "reached": reached})
        # Work that starts again after it was done is not news, and neither is an answer given before
        # this job first ran.
        # VI: Việc đã xong rồi làm lại không phải tin mới, và câu trả lời có từ trước khi job này chạy
        # VI: lần đầu cũng vậy.
        if not row["email_enabled"] or (seen == "done" and reached in ("accepted", "duplicate")) or (seen is None and row["updated_at"] < now - timedelta(days=1)):
            continue
        await db.execute(
            QUEUE_EMAIL_INSERT_NOTIFICATIONS,
            {"id": cuid(), "workspace_id": row["workspace_id"], "user_id": row["submitter_id"], "submission_id": row["id"], "data": json.dumps({"milestone": reached.split(":")[0]}), "now": now},
        )
        sent += 1
    return sent


async def _remind_teams(db: AsyncSession) -> int:
    """A canceled issue leaves its senders waiting until the team writes why. Each request notes the
    reminder in its conversation, which the team alone sees, so nobody is reminded twice.
    VI: Issue bị huỷ thì người gửi còn chờ cho tới khi team viết lý do. Mỗi yêu cầu ghi lời nhắc vào
    VI: luồng trao đổi, chỉ team thấy, nên không ai bị nhắc hai lần.
    """
    rows = (await db.execute(UNEXPLAINED_SELECT_INTAKE_ITEMS)).mappings().all()
    items: dict[str, Any] = {}
    for row in rows:
        items[row["item_id"]] = row
        await add_event(db, row["submission_id"], None, "needs_reason", utcnow())
    for row in items.values():
        batch = await create_notification_batch(
            db, workspace_id=row["workspace_id"], recipient_ids=await team_recipient_ids(db, row["team_id"]), actor=FLOWIE, event_type="intake.needs_reason",
            entity_type="intake", entity_id=row["portal_id"], title=f"CV-{row['number']} · {row['title']}", message=f"{row['identifier']} was canceled. Write the reason for the people who asked",
            entity_path=f"/intake?tab=items&item={row['item_id']}", discord=False,
        )
        await stage_notifications(db, batch, workspace_id=row["workspace_id"])
    return len(items)


async def notices_loop(factory: async_sessionmaker[AsyncSession], stop: asyncio.Event, interval_seconds: float = 60) -> None:
    while not stop.is_set():
        try:
            await progress(factory, "intake-notices", send_notices(factory))
        except Exception:  # Keep the API alive; the comparison repeats next interval.
            logger.exception("Request portal notices failed.")
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval_seconds)
        except TimeoutError:
            pass
