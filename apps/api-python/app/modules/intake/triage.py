"""Turns a request into work: each part becomes an issue, joins one, or is closed with a reason.

A call has three steps so that no lock is held while files travel: `prepare` checks every part and
names everything wrong at once, `copies` reads the files the issues need, and `record` writes all
parts in the caller's transaction, or none of them.
VI: Biến một yêu cầu thành việc: mỗi phần thành issue, nối vào một issue, hoặc đóng kèm lý do. Một lần
VI: gọi có ba bước để không giữ khoá trong lúc chép tệp: `prepare` kiểm tra mọi phần và nêu mọi lỗi
VI: cùng lúc, `copies` đọc các tệp mà issue cần, và `record` ghi mọi phần trong transaction của nơi
VI: gọi, hoặc không ghi phần nào.
"""

from __future__ import annotations

import asyncio
import re
from dataclasses import dataclass, field
from datetime import timedelta
from secrets import token_urlsafe
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..audit.write import record_change
from ..work_items.bug_contracts import BugCreateFields
from ..work_items.comments import create_comment
from ..work_items.contracts import (
    CreateCommentInput,
    CreateIssueInput,
    IssuePriority,
)
from ..work_items.issue_queries import issue_row
from ..work_items.issues import create_issue
from ..work_items.queries import VALIDATE_REFERENCES_SELECT_ISSUE_STATUSES_2
from .commands import (
    ADD_ITEM_INSERT_INTAKE_ITEMS,
    ADD_RESULT_INSERT_INTAKE_RESULTS,
    NEXT_ITEM_UPDATE_INTAKE_PORTALS,
    REPLACE_RESULTS_DELETE_INTAKE_RESULTS,
    SET_ITEM_FILES_DELETE_INTAKE_ITEM_FILES,
    SET_ITEM_FILES_INSERT_INTAKE_ITEM_FILES,
    SET_VISIBILITY_UPDATE_INTAKE_ITEMS,
    UPDATE_ITEM_UPDATE_INTAKE_ITEMS,
)
from .files import IMAGE, Upload, load_file, record_files
from .queries import (
    IS_MEMBER_SELECT_WORKSPACE_MEMBERS,
    ITEM_OF_ISSUE_SELECT_INTAKE_ITEMS,
    ITEM_PICTURES_SELECT_ATTACHMENTS,
    LOCK_ITEM_SELECT_INTAKE_ITEMS,
    LOCK_PORTAL_SELECT_INTAKE_PORTALS,
    LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS,
    PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS,
    RESULTS_SELECT_INTAKE_RESULTS,
    STORED_FILES_SELECT_ATTACHMENTS,
)
from .status import WORK
from .thread import add_event, add_message, set_state

MAX_PARTS = 10
# Leaves room in an issue (10,000) and a comment (20,000) for the line naming the request.
# VI: Chừa chỗ trong issue (10.000) và bình luận (20.000) cho dòng ghi mã yêu cầu.
MAX_DESCRIPTION = 9_500
MAX_QUOTE = 15_000
CloseReason = Literal["invalid", "already_done", "out_of_scope", "declined", "no_response"]


class NewIssue(BugCreateFields):
    title: str = Field(min_length=2, max_length=500)
    description: str = Field(default="", max_length=MAX_DESCRIPTION)
    priority: IssuePriority = "NONE"
    # Files of the request to copy to the issue; every file when left out.
    # VI: Các tệp của yêu cầu cần chép sang issue; bỏ trống là chép mọi tệp.
    attachmentIds: list[str] | None = Field(default=None, max_length=200)


class PublicText(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    body: str = Field(default="", max_length=10_000)
    attachmentIds: list[str] = Field(default_factory=list, max_length=20)

    @field_validator("body")
    @classmethod
    def without_pictures(cls, value: str) -> str:
        """Pictures show below the text, only when chosen: one inside the text would not open for
        other people, or would load from another site.
        VI: Ảnh hiện dưới phần chữ, chỉ khi được chọn: ảnh nằm trong chữ sẽ không mở được với người
        VI: khác, hoặc sẽ tải từ trang khác.
        """
        return re.sub(r"\n{3,}", "\n\n", IMAGE.sub("", value)).strip()


class Part(BaseModel):
    # Decides an existing part again; a new part is added when left out.
    # VI: Quyết định lại một phần đã có; bỏ trống là thêm phần mới.
    position: int | None = Field(default=None, ge=1)
    part: str = Field(min_length=1, max_length=300)
    action: Literal["create", "duplicate", "close"]
    projectId: str | None = None
    issue: NewIssue | None = None
    issueId: str | None = None
    note: str | None = Field(default=None, max_length=2_000)
    public: PublicText | None = None
    outcome: CloseReason | None = None
    # The reason of a closed part; for a duplicate, words added for the sender.
    # VI: Lý do của phần bị đóng; với phần trùng là lời nhắn thêm cho người gửi.
    explanation: str | None = Field(default=None, max_length=5_000)


class ItemChange(PublicText):
    expectedVersion: int = Field(ge=1)
    closeNote: str | None = Field(default=None, max_length=2_000)


class TriageInput(BaseModel):
    expectedVersion: int = Field(ge=1)
    results: list[Part] = Field(min_length=1, max_length=MAX_PARTS)


@dataclass
class Step:
    part: Part
    position: int
    files: list[Any] = field(default_factory=list)
    copies: list[Upload] = field(default_factory=list)
    # Waits for a person: the sender sees nothing of it but "under review".
    # VI: Chờ người duyệt: người gửi chỉ thấy "đang xem xét".
    proposed: bool = False


@dataclass
class Plan:
    submission: dict[str, Any]
    expected_version: int
    steps: list[Step]


def _new_ids(text: str, step: Step) -> str:
    for old, new in zip(step.files, step.copies, strict=True):
        text = text.replace(f"/attachments/{old['id']}/", f"/attachments/{new.id}/")
    return text


def _origin(submission: Any) -> str:
    """Names the request on the issue. Name and department are other people's text, so Markdown in
    them stays text.
    VI: Ghi tên yêu cầu trên issue. Tên và phòng ban là chữ do người khác nhập, nên Markdown trong đó
    VI: vẫn chỉ là chữ.
    """
    sender = f"{submission['submitter_name']} gửi hộ {submission['on_behalf_name']}" if submission["on_behalf_name"] else submission["submitter_name"]
    plain = " · ".join(re.sub(r"([\\`*_\[\]<>!#|~])", r"\\\1", " ".join(str(value).split())) for value in (sender, submission["department"]) if value)
    return f"YC-{submission['number']} · {plain}"


async def prepare(db: AsyncSession, submission: Any, payload: TriageInput, user: Any) -> Plan:
    """Checks every part before anything is written. The first message names each wrong part.
    VI: Kiểm tra mọi phần trước khi ghi. Thông báo nêu từng phần bị sai.
    """
    if submission["state"] == "withdrawn":
        raise ApiError(409, "Reopen this request before deciding it.", "Conflict")
    key = {"submission_id": submission["id"]}
    stored = {row["id"]: row for row in (await db.execute(STORED_FILES_SELECT_ATTACHMENTS, key)).mappings()}
    current = {row["position"]: row for row in (await db.execute(RESULTS_SELECT_INTAKE_RESULTS, {"submission_ids": [submission["id"]]})).mappings()}
    projects = {row["id"] for row in (await db.execute(PORTAL_PROJECTS_SELECT_INTAKE_PORTAL_PROJECTS, {"portal_ids": [submission["portal_id"]]})).mappings()}
    errors: list[dict[str, Any]] = []
    named = [part.position for part in payload.results if part.position]
    linked = {row["issue_id"] for position, row in current.items() if position not in named and row["issue_id"]}
    following = max(current, default=0)
    steps: list[Step] = []
    for index, part in enumerate(payload.results, start=1):
        wrong: list[str] = []
        if part.position is None:
            following += 1
        elif part.position not in current:
            wrong.append("this part does not exist")
        elif named.count(part.position) > 1:
            wrong.append("this part is given twice")
        step = Step(part, part.position or following)
        if not part.part.strip():
            wrong.append("name the part")
        if part.public:
            chosen = part.public.attachmentIds
            if any(item not in stored or not stored[item]["mime_type"].startswith("image/") for item in chosen) or len(set(chosen)) != len(chosen):
                wrong.append("public pictures must be pictures of this request")
        if part.action == "create":
            if part.projectId not in projects:
                wrong.append("choose a project of this portal")
            if not part.issue:
                wrong.append("write the issue")
            else:
                wanted = part.issue.attachmentIds
                if wanted is not None and not set(wanted) <= set(stored):
                    wrong.append("files must be files of this request")
                step.files = [row for row in stored.values() if wanted is None or row["id"] in wanted or f"/attachments/{row['id']}/" in part.issue.description]
            if not part.public:
                wrong.append("write what other departments will read")
        elif part.action == "duplicate":
            step.files = list(stored.values())
            wrong += await _duplicate_errors(db, submission, part, user, linked)
        elif not part.outcome:
            wrong.append("choose a reason")
        if part.action == "close" and not (part.explanation or "").strip():
            wrong.append("write an explanation for the sender")
        steps.append(step)
        errors += [{"part": index, "message": message} for message in wrong]
    if following > MAX_PARTS:
        errors.append({"part": len(payload.results), "message": f"a request holds at most {MAX_PARTS} parts"})
    if errors:
        text = "; ".join(f"Part {item['part']}: {item['message']}" for item in errors)
        raise ApiError(400, f"{text}.", "Bad Request", {"errors": errors})
    return Plan(dict(submission), payload.expectedVersion, steps)


async def _duplicate_errors(db: AsyncSession, submission: Any, part: Part, user: Any, linked: set[str]) -> list[str]:
    if not part.issueId:
        return ["choose the issue it repeats"]
    try:
        issue = await issue_row(db, part.issueId, submission["workspace_id"], user["id"])
    except ApiError:
        return ["this issue was not found"]
    if issue["teamId"] != submission["team_id"]:
        return ["the issue must belong to the receiving team"]
    if issue["id"] in linked:
        return ["another part of this request already leads to this issue"]
    linked.add(issue["id"])
    item = (await db.execute(ITEM_OF_ISSUE_SELECT_INTAKE_ITEMS, {"issue_id": issue["id"]})).mappings().first()
    if item is None:
        return [] if part.public else ["write what other departments will read"]
    return [] if item["portal_id"] == submission["portal_id"] else ["this issue is already public on another portal"]


async def copies(settings: Any, plan: Plan, user_id: str) -> list[Upload]:
    """The files the issues get, read once each however many parts use them.
    VI: Các tệp mà issue sẽ có, mỗi tệp chỉ đọc một lần dù nhiều phần cùng dùng.
    """
    wanted = {row["id"]: row for step in plan.steps for row in step.files}
    bodies = dict(zip(wanted, await asyncio.gather(*(load_file(settings, row["object_key"]) for row in wanted.values())), strict=True))
    for step in plan.steps:
        step.copies = [
            Upload(row["id"], row["filename"], row["mime_type"], bodies[row["id"]], f"{plan.submission['workspace_id']}/{user_id}/{token_urlsafe(18)}-{row['filename']}")
            for row in step.files
        ]
    return [item for step in plan.steps for item in step.copies]


async def _item(db: AsyncSession, portal_id: str, issue_id: str, public: PublicText | None, now: Any) -> tuple[str, int]:
    """The public item of an issue, made as a draft when it has none.
    VI: Việc công khai của một issue, tạo bản nháp khi chưa có.
    """
    known = (await db.execute(ITEM_OF_ISSUE_SELECT_INTAKE_ITEMS, {"issue_id": issue_id})).mappings().first()
    if known and known["portal_id"] == portal_id:
        return known["id"], known["number"]
    if known or public is None:
        raise ApiError(409, "Someone changed this request. Reload and try again.", "Conflict")
    number = (await db.execute(NEXT_ITEM_UPDATE_INTAKE_PORTALS, {"portal_id": portal_id})).scalar_one()
    item_id = cuid()
    await db.execute(
        ADD_ITEM_INSERT_INTAKE_ITEMS,
        {"id": item_id, "portal_id": portal_id, "number": number, "issue_id": issue_id, "title": public.title.strip(), "body": public.body, "now": now},
    )
    await set_item_files(db, item_id, public.attachmentIds)
    return item_id, number


async def set_item_files(db: AsyncSession, item_id: str, attachment_ids: list[str]) -> None:
    await db.execute(SET_ITEM_FILES_DELETE_INTAKE_ITEM_FILES, {"item_id": item_id})
    await db.execute(SET_ITEM_FILES_INSERT_INTAKE_ITEM_FILES, {"item_id": item_id, "attachment_ids": attachment_ids})


async def save_item(db: AsyncSession, workspace_id: str, item_id: str, change: ItemChange, user_id: str, *, attachment_ids: list[str] | None, visibility: str | None = None) -> int:
    """Saves the public text of an item and returns its new version; `attachment_ids` None keeps the
    pictures. The caller checks rights and commits.
    VI: Lưu nội dung công khai của một việc và trả version mới; `attachment_ids` None thì giữ ảnh cũ.
    VI: Nơi gọi tự kiểm tra quyền và commit.
    """
    if attachment_ids is not None:
        pictures = {item["id"] for item in (await db.execute(ITEM_PICTURES_SELECT_ATTACHMENTS, {"item_id": item_id})).mappings()}
        if not set(attachment_ids) <= pictures or len(set(attachment_ids)) != len(attachment_ids):
            raise ApiError(400, "Choose pictures from the requests of this item.", "Bad Request")
    version = (await db.execute(LOCK_ITEM_SELECT_INTAKE_ITEMS, {"item_id": item_id})).scalar_one()
    if version != change.expectedVersion:
        raise ApiError(409, "Someone changed this item. Reload and try again.", "Conflict", {"currentVersion": version})
    now = utcnow()
    await db.execute(
        UPDATE_ITEM_UPDATE_INTAKE_ITEMS,
        {"id": item_id, "title": change.title.strip(), "body": change.body, "close_note": (change.closeNote or "").strip() or None, "now": now},
    )
    if visibility:
        await db.execute(SET_VISIBILITY_UPDATE_INTAKE_ITEMS, {"item_ids": [item_id], "visibility": visibility, "user_id": user_id, "now": now})
    if attachment_ids is not None:
        await set_item_files(db, item_id, attachment_ids)
    await record_change(db, workspace_id, user_id, "intake_item.updated", "intake_item", item_id, fields=("title", "body", "attachmentIds", "closeNote"))
    return (await db.execute(LOCK_ITEM_SELECT_INTAKE_ITEMS, {"item_id": item_id})).scalar_one()


async def _new_issue(db: AsyncSession, plan: Plan, step: Step, user: Any, status_id: str | None, reporter_id: str | None) -> str:
    submission, fields = plan.submission, step.part.issue
    assert fields is not None
    description = "\n\n".join(filter(None, (_new_ids(fields.description.strip(), step), _origin(submission))))
    issue = await create_issue(
        CreateIssueInput(**{**fields.model_dump(exclude={"attachmentIds"}), "description": description}, workspaceId=submission["workspace_id"], teamId=submission["team_id"],
                         projectId=step.part.projectId, statusId=status_id, reporterId=reporter_id),
        user, db,
    )
    return issue["data"]["id"]


async def _add_evidence(db: AsyncSession, plan: Plan, step: Step, user: Any) -> str:
    """Adds the new report to the issue it repeats, as an internal comment, so nothing in it is lost.
    VI: Thêm báo cáo mới vào issue bị trùng dưới dạng bình luận nội bộ, để không mất thông tin nào.
    """
    submission, part = plan.submission, step.part
    assert part.issueId is not None
    quote = submission["content"]
    if len(quote) > MAX_QUOTE:
        quote = quote[: quote.rfind("\n", 0, MAX_QUOTE) if "\n" in quote[:MAX_QUOTE] else MAX_QUOTE] + "\n\n…"
    content = "\n\n".join(filter(None, (f"{_origin(submission)}\n{part.part.strip()}", (part.note or "").strip(), _new_ids(quote, step))))
    await create_comment(CreateCommentInput(workspaceId=submission["workspace_id"], issueId=part.issueId, content=content), user, db)
    return part.issueId


async def record(db: AsyncSession, plan: Plan, user: Any) -> None:
    """Writes every part, the explanations and the new state. The caller commits.
    VI: Ghi mọi phần, các lời giải thích và trạng thái mới. Nơi gọi tự commit.
    """
    submission, now = plan.submission, utcnow()
    key = {"submission_id": submission["id"]}
    await db.execute(LOCK_PORTAL_SELECT_INTAKE_PORTALS, {"portal_id": submission["portal_id"]})
    version = (await db.execute(LOCK_SUBMISSION_SELECT_INTAKE_SUBMISSIONS, key)).mappings().one()["version"]
    if version != plan.expected_version:
        raise ApiError(409, "Someone changed this request. Reload and try again.", "Conflict", {"currentVersion": version})
    status_id: str | None = None
    reporter_id: str | None = None
    if any(step.part.action == "create" for step in plan.steps):
        team = {"workspace_id": submission["workspace_id"], "team_id": submission["team_id"]}
        triage = (await db.execute(VALIDATE_REFERENCES_SELECT_ISSUE_STATUSES_2, {**team, "default_category": "TRIAGE"})).mappings().first()
        status_id = triage["id"] if triage else None
        # The person who needs the work comes before the colleague who wrote it down.
        # VI: Người cần được hỗ trợ đứng trước đồng nghiệp ghi hộ.
        for person_id in filter(None, (submission["on_behalf_id"], submission["submitter_id"])):
            if (await db.execute(IS_MEMBER_SELECT_WORKSPACE_MEMBERS, {"workspace_id": submission["workspace_id"], "user_id": person_id})).first():
                reporter_id = person_id
                break
    await db.execute(REPLACE_RESULTS_DELETE_INTAKE_RESULTS, {**key, "positions": [step.position for step in plan.steps]})
    for index, step in enumerate(plan.steps):
        part, item_id, number = step.part, None, None
        if part.action != "close":
            issue_id = await (_new_issue(db, plan, step, user, status_id, reporter_id) if part.action == "create" else _add_evidence(db, plan, step, user))
            await record_files(db, submission["workspace_id"], user["id"], issue_id, step.copies, now, entity_type="issue")
            item_id, number = await _item(db, submission["portal_id"], issue_id, part.public, now)
        outcome = {"create": "created", "duplicate": "duplicate"}.get(part.action) or part.outcome
        explanation = (part.explanation or "").strip() if part.action != "create" else ""
        result_id = cuid()
        await db.execute(
            ADD_RESULT_INSERT_INTAKE_RESULTS,
            {"id": result_id, **key, "position": step.position, "part": part.part.strip(), "outcome": outcome, "item_id": item_id,
             "explanation": explanation or None, "proposed": step.proposed, "user_id": user["id"], "now": now},
        )
        if part.action != "create" and not step.proposed:
            # The page writes the sentence about the repeated item itself, in the reader's language.
            # VI: Trang web tự viết câu nói về việc bị trùng, theo ngôn ngữ của người đọc.
            data = {"part": part.part.strip(), "outcome": outcome, "item": number}
            await add_message(db, submission["id"], user["id"], "explanation", explanation, data, now + timedelta(milliseconds=index), result_id=result_id)
    results = (await db.execute(RESULTS_SELECT_INTAKE_RESULTS, {"submission_ids": [submission["id"]]})).mappings().all()
    waits = any(row["proposed"] for row in results)
    event = "proposed" if all(step.proposed for step in plan.steps) else "triaged" if waits or any(row["outcome"] in WORK for row in results) else "closed"
    await add_event(db, submission["id"], user["id"], event, now + timedelta(milliseconds=len(plan.steps)))
    await set_state(db, submission["id"], "reviewing" if waits else "resolved", now)
    await record_change(db, submission["workspace_id"], user["id"], "intake_submission.triaged", "intake_submission", submission["id"],
                        fields=tuple(f"{step.position}:{step.part.outcome or step.part.action}" for step in plan.steps))
