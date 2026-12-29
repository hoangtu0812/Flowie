"""A project's flows on the web: who may give them a task, and what the computer that runs them is told (DTD-2327).

Two sides call this module. People come from a signed-in browser: the project lead chooses who may give tasks, those people give a
task, answer a question or stop a run. The computer comes with its machine token, asks what to do and reports codes. The server never
reaches into a computer, and the computer keeps a list of its own and refuses what its owner did not agree to, whatever it is told.

A run belongs to one computer from the moment it was handed over: its work lies in a worktree there, so it is never moved or started
again elsewhere. It is handed over again until the computer speaks of it, by the same id, which the computer writes down before it
starts anything.
VI: Quy trình của dự án trên web: ai được giao task, và máy tính chạy chúng được bảo làm gì (DTD-2327).
VI: Có hai phía gọi module này. Người dùng tới từ trình duyệt đã đăng nhập: trưởng dự án chọn ai được giao, những người đó giao task, trả
VI: lời câu hỏi hoặc dừng một lần chạy. Máy tính tới bằng machine token, hỏi phải làm gì và báo mã. Máy chủ không bao giờ gọi vào máy
VI: tính, còn máy tính giữ danh sách riêng và từ chối những gì chủ máy chưa đồng ý, dù được bảo thế nào.
VI: Một lần chạy thuộc về một máy từ lúc được giao xuống: phần đang làm nằm trong worktree ở đó, nên nó không bao giờ bị chuyển hay chạy
VI: lại ở máy khác. Nó được giao lại tới khi máy báo về nó, với cùng một id mà máy ghi lại trước khi bắt đầu bất cứ việc gì.
"""

from __future__ import annotations

import json
from datetime import timedelta
from hashlib import sha256
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ..access.membership import workspace_role
from ..access.projects import team_write_role
from ..developer_machines.service import ONLINE_WINDOW
from ..work_items.issue_activity import _write_activity
from ..work_items.issue_queries import issue_row
from .commands import (
    ADD_INSERT_FLOW_TEAM_MEMBERS,
    AGREE_UPDATE_FLOW_TEAM_MEMBERS,
    ANSWER_INSERT_FLOW_TEAM_ANSWERS,
    AUDIT_INSERT_AUDIT_LOGS,
    CLAIM_UPDATE_FLOW_TEAM_RUNS,
    CLEAR_UPDATE_FLOW_TEAM_MEMBERS,
    DROP_DELETE_FLOW_TEAM_MEMBERS,
    ENABLE_UPDATE_FLOW_TEAMS,
    END_GONE_UPDATE_FLOW_TEAM_RUNS,
    END_QUEUED_UPDATE_FLOW_TEAM_RUNS,
    END_UPDATE_FLOW_TEAM_RUNS,
    EXPIRE_UPDATE_FLOW_TEAM_ANSWERS,
    GIVE_INSERT_FLOW_TEAM_RUNS,
    PUBLISH_UPSERT_FLOW_TEAMS,
    RELEASE_UPDATE_FLOW_TEAMS,
    REPORT_UPDATE_FLOW_TEAM_RUNS,
    SEEN_UPDATE_DEVELOPER_MACHINES,
    STOP_UPDATE_FLOW_TEAM_RUNS,
    TAKE_UPDATE_FLOW_TEAM_ANSWERS,
)
from .contracts import Answer, Give, Publish, RunReport, ServerCode, Settings, Sync
from .queries import (
    ANSWERS_SELECT_FLOW_TEAM_ANSWERS,
    BUSY_SELECT_FLOW_TEAM_RUNS,
    HELD_SELECT_FLOW_TEAM_RUNS,
    ISSUE_LOCK_SELECT_ISSUES,
    ISSUE_RUNS_SELECT_FLOW_TEAM_RUNS,
    MACHINE_TEAMS_SELECT_FLOW_TEAMS,
    MEMBERS_SELECT_FLOW_TEAM_MEMBERS,
    OFFERS_SELECT_FLOW_TEAM_RUNS,
    OPEN_JOB_SELECT_AGENT_JOBS,
    OPEN_RUN_SELECT_FLOW_TEAM_RUNS,
    PEOPLE_SELECT_WORKSPACE_MEMBERS,
    PROJECT_RUNS_SELECT_FLOW_TEAM_RUNS,
    PROJECT_SELECT_PROJECTS,
    PROJECT_WORKSPACE_SELECT_PROJECTS,
    RUN_SELECT_FLOW_TEAM_RUNS,
    TEAM_LOCK_SELECT_FLOW_TEAMS,
    TEAM_SELECT_FLOW_TEAMS,
    WAITING_SELECT_FLOW_TEAM_ANSWERS,
)

ANSWER_WINDOW = timedelta(minutes=2)
ENDED = ("DONE", "STOPPED", "FAILED", "REFUSED")


def task_hash(title: str, description: str | None) -> str:
    return sha256(json.dumps([title, description or ""]).encode()).hexdigest()


def _online(row) -> bool:
    return bool(row["last_seen_at"] and not row["gone"] and utcnow() - row["last_seen_at"] < ONLINE_WINDOW)


async def _project(db: AsyncSession, workspace_id: str, project_id: str, user_id: str):
    row = (
        await db.execute(PROJECT_SELECT_PROJECTS, {"project": project_id, "workspace": workspace_id, "user": user_id})
    ).mappings().first()
    if not row:
        raise ApiError(404, "Project not found.", "Not Found")
    return row


async def _writes(db: AsyncSession, workspace_id: str, project_id: str, user_id: str) -> bool:
    """Whether this person can open the project and write in its team now.
    VI: Người này lúc này có mở được dự án và ghi được trong team của nó không."""
    try:
        project = await _project(db, workspace_id, project_id, user_id)
        await team_write_role(db, project["team_id"], user_id)
    except ApiError:
        return False
    return True


async def _manages(db: AsyncSession, project, user_id: str) -> bool:
    return project["lead_id"] == user_id or await workspace_role(db, project["workspace_id"], user_id) in ("OWNER", "ADMIN")


async def _audit(db: AsyncSession, workspace_id: str, actor_id: str, action: str, project_id: str, **facts: Any) -> None:
    await db.execute(
        AUDIT_INSERT_AUDIT_LOGS,
        {
            "id": cuid(), "workspace": workspace_id, "actor": actor_id, "action": f"flow_team.{action}", "project": project_id,
            "metadata": json.dumps(facts), "now": utcnow(),
        },
    )


async def _members(db: AsyncSession, project_ids: list[str]) -> dict[str, list[dict]]:
    found: dict[str, list[dict]] = {project_id: [] for project_id in project_ids}
    for row in (await db.execute(MEMBERS_SELECT_FLOW_TEAM_MEMBERS, {"projects": project_ids})).mappings():
        found[row["project_id"]].append({"id": row["user_id"], "name": row["name"], "agreed": row["agreed_at"] is not None})
    return found


async def _team(db: AsyncSession, project_id: str):
    return (await db.execute(TEAM_SELECT_FLOW_TEAMS, {"project": project_id})).mappings().first()


def _blocked(team, people: list[dict], user_id: str) -> str | None:
    """The first thing that keeps this person from giving a task; the web says it in words.
    VI: Điều đầu tiên khiến người này chưa giao được task; web nói lại bằng lời."""
    if not team or not team["machine_id"] or team["gone"]:
        return "no_flows"
    if not team["enabled"]:
        return "off"
    mine = next((one for one in people if one["id"] == user_id), None)
    if not mine:
        return "not_allowed"
    return None if mine["agreed"] else "not_agreed"


def _present_team(team, people: list[dict], user_id: str, manages: bool) -> dict:
    here = bool(team and team["machine_id"] and not team["gone"])
    return {
        "flows": [{"name": flow["name"], "steps": flow["steps"]} for flow in team["flows"]] if here else [],
        "machine": {
            "name": team["machine_name"], "online": _online(team), "lastSeenAt": team["last_seen_at"],
            "owner": {"id": team["owner_id"], "name": team["owner_name"]},
        } if here else None,
        "enabled": bool(here and team["enabled"]),
        "people": people,
        "mayManage": manages,
        "blocked": _blocked(team, people, user_id),
    }


async def _present_runs(db: AsyncSession, rows, people: list[dict], user_id: str, manages: bool) -> list[dict]:
    ids = [row["id"] for row in rows]
    if not ids:
        return []
    await db.execute(EXPIRE_UPDATE_FLOW_TEAM_ANSWERS, {"cutoff": utcnow() - ANSWER_WINDOW, "runs": ids})
    answers: dict[str, list[dict]] = {}
    for row in (await db.execute(ANSWERS_SELECT_FLOW_TEAM_ANSWERS, {"runs": ids})).mappings():
        answers.setdefault(row["run_id"], []).append(
            {"askId": row["ask_id"], "option": row["option"], "status": row["status"], "by": row["name"], "createdAt": row["created_at"]}
        )
    allowed = any(one["id"] == user_id and one["agreed"] for one in people)
    return [
        {
            "id": row["id"], "issue": {"id": row["issue_id"], "identifier": row["identifier"], "title": row["title"]},
            "flow": row["flow_name"], "steps": row["steps"], "status": row["status"], "code": row["code"], "prUrl": row["pr_url"],
            **{"round": 1, "stepStates": {}, "asks": [], **row["state"]},
            "givenBy": {"id": row["given_by_id"], "name": row["giver_name"]},
            "machine": {"name": row["machine_name"], "online": _online(row), "lastSeenAt": row["last_seen_at"]} if row["machine_id"] else None,
            "answers": answers.get(row["id"], []),
            "stopRequestedAt": row["stop_requested_at"], "createdAt": row["created_at"], "updatedAt": row["updated_at"],
            "finishedAt": row["finished_at"],
            "mayStop": row["open_slot"] is not None and (manages or user_id in (row["given_by_id"], row["owner_id"])),
            "mayAnswer": allowed and row["status"] == "ASKING",
        }
        for row in rows
    ]


async def read_team(db: AsyncSession, workspace_id: str, project_id: str, user: dict) -> dict:
    project = await _project(db, workspace_id, project_id, user["id"])
    team, manages = await _team(db, project_id), await _manages(db, project, user["id"])
    people = (await _members(db, [project_id]))[project_id]
    rows = (
        await db.execute(PROJECT_RUNS_SELECT_FLOW_TEAM_RUNS, {"project": project_id, "workspace": workspace_id, "user": user["id"]})
    ).mappings().all()
    return {**_present_team(team, people, user["id"], manages), "runs": await _present_runs(db, rows, people, user["id"], manages)}


async def change_team(db: AsyncSession, workspace_id: str, project_id: str, user: dict, payload: Settings) -> dict:
    """The project lead, or an admin of the workspace, chooses who may give tasks and whether any are taken.
    VI: Trưởng dự án, hoặc quản trị workspace, chọn ai được giao task và có nhận task hay không."""
    project = await _project(db, workspace_id, project_id, user["id"])
    await team_write_role(db, project["team_id"], user["id"])
    if not await _manages(db, project, user["id"]):
        raise ApiError(403, "Only the project lead or a workspace admin can change this.", "Forbidden")
    if not (await db.execute(TEAM_LOCK_SELECT_FLOW_TEAMS, {"project": project_id})).first():
        raise ApiError(409, "Put a flow on this project from Flowie Desktop first.", "Conflict")
    people = sorted(set(payload.people))
    known = set((await db.execute(PEOPLE_SELECT_WORKSPACE_MEMBERS, {"project": project_id, "people": people})).scalars())
    before = {one["id"] for one in (await _members(db, [project_id]))[project_id]}
    # Someone who left the team since may stay on the list or be dropped, but only people of the project can be added.
    # VI: Người đã rời team có thể còn trong danh sách hoặc bị bỏ, nhưng chỉ thêm được người của dự án.
    if set(people) - known - before:
        raise ApiError(400, "Choose people who can open this project.", "Bad Request")
    now = utcnow()
    await db.execute(DROP_DELETE_FLOW_TEAM_MEMBERS, {"project": project_id, "people": people})
    await db.execute(ADD_INSERT_FLOW_TEAM_MEMBERS, {"project": project_id, "people": people, "by": user["id"], "now": now})
    await db.execute(ENABLE_UPDATE_FLOW_TEAMS, {"project": project_id, "enabled": payload.enabled, "now": now})
    await _audit(db, workspace_id, user["id"], "changed", project_id, enabled=payload.enabled, people=people)
    data = await read_team(db, workspace_id, project_id, user)
    await db.commit()
    return data


async def read_issue(db: AsyncSession, workspace_id: str, issue_id: str, user: dict) -> dict:
    """The team as the assignee box of a task needs it, and the runs of that task.
    VI: Đội như ô người phụ trách của task cần, và các lần chạy của task đó."""
    issue = await issue_row(db, issue_id, workspace_id, user["id"])
    team, people, manages = None, [], False
    if issue["projectId"]:
        project = await _project(db, workspace_id, issue["projectId"], user["id"])
        team, manages = await _team(db, issue["projectId"]), await _manages(db, project, user["id"])
        people = (await _members(db, [issue["projectId"]]))[issue["projectId"]]
    rows = (await db.execute(ISSUE_RUNS_SELECT_FLOW_TEAM_RUNS, {"issue": issue_id, "workspace": workspace_id})).mappings().all()
    return {
        **_present_team(team, people, user["id"], manages),
        "projectId": issue["projectId"],
        "runs": await _present_runs(db, rows, people, user["id"], manages),
    }


async def give(db: AsyncSession, workspace_id: str, user: dict, payload: Give) -> dict:
    """Queues a task for one of the project's flows. Nothing of the task goes along but its id: the computer reads the task itself.
    VI: Xếp một task cho một quy trình của dự án. Không có gì của task đi kèm ngoài id: máy tính tự đọc task."""
    issue = await issue_row(db, payload.issueId, workspace_id, user["id"])
    project_id = issue["projectId"]
    if not project_id:
        raise ApiError(409, "This task is in no project.", "Conflict")
    if not await _writes(db, workspace_id, project_id, user["id"]):
        raise ApiError(403, "You cannot give tasks in this project.", "Forbidden")
    team, people = await _team(db, project_id), (await _members(db, [project_id]))[project_id]
    blocked = _blocked(team, people, user["id"])
    if blocked:
        refused = blocked in ("not_allowed", "not_agreed")
        raise ApiError(403 if refused else 409, f"This task cannot go to the team ({blocked}).", "Forbidden" if refused else "Conflict")
    flow = next((one for one in team["flows"] if one["name"] == payload.flow), None)
    if not flow:
        raise ApiError(404, "This flow is no longer on the project.", "Not Found")
    # The row lock is shared with `agent_jobs`, so the two ways of giving a task to AI cannot both begin.
    # VI: Khoá dòng này dùng chung với `agent_jobs`, nên hai cách giao task cho AI không thể cùng bắt đầu.
    task = (await db.execute(ISSUE_LOCK_SELECT_ISSUES, {"issue": payload.issueId})).mappings().one()
    if (await db.execute(OPEN_JOB_SELECT_AGENT_JOBS, {"issue": payload.issueId})).first() or (
        await db.execute(OPEN_RUN_SELECT_FLOW_TEAM_RUNS, {"issue": payload.issueId})
    ).first():
        raise ApiError(409, "AI is already working on this task.", "Conflict")
    run_id = cuid()
    await db.execute(
        GIVE_INSERT_FLOW_TEAM_RUNS,
        {
            "id": run_id, "workspace": workspace_id, "project": project_id, "issue": payload.issueId, "by": user["id"],
            "flow": flow["name"], "hash": flow["hash"], "steps": json.dumps(flow["steps"]),
            "task": task_hash(task["title"], task["description"]), "now": utcnow(),
        },
    )
    await _write_activity(db, workspace_id, payload.issueId, user["id"], "flow_run.given", {"runId": run_id, "flow": flow["name"]})
    data = await read_issue(db, workspace_id, payload.issueId, user)
    await db.commit()
    return data


async def _run(db: AsyncSession, workspace_id: str, run_id: str, user: dict):
    row = (await db.execute(RUN_SELECT_FLOW_TEAM_RUNS, {"id": run_id, "workspace": workspace_id})).mappings().first()
    if not row:
        raise ApiError(404, "Run not found.", "Not Found")
    await issue_row(db, row["issue_id"], workspace_id, user["id"])
    return row


async def _end(db: AsyncSession, run, status: str, code: str | None, actor_id: str) -> None:
    await db.execute(END_UPDATE_FLOW_TEAM_RUNS, {"id": run["id"], "status": status, "code": code, "now": utcnow()})
    await _write_activity(
        db, run["workspace_id"], run["issue_id"], actor_id, "flow_run.ended",
        {"runId": run["id"], "flow": run["flow_name"], "status": status, "code": code},
    )


async def stop(db: AsyncSession, workspace_id: str, run_id: str, user: dict) -> dict:
    """Asks for a run to end. One no computer took ends here and now; any other ends when its computer says so, so the web never
    calls a run stopped while it may still be working.
    VI: Yêu cầu kết thúc một lần chạy. Lần chưa máy nào nhận thì kết thúc ngay ở đây; lần khác kết thúc khi máy của nó báo, nên web không
    VI: bao giờ nói đã dừng khi nó có thể vẫn đang làm."""
    run = await _run(db, workspace_id, run_id, user)
    if user["id"] not in (run["given_by_id"], run["owner_id"]) and not (
        await _manages(db, await _project(db, workspace_id, run["project_id"], user["id"]), user["id"])
    ):
        raise ApiError(403, "Only who gave the task, the project lead or the computer's owner can stop it.", "Forbidden")
    if run["open_slot"] is None:
        raise ApiError(409, "This run has already ended.", "Conflict")
    if run["status"] == "QUEUED":
        await _end(db, run, "CANCELED", None, user["id"])
    elif run["gone"] or not run["machine_id"]:
        await _end(db, run, "FAILED", "machine_gone", user["id"])
    elif not run["stop_requested_at"]:
        await db.execute(STOP_UPDATE_FLOW_TEAM_RUNS, {"id": run_id, "now": utcnow()})
        await _write_activity(db, workspace_id, run["issue_id"], user["id"], "flow_run.stop_requested", {"runId": run_id})
    data = await read_issue(db, workspace_id, run["issue_id"], user)
    await db.commit()
    return data


async def answer(db: AsyncSession, workspace_id: str, run_id: str, user: dict, payload: Answer) -> dict:
    """Keeps a person's answer for the computer to fetch. It must be to the question that is open, for the same commit, from someone
    still allowed, and the computer must be there to take it. A deploy is never approved here.
    VI: Giữ câu trả lời của một người để máy tính tới lấy. Nó phải cho đúng câu hỏi đang mở, đúng commit, từ người còn được phép, và máy
    VI: phải đang ở đó để nhận. Deploy không bao giờ được duyệt ở đây."""
    run = await _run(db, workspace_id, run_id, user)
    people = (await _members(db, [run["project_id"]]))[run["project_id"]]
    if not any(one["id"] == user["id"] and one["agreed"] for one in people) or not await _writes(
        db, workspace_id, run["project_id"], user["id"]
    ):
        raise ApiError(403, "You are not allowed to answer for this project's team.", "Forbidden")
    ask = next((one for one in run["state"].get("asks", []) if one["id"] == payload.askId), None) if run["status"] == "ASKING" else None
    if not ask or ask["commit"] != payload.commit:
        raise ApiError(409, "This question is no longer open, or the code changed since. Look again.", "Conflict")
    if ask["deploy"]:
        raise ApiError(403, "A deploy is approved on the computer or a paired phone, not here.", "Forbidden")
    if payload.option not in ask["options"]:
        raise ApiError(400, "There is no such answer.", "Bad Request")
    if not _online(run):
        raise ApiError(409, "The computer is off, so it cannot take an answer now.", "Conflict")
    now = utcnow()
    await db.execute(EXPIRE_UPDATE_FLOW_TEAM_ANSWERS, {"cutoff": now - ANSWER_WINDOW, "runs": [run_id]})
    try:
        async with db.begin_nested():
            await db.execute(
                ANSWER_INSERT_FLOW_TEAM_ANSWERS,
                {
                    "id": cuid(), "run": run_id, "ask": payload.askId, "option": payload.option, "commit": payload.commit,
                    "by": user["id"], "now": now,
                },
            )
    except IntegrityError as error:
        raise ApiError(409, "Someone already answered this.", "Conflict") from error
    await _write_activity(
        db, workspace_id, run["issue_id"], user["id"], "flow_run.answered", {"runId": run_id, "why": ask["why"], "option": payload.option}
    )
    data = await read_issue(db, workspace_id, run["issue_id"], user)
    await db.commit()
    return data


async def publish(db: AsyncSession, machine: dict, project_id: str, payload: Publish) -> dict:
    """The computer's owner puts flows on a project, or changes them or whom they agreed to. A project has one computer: another
    takes over only when asked to, and never while the first still works on a task.
    VI: Chủ máy đưa quy trình lên dự án, hoặc sửa chúng hay danh sách đã đồng ý. Một dự án có một máy: máy khác chỉ tiếp quản khi được
    VI: yêu cầu, và không bao giờ khi máy cũ còn đang làm task."""
    workspace_id = (await db.execute(PROJECT_WORKSPACE_SELECT_PROJECTS, {"project": project_id})).scalar_one_or_none()
    if not workspace_id or not await _writes(db, workspace_id, project_id, machine["user_id"]):
        raise ApiError(403, "You cannot put flows on this project.", "Forbidden")
    # Locked first, then read: two computers that publish at once take turns.
    # VI: Khoá trước rồi mới đọc: hai máy cùng đưa lên thì lần lượt từng máy.
    await db.execute(TEAM_LOCK_SELECT_FLOW_TEAMS, {"project": project_id})
    team, now = await _team(db, project_id), utcnow()
    other = team["machine_id"] if team and team["machine_id"] != machine["id"] else None
    if team and other:
        if team["gone"]:
            await db.execute(END_GONE_UPDATE_FLOW_TEAM_RUNS, {"machine": other, "project": project_id, "now": now})
        elif not payload.takeOver:
            raise ApiError(409, "Another computer already runs the flows of this project.", "Conflict")
        elif (await db.execute(BUSY_SELECT_FLOW_TEAM_RUNS, {"project": project_id, "machine": other})).first():
            raise ApiError(409, "The other computer still works on a task of this project.", "Conflict")
    saved = (
        await db.execute(
            PUBLISH_UPSERT_FLOW_TEAMS,
            {
                "project": project_id, "workspace": workspace_id, "machine": machine["id"], "now": now, "holder": team["machine_id"] if team else None,
                "flows": json.dumps([flow.model_dump() for flow in payload.flows]),
            },
        )
    ).first()
    if not saved:
        raise ApiError(409, "Another computer just took this project.", "Conflict")
    await db.execute(AGREE_UPDATE_FLOW_TEAM_MEMBERS, {"project": project_id, "people": payload.people, "now": now})
    await _audit(
        db, workspace_id, machine["user_id"], "published", project_id,
        machine=machine["id"], flows=[flow.name for flow in payload.flows], people=payload.people,
    )
    data = {"people": (await _members(db, [project_id]))[project_id]}
    await db.commit()
    return data


async def release(db: AsyncSession, machine_id: str, project_id: str | None = None) -> None:
    """Takes a computer's flows off one project, or off all of them. What waited there ends; what runs is ended by the computer.
    The caller commits. VI: Gỡ quy trình của một máy khỏi một dự án, hoặc khỏi mọi dự án. Việc đang chờ thì kết thúc; việc đang chạy do
    VI: chính máy kết thúc. Nơi gọi commit."""
    now = utcnow()
    projects = list((await db.execute(RELEASE_UPDATE_FLOW_TEAMS, {"machine": machine_id, "project": project_id, "now": now})).scalars())
    if projects:
        await db.execute(CLEAR_UPDATE_FLOW_TEAM_MEMBERS, {"projects": projects})
        await db.execute(END_QUEUED_UPDATE_FLOW_TEAM_RUNS, {"projects": projects, "now": now})


async def revoked(db: AsyncSession, machine_id: str) -> None:
    """The computer's token no longer works, so nothing it held can go on being reported. The caller commits.
    VI: Token của máy không còn dùng được, nên những gì nó đang giữ không thể được báo tiếp. Nơi gọi commit."""
    await release(db, machine_id)
    await db.execute(END_GONE_UPDATE_FLOW_TEAM_RUNS, {"machine": machine_id, "project": None, "now": utcnow()})


async def withdraw(db: AsyncSession, machine: dict, project_id: str) -> None:
    team = await _team(db, project_id)
    await release(db, machine["id"], project_id)
    if team and team["machine_id"] == machine["id"]:
        await _audit(db, team["workspace_id"], machine["user_id"], "withdrawn", project_id, machine=machine["id"])
    await db.commit()


async def _report(db: AsyncSession, machine: dict, run, report: RunReport) -> None:
    known = {step["id"] for step in run["steps"]}
    named = {*report.steps, *(ask.step for ask in report.asks), *(fact.step for ask in report.asks for fact in ask.facts if fact.step)}
    if named - known:
        raise ApiError(400, "The report names a step this flow does not have.", "Bad Request")
    body = report.model_dump()
    await db.execute(
        REPORT_UPDATE_FLOW_TEAM_RUNS,
        {
            "id": run["id"], "status": report.status, "rev": report.rev, "code": report.code, "pr": report.prUrl, "now": utcnow(),
            "state": json.dumps({"round": report.round, "stepStates": body["steps"], "asks": body["asks"]}),
        },
    )
    if report.status in ENDED:
        await _end(db, run, report.status, report.code, machine["user_id"])
    elif run["status"] == "STARTING":
        await _write_activity(
            db, run["workspace_id"], run["issue_id"], machine["user_id"], "flow_run.started", {"runId": run["id"], "flow": run["flow_name"]}
        )


async def _refusal(db: AsyncSession, machine: dict, run) -> ServerCode | None:
    """Everything that let the task be given is looked at again just before a computer gets it.
    VI: Mọi điều đã cho phép giao task được xem lại ngay trước khi máy tính nhận nó."""
    if not run["enabled"] or run["team_machine"] != machine["id"]:
        return "team_off"
    if not any(flow["name"] == run["flow_name"] and flow["hash"] == run["flow_hash"] for flow in run["flows"]):
        return "flow_changed"
    if not run["agreed"] or run["giver_status"] != "ACTIVE":
        return "not_allowed"
    for person in {run["given_by_id"], machine["user_id"]}:
        if not await _writes(db, run["workspace_id"], run["project_id"], person):
            return "not_allowed"
    try:
        await issue_row(db, run["issue_id"], run["workspace_id"], run["given_by_id"])
    except ApiError:
        return "not_allowed"
    moved = run["archived_at"] is not None or run["now_in"] != run["project_id"]
    return "task_changed" if moved or task_hash(run["title"], run["description"]) != run["task_hash"] else None


async def sync(db: AsyncSession, machine: dict, payload: Sync) -> dict:
    """One turn with a computer: takes its reports, then tells it what to begin, which answers came and what to stop.
    VI: Một lượt với máy tính: nhận báo cáo của nó, rồi cho biết cần bắt đầu gì, có câu trả lời nào và phải dừng gì."""
    now, reported = utcnow(), {report.id: report for report in payload.runs}
    await db.execute(SEEN_UPDATE_DEVELOPER_MACHINES, {"machine": machine["id"], "version": payload.version, "now": now})
    held = {
        row["id"]: row
        for row in (await db.execute(HELD_SELECT_FLOW_TEAM_RUNS, {"machine": machine["id"], "ids": list(reported)})).mappings()
    }
    stops = {run_id for run_id, row in held.items() if row["stop_requested_at"] and row["open_slot"] is not None}
    for run_id, report in reported.items():
        row = held.get(run_id)
        if not row or row["open_slot"] is None:
            # Not this computer's, or ended here already: it must not go on, and nothing it says of it counts.
            # VI: Không phải của máy này, hoặc ở đây đã kết thúc: nó không được đi tiếp, và điều máy nói về nó không được tính.
            if report.status not in ENDED:
                stops.add(run_id)
        elif report.rev > row["rev"]:
            await _report(db, machine, row, report)
            if report.status in ENDED:
                stops.discard(run_id)
    for taken in payload.taken:
        await db.execute(TAKE_UPDATE_FLOW_TEAM_ANSWERS, {"id": taken.id, "ok": taken.ok, "machine": machine["id"]})
    if held:
        await db.execute(EXPIRE_UPDATE_FLOW_TEAM_ANSWERS, {"cutoff": now - ANSWER_WINDOW, "runs": list(held)})

    offers, room = [], payload.room
    for run in (
        await db.execute(OFFERS_SELECT_FLOW_TEAM_RUNS, {"machine": machine["id"], "reported": list(reported)})
    ).mappings().all():
        waits = run["status"] == "QUEUED"
        if waits and not room:
            break
        refusal = await _refusal(db, machine, run)
        if refusal:
            await _end(db, run, "REFUSED", refusal, run["given_by_id"])
            continue
        if waits:
            room -= 1
            await db.execute(CLAIM_UPDATE_FLOW_TEAM_RUNS, {"id": run["id"], "machine": machine["id"], "now": now})
        offers.append(
            {
                "id": run["id"], "projectId": run["project_id"], "identifier": run["identifier"], "flow": run["flow_name"],
                "flowHash": run["flow_hash"], "givenBy": {"id": run["given_by_id"], "name": run["giver_name"]},
            }
        )
    answers = (await db.execute(WAITING_SELECT_FLOW_TEAM_ANSWERS, {"machine": machine["id"]})).mappings().all()
    teams = (await db.execute(MACHINE_TEAMS_SELECT_FLOW_TEAMS, {"machine": machine["id"]})).mappings().all()
    people = await _members(db, [team["project_id"] for team in teams])
    await db.commit()
    return {
        "projects": [
            {"id": team["project_id"], "name": team["name"], "enabled": team["enabled"], "people": people[team["project_id"]]} for team in teams
        ],
        "runs": offers,
        "answers": [
            {
                "id": row["id"], "runId": row["run_id"], "askId": row["ask_id"], "option": row["option"], "commit": row["commit"],
                "by": {"id": row["answered_by_id"], "name": row["name"]},
            }
            for row in answers
        ],
        "stop": sorted(stops),
    }

