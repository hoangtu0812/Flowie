from __future__ import annotations

from pydantic import Field

from ..mcp.contracts import StrictInput, WriteInput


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


class KitInput(StrictInput):
    """A repository's design kit. Omitted parts stay as they are; `expectedVersion` (0 before the
    first write) refuses with 409 when someone changed the kit meanwhile.
    VI: Design kit của repository. Phần không gửi giữ nguyên; `expectedVersion` (0 trước lần ghi
    VI: đầu) trả 409 khi người khác đã sửa kit trong lúc đó."""

    head: str | None = Field(default=None, max_length=200_000)
    components: str | None = Field(default=None, max_length=500_000)
    expectedVersion: int = Field(ge=0)


class PositionInput(StrictInput):
    x: float
    y: float


# MCP tool inputs (DTD-1106). Writes carry an idempotency key like every MCP write.
# VI: Input của tool MCP (DTD-1106). Lệnh ghi mang idempotency key như mọi lệnh ghi MCP.
class UiCanvasTool(StrictInput):
    repositoryId: str = Field(min_length=1, max_length=100)


class UiScreenTool(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)
    version: int | None = Field(default=None, ge=1)
    revisionId: str | None = Field(default=None, min_length=1, max_length=100)


class UiScreenRevisionsTool(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)


class UpsertUiScreensTool(WriteInput, UpsertScreensInput):
    pass


class RestoreUiScreenTool(WriteInput):
    screenId: str = Field(min_length=1, max_length=100)
    version: int = Field(ge=1)


class DeleteUiScreenTool(WriteInput):
    screenId: str = Field(min_length=1, max_length=100)


class DiscardUiProposalTool(WriteInput):
    revisionId: str = Field(min_length=1, max_length=100)


class UiKitTool(StrictInput):
    repositoryId: str = Field(min_length=1, max_length=100)


class SetUiKitTool(WriteInput, KitInput):
    repositoryId: str = Field(min_length=1, max_length=100)
