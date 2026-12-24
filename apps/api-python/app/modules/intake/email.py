"""When a sender gets an email about a request, and what it says. Pure text and rules, no database.

VI: Khi nào người gửi nhận email về yêu cầu của mình, và email viết gì. Chỉ có quy tắc và chữ, không
VI: đụng tới database.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Mapping
from datetime import datetime, timedelta
from typing import Any

from .status import CLOSED, part_status, request_status

# Rows wait in the queue even while the server has no SMTP; switching it on later must not send old news.
# VI: Dòng vẫn xếp hàng khi server chưa có SMTP; bật SMTP sau này không được gửi dồn tin cũ.
MAX_AGE = timedelta(days=1)

WORDS = {
    "question": ("Team cần bạn bổ sung thông tin cho yêu cầu {code}.", "The team needs more information about request {code}."),
    "accepted": ("Yêu cầu {code} đã được tiếp nhận.", "Request {code} was accepted."),
    "duplicate": ("Yêu cầu {code} trùng với việc đã có người báo trước. Bạn theo dõi được tiến độ của việc đó.", "Request {code} repeats something reported before. You can follow its progress."),
    "done": ("Yêu cầu {code} đã xong.", "Request {code} is done."),
    "closed": ("Yêu cầu {code} đã đóng, kèm lời giải thích của team.", "Request {code} was closed with an explanation."),
}


def milestone(state: str, results: Iterable[Any], waiting_since: datetime | None) -> str | None:
    """The point a request has reached that is worth an email, or None. Every question is its own
    point, so a second one is announced too. A repeat is announced again once the work it repeats
    has ended.
    VI: Mốc đáng gửi email mà yêu cầu đang ở, hoặc None. Mỗi câu hỏi là một mốc riêng, nên câu hỏi thứ
    VI: hai cũng được báo. Yêu cầu trùng được báo thêm lần nữa khi việc mà nó trùng đã kết thúc.
    """
    results = list(results)
    status = request_status(state, results)
    if status == "needs_info":
        return f"question:{waiting_since.isoformat() if waiting_since else ''}"
    if status == "duplicate":
        parts = {part_status(item) for item in results}
        return "duplicate" if parts - {"done", "declined"} else "done" if "done" in parts else "closed"
    if status in ("accepted", "in_progress"):
        return "accepted"
    if status == "done":
        return "done"
    return "closed" if status in CLOSED - {"withdrawn"} else None


def intake_email(target: Mapping[str, Any], app_url: str) -> tuple[str, str]:
    """Subject and text. What people wrote stays on the portal, where access is checked.
    VI: Tiêu đề và nội dung. Chữ mọi người đã viết ở lại trên cổng, nơi có kiểm tra quyền.
    """
    raw = target["data"]
    data = json.loads(raw) if isinstance(raw, str) else raw
    code = f"YC-{target['intake_number']}"
    portal = " ".join(target["intake_portal"].split())
    root = f"{app_url}/intake/{target['intake_portal_id']}/mine"
    vietnamese, english = (words.format(code=code) for words in WORDS[data["milestone"]])
    lines = [vietnamese, english, "", f"Cổng / Portal: {portal}", "Mở yêu cầu / Open the request:", f"{root}/{target['intake_number']}", "", "Tắt email này / Turn these emails off:", root]
    return f"[{code}] {portal}", "\n".join(lines)
