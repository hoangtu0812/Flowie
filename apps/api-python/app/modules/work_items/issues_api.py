from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ..access.membership import manager
from ..access.project_scope import project_read_scope
from ..access.projects import (
    team_access,
    team_write_role,
    team_writer,
    workspace_access,
)
from ..identity.auth import current_user
from .commands import (
    ADD_ISSUE_REACTION_INSERT_ISSUE_REACTIONS,
    ARCHIVE_ISSUE_UPDATE_ISSUES,
    CANCEL_ISSUE_REMINDER_DELETE_ISSUE_REMINDERS,
    CLASSIFY_ISSUE_UPDATE_ISSUES,
    CONVERT_ISSUE_TO_COMMENT_INSERT_COMMENTS,
    CONVERT_ISSUE_TO_COMMENT_UPDATE_ISSUES,
    CREATE_ISSUE_TEMPLATE_INSERT_ISSUE_TEMPLATES,
    DELETE_ISSUE_TEMPLATE_DELETE_ISSUE_TEMPLATES,
    FAVORITE_ISSUE_INSERT_ISSUE_FAVORITES,
    MOVE_ISSUE_DELETE_ISSUE_CYCLES,
    MOVE_ISSUE_UPDATE_ISSUES,
    MOVE_ISSUE_UPDATE_ISSUES_2,
    REMOVE_ISSUE_REACTION_DELETE_ISSUE_REACTIONS,
    REMOVE_ISSUE_RELATION_DELETE_ISSUE_RELATIONS,
    REPLACE_SUB_PROJECTS_DELETE_ISSUE_SUB_PROJECT_LABELS,
    SET_ISSUE_REMINDER_INSERT_ISSUE_REMINDERS,
    SUBSCRIBE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
    TOGGLE_ISSUE_REACTION_DELETE_ISSUE_REACTIONS,
    TOGGLE_ISSUE_REACTION_INSERT_ISSUE_REACTIONS,
    UNFAVORITE_ISSUE_DELETE_ISSUE_FAVORITES,
    UNSUBSCRIBE_ISSUE_DELETE_ISSUE_SUBSCRIPTIONS,
    update_issue_template_update_issue_templates_sql,
)
from .contracts import CreateIssueInput, UpdateIssueInput
from .issue_activity import _transition, _write_activity
from .issue_hierarchy import issue_ancestors
from .issue_queries import (
    _relation_summary,
    _template_row,
    issue_row,
)
from .issue_relations import _add_issue_relation, _relation_kind
from .issue_rules import (
    _ensure_default_issue_statuses,
    _validate_template_references,
)
from .queries import (
    CLASSIFY_ISSUE_SELECT_ISSUE_STATUSES,
    CLASSIFY_ISSUE_SELECT_ISSUES,
    CONVERT_ISSUE_TO_COMMENT_SELECT_ISSUES,
    CONVERT_ISSUE_TO_COMMENT_SELECT_USERS,
    DESCENDANT_IDS_SELECT_ISSUES,
    ISSUE_OPTIONS_SELECT_LABELS,
    ISSUE_OPTIONS_SELECT_RELEASES,
    ISSUE_OPTIONS_SELECT_WORKSPACE_MEMBERS,
    ISSUE_REACTIONS_SELECT_ISSUE_REACTIONS,
    LIST_ISSUE_RELATIONS_SELECT_ISSUE_RELATIONS,
    LIST_ISSUE_TEMPLATES_SELECT_ISSUE_TEMPLATES,
    LIST_SUB_ISSUES_SELECT_ISSUES,
    LIST_SUB_ISSUES_SELECT_ISSUES_2,
    LOOKUP_ISSUE_SELECT_ISSUES,
    MOVE_ISSUE_SELECT_ISSUE_STATUSES,
    MOVE_ISSUE_SELECT_PROJECTS,
    issue_options_select_cycles_sql,
    issue_options_select_issue_statuses_sql,
    issue_options_select_milestones_sql,
    issue_options_select_projects_sql,
    issue_options_select_sub_project_labels_sql,
    move_issue_select_target_project_sql,
)

# Mutations remain staged under the private prefix. Read endpoints are exposed
# through the audited public router below once their web UI adapter is ready.
# VI: Thao tác ghi vẫn nằm dưới prefix riêng. Endpoint đọc được mở qua public
# router đã kiểm tra bên dưới khi adapter giao diện web tương ứng sẵn sàng.
router = APIRouter(prefix='/api/v1/_native/issues', tags=['native-issues'])
public_router = APIRouter(prefix='/api/v1/issues', tags=['issues'])
IssueGrouping = Literal['status', 'assignee', 'priority', 'project', 'subProject', 'milestone', 'none']

IssuePriority = Literal['NONE', 'LOW', 'MEDIUM', 'HIGH', 'URGENT']
IssueCategory = Literal['TRIAGE', 'BACKLOG', 'UNSTARTED', 'STARTED', 'COMPLETED', 'CANCELED']








class IssueReactionInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    emoji: str = Field(min_length=1, max_length=32)


class IssueRelationInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    relatedIssueId: str = Field(min_length=1)
    type: Literal['RELATED', 'BLOCKS'] = 'RELATED'


class UpdateIssueRelationInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    type: Literal['RELATED', 'BLOCKS']


class RescheduleItem(BaseModel):
    id: str = Field(min_length=1)
    startDate: str | None = None
    targetDate: str | None = None
    # The version the client read, required so a stale timeline cannot overwrite newer dates.
    # VI: Version client đã đọc, bắt buộc để timeline cũ không ghi đè ngày mới hơn.
    expectedVersion: int


class RescheduleIssuesInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    items: list[RescheduleItem] = Field(min_length=1, max_length=200)


class MoveIssueInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    teamId: str | None = Field(default=None, min_length=1)
    # Optional project of the destination team to join in the same transaction, so an issue can be
    # put into another team's project in one step.
    # VI: Dự án (không bắt buộc) của team đích để gắn trong cùng transaction, nhờ đó issue vào được
    # VI: dự án của team khác chỉ trong một bước.
    projectId: str | None = Field(default=None, min_length=1)


class ClassifyIssueInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    resolution: Literal['DUPLICATE', 'WONT_FIX']
    duplicateOfIdentifier: str | None = Field(default=None, max_length=100)


class ConvertIssueToCommentInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    targetIdentifier: str = Field(min_length=3, max_length=100, pattern=r'^[A-Za-z0-9][A-Za-z0-9_-]*-\d+$')


class IssueReminderInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    remindAt: datetime


class CreateIssueTemplateInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    title: str = Field(min_length=2, max_length=500)
    issueDescription: str | None = Field(default=None, max_length=10_000)
    statusId: str | None = None
    priority: IssuePriority = 'NONE'
    projectId: str | None = None
    assigneeId: str | None = None
    labelIds: list[str] | None = Field(default=None, max_length=100)


class UpdateIssueTemplateInput(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    title: str | None = Field(default=None, min_length=2, max_length=500)
    issueDescription: str | None = Field(default=None, max_length=10_000)
    statusId: str | None = None
    priority: IssuePriority | None = None
    projectId: str | None = None
    assigneeId: str | None = None
    labelIds: list[str] | None = Field(default=None, max_length=100)












def _template(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'name': row['name'],
        'description': row['description'], 'title': row['title'],
        'issueDescription': row['issue_description'], 'statusId': row['status_id'],
        'priority': row['priority'], 'projectId': row['project_id'],
        'assigneeId': row['assignee_id'], 'labelIds': row['label_ids'] or [],
        'createdById': row['created_by'], 'createdAt': row['created_at'],
        'updatedAt': row['updated_at'],
        'createdBy': {'id': row['creator_id'], 'name': row['creator_name'], 'avatarUrl': row['creator_avatar_url']},
    }








@router.get('')
@public_router.get('')
async def list_issues(
    workspaceId: str = Query(min_length=1), teamId: str | None = None,
    categories: str | None = None, scope: Literal['assigned', 'created', 'subscribed', 'activity'] | None = None,
    user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1, le=100)] = 100,
    cursor: Annotated[str | None, Query(max_length=2000)] = None,
    projectId: str | None = None, assigneeId: str | None = None, creatorId: str | None = None,
    cycleId: str | None = None, query: Annotated[str | None, Query(max_length=200)] = None,
    filters: Annotated[str | None, Query(max_length=12000)] = None, includeSubIssues: bool = True,
    noTeam: bool = False, noProject: bool = False,
    issueType: Literal["TASK", "BUG", "EPIC"] | None = None,
    insights: bool = False,
    sliceBy: Literal['status','priority','assignee','project'] = 'status',
    segmentBy: Literal['status','priority','assignee','project'] = 'priority',
    ordering: Literal['manual'] | None = None,
    sort: Annotated[str | None, Query(max_length=2000)] = None,
    finished: Literal['last', 'hide'] | None = None,
    group: IssueGrouping | None = None, subGroup: IssueGrouping | None = None,
) -> dict:
    from ...core.config import Settings
    from .issue_search import search_page
    await workspace_access(db, workspaceId, user['id'])
    if teamId:
        await team_access(db, workspaceId, teamId, user['id'])
    settings = request.app.state.settings if request else Settings.from_environment()
    options = {
        'teamId': teamId, 'categories': categories, 'scope': scope, 'limit': limit, 'cursor': cursor,
        'projectId': projectId, 'assigneeId': assigneeId, 'creatorId': creatorId, 'cycleId': cycleId,
        'query': query, 'filters': filters, 'includeSubIssues': includeSubIssues,
        'noTeam': noTeam, 'noProject': noProject, 'issueType': issueType,
    }
    if sort:
        options['sort'] = sort
    if ordering:
        options['ordering'] = ordering
    if insights:
        from .issue_insights import issue_insights
        return {'data':await issue_insights(db,workspaceId,user['id'],options,sliceBy,segmentBy)}
    # Set after insights: reports keep counting every matching issue.
    # VI: Đặt sau insights: báo cáo vẫn đếm mọi issue khớp điều kiện.
    if finished:
        options['finished'] = finished
    if group:
        options['group'] = group
        options['subGroup'] = subGroup
    return await search_page(db, workspaceId, user['id'], settings.auth_jwt_secret, options)


@public_router.get('/lookup/{reference}')
async def lookup_issue(reference: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict:
    if len(reference) > 100:
        raise ApiError(400, 'Invalid issue reference.', 'Bad Request')
    await workspace_access(db, workspaceId, user['id'])
    row = (await db.execute(LOOKUP_ISSUE_SELECT_ISSUES, {'workspace': workspaceId, 'reference': reference})).mappings().first()
    if not row:
        raise ApiError(404, 'Issue not found.', 'Not Found')
    issue = await issue_row(db, row['id'], workspaceId, user['id'])
    # Only the issue page reads this endpoint, so the parent chain for its breadcrumb is added here
    # instead of to every list row.
    # VI: Chỉ trang issue đọc endpoint này, nên chuỗi cha cho breadcrumb được thêm ở đây thay vì vào
    # VI: mọi dòng danh sách.
    issue['ancestors'] = await issue_ancestors(db, workspaceId, row['id'])
    return {'data': issue}


@router.get('/options')
async def issue_options(
    workspaceId: str = Query(min_length=1),
    teamId: str | None = None,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
    noTeam: bool = False,
    allProjects: bool = False,
) -> dict[str, dict[str, list[dict[str, Any]]]]:
    await workspace_access(db, workspaceId, user['id'])
    if teamId:
        await team_access(db, workspaceId, teamId, user['id'])
    await _ensure_default_issue_statuses(db, workspaceId)
    await db.commit()
    team_filter = 'AND team_id IS NULL' if noTeam else ('AND (team_id IS NULL OR team_id = :team_id)' if teamId else '')
    params = {'workspace_id': workspaceId, 'team_id': teamId, 'user_id': user['id']}
    statuses, projects, members, labels, cycles = await db.execute(
        issue_options_select_issue_statuses_sql(team_filter), params
    ), await db.execute(
        # allProjects drops the team filter: the issue page lists every readable project, and one of
        # another team is joined by moving the issue there. List pages and filters keep the filter.
        # VI: allProjects bỏ lọc theo team: trang issue liệt kê mọi dự án đọc được, dự án của team
        # VI: khác được gắn bằng cách chuyển issue sang team đó. Trang danh sách và bộ lọc giữ lọc cũ.
        issue_options_select_projects_sql(
            project_read_scope, noTeam and not allProjects, None if allProjects else teamId
        ), params
    ), await db.execute(
        ISSUE_OPTIONS_SELECT_WORKSPACE_MEMBERS, {'workspace_id': workspaceId}
    ), await db.execute(
        ISSUE_OPTIONS_SELECT_LABELS, {'workspace_id': workspaceId}
    ), await db.execute(
        issue_options_select_cycles_sql(teamId), params
    )
    releases = await db.execute(
        ISSUE_OPTIONS_SELECT_RELEASES,
        {'workspace_id': workspaceId},
    )
    # Sub projects of every project the caller may read, tagged with projectId, so pickers and
    # filters show only the issue's or the page's project. VI: Sub project của mọi dự án người gọi
    # VI: đọc được, kèm projectId, để picker và bộ lọc chỉ hiện của dự án tương ứng.
    sub_projects = await db.execute(issue_options_select_sub_project_labels_sql(project_read_scope), params)
    # Milestones of the same readable projects, tagged with projectId the same way.
    # VI: Milestone của cùng các dự án đọc được, cũng kèm projectId.
    milestones = await db.execute(issue_options_select_milestones_sql(project_read_scope), params)
    return {'data': {
        'statuses': [{'id': row['id'], 'name': row['name'], 'category': row['category'], 'color': row['color'], 'position': row['position']} for row in statuses.mappings().all()],
        'projects': [{'id': row['id'], 'name': row['name'], 'identifier': row['identifier'], 'status': row['status'], 'priority': row['priority'], 'health': row['health'], 'startDate': row['start_date'], 'targetDate': row['target_date'], 'leadId': row['lead_id'], 'teamId': row['team_id']} for row in projects.mappings().all()],
        'members': [{'id': row['id'], 'name': row['name'], 'email': row['email'], 'avatarUrl': row['avatar_url'], 'lastSeenAt': row['last_seen_at'], 'isOnline': bool(row['last_seen_at'] and row['last_seen_at'] >= utcnow() - timedelta(minutes=2)), 'teamRoles': row['team_roles']} for row in members.mappings().all()],
        'labels': [dict(row) for row in labels.mappings().all()],
        'subProjectLabels': [{'id': row['id'], 'projectId': row['project_id'], 'name': row['name'], 'color': row['color'], 'archivedAt': row['archived_at']} for row in sub_projects.mappings().all()],
        'milestones': [{'id': row['id'], 'projectId': row['project_id'], 'title': row['title'], 'targetDate': row['target_date'], 'completedAt': row['completed_at']} for row in milestones.mappings().all()],
        'cycles': [{'id': row['id'], 'teamId': row['team_id'], 'name': row['name'], 'status': row['status'], 'startDate': row['start_date'], 'endDate': row['end_date']} for row in cycles.mappings().all()],
        'releases': [{'id': row['id'], 'name': row['name'], 'version': row['version'], 'status': row['status'], 'targetDate': row['target_date']} for row in releases.mappings().all()],
    }}


# Public read contract: this is intentionally limited to the data already
# consumed by the web issue-list adapter. Every other Issue route stays on the
# legacy facade or under /_native until it has comparable contract coverage.
# VI: Contract đọc public chỉ gồm dữ liệu mà adapter danh sách issue trên web
# đang dùng. Các route Issue khác ở lại facade cũ hoặc dưới /_native cho đến
# khi có độ phủ contract tương đương.
@public_router.get('/bug-report')
async def bug_report(workspaceId: str = Query(min_length=1), teamId: str | None = None,
    projectId: str | None = None, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict:
    from .bug_reports import report
    return {'data': await report(db, workspaceId, user['id'], teamId, projectId)}


@public_router.get('/options')
async def public_issue_options(
    workspaceId: str = Query(min_length=1),
    teamId: str | None = None,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
    noTeam: bool = False,
    allProjects: bool = False,
) -> dict[str, dict[str, list[dict[str, Any]]]]:
    return await issue_options(workspaceId, teamId, user, db, noTeam, allProjects)


@router.post('')
async def create_issue(
    payload: CreateIssueInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    from ...db.mutations import commit_mutation
    from .issues import create_issue as operation

    return await commit_mutation(db, lambda: operation(payload=payload, user=user, db=db))


@public_router.post('')
async def public_create_issue(
    payload: CreateIssueInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    """Audited create contract for the web Create Issue dialog.

    VI: Contract tạo issue đã kiểm tra, dùng cho hộp thoại Create Issue trên web.
    """
    return await create_issue(payload, user, db)




@router.get('/templates')
@public_router.get('/templates')
async def list_issue_templates(
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await workspace_access(db, workspaceId, user['id'])
    result = await db.execute(
        LIST_ISSUE_TEMPLATES_SELECT_ISSUE_TEMPLATES,
        {'workspace_id': workspaceId},
    )
    return {'data': [_template(row) for row in result.mappings().all()]}


@router.post('/templates')
@public_router.post('/templates')
async def create_issue_template(
    payload: CreateIssueTemplateInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await manager(db, payload.workspaceId, user['id'])
    values = payload.model_dump()
    await _validate_template_references(db, payload.workspaceId, values)
    template_id, now = cuid(), utcnow()
    await db.execute(
        CREATE_ISSUE_TEMPLATE_INSERT_ISSUE_TEMPLATES,
        {
            'id': template_id, 'workspace_id': payload.workspaceId,
            'name': payload.name.strip(), 'description': values.get('description'),
            'title': payload.title.strip(), 'issue_description': values.get('issueDescription'),
            'status_id': values.get('statusId'), 'priority': values['priority'],
            'project_id': values.get('projectId'), 'assignee_id': values.get('assigneeId'),
            'label_ids': values.get('labelIds') or [], 'created_by': user['id'], 'now': now,
        },
    )
    await db.commit()
    return {'data': _template(await _template_row(db, template_id, payload.workspaceId))}


@router.patch('/templates/{template_id}')
@public_router.patch('/templates/{template_id}')
async def update_issue_template(
    template_id: str,
    payload: UpdateIssueTemplateInput,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await manager(db, workspaceId, user['id'])
    if not await _template_row(db, template_id, workspaceId):
        raise ApiError(404, 'Issue template not found.', 'Not Found')
    values = payload.model_dump(exclude_unset=True)
    await _validate_template_references(db, workspaceId, values)
    columns = {'name': 'name', 'description': 'description', 'title': 'title', 'issueDescription': 'issue_description', 'statusId': 'status_id', 'priority': 'priority', 'projectId': 'project_id', 'assigneeId': 'assignee_id', 'labelIds': 'label_ids'}
    sets, params = [], {'template_id': template_id, 'workspace_id': workspaceId, 'now': utcnow()}
    for field, column in columns.items():
        if field in values:
            params[field] = values[field].strip() if field in {'name', 'title'} and values[field] else values[field]
            sets.append(f'{column} = :{field}')
    if sets:
        await db.execute(update_issue_template_update_issue_templates_sql(sets), params)
        await db.commit()
    return {'data': _template(await _template_row(db, template_id, workspaceId))}


@router.delete('/templates/{template_id}')
@public_router.delete('/templates/{template_id}')
async def delete_issue_template(
    template_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await manager(db, workspaceId, user['id'])
    result = await db.execute(DELETE_ISSUE_TEMPLATE_DELETE_ISSUE_TEMPLATES, {'template_id': template_id, 'workspace_id': workspaceId})
    if result.scalar_one_or_none() is None:
        raise ApiError(404, 'Issue template not found.', 'Not Found')
    await db.commit()
    return {'data': {'id': template_id, 'deleted': True}}


# Upper bound on sub-issue tree depth. The parent-cycle trigger makes deeper trees unreachable in
# practice; the bound only stops a recursive query on rows written before that trigger existed.
# VI: Giới hạn độ sâu cây sub-issue. Trigger chặn chu trình khiến cây sâu hơn gần như không có; giới
# VI: hạn này chỉ để truy vấn đệ quy dừng với dữ liệu ghi trước khi có trigger.
SUB_ISSUE_MAX_DEPTH = 50


async def _descendant_ids(db: AsyncSession, workspace_id: str, team_id: str | None, issue_id: str) -> list[str]:
    """Ids of every active descendant of an issue in the same team, parents before children.
    An archived issue hides its whole branch, matching what the sub-issue tree shows.
    VI: Id của mọi hậu duệ chưa archive cùng team của một issue, cha đứng trước con. Issue đã
    VI: archive ẩn cả nhánh của nó, khớp với những gì cây sub-issue hiển thị.
    """
    result = await db.execute(
        DESCENDANT_IDS_SELECT_ISSUES,
        {'workspace_id': workspace_id, 'team_id': team_id, 'issue_id': issue_id, 'max_depth': SUB_ISSUE_MAX_DEPTH},
    )
    return list(result.scalars().all())


@router.get('/{issue_id}/sub-issues')
@public_router.get('/{issue_id}/sub-issues')
async def list_sub_issues(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
    descendants: Annotated[bool, Query()] = False,
) -> dict[str, list[dict[str, Any]]]:
    """Direct children of an issue, or with `descendants=true` every level of its sub-issue tree.
    Each row carries `parentIssueId` so the client can rebuild the tree, plus the status, assignee,
    dates and version the tree rows and the sub-issue timeline show and edit.
    VI: Con trực tiếp của issue, hoặc mọi cấp của cây sub-issue khi `descendants=true`. Mỗi dòng
    VI: có `parentIssueId` để client dựng lại cây, cùng trạng thái, assignee, các ngày và version
    VI: mà các hàng của cây và timeline sub-issue hiển thị và cho sửa.
    """
    parent = await issue_row(db, issue_id, workspaceId, user['id'])
    if descendants:
        ids = await _descendant_ids(db, workspaceId, parent['teamId'], parent['id'])
    else:
        ids = list((await db.execute(
            LIST_SUB_ISSUES_SELECT_ISSUES_2,
            {'workspace_id': workspaceId, 'team_id': parent['teamId'], 'parent_issue_id': parent['id']},
        )).scalars().all())
    result = await db.execute(
        LIST_SUB_ISSUES_SELECT_ISSUES,
        {'ids': ids},
    )
    return {'data': [
        {
            'id': row['id'],
            'identifier': row['identifier'],
            'title': row['title'],
            'parentIssueId': row['parent_issue_id'],
            'manualOrder': str(row['manual_order']),
            'dueDate': row['due_date'],
            'startDate': row['start_date'],
            'targetDate': row['target_date'],
            'createdAt': row['created_at'],
            'version': row['version'],
            'priority': row['priority'],
            'issueType': row['issue_type'],
            'status': {
                'id': row['status_id'],
                'name': row['status_name'],
                'color': row['status_color'],
                'category': row['status_category'],
            },
            'assignee': {
                'id': row['assignee_id'],
                'name': row['assignee_name'],
                'avatarUrl': row['assignee_avatar_url'],
            } if row['assignee_id'] else None,
        }
        for row in result.mappings().all()
    ]}


@router.get('/{issue_id}/relations')
@public_router.get('/{issue_id}/relations')
async def list_issue_relations(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    result = await db.execute(
        LIST_ISSUE_RELATIONS_SELECT_ISSUE_RELATIONS,
        {'issue_id': issue_id, 'workspace_id': workspaceId},
    )
    data: list[dict[str, Any]] = []
    for relation in result.mappings().all():
        other_id = relation['related_issue_id'] if relation['issue_id'] == issue_id else relation['issue_id']
        try:
            related = await _relation_summary(db, other_id, workspaceId, user['id'])
        except ApiError as error:
            if error.status_code == 404:
                continue
            raise
        data.append({
            **related,
            'relationKind': _relation_kind(relation['type'], relation['issue_id'], issue_id),
        })
    return {'data': data}




@router.post('/{issue_id}/relations')
@public_router.post('/{issue_id}/relations')
async def add_issue_relation(
    issue_id: str,
    payload: IssueRelationInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    return {'data': await _add_issue_relation(
        db, issue_id, payload.workspaceId, payload.relatedIssueId, payload.type, user['id']
    )}


@router.patch('/{issue_id}/relations/{related_issue_id}')
@public_router.patch('/{issue_id}/relations/{related_issue_id}')
async def update_issue_relation(
    issue_id: str,
    related_issue_id: str,
    payload: UpdateIssueRelationInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    return {'data': await _add_issue_relation(
        db, issue_id, payload.workspaceId, related_issue_id, payload.type, user['id']
    )}


@router.delete('/{issue_id}/relations/{related_issue_id}')
@public_router.delete('/{issue_id}/relations/{related_issue_id}')
async def remove_issue_relation(
    issue_id: str,
    related_issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    issue = await issue_row(db, issue_id, workspaceId, user['id'])
    related = await issue_row(db, related_issue_id, workspaceId, user['id'])
    await team_write_role(db, issue['teamId'], user['id'])
    await team_write_role(db, related['teamId'], user['id'])
    result = await db.execute(
        REMOVE_ISSUE_RELATION_DELETE_ISSUE_RELATIONS,
        {
            'workspace_id': workspaceId,
            'issue_id': issue['id'],
            'related_issue_id': related['id'],
        },
    )
    relation = result.mappings().first()
    if not relation:
        raise ApiError(404, 'Issues are not linked.', 'Not Found')
    await _write_activity(db, workspaceId, issue['id'], user['id'], 'issue.unrelated', {
        'relatedIssueId': related['id'],
        'relatedIdentifier': related['identifier'],
        'relationType': relation['type'],
        'relationKind': _relation_kind(relation['type'], relation['issue_id'], issue['id']),
    })
    await _write_activity(db, workspaceId, related['id'], user['id'], 'issue.unrelated', {
        'relatedIssueId': issue['id'],
        'relatedIdentifier': issue['identifier'],
        'relationType': relation['type'],
        'relationKind': _relation_kind(relation['type'], relation['issue_id'], related['id']),
    })
    await db.commit()
    return {'data': {'issueId': issue['id'], 'relatedIssueId': related['id'], 'removed': True}}


@router.post('/{issue_id}/move')
@public_router.post('/{issue_id}/move')
async def move_issue(
    issue_id: str,
    payload: MoveIssueInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    issue = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    from ..sla.synchronization import locked_issue, sync_issue
    from .lifecycle import actor_context
    await locked_issue(db, issue_id)
    await actor_context(db, user['id'])
    issue = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    if issue['teamId'] == payload.teamId:
        if payload.projectId:
            raise ApiError(400, 'The issue is already in this team; change its project instead.', 'Bad Request')
        return {'data': issue}
    # Moving writes to both the source and the target team. VI: Di chuyển ghi vào cả team nguồn lẫn team đích.
    await team_write_role(db, issue['teamId'], user['id'])
    if payload.teamId:
        await team_writer(db, payload.workspaceId, payload.teamId, user['id'])
    target_project = None
    if payload.projectId:
        target_project = (await db.execute(
            move_issue_select_target_project_sql(project_read_scope),
            {'project_id': payload.projectId, 'workspace_id': payload.workspaceId,
             'user_id': user['id'], 'team_id': payload.teamId},
        )).mappings().first()
        if not target_project:
            raise ApiError(404, 'Project not found for the destination team.', 'Not Found')
    from .issue_numbering import allocate_issue_number
    team = await allocate_issue_number(db, payload.workspaceId, payload.teamId)
    status = await db.execute(
        MOVE_ISSUE_SELECT_ISSUE_STATUSES,
        {
            'workspace_id': payload.workspaceId,
            'category': issue['status']['category'],
            'team_id': payload.teamId,
        },
    )
    destination_status = status.mappings().first()
    if not destination_status:
        raise ApiError(404, 'The destination team has no compatible issue status.', 'Not Found')
    project_team_id = None
    if issue['projectId']:
        project_team = await db.execute(
            MOVE_ISSUE_SELECT_PROJECTS, {'project_id': issue['projectId']}
        )
        project_team_id = project_team.scalar_one_or_none()
    now = utcnow()
    clear_project = bool(project_team_id and project_team_id != team['id'])
    # A requested project replaces the old one; otherwise the issue keeps a project that still
    # fits the destination team. VI: Dự án được yêu cầu thay dự án cũ; nếu không, issue giữ dự án
    # VI: còn hợp với team đích.
    project_id = target_project['id'] if target_project else (None if clear_project else issue['projectId'])
    project_changed = project_id != issue['projectId']
    # Leaving the project also leaves its sub projects. VI: Rời dự án thì cũng rời sub project của nó.
    if project_changed:
        await db.execute(REPLACE_SUB_PROJECTS_DELETE_ISSUE_SUB_PROJECT_LABELS, {'issue_id': issue_id})
    await db.execute(MOVE_ISSUE_DELETE_ISSUE_CYCLES, {'issue_id': issue_id})
    await db.execute(
        MOVE_ISSUE_UPDATE_ISSUES,
        {'issue_id': issue_id, 'now': now},
    )
    await db.execute(
        MOVE_ISSUE_UPDATE_ISSUES_2,
        {
            'team_id': team['id'],
            'status_id': destination_status['id'],
            'identifier': team['issue_identifier'],
            'number': team['issue_sequence'],
            'project_id': project_id,
            'project_changed': project_changed,
            'now': now,
            'issue_id': issue_id,
            'workspace_id': payload.workspaceId,
        },
    )
    await _write_activity(db, payload.workspaceId, issue_id, user['id'], 'issue.moved', {
        'fromTeamId': issue['teamId'],
        'toTeamId': team['id'],
        'identifier': team['issue_identifier'],
    })
    if target_project and project_changed:
        await _write_activity(db, payload.workspaceId, issue_id, user['id'], 'issue.updated', {
            'fields': ['projectId'],
            'changes': [{'field': 'Project', 'change': _transition(
                issue['project']['name'] if issue.get('project') else None, target_project['name'],
            )}],
        })
    await sync_issue(db, issue_id)
    await db.commit()
    return {'data': await issue_row(db, issue_id, payload.workspaceId, user['id'])}


@router.post('/{issue_id}/classification')
@public_router.post('/{issue_id}/classification')
async def classify_issue(
    issue_id: str,
    payload: ClassifyIssueInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    issue = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    from ..sla.synchronization import locked_issue, sync_issue
    from .lifecycle import actor_context
    await locked_issue(db, issue_id)
    await actor_context(db, user['id'])
    issue = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    await team_write_role(db, issue['teamId'], user['id'])
    duplicate_of_id: str | None = None
    duplicate_identifier: str | None = None
    if payload.resolution == 'DUPLICATE':
        identifier = (payload.duplicateOfIdentifier or '').strip().upper()
        if not identifier:
            raise ApiError(400, 'A duplicate issue identifier is required.', 'Bad Request')
        target = await db.execute(
            CLASSIFY_ISSUE_SELECT_ISSUES,
            {'workspace_id': payload.workspaceId, 'identifier': identifier},
        )
        duplicate_of_id = target.scalar_one_or_none()
        if not duplicate_of_id:
            raise ApiError(404, 'Duplicate target issue not found.', 'Not Found')
        if duplicate_of_id == issue['id']:
            raise ApiError(400, 'An issue cannot be a duplicate of itself.', 'Bad Request')
        duplicate = await issue_row(db, duplicate_of_id, payload.workspaceId, user['id'])
        duplicate_identifier = duplicate['identifier']
    canceled_status = await db.execute(
        CLASSIFY_ISSUE_SELECT_ISSUE_STATUSES,
        {'workspace_id': payload.workspaceId, 'team_id': issue['teamId']},
    )
    status_id = canceled_status.scalar_one_or_none()
    if not status_id:
        raise ApiError(404, 'No canceled status is configured for this team.', 'Not Found')
    now = utcnow()
    await db.execute(
        CLASSIFY_ISSUE_UPDATE_ISSUES,
        {
            'resolution': payload.resolution,
            'duplicate_of_id': duplicate_of_id,
            'status_id': status_id,
            'now': now,
            'issue_id': issue['id'],
            'workspace_id': payload.workspaceId,
        },
    )
    await _write_activity(db, payload.workspaceId, issue['id'], user['id'], 'issue.classified', {
        'resolution': payload.resolution,
        'duplicateOfId': duplicate_of_id,
        'duplicateIdentifier': duplicate_identifier,
    })
    await sync_issue(db, issue_id)
    await db.commit()
    return {'data': await issue_row(db, issue_id, payload.workspaceId, user['id'])}


@router.post('/{issue_id}/convert-to-comment')
@public_router.post('/{issue_id}/convert-to-comment')
async def convert_issue_to_comment(
    issue_id: str,
    payload: ConvertIssueToCommentInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    source = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    from ..sla.synchronization import locked_issue, sync_issue
    from .lifecycle import actor_context
    await locked_issue(db, issue_id)
    await actor_context(db, user['id'])
    source = await issue_row(db, issue_id, payload.workspaceId, user['id'])
    await team_write_role(db, source['teamId'], user['id'])
    target_id = await db.execute(
        CONVERT_ISSUE_TO_COMMENT_SELECT_ISSUES,
        {'workspace_id': payload.workspaceId, 'identifier': payload.targetIdentifier.strip().upper()},
    )
    target_issue_id = target_id.scalar_one_or_none()
    if not target_issue_id:
        raise ApiError(404, 'Target issue not found.', 'Not Found')
    if target_issue_id == source['id']:
        raise ApiError(400, 'An issue cannot be converted into its own comment.', 'Bad Request')
    target = await issue_row(db, target_issue_id, payload.workspaceId, user['id'])
    actor = await db.execute(CONVERT_ISSUE_TO_COMMENT_SELECT_USERS, {'user_id': user['id']})
    actor_row = actor.mappings().one()
    content = '\n\n'.join(filter(None, [f"**{source['identifier']}: {source['title']}**", (source['description'] or '').strip()]))
    body = {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': content}]}]}
    comment_id, now = cuid(), utcnow()
    await db.execute(
        CONVERT_ISSUE_TO_COMMENT_INSERT_COMMENTS,
        {'id': comment_id, 'issue_id': target['id'], 'author_id': user['id'], 'content': content, 'body': json.dumps(body), 'now': now},
    )
    await _write_activity(db, payload.workspaceId, target['id'], user['id'], 'comment.created', {
        'commentId': comment_id, 'convertedFromIssueId': source['id'], 'convertedFromIdentifier': source['identifier'],
    })
    await _write_activity(db, payload.workspaceId, source['id'], user['id'], 'issue.converted_to_comment', {
        'commentId': comment_id, 'targetIssueId': target['id'], 'targetIdentifier': target['identifier'],
    })
    await db.execute(CONVERT_ISSUE_TO_COMMENT_UPDATE_ISSUES, {'issue_id': source['id'], 'now': now})
    await sync_issue(db, issue_id)
    await db.commit()
    return {'data': {
        'comment': {'id': comment_id, 'issueId': target['id'], 'authorId': user['id'], 'content': content, 'body': body, 'createdAt': now, 'updatedAt': now, 'deletedAt': None, 'author': {'id': actor_row['id'], 'name': actor_row['name'], 'avatarUrl': actor_row['avatar_url']}},
        'sourceIssueId': source['id'], 'targetIssueId': target['id'], 'targetIdentifier': target['identifier'],
    }}


@router.post('/{issue_id}/reminder')
@public_router.post('/{issue_id}/reminder')
async def set_issue_reminder(
    issue_id: str,
    payload: IssueReminderInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, payload.workspaceId, user['id'])
    remind_at = (
        payload.remindAt.astimezone(UTC).replace(tzinfo=None)
        if payload.remindAt.tzinfo
        else payload.remindAt
    )
    now = utcnow()
    if remind_at <= now:
        raise ApiError(400, 'Reminder time must be in the future.', 'Bad Request')
    if remind_at > now + timedelta(days=366):
        raise ApiError(400, 'Reminder time may not be more than one year away.', 'Bad Request')
    result = await db.execute(
        SET_ISSUE_REMINDER_INSERT_ISSUE_REMINDERS,
        {'id': cuid(), 'issue_id': issue_id, 'user_id': user['id'], 'remind_at': remind_at, 'now': now},
    )
    reminder = result.mappings().one()
    await db.commit()
    return {'data': {'id': reminder['id'], 'issueId': reminder['issue_id'], 'userId': reminder['user_id'], 'remindAt': reminder['remind_at'], 'deliveredAt': reminder['delivered_at'], 'createdAt': reminder['created_at'], 'updatedAt': reminder['updated_at']}}


@router.delete('/{issue_id}/reminder')
@public_router.delete('/{issue_id}/reminder')
async def cancel_issue_reminder(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(CANCEL_ISSUE_REMINDER_DELETE_ISSUE_REMINDERS, {'issue_id': issue_id, 'user_id': user['id']})
    await db.commit()
    return {'data': {'issueId': issue_id, 'reminder': None}}


@router.get('/{issue_id}')
async def get_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await workspace_access(db, workspaceId, user['id'])
    return {'data': await issue_row(db, issue_id, workspaceId, user['id'])}










@router.post('/reschedule')
@public_router.post('/reschedule')
async def reschedule_issues(
    payload: RescheduleIssuesInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, list[str]]]:
    """Moves the dates of several issues at once, as the Timeline does for a chain of blocked work.
    Each item is an ordinary issue update (permissions, version check, date rules, activity) and all
    of them share one transaction: one refusal leaves every issue as it was.
    VI: Dời ngày nhiều issue cùng lúc, như Timeline làm với một chuỗi việc bị chặn. Mỗi item là một
    VI: lần sửa issue bình thường (quyền, version, quy tắc ngày, activity) và tất cả chung một
    VI: transaction: chỉ một item bị từ chối thì không issue nào đổi.
    """
    from ...db.mutations import commit_mutation
    from .issues import update_issue as operation

    # Locked in id order, so two overlapping batches cannot deadlock.
    # VI: Khoá theo thứ tự id để hai lô trùng nhau không deadlock.
    items = sorted(payload.items, key=lambda item: item.id)

    async def apply() -> dict[str, dict[str, list[str]]]:
        for item in items:
            changes = UpdateIssueInput(**item.model_dump(exclude={'id'}, exclude_none=True))
            await operation(issue_id=item.id, payload=changes, workspaceId=payload.workspaceId, user=user, db=db)
        return {'data': {'ids': [item.id for item in items]}}

    return await commit_mutation(db, apply)


@router.patch('/{issue_id}')
async def update_issue(
    issue_id: str,
    payload: UpdateIssueInput,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    from ...db.mutations import commit_mutation
    from .issues import update_issue as operation

    return await commit_mutation(db, lambda: operation(issue_id=issue_id, payload=payload, workspaceId=workspaceId, user=user, db=db))


@router.delete('/{issue_id}')
async def archive_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
    includeSubIssues: Annotated[bool, Query()] = False,
) -> dict[str, dict[str, Any]]:
    """Archives an issue; with `includeSubIssues=true` also every active descendant in the same
    team, in one transaction with an `issue.archived` activity per issue. Without the flag the
    children stay active and become roots wherever the parent is no longer shown.
    VI: Archive một issue; khi `includeSubIssues=true` archive luôn mọi hậu duệ chưa archive cùng
    VI: team trong cùng transaction, mỗi issue có activity `issue.archived`. Không có cờ thì các
    VI: con vẫn hoạt động và thành gốc ở nơi không còn hiển thị cha.
    """
    issue = await issue_row(db, issue_id, workspaceId, user['id'])
    from ..sla.synchronization import locked_issue, sync_issue
    from .lifecycle import actor_context
    await locked_issue(db, issue_id)
    await actor_context(db, user['id'])
    await issue_row(db, issue_id, workspaceId, user['id'])
    await team_write_role(db, issue['teamId'], user['id'])
    archived_ids = [issue_id]
    if includeSubIssues:
        descendant_ids = await _descendant_ids(db, workspaceId, issue['teamId'], issue_id)
        for descendant_id in descendant_ids:
            await locked_issue(db, descendant_id)
        archived_ids += descendant_ids
    now = utcnow()
    await db.execute(
        ARCHIVE_ISSUE_UPDATE_ISSUES,
        {'ids': archived_ids, 'workspace_id': workspaceId, 'now': now},
    )
    for archived_id in archived_ids:
        await _write_activity(db, workspaceId, archived_id, user['id'], 'issue.archived', {})
        await sync_issue(db, archived_id)
    await db.commit()
    return {'data': {'id': issue_id, 'archivedAt': now, 'archivedIds': archived_ids}}


@public_router.get('/c{issue_suffix}')
async def public_get_issue(
    issue_suffix: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    return await get_issue(f'c{issue_suffix}', workspaceId, user, db)


@public_router.patch('/c{issue_suffix}')
async def public_update_issue(
    issue_suffix: str,
    payload: UpdateIssueInput,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    return await update_issue(f'c{issue_suffix}', payload, workspaceId, user, db)


@public_router.delete('/c{issue_suffix}')
async def public_archive_issue(
    issue_suffix: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
    includeSubIssues: Annotated[bool, Query()] = False,
) -> dict[str, dict[str, Any]]:
    return await archive_issue(f'c{issue_suffix}', workspaceId, user, db, includeSubIssues)


@router.post('/{issue_id}/subscribers/me')
@public_router.post('/{issue_id}/subscribers/me')
async def subscribe_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(
        SUBSCRIBE_ISSUE_INSERT_ISSUE_SUBSCRIPTIONS,
        {'issue_id': issue_id, 'user_id': user['id']},
    )
    await db.commit()
    return {'data': {'issueId': issue_id, 'userId': user['id'], 'subscribed': True}}


@router.delete('/{issue_id}/subscribers/me')
@public_router.delete('/{issue_id}/subscribers/me')
async def unsubscribe_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(
        UNSUBSCRIBE_ISSUE_DELETE_ISSUE_SUBSCRIPTIONS,
        {'issue_id': issue_id, 'user_id': user['id']},
    )
    await db.commit()
    return {'data': {'ok': True}}


@router.post('/{issue_id}/favorite')
@public_router.post('/{issue_id}/favorite')
async def favorite_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(
        FAVORITE_ISSUE_INSERT_ISSUE_FAVORITES,
        {'issue_id': issue_id, 'user_id': user['id']},
    )
    await db.commit()
    return {'data': {'issueId': issue_id, 'userId': user['id'], 'favorited': True}}


@router.delete('/{issue_id}/favorite')
@public_router.delete('/{issue_id}/favorite')
async def unfavorite_issue(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, dict[str, Any]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(
        UNFAVORITE_ISSUE_DELETE_ISSUE_FAVORITES,
        {'issue_id': issue_id, 'user_id': user['id']},
    )
    await db.commit()
    return {'data': {'ok': True}}


async def _issue_reactions(db: AsyncSession, issue_id: str, user_id: str) -> list[dict[str, Any]]:
    result = await db.execute(
        ISSUE_REACTIONS_SELECT_ISSUE_REACTIONS,
        {'issue_id': issue_id, 'user_id': user_id},
    )
    return [{'emoji': row['emoji'], 'count': row['count'], 'reacted': row['reacted']} for row in result.mappings().all()]


@router.get('/{issue_id}/reactions')
@public_router.get('/{issue_id}/reactions')
async def issue_reactions(
    issue_id: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    return {'data': await _issue_reactions(db, issue_id, user['id'])}


@router.post('/{issue_id}/reactions/toggle')
@public_router.post('/{issue_id}/reactions/toggle')
async def toggle_issue_reaction(  # noqa: D401 - kept for existing API clients
    issue_id: str,
    payload: IssueReactionInput,
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await issue_row(db, issue_id, payload.workspaceId, user['id'])
    emoji = payload.emoji.strip()
    deleted = await db.execute(
        TOGGLE_ISSUE_REACTION_DELETE_ISSUE_REACTIONS,
        {'issue_id': issue_id, 'user_id': user['id'], 'emoji': emoji},
    )
    if deleted.scalar_one_or_none() is None:
        await db.execute(
            TOGGLE_ISSUE_REACTION_INSERT_ISSUE_REACTIONS,
            {'issue_id': issue_id, 'user_id': user['id'], 'emoji': emoji},
        )
    await db.commit()
    return {'data': await _issue_reactions(db, issue_id, user['id'])}


@router.post('/{issue_id}/reactions/{emoji}')
@public_router.post('/{issue_id}/reactions/{emoji}')
async def add_issue_reaction(
    issue_id: str,
    emoji: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    """Add one emoji for the signed-in user; reacting twice is not an error."""

    await issue_row(db, issue_id, workspaceId, user['id'])
    value = emoji.strip()
    if not value:
        raise ApiError(400, 'emoji must not be empty', 'Bad Request')
    await db.execute(
        ADD_ISSUE_REACTION_INSERT_ISSUE_REACTIONS,
        {'issue_id': issue_id, 'user_id': user['id'], 'emoji': value},
    )
    await db.commit()
    return {'data': await _issue_reactions(db, issue_id, user['id'])}


@router.delete('/{issue_id}/reactions/{emoji}')
@public_router.delete('/{issue_id}/reactions/{emoji}')
async def remove_issue_reaction(
    issue_id: str,
    emoji: str,
    workspaceId: str = Query(min_length=1),
    user: Any = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[dict[str, Any]]]:
    await issue_row(db, issue_id, workspaceId, user['id'])
    await db.execute(
        REMOVE_ISSUE_REACTION_DELETE_ISSUE_REACTIONS,
        {'issue_id': issue_id, 'user_id': user['id'], 'emoji': emoji.strip()},
    )
    await db.commit()
    return {'data': await _issue_reactions(db, issue_id, user['id'])}
