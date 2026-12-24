"""Arguments of the MCP tools for request portals (DTD-1880).

VI: Tham số của các công cụ MCP cho cổng nhận yêu cầu (DTD-1880).
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import ConfigDict, Field, model_validator

from ..mcp.contracts import StrictInput, VersionInput
from .files import IMAGE
from .triage import MAX_PARTS, Part

Phrase = Annotated[str, Field(min_length=2, max_length=200)]


class IntakeQueueInput(StrictInput):
    portalId: str | None = Field(default=None, min_length=1)
    needs: Literal["triage", "reopened", "overdue_reply"] = "triage"
    limit: int = Field(default=20, ge=1, le=50)


class IntakeSubmissionInput(StrictInput):
    # The id, or the code people see (YC-12); a code that exists on several portals needs portalId.
    # VI: Id, hoặc mã người dùng thấy (YC-12); mã có ở nhiều cổng thì cần thêm portalId.
    submissionId: str = Field(min_length=1, max_length=100)
    portalId: str | None = Field(default=None, min_length=1)
    includeImages: bool = True


class IntakeRelatedInput(StrictInput):
    portalId: str = Field(min_length=1)
    phrases: list[Phrase] = Field(min_length=1, max_length=10)


class AgentPart(Part):
    """A part as an agent decides it: closing is only ever a proposal for a person.
    VI: Một phần do agent quyết định: việc đóng luôn chỉ là đề xuất chờ người duyệt.
    """

    model_config = ConfigDict(extra="forbid")
    action: Literal["create", "duplicate", "propose_close"]  # type: ignore[assignment]  # narrower on purpose

    @model_validator(mode="after")
    def no_direct_words(self) -> AgentPart:
        if self.action != "propose_close" and self.explanation:
            raise ValueError("explanation goes only with propose_close; use note for the team.")
        return self


class IntakeTriageTool(VersionInput):
    submissionId: str = Field(min_length=1, max_length=100)
    results: list[AgentPart] = Field(min_length=1, max_length=MAX_PARTS)


class IntakeQuestionTool(VersionInput):
    submissionId: str = Field(min_length=1, max_length=100)
    question: str = Field(min_length=2, max_length=5_000)

    @model_validator(mode="after")
    def text_only(self) -> IntakeQuestionTool:
        if not self.question.strip() or IMAGE.search(self.question):
            raise ValueError("Write the question as text, without pictures.")
        return self


class IntakeItemTool(VersionInput):
    itemId: str = Field(min_length=1, max_length=100)
    title: str | None = Field(default=None, min_length=2, max_length=200)
    body: str | None = Field(default=None, max_length=10_000)
    attachmentIds: list[str] | None = Field(default=None, max_length=20)

    @model_validator(mode="after")
    def something(self) -> IntakeItemTool:
        if self.title is None and self.body is None and self.attachmentIds is None:
            raise ValueError("Send a title, body or attachmentIds.")
        return self
