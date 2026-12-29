"""What may be said about a project's flows and their runs (DTD-2327).

A computer reports codes from fixed lists, ids, times and counts. Every model refuses unknown fields and no field of a report takes
free words, so code, file names, paths, logs or the words of an agent cannot reach the server even through a fault in the app. Names
of flows and steps come in only when their owner puts the flow on the project.
VI: Những gì được phép nói về quy trình của dự án và các lần chạy (DTD-2327). Máy tính chỉ báo mã trong danh sách cố định, id, giờ và
VI: số đếm. Mọi model từ chối trường lạ và không trường nào của báo cáo nhận chữ tự do, nên code, tên file, đường dẫn, log hay lời của
VI: agent không tới được máy chủ kể cả khi app có lỗi. Tên quy trình và tên bước chỉ vào khi chủ của chúng đưa quy trình lên dự án.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from ..agent_jobs.service import pull_request_repository

Id = Annotated[str, Field(min_length=1, max_length=100)]
StepId = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")]
FlowName = Annotated[str, Field(min_length=1, max_length=60)]
FlowHash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Commit = Annotated[str, Field(pattern=r"^([0-9a-f]{40}|[0-9a-f]{64})$")]
AskId = Annotated[str, Field(pattern=r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")]
Option = Annotated[
    str,
    Field(pattern=r"^(yes|pr|original|back|stop|more|me|wait|again|step:[A-Za-z0-9_-]{1,40}|agent:(claude|codex|antigravity|opencode))$"),
]
# Milliseconds since 1970. VI: Mili giây từ năm 1970.
Instant = Annotated[int, Field(ge=0, le=9_999_999_999_999)]
StepKind = Literal["in", "ba", "code", "rc", "rs", "test", "doc", "cmd", "gate", "dep", "own"]

# Why a run did not begin or did not finish. The first group is decided here, the second reported by the computer.
# VI: Vì sao một lần chạy không bắt đầu hoặc không xong. Nhóm đầu do máy chủ quyết định, nhóm sau do máy tính báo.
ServerCode = Literal["team_off", "flow_changed", "not_allowed", "task_changed", "machine_gone"]
ComputerCode = Literal["not_agreed", "flow_changed", "task_unreadable", "no_folder", "start_failed", "step_failed", "stopped_there", "taken_back"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PublishedStep(Strict):
    id: StepId
    kind: StepKind
    # Empty: the kind's own name. VI: Rỗng: dùng tên của loại bước.
    name: str = Field(max_length=60)


class PublishedFlow(Strict):
    name: FlowName
    hash: FlowHash
    steps: list[PublishedStep] = Field(min_length=1, max_length=40)

    @field_validator("steps")
    @classmethod
    def own_ids(cls, steps: list[PublishedStep]) -> list[PublishedStep]:
        if len({step.id for step in steps}) != len(steps):
            raise ValueError("Two steps have the same id.")
        return steps


class Publish(Strict):
    """The flows the computer offers a project, and the people its owner agreed to there.
    VI: Các quy trình máy tính đưa lên dự án, và những người chủ máy đã đồng ý trên máy đó."""

    flows: list[PublishedFlow] = Field(min_length=1, max_length=30)
    people: list[Id] = Field(default_factory=list, max_length=200)
    takeOver: bool = False

    @field_validator("flows")
    @classmethod
    def own_names(cls, flows: list[PublishedFlow]) -> list[PublishedFlow]:
        if len({flow.name for flow in flows}) != len(flows):
            raise ValueError("Two flows have the same name.")
        return flows


class StepReport(Strict):
    state: Literal["idle", "run", "ask", "done", "fail", "skip", "limit"]
    startedAt: Instant | None = None
    endedAt: Instant | None = None


class Fact(Strict):
    """One thing Flowie itself checked before it asked. VI: Một điều chính Flowie đã kiểm trước khi hỏi."""

    code: Literal["passed", "passed_before", "skipped", "not_yet", "no_security", "files", "database", "no_database"]
    ok: bool
    step: StepId | None = None
    count: int | None = Field(default=None, ge=0, le=1_000_000)


class Ask(Strict):
    id: AskId
    at: Instant
    step: StepId
    why: Literal["gate", "start", "rounds", "limit"]
    commit: Commit | None = None
    deploy: bool = False
    # An agent wrote something with it, to be read on the computer only. VI: Agent có viết kèm, chỉ đọc được trên máy tính.
    more: bool = False
    facts: list[Fact] = Field(default_factory=list, max_length=100)
    options: list[Option] = Field(min_length=1, max_length=10)


class RunReport(Strict):
    id: Id
    # Goes up with every report of a run; one that does not is an old one. VI: Tăng sau mỗi báo cáo của một lần chạy; không tăng là báo cáo cũ.
    rev: int = Field(ge=1, le=2_000_000_000)
    status: Literal["RUNNING", "ASKING", "DONE", "STOPPED", "FAILED", "REFUSED"]
    code: ComputerCode | None = None
    round: int = Field(default=1, ge=1, le=1000)
    steps: dict[StepId, StepReport] = Field(default_factory=dict, max_length=40)
    asks: list[Ask] = Field(default_factory=list, max_length=40)
    prUrl: str | None = Field(default=None, max_length=300)

    @field_validator("prUrl")
    @classmethod
    def pull_request(cls, value: str | None) -> str | None:
        if value is not None and not pull_request_repository(value):
            raise ValueError("This is not the address of a pull request.")
        return value

    @model_validator(mode="after")
    def whole(self) -> RunReport:
        if (self.status == "ASKING") != bool(self.asks):
            raise ValueError("A run asks exactly when it has a question.")
        if self.status in ("FAILED", "REFUSED") and not self.code:
            raise ValueError("A run that failed or was refused says why.")
        return self


class Taken(Strict):
    id: Id
    ok: bool


class Sync(Strict):
    """What a computer tells, every few seconds, before it is told what to do.
    VI: Điều máy tính báo, vài giây một lần, trước khi được cho biết phải làm gì."""

    version: str = Field(pattern=r"^\d{1,4}\.\d{1,4}\.\d{1,4}$")
    # How many tasks it can begin now. VI: Lúc này nó bắt đầu được bao nhiêu task.
    room: int = Field(ge=0, le=20)
    runs: list[RunReport] = Field(default_factory=list, max_length=100)
    taken: list[Taken] = Field(default_factory=list, max_length=100)


class Settings(Strict):
    enabled: bool
    people: list[Id] = Field(max_length=200)


class Give(Strict):
    issueId: Id
    flow: FlowName


class Answer(Strict):
    askId: AskId
    commit: Commit | None = None
    option: Option
