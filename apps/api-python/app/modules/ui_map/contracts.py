from __future__ import annotations

from pydantic import Field

from ..mcp.contracts import StrictInput


class ScreenInput(StrictInput):
    key: str = Field(min_length=1, max_length=200, pattern=r"^\S+$")
    name: str = Field(min_length=1, max_length=200)
    html: str = Field(min_length=1, max_length=500_000)
    x: float | None = None
    y: float | None = None
    # Only for direct (non-task) writes: refuses with 409 when the screen moved on meanwhile.
    # VI: Chỉ cho lần ghi trực tiếp (không qua task): trả 409 khi màn hình đã đổi trong lúc đó.
    expectedVersion: int | None = Field(default=None, ge=0)


class UpsertScreensInput(StrictInput):
    """Screens to write on one repository's canvas. With `issueId` they become that task's
    proposals (applied when the task is done); without it they are new versions at once.
    VI: Các màn hình ghi lên canvas của một repository. Có `issueId` thì thành đề xuất của task
    VI: đó (áp dụng khi task xong); không có thì thành version mới ngay."""

    repositoryId: str = Field(min_length=1, max_length=100)
    issueId: str | None = Field(default=None, min_length=1, max_length=100)
    changeSummary: str = Field(default="", max_length=500)
    screens: list[ScreenInput] = Field(min_length=1, max_length=50)


class PositionInput(StrictInput):
    x: float
    y: float
