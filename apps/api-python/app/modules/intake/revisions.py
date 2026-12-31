"""Changing a request after it was sent, and every version it had (DTD-2297).

A request nobody changed has no rows here; its first change stores the original as version 1. Rows
are only ever added. Files left out of a newer version stay stored for the older ones.
VI: Sửa yêu cầu sau khi gửi, và mọi bản đã có (DTD-2297). Yêu cầu chưa ai sửa thì không có dòng nào ở
VI: đây; lần sửa đầu tiên lưu bản gốc thành bản 1. Dòng chỉ được thêm. Tệp bị bỏ khỏi bản mới vẫn được
VI: giữ cho các bản cũ.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from typing import Any

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..audit.write import record_change
from .commands import (
    ADD_REVISION_INSERT_INTAKE_REVISIONS,
    EDIT_UPDATE_INTAKE_SUBMISSIONS,
)
from .files import (
    CHANGED,
    MAX_FILES,
    department_of,
    read_draft,
    record_files,
    stored_files,
)
from .present import file_fields, results_of
from .queries import (
    ALL_FILES_SELECT_ATTACHMENTS,
    LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS,
    OWN_FILES_SELECT_ATTACHMENTS,
    RECENT_EDIT_SELECT_INTAKE_REVISIONS,
    REVISION_NUMBER_SELECT_INTAKE_REVISIONS,
    REVISIONS_SELECT_INTAKE_REVISIONS,
)
from .status import CLOSED, request_status
from .thread import add_event, notify_team

NOTICE_GAP = timedelta(minutes=10)


async def _own_files(db: AsyncSession, submission_id: str) -> list[str]:
    return list((await db.execute(OWN_FILES_SELECT_ATTACHMENTS, {"submission_id": submission_id})).scalars())


async def edit(db: AsyncSession, request: Request, portal: Any, submission_id: str, user: Any, check: Callable[[], Awaitable[Any]], *, by_team: bool) -> None:
    """Saves a new version unless nothing changed. The caller has checked who may do this; `check` does
    it again after the files arrived. The request keeps its state: an edit is not an answer.
    VI: Lưu một bản mới, trừ khi không có gì đổi. Nơi gọi đã kiểm tra quyền; `check` kiểm tra lại sau khi
    VI: nhận xong tệp. Yêu cầu giữ nguyên trạng thái: sửa bài không phải là trả lời.
    """
    stored = await _own_files(db, submission_id)
    await db.rollback()
    draft = await read_draft(request, portal["workspace_id"], user["id"], stored=stored)
    department = department_of(draft)
    if len(draft.kept) + len(draft.uploads) > MAX_FILES:
        raise ApiError(400, "A post may hold at most 20 files.", "Bad Request")
    async with stored_files(request.app.state.settings, draft.uploads):
        await check()
        key = {"submission_id": submission_id}
        row = (await db.execute(LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS, key)).mappings().one()
        number = (await db.execute(REVISION_NUMBER_SELECT_INTAKE_REVISIONS, key)).scalar_one()
        current = await _own_files(db, submission_id)
        if draft.text.get("revision") != str(number) or not draft.kept <= set(current):
            raise ApiError(409, CHANGED, "Conflict")
        if request_status(row["state"], (await results_of(db, [submission_id]))[submission_id]) in CLOSED:
            raise ApiError(409, "Reopen this request first.", "Conflict")
        if not draft.uploads and draft.kept == set(current) and department == row["department"] and draft.text["content"] == row["content"].replace("\r\n", "\n"):
            return
        now = utcnow()
        is_recent = (await db.execute(RECENT_EDIT_SELECT_INTAKE_REVISIONS, {**key, "since": now - NOTICE_GAP})).first() is not None

        async def add(version: int, author_id: str, team: bool, values: Any, file_ids: list[str], at: datetime) -> None:
            await db.execute(
                ADD_REVISION_INSERT_INTAKE_REVISIONS,
                {"id": cuid(), **key, "number": version, "author_id": author_id, "by_team": team, "department": values["department"], "content": values["content"], "file_ids": file_ids, "now": at},
            )

        if number == 1:
            await add(1, row["submitter_id"], False, row, current, row["created_at"])
        await record_files(db, portal["workspace_id"], user["id"], submission_id, draft.uploads, now)
        changed = {"department": department, "content": draft.text["content"]}
        await add(number + 1, user["id"], by_team, changed, [item for item in current if item in draft.kept] + [item.id for item in draft.uploads], now)
        await db.execute(EDIT_UPDATE_INTAKE_SUBMISSIONS, {"id": submission_id, **changed, "now": now})
        await record_change(db, portal["workspace_id"], user["id"], "intake_submission.edited", "intake_submission", submission_id)
        if by_team:
            await add_event(db, submission_id, user["id"], "edited", now)
        elif not is_recent:
            await notify_team(db, portal, user, "intake.edited", "edited a request", f"/intake?submission={submission_id}")
        await db.commit()


async def history(db: AsyncSession, submission_id: str, reader_id: str, *, team: bool = False) -> list[dict[str, Any]]:
    """Every version, newest first; empty when nobody changed the request. Only the team is told its
    own names; a sender and the person they sent for see each other.
    shortcut: all versions with their whole text; send one at a time if requests get dozens of them.
    VI: Mọi bản, mới nhất trước; rỗng khi chưa ai sửa. Chỉ team được biết
    VI: tên người của team; người gửi và người được gửi hộ thấy tên nhau.
    VI: shortcut: trả mọi bản kèm toàn bộ chữ; gửi từng bản khi một yêu cầu có hàng chục bản.
    """
    key = {"submission_id": submission_id}
    files = {row["id"]: file_fields(row) for row in (await db.execute(ALL_FILES_SELECT_ATTACHMENTS, key)).mappings()}
    return [
        {"number": row["number"], "author": row["author_name"] if team or not (row["by_team"] or row["author_id"] == reader_id) else None, "byTeam": row["by_team"], "mine": row["author_id"] == reader_id, "createdAt": row["created_at"],
         "department": row["department"], "content": row["content"], "files": [files[item] for item in row["file_ids"] if item in files]}
        for row in (await db.execute(REVISIONS_SELECT_INTAKE_REVISIONS, key)).mappings()
    ]
