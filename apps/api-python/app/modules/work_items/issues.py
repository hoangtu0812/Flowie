from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.dates import parse_date
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...modules.notifications.outbox import stage_notifications
from ...services.notification_events import (
    create_notification_batch,
    issue_recipient_ids,
    team_recipient_ids,
)
from ..access.projects import team_write_role, team_writer, workspace_access
from ..automation.engine import stage_automation
from ..sla.policies import select_policy
from ..sla.synchronization import initialize_cycle, locked_issue, safe_clock, sync_issue
from ..ui_map.service import apply_issue_proposals
from .bug_contracts import BUG_COLUMNS
from .commands import (
    CREATE_ISSUE_INSERT_ISSUE_LABELS,
    CREATE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
    CREATE_ISSUE_INSERT_ISSUES,
    UPDATE_ISSUE_DELETE_ISSUE_LABELS,
    UPDATE_ISSUE_DELETE_ISSUE_RELEASES,
    UPDATE_ISSUE_INSERT_ISSUE_LABELS,
    UPDATE_ISSUE_INSERT_ISSUE_RELEASES,
    UPDATE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
    update_issue_update_issues_sql,
)
from .contracts import CreateIssueInput, UpdateIssueInput
from .issue_activity import _transition, _write_activity
from .issue_hierarchy import validate_parent
from .issue_numbering import allocate_issue_number
from .issue_queries import _person_name, _project_name, _status_name, issue_row
from .issue_rules import (
    _enforce_start_gate,
    _validate_release_ids,
    validate_references,
    validate_schedule_dates,
)
from .issue_secrets.blocks import (
    merge_secret_blocks,
    normalize_description,
    redact_description,
)
from .issue_secrets.session import secret_unlocked
from .lifecycle import actor_context
from .milestones import validate_milestone
from .queries import (
    CREATE_ISSUE_SELECT_ISSUES,
    UPDATE_ISSUE_SELECT_DESCRIPTION,
    UPDATE_ISSUE_SELECT_ISSUES,
    UPDATE_ISSUE_SELECT_ISSUES_2,
)
from .sub_projects import (
    cascade_sub_projects,
    inherited_sub_projects,
    replace_sub_projects,
    validate_sub_projects,
)


async def create_issue(
    payload: CreateIssueInput,
    user: Any,
    db: AsyncSession,
) -> dict[str, dict[str, Any]]:
    await workspace_access(db, payload.workspaceId, user["id"])
    if payload.teamId:
        await team_writer(db, payload.workspaceId, payload.teamId, user["id"])
    await actor_context(db, user["id"])
    values = payload.model_dump()
    # Secret blocks need stable ids before the first save so later locked edits can keep their
    # bodies; descriptions without secret blocks are untouched.
    # VI: Khối bí mật cần id ổn định trước lần lưu đầu để lần sửa lúc khóa sau giữ được thân khối;
    # VI: mô tả không có khối bí mật giữ nguyên.
    values["description"] = normalize_description(values.get("description"))
    category = await validate_references(
        db, payload.workspaceId, payload.teamId, values, creating=True
    )
    validate_schedule_dates(
        parse_date(values.get("startDate")), parse_date(values.get("targetDate"))
    )
    await _enforce_start_gate(
        db, payload.workspaceId, payload.teamId, None, category,
        parse_date(values.get("targetDate")),
    )
    # Without an explicit list the issue inherits: as a sub-issue it starts with its parent's sub
    # projects; the parent check below runs before anything is written.
    # VI: Không gửi danh sách thì issue kế thừa: là sub-issue thì bắt đầu với sub project của
    # VI: parent; kiểm tra parent bên dưới chạy trước khi ghi bất cứ gì.
    inherits_sub_projects = values.get("subProjectLabelIds") is None
    sub_projects = await validate_sub_projects(
        db, values.get("projectId"), values.get("subProjectLabelIds") or [], []
    )
    milestone = await validate_milestone(db, values.get("projectId"), values.get("milestoneId"))
    explicit_due = bool(values.get("dueDate"))
    sla_policy = (
        await select_policy(db, payload.workspaceId, payload.teamId, values["priority"])
        if not explicit_due
        else None
    )
    if values.get("parentIssueId"):
        parent = await db.execute(
            CREATE_ISSUE_SELECT_ISSUES,
            {
                "issue_id": values["parentIssueId"],
                "workspace_id": payload.workspaceId,
                "team_id": payload.teamId,
            },
        )
        if parent.scalar_one_or_none() is None:
            raise ApiError(
                404, "Parent issue was not found for this team.", "Not Found"
            )
        if inherits_sub_projects:
            sub_projects = await inherited_sub_projects(
                db, values["parentIssueId"], values.get("projectId")
            )
    sequence = await allocate_issue_number(db, payload.workspaceId, payload.teamId)
    identifier = sequence["issue_identifier"]
    issue_id, now = cuid(), utcnow()
    sla_clock = (
        safe_clock(sla_policy, values["statusId"], category, now)
        if sla_policy
        else None
    )
    if sla_clock:
        values["dueDate"] = sla_clock["due"].isoformat() if sla_clock["due"] else None
    completed_at = now if category == "COMPLETED" else None
    canceled_at = now if category == "CANCELED" else None
    await db.execute(
        CREATE_ISSUE_INSERT_ISSUES,
        {
            **{field: values.get(field) for field in BUG_COLUMNS},
            "id": issue_id,
            "workspace_id": payload.workspaceId,
            "team_id": payload.teamId,
            "status_id": values["statusId"],
            "project_id": values.get("projectId"),
            "milestone_id": milestone["id"] if milestone else None,
            "parent_issue_id": values.get("parentIssueId"),
            "identifier": identifier,
            "number": sequence["issue_sequence"],
            "title": payload.title.strip(),
            "description": values.get("description"),
            "priority": values["priority"],
            "estimated_effort": values.get("estimatedEffort"),
            "actual_effort": values.get("actualEffort"),
            "start_date": parse_date(values.get("startDate")),
            "target_date": parse_date(values.get("targetDate")),
            "due_date": parse_date(values.get("dueDate")),
            "creator_id": user["id"],
            "reporter_id": values.get("reporterId") or user["id"],
            "assignee_id": values.get("assigneeId"),
            "completed_at": completed_at,
            "canceled_at": canceled_at,
            "now": now,
            "sla_opt_out": explicit_due,
            "sub_projects_inherited": inherits_sub_projects,
        },
    )
    if sla_policy:
        await initialize_cycle(
            db, await locked_issue(db, issue_id), sla_policy, now, clock=sla_clock
        )
    await sync_issue(db, issue_id, now=now)
    await replace_sub_projects(db, issue_id, [], sub_projects)
    for label_id in values.get("labelIds") or []:
        await db.execute(
            CREATE_ISSUE_INSERT_ISSUE_LABELS,
            {"issue_id": issue_id, "label_id": label_id},
        )
    for subscriber_id in {user["id"], values.get("assigneeId"), values.get("reporterId")} - {None}:
        await db.execute(
            CREATE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
            {"issue_id": issue_id, "user_id": subscriber_id},
        )
    await _write_activity(
        db,
        payload.workspaceId,
        issue_id,
        user["id"],
        "issue.created",
        {
            "title": payload.title.strip(),
            "identifier": identifier,
        },
    )
    if values.get("parentIssueId"):
        await _write_activity(
            db,
            payload.workspaceId,
            values["parentIssueId"],
            user["id"],
            "issue.subissue_created",
            {
                "issueId": issue_id,
                "identifier": identifier,
                "title": payload.title.strip(),
            },
        )
    created_details = [
        ("Team", sequence["identifier"] or "No team"),
        ("Status", await _status_name(db, values["statusId"]) or ""),
        ("Priority", (values.get("priority") or "NONE").title()),
    ]
    assignee_name = await _person_name(db, values.get("assigneeId"))
    if assignee_name:
        created_details.append(("Assignee", assignee_name))
    created_batch = await create_notification_batch(
        db,
        workspace_id=payload.workspaceId,
        recipient_ids=await team_recipient_ids(db, payload.teamId),
        actor=user,
        event_type="issue.created",
        entity_type="issue",
        entity_id=issue_id,
        title=payload.title.strip(),
        message="created a new issue",
        entity_path=f"/issue/{identifier}",
        entity_label=identifier,
        details=created_details,
        # Notifications go to teammates without checking their unlock window, so secret bodies
        # never enter the shared notification body.
        # VI: Thông báo gửi tới đồng đội mà không xét phiên mở khóa của họ, nên thân bí mật
        # VI: không bao giờ vào nội dung thông báo dùng chung.
        body=redact_description(values.get("description"), False),
    )
    assignment_batch = await create_notification_batch(
        db,
        workspace_id=payload.workspaceId,
        recipient_ids={values["assigneeId"]} if values.get("assigneeId") else set(),
        actor=user,
        event_type="issue.assignment",
        entity_type="issue",
        entity_id=issue_id,
        title=payload.title.strip(),
        message="assigned you to an issue",
        entity_path=f"/issue/{identifier}",
        entity_label=identifier,
        discord=False,
        teams_mention=True,
    )
    await stage_notifications(
        db, created_batch, assignment_batch, workspace_id=payload.workspaceId
    )
    await stage_automation(
        db,
        payload.teamId,
        issue_id,
        ["issue.created"]
        + (["issue.assigned"] if values.get("assigneeId") else [])
        + (["issue.labeled"] if values.get("labelIds") else []),
    )
    return {"data": await issue_row(db, issue_id, payload.workspaceId, user["id"])}


async def update_issue(
    issue_id: str,
    payload: UpdateIssueInput,
    workspaceId: str,
    user: Any,
    db: AsyncSession,
) -> dict[str, dict[str, Any]]:
    await db.execute(
        UPDATE_ISSUE_SELECT_ISSUES,
        {"id": issue_id, "workspace": workspaceId},
    )
    issue = await issue_row(db, issue_id, workspaceId, user["id"])
    await team_write_role(db, issue["teamId"], user["id"])
    await actor_context(db, user["id"])
    values = payload.model_dump(exclude_unset=True)
    expected_version = values.pop("expectedVersion", None)
    # A locked account still edits ordinary text; stored secret bodies are restored by id so the
    # client's redacted copy never overwrites a secret the person cannot see.
    # VI: Tài khoản đang khóa vẫn sửa được văn bản thường; thân bí mật đã lưu được phục hồi theo
    # VI: id để bản đã che của client không ghi đè bí mật người đó không nhìn thấy.
    unlocked = await secret_unlocked(db, user["id"])
    if "description" in values:
        stored_description = (
            await db.execute(UPDATE_ISSUE_SELECT_DESCRIPTION, {"id": issue_id})
        ).scalar_one_or_none()
        values["description"] = normalize_description(
            merge_secret_blocks(values["description"], stored_description, unlocked)
        )
    if expected_version is not None and issue["version"] != expected_version:
        raise ApiError(409, "This issue changed since you loaded it.", "Conflict")
    if "subIssueSort" in values and values["subIssueSort"] is None:
        raise ApiError(400, "subIssueSort cannot be empty.", "Bad Request")
    previous_status_id = issue["statusId"]
    previous_assignee_id = issue["assignee"]["id"] if issue.get("assignee") else None
    if "statusId" in values and values["statusId"] is None:
        raise ApiError(400, "statusId cannot be empty.", "Bad Request")
    validate_schedule_dates(
        parse_date(values["startDate"]) if "startDate" in values else issue.get("startDate"),
        parse_date(values["targetDate"])
        if "targetDate" in values
        else issue.get("targetDate"),
    )
    category = await validate_references(
        db, workspaceId, issue["teamId"], values, creating=False
    )
    await _enforce_start_gate(
        db, workspaceId, issue["teamId"], previous_status_id, category,
        parse_date(values["targetDate"]) if "targetDate" in values else issue.get("targetDate"),
    )
    if "releaseIds" in values:
        values["releaseIds"] = await _validate_release_ids(
            db, workspaceId, values["releaseIds"]
        )
    # The issue keeps only sub projects of its final project: a new list is checked against it,
    # and a project change without a list drops the old project's ones (they never fit the new one).
    # VI: Issue chỉ giữ sub project của dự án sau cùng: danh sách mới được kiểm theo dự án đó, còn
    # VI: đổi dự án mà không gửi danh sách thì gỡ sub project của dự án cũ (không hợp dự án mới).
    current_sub_projects = issue["subProjectLabels"]
    target_sub_projects = None
    final_project_id = values["projectId"] if "projectId" in values else issue["projectId"]
    if "subProjectLabelIds" in values:
        target_sub_projects = await validate_sub_projects(
            db, final_project_id, values["subProjectLabelIds"] or [], current_sub_projects
        )
    elif final_project_id != issue["projectId"]:
        target_sub_projects = []
    # Sub project mode: an explicit list makes the issue independent; subProjectsInherited sets it.
    # An inheriting issue with a parent copies the parent's sub projects again when it starts
    # inheriting, changes parent or changes project; losing its parent keeps what it has.
    # VI: Chế độ sub project: gửi danh sách thì thành độc lập; subProjectsInherited đặt chế độ.
    # VI: Issue kế thừa có parent sao chép lại sub project của parent khi bắt đầu kế thừa, đổi
    # VI: parent hoặc đổi dự án; mất parent thì giữ nguyên những gì đang có.
    requested_mode = values.pop("subProjectsInherited", None)
    if requested_mode and "subProjectLabelIds" in values:
        raise ApiError(
            400, "Send either subProjectLabelIds or subProjectsInherited: true, not both.",
            "Bad Request",
        )
    was_inheriting = bool(issue.get("subProjectsInherited"))
    inheriting = (
        False if "subProjectLabelIds" in values
        else requested_mode if requested_mode is not None
        else was_inheriting
    )
    final_parent_id = values["parentIssueId"] if "parentIssueId" in values else issue["parentIssueId"]
    if inheriting and final_parent_id and (
        not was_inheriting
        or final_parent_id != issue["parentIssueId"]
        or final_project_id != issue["projectId"]
    ):
        target_sub_projects = await inherited_sub_projects(db, final_parent_id, final_project_id)
    if inheriting != was_inheriting:
        values["subProjectsInherited"] = inheriting
    # Same rule for the milestone: checked against the final project, dropped on a project change.
    # VI: Cùng quy tắc cho milestone: kiểm theo dự án sau cùng, gỡ khi đổi dự án.
    milestone_transition = None
    if "milestoneId" not in values and final_project_id != issue["projectId"] and issue["milestoneId"]:
        values["milestoneId"] = None
    if "milestoneId" in values:
        milestone = await validate_milestone(db, final_project_id, values["milestoneId"])
        values["milestoneId"] = milestone["id"] if milestone else None
        if values["milestoneId"] == issue["milestoneId"]:
            values.pop("milestoneId")
        else:
            milestone_transition = _transition(
                issue["milestone"]["title"] if issue.get("milestone") else None,
                milestone["title"] if milestone else None,
            )
    # A parent change (set, move or remove with null) only rewrites this issue's parent, so its
    # own sub-issues stay under it; validate_parent rejects self, descendants and other teams.
    # VI: Đổi cha (đặt, chuyển hoặc gỡ bằng null) chỉ ghi lại cha của issue này nên các con của
    # VI: nó vẫn giữ nguyên; validate_parent từ chối chính nó, hậu duệ và team khác.
    parent_transition = None
    if "parentIssueId" in values:
        if values["parentIssueId"] == issue["parentIssueId"]:
            values.pop("parentIssueId")
        else:
            parent = (
                await validate_parent(
                    db, workspaceId, issue["teamId"], issue_id, values["parentIssueId"]
                )
                if values["parentIssueId"]
                else None
            )
            before = (
                await db.execute(
                    UPDATE_ISSUE_SELECT_ISSUES_2,
                    {"id": issue["parentIssueId"]},
                )
            ).scalar_one_or_none() if issue["parentIssueId"] else None
            parent_transition = _transition(before, parent["identifier"] if parent else None)
    columns = {
        **BUG_COLUMNS,
        "title": "title",
        "description": "description",
        "statusId": "status_id",
        "projectId": "project_id",
        "milestoneId": "milestone_id",
        "parentIssueId": "parent_issue_id",
        "assigneeId": "assignee_id",
        "reporterId": "reporter_id",
        "priority": "priority",
        "estimatedEffort": "estimated_effort",
        "actualEffort": "actual_effort",
        "startDate": "start_date",
        "targetDate": "target_date",
        "dueDate": "due_date",
        "subIssueSort": "sub_issue_sort",
        "subProjectsInherited": "sub_projects_inherited",
    }
    sets: list[str] = []
    params: dict[str, Any] = {"issue_id": issue_id, "now": utcnow()}
    for field, column in columns.items():
        if field in values:
            params[field] = (
                parse_date(values[field])
                if field in {"startDate", "targetDate", "dueDate"}
                else values[field]
            )
            if field == "title" and isinstance(params[field], str):
                params[field] = params[field].strip()
            sets.append(f"{column} = :{field}")
    if category and values.get("statusId") != previous_status_id:
        sets.extend(["completed_at = :completed_at", "canceled_at = :canceled_at"])
        params["completed_at"] = utcnow() if category == "COMPLETED" else None
        params["canceled_at"] = utcnow() if category == "CANCELED" else None
    if values:
        await db.execute(
            update_issue_update_issues_sql(sets),
            params,
        )
    await sync_issue(db, issue_id)
    # A completed task's UI Map proposals become their screens' next versions (DTD-1108).
    # VI: Đề xuất UI Map của task đã hoàn thành thành version kế tiếp của màn hình (DTD-1108).
    if category == "COMPLETED" and values.get("statusId") != previous_status_id:
        await apply_issue_proposals(db, workspaceId, issue_id, user["id"])
    if "labelIds" in values:
        await db.execute(
            UPDATE_ISSUE_DELETE_ISSUE_LABELS,
            {"issue_id": issue_id},
        )
        for label_id in values["labelIds"] or []:
            await db.execute(
                UPDATE_ISSUE_INSERT_ISSUE_LABELS,
                {"issue_id": issue_id, "label_id": label_id},
            )
    sub_project_change = (
        await replace_sub_projects(db, issue_id, current_sub_projects, target_sub_projects)
        if target_sub_projects is not None
        else None
    )
    if sub_project_change:
        await cascade_sub_projects(db, workspaceId, issue_id, user["id"])
    if "releaseIds" in values:
        await db.execute(
            UPDATE_ISSUE_DELETE_ISSUE_RELEASES,
            {"issue_id": issue_id},
        )
        for release_id in values["releaseIds"]:
            await db.execute(
                UPDATE_ISSUE_INSERT_ISSUE_RELEASES,
                {"issue_id": issue_id, "release_id": release_id},
            )
    for subscriber_id in {values.get("assigneeId"), values.get("reporterId")} - {None}:
        await db.execute(
            UPDATE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
            {"issue_id": issue_id, "user_id": subscriber_id},
        )
    recipients = await issue_recipient_ids(db, issue_id, previous_assignee_id)
    entity_path, entity_label = f"/issue/{issue['identifier']}", issue["identifier"]
    status_changed = (
        bool(values.get("statusId")) and values["statusId"] != previous_status_id
    )
    assignee_changed = (
        "assigneeId" in values and values["assigneeId"] != previous_assignee_id
    )
    assignee_transition = (
        _transition(
            issue["assignee"]["name"] if issue.get("assignee") else None,
            await _person_name(db, values.get("assigneeId")),
        )
        if assignee_changed
        else None
    )

    changes: list[tuple[str, str]] = []
    if status_changed:
        changes.append(
            (
                "Status",
                _transition(
                    issue["status"]["name"], await _status_name(db, values["statusId"])
                ),
            )
        )
    if assignee_transition:
        changes.append(("Assignee", assignee_transition))
    # A null reporter means "the creator" again, so the transition compares effective people.
    # VI: Reporter null nghĩa là quay về "người tạo", nên so sánh theo người thực tế.
    if "reporterId" in values and (values["reporterId"] or issue["creator"]["id"]) != issue["reporter"]["id"]:
        changes.append(
            (
                "Reporter",
                _transition(
                    issue["reporter"]["name"],
                    await _person_name(db, values["reporterId"] or issue["creator"]["id"]),
                ),
            )
        )
    if "title" in values and values["title"] != issue["title"]:
        changes.append(("Title", _transition(issue["title"], values["title"])))
    if "priority" in values and values["priority"] != issue["priority"]:
        changes.append(("Priority", _transition(issue["priority"], values["priority"])))
    if "projectId" in values and values["projectId"] != issue["projectId"]:
        changes.append(
            (
                "Project",
                _transition(
                    issue["project"]["name"] if issue.get("project") else None,
                    await _project_name(db, values["projectId"]),
                ),
            )
        )
    if parent_transition:
        changes.append(("Parent", parent_transition))
    if sub_project_change:
        changes.append(("Sub projects", sub_project_change))
    if "subProjectsInherited" in values:
        changes.append((
            "Sub projects mode",
            _transition(*(
                ("Independent", "Inherited") if values["subProjectsInherited"]
                else ("Inherited", "Independent")
            )),
        ))
    if milestone_transition:
        changes.append(("Milestone", milestone_transition))
    if "startDate" in values:
        before = (
            issue["startDate"].date().isoformat() if issue.get("startDate") else None
        )
        after = parse_date(values["startDate"])
        after_text = after.date().isoformat() if after else None
        if before != after_text:
            changes.append(("Start date", _transition(before, after_text)))
    if "targetDate" in values:
        before = (
            issue["targetDate"].date().isoformat() if issue.get("targetDate") else None
        )
        after = parse_date(values["targetDate"])
        after_text = after.date().isoformat() if after else None
        if before != after_text:
            changes.append(("Target end date", _transition(before, after_text)))
    if "dueDate" in values:
        before = issue["dueDate"].date().isoformat() if issue.get("dueDate") else None
        after = parse_date(values["dueDate"])
        after_text = after.date().isoformat() if after else None
        if before != after_text:
            changes.append(("Due date", _transition(before, after_text)))
    if (
        "estimatedEffort" in values
        and values["estimatedEffort"] != issue["estimatedEffort"]
    ):
        changes.append(
            (
                "Estimated effort",
                _transition(issue["estimatedEffort"], values["estimatedEffort"]),
            )
        )
    if "actualEffort" in values and values["actualEffort"] != issue["actualEffort"]:
        changes.append(
            (
                "Actual effort",
                _transition(issue["actualEffort"], values["actualEffort"]),
            )
        )
    if (
        "description" in values
        and redact_description(values["description"], unlocked) != issue["description"]
    ):
        changes.append(("Description", "updated"))
    # Stores each change as a field label and a "before → after" text so the activity feed can
    # say what changed without re-deriving historical names; "fields" keeps older readers working.
    # VI: Lưu mỗi thay đổi dạng nhãn trường và chuỗi "trước → sau" để activity feed nói rõ thay
    # VI: đổi gì mà không phải tra lại tên cũ; "fields" giữ tương thích với phía đọc cũ.
    await _write_activity(
        db,
        workspaceId,
        issue_id,
        user["id"],
        "issue.updated",
        {
            "fields": list(values),
            "changes": [{"field": field, "change": change} for field, change in changes],
        },
    )

    change_batch = (
        await create_notification_batch(
            db,
            workspace_id=workspaceId,
            recipient_ids=recipients,
            actor=user,
            event_type="issue.status_changed" if status_changed else "issue.updated",
            entity_type="issue",
            entity_id=issue_id,
            title=issue["title"],
            message="changed the status of an issue"
            if status_changed
            else "updated an issue",
            entity_path=entity_path,
            entity_label=entity_label,
            details=changes,
        )
        if changes
        else None
    )
    assignment_batch = (
        await create_notification_batch(
            db,
            workspace_id=workspaceId,
            recipient_ids={values["assigneeId"]} if values.get("assigneeId") else set(),
            actor=user,
            event_type="issue.assignment",
            entity_type="issue",
            entity_id=issue_id,
            title=issue["title"],
            message="assigned you to an issue",
            entity_path=entity_path,
            entity_label=entity_label,
            details=[("Assignee", assignee_transition or "")],
            discord=False,
            teams_mention=True,
        )
        if assignee_changed and values.get("assigneeId")
        else None
    )
    await stage_notifications(
        db, change_batch, assignment_batch, workspace_id=workspaceId
    )
    # Only added labels count as "labeled"; removing one does not fire label rules.
    # VI: Chỉ label được thêm mới tính là "gắn label"; bỏ label không kích hoạt rule label.
    previous_labels = {link["label"]["id"] for link in issue["labelLinks"]}
    await stage_automation(
        db,
        issue["teamId"],
        issue_id,
        (["issue.status_changed"] if status_changed else [])
        + (["issue.assigned"] if assignee_changed else [])
        + (["issue.labeled"] if set(values.get("labelIds") or []) - previous_labels else []),
    )
    return {"data": await issue_row(db, issue_id, workspaceId, user["id"])}
