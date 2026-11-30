from __future__ import annotations

from typing import Literal

from pydantic import Field

from ..mcp.contracts import StrictInput, WriteInput


class SpecRule(StrictInput):
    rule: str = Field(min_length=1, max_length=1000)
    # The acceptance criterion this rule shows, copied word for word from the FDS (DTD-1124 checks it).
    # VI: Tiêu chí chấp nhận mà quy tắc này thể hiện, chép nguyên văn từ FDS (DTD-1124 đối chiếu).
    criterion: str | None = Field(default=None, max_length=1000)
    fdsRef: str | None = Field(default=None, max_length=300)
    where: str = Field(default="", max_length=500)


class ScreenSpec(StrictInput):
    """What a screen is for, in words an agent or a reviewer can check against the FDS.
    VI: Màn hình dùng để làm gì, bằng lời mà agent hay người duyệt đối chiếu được với FDS."""

    purpose: str = Field(default="", max_length=1000)
    roles: list[str] = Field(default_factory=list, max_length=30)
    data: list[str] = Field(default_factory=list, max_length=100)
    states: list[str] = Field(default_factory=list, max_length=50)
    rules: list[SpecRule] = Field(default_factory=list, max_length=100)


class ScreenInput(StrictInput):
    key: str = Field(min_length=1, max_length=200, pattern=r"^\S+$")
    name: str = Field(min_length=1, max_length=200)
    html: str = Field(min_length=1, max_length=500_000)
    # Omitted, the screen keeps its current spec. VI: Không gửi thì màn hình giữ spec hiện tại.
    spec: ScreenSpec | None = None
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
    # Markdown: how the product uses its components and words its messages (DTD-1126).
    # VI: Markdown: sản phẩm dùng component và viết thông báo thế nào (DTD-1126).
    guidelines: str | None = Field(default=None, max_length=100_000)
    expectedVersion: int = Field(ge=0)


class FlowStep(StrictInput):
    screen: str = Field(min_length=1, max_length=200)
    action: str = Field(min_length=1, max_length=500)
    role: str | None = Field(default=None, max_length=200)
    condition: str | None = Field(default=None, max_length=500)
    outcome: str | None = Field(default=None, max_length=500)


class FlowInput(StrictInput):
    """A business flow over a repository's screens, written whole. `expectedVersion` (0 for a new
    flow) refuses with 409 when someone changed it meanwhile; `issueId` records the task behind it.
    VI: Luồng nghiệp vụ qua các màn hình của repository, ghi nguyên luồng. `expectedVersion` (0 cho
    VI: luồng mới) trả 409 khi người khác đã sửa; `issueId` ghi lại task đứng sau thay đổi."""

    repositoryId: str = Field(min_length=1, max_length=100)
    key: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9][a-z0-9-]*$")
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    fdsRef: str = Field(default="", max_length=300)
    steps: list[FlowStep] = Field(min_length=1, max_length=50)
    issueId: str | None = Field(default=None, min_length=1, max_length=100)
    expectedVersion: int = Field(ge=0)


class CommentInput(StrictInput):
    """Feedback on a screen: pinned at x/y (percent of the frame) or not, on the version or
    proposal on show (`revisionId`), or a reply to another comment (`parentId`).
    VI: Góp ý trên màn hình: ghim tại x/y (phần trăm khung) hoặc không, trên version hay đề xuất
    VI: đang xem (`revisionId`), hoặc trả lời một góp ý khác (`parentId`)."""

    body: str = Field(min_length=1, max_length=5000)
    revisionId: str | None = Field(default=None, min_length=1, max_length=100)
    parentId: str | None = Field(default=None, min_length=1, max_length=100)
    x: float | None = Field(default=None, ge=0, le=100)
    y: float | None = Field(default=None, ge=0, le=100)


class PositionInput(StrictInput):
    x: float
    y: float


# MCP tool inputs (DTD-1106). Writes carry an idempotency key like every MCP write.
# VI: Input của tool MCP (DTD-1106). Lệnh ghi mang idempotency key như mọi lệnh ghi MCP.
class UiCanvasTool(StrictInput):
    repositoryId: str = Field(min_length=1, max_length=100)


class UiScreenTool(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)
    # The outline is enough to understand a screen; ask for the HTML only to change it.
    # VI: Bản tóm tắt đủ để hiểu màn hình; chỉ lấy HTML khi cần sửa.
    view: Literal["outline", "html", "both"] = "outline"
    version: int | None = Field(default=None, ge=1)
    revisionId: str | None = Field(default=None, min_length=1, max_length=100)


class CheckUiScreensTool(StrictInput):
    repositoryId: str = Field(min_length=1, max_length=100)
    issueId: str | None = Field(default=None, min_length=1, max_length=100)


class RenderUiScreenTool(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)
    version: int | None = Field(default=None, ge=1)
    revisionId: str | None = Field(default=None, min_length=1, max_length=100)
    device: Literal["desktop", "mobile"] = "desktop"
    fullPage: bool = False


class ScreenPosition(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)
    x: float = Field(ge=-100_000, le=100_000)
    y: float = Field(ge=-100_000, le=100_000)


class MoveUiScreensTool(WriteInput):
    repositoryId: str = Field(min_length=1, max_length=100)
    positions: list[ScreenPosition] = Field(min_length=1, max_length=500)


class UiFlowsTool(StrictInput):
    repositoryId: str = Field(min_length=1, max_length=100)


class UpsertUiFlowTool(WriteInput, FlowInput):
    pass


class DeleteUiFlowTool(WriteInput):
    repositoryId: str = Field(min_length=1, max_length=100)
    key: str = Field(min_length=1, max_length=100)


class UiScreenCommentsTool(StrictInput):
    screenId: str = Field(min_length=1, max_length=100)
    includeResolved: bool = False


class AddUiScreenCommentTool(WriteInput, CommentInput):
    screenId: str = Field(min_length=1, max_length=100)


class ResolveUiScreenCommentTool(WriteInput):
    commentId: str = Field(min_length=1, max_length=100)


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
