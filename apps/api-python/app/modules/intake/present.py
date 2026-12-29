"""What the portal API sends back. Participant responses list every field by hand and never carry
an internal id, issue, project or another person's name.

VI: Những gì API cổng trả về. Response cho người tham gia liệt kê từng trường và không bao giờ có id
VI: nội bộ, issue, project hay tên người khác.
"""

from __future__ import annotations

from collections.abc import Collection, Iterable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from .files import excerpt
from .queries import (
    FILES_SELECT_ATTACHMENTS,
    INTRO_FILES_SELECT_ATTACHMENTS,
    INTRO_SELECT_INTAKE_PORTALS,
    ITEM_FILES_SELECT_INTAKE_ITEM_FILES,
    MESSAGES_SELECT_INTAKE_MESSAGES,
    RESULTS_SELECT_INTAKE_RESULTS,
)
from .status import part_status, progress, request_status


async def results_of(db: AsyncSession, submission_ids: Iterable[str]) -> dict[str, list[Any]]:
    found: dict[str, list[Any]] = {item: [] for item in submission_ids}
    for row in (await db.execute(RESULTS_SELECT_INTAKE_RESULTS, {"submission_ids": list(found)})).mappings():
        found[row["submission_id"]].append(row)
    return found


def file_fields(row: Any) -> dict[str, Any]:
    return {"id": row["id"], "filename": row["filename"], "mimeType": row["mime_type"], "size": row["size"]}


async def portal_intro(db: AsyncSession, portal_id: str) -> dict[str, Any]:
    key = {"portal_id": portal_id}
    row = (await db.execute(INTRO_SELECT_INTAKE_PORTALS, key)).mappings().one()
    files = (await db.execute(INTRO_FILES_SELECT_ATTACHMENTS, key)).mappings()
    return {"content": row["intro"] or "", "format": row["intro_format"], "files": [file_fields(item) for item in files]}


def mine_row(row: Any, results: list[Any]) -> dict[str, Any]:
    return {"number": row["number"], "excerpt": excerpt(row["content"]), "status": request_status(row["state"], results), "createdAt": row["created_at"], "updatedAt": row["updated_at"]}


def _public(row: Any) -> bool:
    return row["visibility"] == "published" and row["issue_archived_at"] is None


def own_part(row: Any) -> dict[str, Any]:
    """A part as its sender sees it: a draft item gives only its number, and a decision that waits
    for a person gives nothing but "under review".
    VI: Một phần theo góc nhìn của người gửi: việc còn nháp chỉ cho biết mã, và quyết định còn chờ
    VI: người duyệt thì chỉ hiện "đang xem xét".
    """
    shown = _public(row) if row["item_id"] else False
    return {
        "part": row["part"], "status": part_status(row), "duplicate": row["outcome"] == "duplicate" and not row["proposed"],
        "explanation": None if row["proposed"] else (row["close_note"] if part_status(row) == "declined" and row["item_id"] else row["explanation"]),
        "item": {"number": row["item_number"], "title": row["item_title"] if shown else None, "published": shown} if row["item_id"] and not row["proposed"] else None,
    }


def team_part(row: Any) -> dict[str, Any]:
    return {
        "position": row["position"], "part": row["part"], "outcome": row["outcome"], "proposed": row["proposed"], "status": part_status(row), "explanation": row["explanation"],
        "item": {"id": row["item_id"], "number": row["item_number"], "title": row["item_title"], "visibility": row["visibility"], "closeNote": row["own_note"],
                 "needsNote": needs_note(row)} if row["item_id"] else None,
        "issue": {"id": row["issue_id"], "identifier": row["issue_identifier"], "title": row["issue_title"]} if row["item_id"] else None,
    }


def needs_note(row: Any) -> bool:
    """A canceled issue whose sender still waits for a reason. VI: Issue bị huỷ mà người gửi còn chờ lý do."""
    return row["duplicate_of"] is None and row["category"] == "CANCELED" and not (row["own_note"] or "").strip()


def item_fields(row: Any) -> dict[str, Any]:
    status = progress(row["category"], row["close_note"])
    return {"number": row["number"], "title": row["title"], "kind": "bug" if row["issue_type"] == "BUG" else "request", "status": status,
            "requests": row["requests"], "duplicateOf": row["duplicate_of"], "updatedAt": row["updated_at"]}


async def item_files(db: AsyncSession, item_ids: Iterable[str]) -> dict[str, list[dict[str, Any]]]:
    found: dict[str, list[dict[str, Any]]] = {item: [] for item in item_ids}
    for row in (await db.execute(ITEM_FILES_SELECT_INTAKE_ITEM_FILES, {"item_ids": list(found)})).mappings():
        found[row["item_id"]].append(file_fields(row))
    return found


async def conversation(db: AsyncSession, submission_id: str, reader_id: str, *, team: bool = False, senders: Collection[str] = ()) -> dict[str, Any]:
    """Files and messages of a submission; files sent with a message are listed under it. Only the
    team is told who wrote. When a request was sent for somebody, its two `senders` see each other.
    VI: Tệp và tin nhắn của bài gửi; tệp gửi kèm tin nhắn được liệt kê dưới tin đó. Chỉ team được biết
    VI: ai viết. Với bài gửi hộ, hai người trong `senders` thấy tên nhau.
    """
    key = {"submission_id": submission_id}
    files = {
        row["id"]: file_fields(row)
        for row in (await db.execute(FILES_SELECT_ATTACHMENTS, key)).mappings()
    }
    messages = []
    for row in (await db.execute(MESSAGES_SELECT_INTAKE_MESSAGES, key)).mappings():
        data = row["data"] or {}
        # Work of the team the sender is not told about: a closing that waits for approval, a reason
        # still to write.
        # VI: Việc nội bộ của team, không báo cho người gửi: đề xuất đóng chờ duyệt, lý do còn phải viết.
        if data.get("event") in ("proposed", "needs_reason") and not team:
            continue
        sent = [files.pop(file_id) for file_id in data.get("files", []) if file_id in files]
        messages.append(
            {"id": row["id"], "kind": row["kind"], "content": row["content"], "event": data.get("event"), "files": sent,
             "part": data.get("part"), "outcome": data.get("outcome"), "item": data.get("item"),
             "author": row["author_name"] if team or (row["author_id"] in senders and row["author_id"] != reader_id) else None, "viaMcp": row["via_mcp"] if team else False, "mine": row["author_id"] == reader_id, "createdAt": row["created_at"]}
        )
    return {"files": list(files.values()), "messages": messages}
