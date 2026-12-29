"""AI coding jobs: a task handed to Claude Code on its assignee's active developer machine.

People ask for a job from the task page. The server checks the assignee's machine itself (the
agent's claims are only what its last heartbeat reported) and queues the job. Jobs reach machines
over the heartbeat socket of `developer_machines.connection`: each heartbeat renews the leases of
the jobs the agent says it holds, tells it which jobs it must drop, and offers the oldest queued job
of the machine's user when the machine is active, idle and declares it can run jobs. A lease that is
not renewed in time sends the job back to the queue; the third expiry fails it with a comment on
the task.
VI: Job code bằng AI: task được giao cho Claude Code trên máy developer active của người được giao.
VI: Người dùng yêu cầu job từ trang task. Server tự kiểm tra máy của assignee (thông tin từ agent chỉ
VI: là những gì heartbeat gần nhất báo) rồi xếp job vào hàng đợi. Job tới máy qua socket heartbeat của
VI: `developer_machines.connection`: mỗi heartbeat gia hạn lease của job agent báo đang giữ, báo job nào
VI: agent phải bỏ, và mời job đang chờ cũ nhất của user khi máy active, rảnh và báo chạy được job. Lease
VI: không được gia hạn kịp thì job quay lại hàng đợi; hết hạn lần thứ ba thì job lỗi kèm comment vào task.
"""

from __future__ import annotations

import re
from datetime import timedelta
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.audit_context import audit_agent, audit_source
from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..access.membership import workspace_role
from ..access.projects import team_write_role
from ..developer_machines.service import ONLINE_WINDOW, canonical_repo_url
from ..work_items.comments import create_comment
from ..work_items.contracts import CreateCommentInput, UpdateIssueInput
from ..work_items.issue_activity import _write_activity
from ..work_items.issue_queries import issue_row
from ..work_items.issue_secrets.blocks import redact_description
from ..work_items.issue_secrets.session import secret_unlocked
from ..work_items.issues import update_issue
from ..work_items.lifecycle import actor_context
from .commands import (
    CANCEL_UPDATE_AGENT_JOBS,
    CLAIM_UPDATE_AGENT_JOBS,
    CREATE_INSERT_AGENT_JOBS,
    EXPIRE_FAIL_AGENT_JOBS,
    EXPIRE_REQUEUE_AGENT_JOBS,
    FAIL_UPDATE_AGENT_JOBS,
    PROGRESS_UPDATE_AGENT_JOBS,
    RENEW_UPDATE_AGENT_JOBS,
    SUCCEED_UPDATE_AGENT_JOBS,
)
from .queries import (
    CLAIMABLE_SELECT_AGENT_JOBS,
    CONTEXT_SELECT_COMMENTS,
    CONTEXT_SELECT_ISSUES,
    EXPIRED_SELECT_AGENT_JOBS,
    FLOW_RUN_SELECT_FLOW_TEAM_RUNS,
    HELD_SELECT_AGENT_JOBS,
    ISSUE_LOCK_SELECT_ISSUES,
    JOB_SELECT_AGENT_JOBS,
    JOBS_SELECT_AGENT_JOBS,
    LATEST_SELECT_AGENT_JOBS,
    MACHINE_BUSY_SELECT_AGENT_JOBS,
    PROJECT_REPOSITORIES_SELECT_PROJECT_REPOSITORIES,
    PULL_REQUESTS_SELECT_CODE_REVIEWS,
    STATUSES_SELECT_ISSUE_STATUSES,
    USER_MACHINES_SELECT_DEVELOPER_MACHINES,
    USER_SELECT_USERS,
)

# Four missed 30 s heartbeats before a held job is given back.
# VI: Bỏ lỡ bốn heartbeat 30 giây thì job đang giữ bị trả lại.
LEASE = timedelta(minutes=2)
MAX_ATTEMPTS = 3
OPEN_STATES = ("QUEUED", "LEASED", "RUNNING")
# Readiness states that still let a job be queued: it waits until the machine is back online.
# VI: Các trạng thái vẫn cho xếp hàng job: job chờ đến khi máy online trở lại.
QUEUEABLE = frozenset({"ready", "offline"})


# Steps the agent reports while it works, in order; the task page draws them as a checklist.
# VI: Các bước agent báo khi làm việc, theo thứ tự; trang task vẽ chúng thành danh sách kiểm.
STEPS = ("received", "branch", "implementing", "testing", "pull_request")
# Jobs that continue on an open pull request; older agents would open a new one, so they only go
# to agents from this version on.
# VI: Job làm tiếp trên pull request đang mở; agent cũ sẽ mở PR mới, nên chỉ giao cho agent từ phiên
# VI: bản này trở lên.
FOLLOW_UPS = ("FIX_CONFLICTS", "ADDRESS_REVIEW", "REQUEST")
DONE_TEXT = {
    "IMPLEMENT": ("AI opened a pull request for review:", "AI đã mở pull request chờ review:"),
    "FIX_CONFLICTS": ("AI resolved the conflicts and updated the pull request:", "AI đã gỡ conflict và cập nhật pull request:"),
    "ADDRESS_REVIEW": ("AI addressed the review comments and updated the pull request:", "AI đã xử lý góp ý review và cập nhật pull request:"),
    "REQUEST": ("AI did what the comment asked and updated the pull request:", "AI đã làm theo comment và cập nhật pull request:"),
}
FOLLOW_UP_AGENT = (0, 2, 0)
# Jobs asked for with `@Claude` carry the comment as a request, which older agents ignore.
# VI: Job giao bằng `@Claude` mang comment làm yêu cầu, agent cũ bỏ qua yêu cầu này.
REQUEST_AGENT = (0, 3, 0)
MENTION = re.compile(r"(?<![\w@])@claude\b", re.IGNORECASE)


def _version(value: str | None) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", value or "")[:3])


def pull_request_repository(url: str) -> str | None:
    """`github.com/acme/web` for `https://github.com/acme/web/pull/7` (Azure: `…/_git/web/pullrequest/7`).
    VI: `github.com/acme/web` cho `https://github.com/acme/web/pull/7` (Azure: `…/_git/web/pullrequest/7`)."""
    match = re.match(r"^(https://[^?#]+?)/(?:pull|pullrequest)/\d+/?$", url)
    return canonical_repo_url(match[1]) if match else None


class JobUpdate(BaseModel):
    """Progress or outcome the holding agent sends about its job.
    VI: Tiến độ hoặc kết quả mà agent đang giữ job gửi về."""

    model_config = ConfigDict(extra="forbid")
    type: str = Field(pattern="^job$")
    id: str = Field(min_length=1, max_length=40)
    status: str = Field(pattern="^(RUNNING|SUCCEEDED|FAILED)$")
    step: str | None = Field(default=None, max_length=40)
    prUrl: str | None = Field(default=None, max_length=500)
    summary: str | None = Field(default=None, max_length=8000)
    error: str | None = Field(default=None, max_length=2000)
    log: str | None = Field(default=None, max_length=8000)

    @field_validator("step")
    @classmethod
    def known_step(cls, value: str | None) -> str | None:
        if value is not None and value not in STEPS:
            raise ValueError("Unknown step.")
        return value

    @field_validator("prUrl")
    @classmethod
    def https_url(cls, value: str | None) -> str | None:
        # The link is shown on the task; only plain https links may reach the page.
        # VI: Link được hiện trên task; chỉ link https thường mới được đưa lên trang.
        if value is not None and not value.startswith("https://"):
            raise ValueError("The pull request link must be https.")
        return value


class JobInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    issueId: str = Field(min_length=1, max_length=100)
    repositoryId: str | None = Field(default=None, min_length=1, max_length=100)
    kind: Literal["IMPLEMENT", "FIX_CONFLICTS", "ADDRESS_REVIEW"] = "IMPLEMENT"
    # The open pull request a follow-up job continues on. VI: Pull request đang mở mà job tiếp tục làm.
    prUrl: str | None = Field(default=None, max_length=500)


def present(row) -> dict:
    return {
        "id": row["id"],
        "issueId": row["issue_id"],
        "status": row["status"],
        "kind": row.get("kind", "IMPLEMENT"),
        "request": row.get("request"),
        "attempt": row["attempt"],
        "step": row["step"],
        "prUrl": row["pr_url"],
        "error": row["error"],
        "log": row.get("log"),
        "repositoryId": row["repository_id"],
        "repositoryName": row.get("repository_name"),
        "machineName": row.get("machine_name"),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "finishedAt": row["finished_at"],
    }


def _mapped(machine, url: str) -> bool:
    canonical = canonical_repo_url(url)
    return bool(canonical) and any(item.get("url") == canonical for item in (machine["repos"] or []))


async def readiness(db: AsyncSession, workspace_id: str, issue_id: str, user: dict) -> dict:
    """Whether the task can go to AI now, and if not, the first thing that blocks it.
    VI: Task có giao cho AI được ngay không, nếu không thì điều đầu tiên đang chặn."""
    issue = await issue_row(db, issue_id, workspace_id, user["id"])
    repos = [] if not issue.get("projectId") else (
        await db.execute(
            PROJECT_REPOSITORIES_SELECT_PROJECT_REPOSITORIES, {"project": issue["projectId"], "workspace": workspace_id}
        )
    ).mappings().all()
    assignee = issue.get("assignee")
    machines = [] if not assignee else (
        await db.execute(USER_MACHINES_SELECT_DEVELOPER_MACHINES, {"user": assignee["id"]})
    ).mappings().all()
    machine = machines[0] if machines and machines[0]["active_slot"] is not None else None
    now = utcnow()
    online = bool(machine and machine["last_seen_at"] and now - machine["last_seen_at"] < ONLINE_WINDOW)
    mapped = {repo["id"] for repo in repos if machine and _mapped(machine, repo["repository_url"])}
    if not assignee:
        state = "no_assignee"
    elif not repos:
        state = "no_repository"
    elif not machines:
        state = "no_machine"
    elif not machine:
        state = "no_active_machine"
    elif not machine["last_seen_at"]:
        state = "never_connected"
    elif not machine["claude_version"]:
        state = "claude_missing"
    elif not machine["claude_logged_in"]:
        state = "claude_signed_out"
    elif not mapped:
        state = "repository_unmapped"
    else:
        state = "ready" if online else "offline"
    await expire_leases(db)
    latest = (await db.execute(LATEST_SELECT_AGENT_JOBS, {"issue": issue_id, "workspace": workspace_id})).mappings().first()
    by_url = {canonical_repo_url(repo["repository_url"]): repo for repo in repos}
    pull_requests: dict[str, dict] = {}
    for row in (await db.execute(PULL_REQUESTS_SELECT_CODE_REVIEWS, {"issue": issue_id, "workspace": workspace_id})).mappings():
        repo = by_url.get(pull_request_repository(row["url"]) or "")
        if repo and (row["url"] not in pull_requests or row["title"]):
            pull_requests[row["url"]] = {"url": row["url"], "title": row["title"], "repositoryId": repo["id"]}
    return {
        "state": state,
        "canQueue": state in QUEUEABLE,
        "assignee": {"id": assignee["id"], "name": assignee["name"]} if assignee else None,
        "machine": {"name": machine["name"], "online": online} if machine else None,
        "repositories": [
            {"id": repo["id"], "name": repo["name"], "url": repo["repository_url"], "mapped": repo["id"] in mapped}
            for repo in repos
        ],
        "pullRequests": sorted(pull_requests.values(), key=lambda item: item["url"]),
        "openJob": present(latest) if latest and latest["status"] in OPEN_STATES else None,
        "lastJob": present(latest) if latest else None,
    }


async def _may_manage(db: AsyncSession, workspace_id: str, issue: dict, user: dict) -> None:
    """Only the assignee or a workspace owner/admin hands a task to AI or cancels its job.
    VI: Chỉ người được giao hoặc owner/admin workspace được giao task cho AI hay huỷ job của task."""
    role = await workspace_role(db, workspace_id, user["id"])
    assignee = (issue.get("assignee") or {}).get("id")
    if assignee != user["id"] and role not in ("OWNER", "ADMIN"):
        raise ApiError(403, "Only the assignee or a workspace admin can hand this task to AI.", "Forbidden")
    await team_write_role(db, issue.get("teamId"), user["id"])


async def create_job(db: AsyncSession, workspace_id: str, user: dict, payload: JobInput) -> dict:
    job = await _queue(db, workspace_id, user, payload.issueId, payload.kind, payload.prUrl, payload.repositoryId)
    await db.commit()
    return job


async def request_from_comment(db: AsyncSession, workspace_id: str, user: dict, issue_id: str, content: str) -> dict | None:
    """Queues a job for a comment that mentions `@Claude`, with the comment as the request: on the
    task's open pull request when there is one (the link in the comment picks among several), else
    as a new implementation. None when the comment does not mention Claude. Commits.
    VI: Xếp job cho comment có `@Claude`, lấy comment làm yêu cầu: trên pull request đang mở của task
    VI: nếu có (link trong comment chọn giữa nhiều PR), không thì làm mới. None khi comment không nhắc
    VI: Claude. Có commit."""
    if not MENTION.search(content):
        return None
    pull_requests = (await readiness(db, workspace_id, issue_id, user))["pullRequests"]
    named = [item for item in pull_requests if item["url"] in content]
    if len(pull_requests) > 1 and not named:
        raise ApiError(400, "This task has several open pull requests; put the link of one in the comment.", "Bad Request")
    target = (named or pull_requests or [None])[0]
    job = await _queue(
        db, workspace_id, user, issue_id, "REQUEST" if target else "IMPLEMENT", target["url"] if target else None, None,
        content[:8000],
    )
    await db.commit()
    return job


async def _queue(
    db: AsyncSession, workspace_id: str, user: dict, issue_id: str, kind: str, pr_url: str | None,
    repository_id: str | None, request: str | None = None,
) -> dict:
    issue = await issue_row(db, issue_id, workspace_id, user["id"])
    await _may_manage(db, workspace_id, issue, user)
    check = await readiness(db, workspace_id, issue_id, user)
    if not check["canQueue"]:
        raise ApiError(409, f"This task cannot go to AI yet ({check['state']}).", "Conflict")
    usable = [repo for repo in check["repositories"] if repo["mapped"]]
    pull_request = None
    if kind in FOLLOW_UPS:
        # Only a pull request Flowie links to this task, never an arbitrary URL from the request.
        # VI: Chỉ pull request Flowie đã liên kết với task, không nhận URL tuỳ ý từ request.
        pull_request = next((item for item in check["pullRequests"] if item["url"] == pr_url), None)
        if not pull_request:
            raise ApiError(400, "Choose an open pull request of this task.", "Bad Request")
        usable = [repo for repo in usable if repo["id"] == pull_request["repositoryId"]]
    elif repository_id:
        usable = [repo for repo in usable if repo["id"] == repository_id]
    elif len(usable) > 1:
        raise ApiError(400, "Choose which repository the AI should work in.", "Bad Request")
    if not usable:
        raise ApiError(400, "The assignee's active machine has not mapped this repository.", "Bad Request")
    await db.execute(ISSUE_LOCK_SELECT_ISSUES, {"issue": issue_id})
    if (await db.execute(FLOW_RUN_SELECT_FLOW_TEAM_RUNS, {"issue": issue_id})).first():
        raise ApiError(409, "The project's team is already working on this task.", "Conflict")
    now = utcnow()
    try:
        async with db.begin_nested():
            row = (
                await db.execute(
                    CREATE_INSERT_AGENT_JOBS,
                    {
                        "id": cuid(), "workspace": workspace_id, "issue": issue_id,
                        "user": check["assignee"]["id"], "requester": user["id"],
                        "repository": usable[0]["id"], "kind": kind,
                        "pr": pull_request["url"] if pull_request else None, "request": request, "now": now,
                    },
                )
            ).mappings().one()
    except IntegrityError as error:
        raise ApiError(409, "This task already has an AI job in progress.", "Conflict") from error
    await _write_activity(
        db, workspace_id, issue_id, user["id"], "agent_job.queued",
        {"jobId": row["id"], "repository": usable[0]["name"], "kind": kind},
    )
    return present({**row, "repository_name": usable[0]["name"]})


async def list_jobs(db: AsyncSession, workspace_id: str, issue_id: str, user: dict) -> list[dict]:
    await issue_row(db, issue_id, workspace_id, user["id"])
    await expire_leases(db)
    rows = await db.execute(JOBS_SELECT_AGENT_JOBS, {"issue": issue_id, "workspace": workspace_id})
    return [present(row) for row in rows.mappings()]


async def cancel_job(db: AsyncSession, workspace_id: str, job_id: str, user: dict) -> dict:
    job = (await db.execute(JOB_SELECT_AGENT_JOBS, {"id": job_id, "workspace": workspace_id})).mappings().first()
    if not job:
        raise ApiError(404, "AI job not found.", "Not Found")
    issue = await issue_row(db, job["issue_id"], workspace_id, user["id"])
    await _may_manage(db, workspace_id, issue, user)
    if job["status"] not in OPEN_STATES:
        raise ApiError(409, "This AI job has already finished.", "Conflict")
    now = utcnow()
    await db.execute(CANCEL_UPDATE_AGENT_JOBS, {"id": job_id, "now": now})
    await _write_activity(db, workspace_id, job["issue_id"], user["id"], "agent_job.canceled", {"jobId": job_id})
    await db.commit()
    return present({**job, "status": "CANCELED", "finished_at": now, "updated_at": now})


async def _comment_as(db: AsyncSession, workspace_id: str, issue_id: str, user_id: str, text: str) -> None:
    user = (await db.execute(USER_SELECT_USERS, {"id": user_id})).mappings().first()
    if user:
        await create_comment(
            CreateCommentInput(workspaceId=workspace_id, issueId=issue_id, content=text), dict(user), db
        )


async def expire_leases(db: AsyncSession) -> None:
    """Requeues jobs whose machine stopped renewing them; the last attempt fails with a comment.
    The caller commits. VI: Đưa lại hàng đợi job mà máy thôi gia hạn; lần thử cuối thì đánh lỗi kèm
    VI: comment. Nơi gọi commit."""
    now = utcnow()
    for job in (await db.execute(EXPIRED_SELECT_AGENT_JOBS, {"now": now})).mappings().all():
        if job["attempt"] < MAX_ATTEMPTS:
            await db.execute(EXPIRE_REQUEUE_AGENT_JOBS, {"id": job["id"], "now": now})
            continue
        error = f"The developer machine stopped responding {MAX_ATTEMPTS} times."
        await db.execute(EXPIRE_FAIL_AGENT_JOBS, {"id": job["id"], "now": now, "error": error})
        await _comment_as(
            db, job["workspace_id"], job["issue_id"], job["user_id"],
            f"AI job failed: the developer machine stopped responding {MAX_ATTEMPTS} times. "
            "Check `flowie-agent status` on the machine and hand the task to AI again.\n"
            f"Job AI thất bại: máy developer ngừng phản hồi {MAX_ATTEMPTS} lần. "
            "Kiểm tra `flowie-agent status` trên máy rồi giao lại task cho AI.",
        )


async def on_heartbeat(db: AsyncSession, machine: dict, held: list[str], can_run: bool) -> dict:
    """Renews held leases, lists jobs the agent must drop, and offers one job when it can take one.
    The caller commits. VI: Gia hạn lease đang giữ, liệt kê job agent phải bỏ, và mời một job khi agent
    VI: nhận được. Nơi gọi commit."""
    now = utcnow()
    await expire_leases(db)
    renewed = set(
        (
            await db.execute(
                RENEW_UPDATE_AGENT_JOBS, {"machine": machine["id"], "ids": held, "lease": now + LEASE, "now": now}
            )
        ).scalars().all()
    ) if held else set()
    offer: dict[str, Any] | None = None
    busy = (await db.execute(MACHINE_BUSY_SELECT_AGENT_JOBS, {"machine": machine["id"]})).first()
    if can_run and machine["active_slot"] is not None and not busy:
        for job in (await db.execute(CLAIMABLE_SELECT_AGENT_JOBS, {"user": machine["user_id"]})).mappings().all():
            if not _mapped(machine, job["repository_url"]):
                continue
            needed = REQUEST_AGENT if job["request"] else FOLLOW_UP_AGENT if job["kind"] in FOLLOW_UPS else ()
            if _version(machine["agent_version"]) < needed:
                continue
            try:
                async with db.begin_nested():
                    claimed = (
                        await db.execute(
                            CLAIM_UPDATE_AGENT_JOBS,
                            {"id": job["id"], "machine": machine["id"], "user": machine["user_id"], "lease": now + LEASE, "now": now},
                        )
                    ).scalar_one_or_none()
            except IntegrityError:
                break
            if claimed is not None:
                context = (await db.execute(CONTEXT_SELECT_ISSUES, {"issue": job["issue_id"]})).mappings().one()
                comments = (await db.execute(CONTEXT_SELECT_COMMENTS, {"issue": job["issue_id"]})).mappings().all()
                # The machine acts for its owner, so the task description sent as the job prompt follows
                # that account's secret unlock window like the issue screen.
                # VI: Máy hành động thay chủ máy, nên mô tả task gửi làm prompt cho job theo đúng phiên
                # VI: mở khóa khối bí mật của tài khoản đó như màn hình issue.
                description = redact_description(
                    context["description"], await secret_unlocked(db, machine["user_id"])
                )
                offer = {
                    "id": job["id"], "attempt": claimed, "workspaceId": job["workspace_id"], "issueId": job["issue_id"],
                    "identifier": job["identifier"], "title": job["title"], "kind": job["kind"],
                    "pullRequest": job["pr_url"] if job["kind"] in FOLLOW_UPS else None,
                    "request": {"author": job["requester_name"], "content": job["request"]} if job["request"] else None,
                    "project": context["project_name"], "description": (description or "")[:20000],
                    "comments": [{"author": c["author"], "content": c["content"][:4000]} for c in comments],
                    "repository": {
                        "name": job["repository_name"], "url": canonical_repo_url(job["repository_url"]),
                        "baseBranch": job["base_branch"],
                    },
                }
                break
    return {"job": offer, "release": sorted(set(held) - renewed)}


async def _move(db: AsyncSession, job, user: dict, wanted) -> None:
    """Moves the task to the first team status that `wanted(name, category)` accepts. A move the
    workflow refuses (for example a required target date) is skipped: the job's own record matters
    more than the status. VI: Chuyển task sang trạng thái đầu tiên của team mà `wanted(name, category)`
    VI: chấp nhận. Workflow từ chối (ví dụ thiếu ngày kết thúc bắt buộc) thì bỏ qua: bản ghi của job
    VI: quan trọng hơn trạng thái."""
    rows = (await db.execute(STATUSES_SELECT_ISSUE_STATUSES, {"workspace": job["workspace_id"], "team": job["team_id"]})).all()
    target = next((row.id for row in rows if wanted(row.name.strip().casefold(), row.category)), None)
    if not target:
        return
    try:
        async with db.begin_nested():
            await update_issue(job["issue_id"], UpdateIssueInput(statusId=target), job["workspace_id"], user, db)
    except ApiError:
        pass


async def apply_update(db: AsyncSession, machine: dict, update: JobUpdate) -> bool:
    """Records the holding machine's report. False tells the agent it no longer holds the job.
    The caller commits. VI: Ghi báo cáo của máy đang giữ job. False báo agent rằng nó không còn giữ
    VI: job. Nơi gọi commit."""
    job = (await db.execute(HELD_SELECT_AGENT_JOBS, {"id": update.id, "machine": machine["id"]})).mappings().first()
    if not job:
        return False
    # Comments, status moves and activities are written as the assignee but marked as AI work, like
    # MCP writes, so the feed shows the AI badge with the machine's name.
    # VI: Comment, chuyển trạng thái và activity ghi dưới tên assignee nhưng đánh dấu là việc của AI,
    # VI: như ghi qua MCP, để feed hiện nhãn AI kèm tên máy.
    source, agent = audit_source.set("AI"), audit_agent.set({"name": f"Claude Code · {machine['name']}"})
    db.info["lifecycle_source"] = "AI"
    try:
        await actor_context(db, job["user_id"], source="AI")
        return await _apply(db, job, update)
    finally:
        audit_source.reset(source)
        audit_agent.reset(agent)
        db.info.pop("lifecycle_source", None)


async def _apply(db: AsyncSession, job, update: JobUpdate) -> bool:
    now = utcnow()
    user = dict((await db.execute(USER_SELECT_USERS, {"id": job["user_id"]})).mappings().one())
    if update.status == "RUNNING":
        await db.execute(PROGRESS_UPDATE_AGENT_JOBS, {"id": job["id"], "step": update.step, "lease": now + LEASE, "now": now})
        if job["status"] == "LEASED":
            await _write_activity(db, job["workspace_id"], job["issue_id"], user["id"], "agent_job.started", {"jobId": job["id"]})
            if job["status_category"] in ("BACKLOG", "UNSTARTED", "TRIAGE"):
                await _move(db, job, user, lambda name, category: category == "STARTED" and name == "in progress")
        return True
    if update.status == "SUCCEEDED":
        if not update.prUrl:
            raise ApiError(400, "A finished job needs its pull request link.", "Bad Request")
        await db.execute(SUCCEED_UPDATE_AGENT_JOBS, {"id": job["id"], "pr": update.prUrl, "now": now})
        english, vietnamese = DONE_TEXT.get(job["kind"], DONE_TEXT["IMPLEMENT"])
        await _comment_as(
            db, job["workspace_id"], job["issue_id"], job["user_id"],
            f"{english} {update.prUrl}\n\n{vietnamese} {update.prUrl}\n\n{(update.summary or '').strip()}".strip(),
        )
        await _move(db, job, user, lambda name, _category: name == "technical review")
        return True
    error = (update.error or "The agent reported a failure.").strip()
    await db.execute(FAIL_UPDATE_AGENT_JOBS, {"id": job["id"], "error": error, "log": update.log, "now": now})
    await _comment_as(
        db, job["workspace_id"], job["issue_id"], job["user_id"], f"AI job failed: {error}\n\nJob AI thất bại: {error}"
    )
    return True
