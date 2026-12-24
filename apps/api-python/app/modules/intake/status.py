"""The one place that turns stored state, results and issue progress into the status people see.

Pages, and later emails and MCP, all call it, so a request never shows two different statuses.
VI: Nơi duy nhất đổi trạng thái lưu, kết quả từng phần và tiến độ issue thành trạng thái người dùng
VI: thấy. Trang web, và sau này email và MCP, đều gọi nó, nên một yêu cầu không bao giờ hiện hai trạng
VI: thái khác nhau.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

# Stored states that say everything by themselves; only `resolved` is worked out from the results.
# VI: Các trạng thái lưu tự nó đã đủ nghĩa; chỉ `resolved` được tính từ kết quả.
STATUS = {"new": "pending", "reviewing": "reviewing", "waiting": "needs_info", "withdrawn": "withdrawn"}
WORK = ("created", "duplicate")
# Writing on a request with one of these statuses opens it again; on any other it only adds to it.
# VI: Viết vào yêu cầu đang ở một trong các trạng thái này thì mở lại; ở trạng thái khác chỉ là bổ sung.
CLOSED = frozenset({"done", "duplicate", "invalid", "already_done", "out_of_scope", "declined", "no_response", "closed", "withdrawn"})


def progress(category: str, close_note: str | None) -> str:
    """Public progress of a piece of work from its issue's status group. A canceled issue counts as
    declined only once the team has written why; until then the sender sees it under review.
    VI: Tiến độ công khai của một việc theo nhóm trạng thái issue. Issue bị huỷ chỉ thành "không thực
    VI: hiện" khi team đã viết lý do; trước đó người gửi thấy đang xem xét.
    """
    if category == "CANCELED":
        return "declined" if (close_note or "").strip() else "reviewing"
    return {"STARTED": "in_progress", "COMPLETED": "done"}.get(category, "accepted")


def part_status(result: Any) -> str:
    if result["proposed"]:
        return "reviewing"
    return progress(result["category"], result["close_note"]) if result["outcome"] in WORK else result["outcome"]


def request_status(state: str, results: Iterable[Any]) -> str:
    if state != "resolved":
        return STATUS[state]
    results = list(results)
    parts = [part_status(item) for item in results]
    if not parts:
        # Its work was deleted for good, so somebody has to look at the request again.
        # VI: Việc của nó đã bị xoá hẳn, nên phải có người xem lại yêu cầu.
        return "pending"
    if any(item["proposed"] for item in results):
        return "reviewing"
    if all(item["outcome"] == "duplicate" for item in results):
        return "duplicate"
    work = {status for item, status in zip(results, parts, strict=True) if item["outcome"] in WORK}
    if not work:
        return parts[0] if len(set(parts)) == 1 else "closed"
    if "in_progress" in work or {"accepted", "done"} <= work:
        return "in_progress"
    return next(status for status in ("accepted", "reviewing", "done", "declined") if status in work)
