"""What the portal API sends back. Participant responses list every field by hand and never carry
an internal id, issue, project or another person's name.

VI: Những gì API cổng trả về. Response cho người tham gia liệt kê từng trường và không bao giờ có id
VI: nội bộ, issue, project hay tên người khác.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from .files import excerpt
from .queries import FILES_SELECT_ATTACHMENTS, MESSAGES_SELECT_INTAKE_MESSAGES

# Stored state -> status shown. Outcomes of parts join in with triage.
# VI: Trạng thái lưu -> trạng thái hiển thị. Kết quả từng phần sẽ tham gia khi có phân loại.
STATUS = {"new": "pending", "reviewing": "reviewing", "waiting": "needs_info", "resolved": "closed", "withdrawn": "withdrawn"}


def mine_row(row: Any) -> dict[str, Any]:
    return {"number": row["number"], "excerpt": excerpt(row["content"]), "status": STATUS[row["state"]], "createdAt": row["created_at"], "updatedAt": row["updated_at"]}


async def conversation(db: AsyncSession, submission_id: str, reader_id: str) -> dict[str, Any]:
    """Files and messages of a submission; files sent with a message are listed under it.
    VI: Tệp và tin nhắn của bài gửi; tệp gửi kèm tin nhắn được liệt kê dưới tin đó.
    """
    key = {"submission_id": submission_id}
    files = {
        row["id"]: {"id": row["id"], "filename": row["filename"], "mimeType": row["mime_type"], "size": row["size"]}
        for row in (await db.execute(FILES_SELECT_ATTACHMENTS, key)).mappings()
    }
    messages = []
    for row in (await db.execute(MESSAGES_SELECT_INTAKE_MESSAGES, key)).mappings():
        sent = [files.pop(file_id) for file_id in (row["data"] or {}).get("files", []) if file_id in files]
        messages.append(
            {"id": row["id"], "kind": row["kind"], "content": row["content"], "event": (row["data"] or {}).get("event"), "files": sent,
             "author": row["author_name"], "mine": row["author_id"] == reader_id, "createdAt": row["created_at"]}
        )
    return {"files": list(files.values()), "messages": messages}
