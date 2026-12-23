from __future__ import annotations

import json
from datetime import datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlparse

from fastapi import Depends, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...core.clock import utcnow
from ...core.dates import parse_date
from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...core.slugs import url_slug
from ...core.utc_responses import UtcAPIRouter as APIRouter
from ...db.session import get_session
from ...services.notification_events import (
    create_notification_batch,
    project_recipient_ids,
    publish_notification_batches,
)
from ..access.projects import (
    team_access,
    team_write_role,
    team_writer,
    workspace_access,
    workspace_manager,
)
from ..identity.auth import current_user
from ..teams.api import team_record
from .commands import (
    CREATE_CUSTOM_FIELD_INSERT_PROJECT_CUSTOM_FIELDS,
    CREATE_MILESTONE_INSERT_PROJECT_MILESTONES,
    CREATE_PROJECT_INSERT_ACTIVITIES,
    CREATE_PROJECT_INSERT_PROJECTS,
    CREATE_PROJECT_LABEL_INSERT_PROJECT_LABELS,
    CREATE_PROJECT_STATUS_INSERT_PROJECT_STATUSES,
    CREATE_PROJECT_TEMPLATE_INSERT_PROJECT_TEMPLATES,
    CREATE_RESOURCE_INSERT_ACTIVITIES,
    CREATE_RESOURCE_INSERT_PROJECT_RESOURCES,
    CREATE_SUB_PROJECT_LABEL_INSERT_SUB_PROJECT_LABELS,
    CREATE_UPDATE_INSERT_ACTIVITIES,
    CREATE_UPDATE_INSERT_PROJECT_SUBSCRIPTIONS,
    CREATE_UPDATE_INSERT_PROJECT_UPDATES,
    CREATE_UPDATE_UPDATE_PROJECTS,
    DELETE_CUSTOM_FIELD_DELETE_PROJECT_CUSTOM_FIELDS,
    DELETE_PROJECT_DELETE_DOCUMENT_FOLDERS,
    DELETE_PROJECT_DELETE_PROJECTS,
    DELETE_PROJECT_INSERT_AUDIT_LOGS,
    DELETE_PROJECT_LABEL_DELETE_PROJECT_LABELS,
    DELETE_PROJECT_STATUS_DELETE_PROJECT_STATUSES,
    DELETE_PROJECT_TEMPLATE_DELETE_PROJECT_TEMPLATES,
    DELETE_PROJECT_UPDATE_ISSUE_TEMPLATES,
    ENSURE_DEFAULT_PROJECT_STATUSES_INSERT_PROJECT_STATUSES,
    FAVORITE_INSERT_PROJECT_FAVORITES,
    REMOVE_MILESTONE_DELETE_PROJECT_MILESTONES,
    REMOVE_SUB_PROJECT_LABEL_DELETE_SUB_PROJECT_LABELS,
    SUBSCRIBE_INSERT_PROJECT_SUBSCRIPTIONS,
    UNFAVORITE_DELETE_PROJECT_FAVORITES,
    UNSUBSCRIBE_DELETE_PROJECT_SUBSCRIPTIONS,
    UPDATE_CUSTOM_FIELD_DELETE_PROJECT_CUSTOM_FIELD_VALUES,
    UPDATE_MEMBERS_DELETE_PROJECT_MEMBERS,
    UPDATE_MEMBERS_INSERT_ACTIVITIES,
    UPDATE_MEMBERS_INSERT_PROJECT_MEMBERS,
    UPDATE_PROJECT_CUSTOM_FIELD_INSERT_ACTIVITIES,
    UPDATE_PROJECT_CUSTOM_FIELD_INSERT_PROJECT_CUSTOM_FIELD_VALUES,
    UPDATE_PROJECT_DELETE_PROJECT_LABEL_LINKS,
    UPDATE_PROJECT_INSERT_ACTIVITIES,
    UPDATE_PROJECT_INSERT_PROJECT_LABEL_LINKS,
    UPDATE_PROJECT_STATUS_UPDATE_PROJECTS,
    update_custom_field_update_project_custom_fields_sql,
    update_milestone_update_project_milestones_sql,
    update_project_label_update_project_labels_sql,
    update_project_status_update_project_statuses_sql,
    update_project_template_update_project_templates_sql,
    update_project_update_projects_sql,
    update_sub_project_label_update_sub_project_labels_sql,
)
from .queries import (
    ACTIVITY_SELECT_ACTIVITIES,
    CREATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS,
    CREATE_MILESTONE_SELECT_PROJECT_MILESTONES,
    CREATE_PROJECT_LABEL_SELECT_PROJECT_LABELS,
    CREATE_PROJECT_SELECT_PROJECT_TEMPLATES,
    CREATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES,
    CREATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES,
    DELETE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS,
    DELETE_PROJECT_LABEL_SELECT_PROJECT_LABELS,
    DELETE_PROJECT_SELECT_CONTENT,
    DELETE_PROJECT_SELECT_PROJECTS,
    DELETE_PROJECT_SELECT_WORKSPACES,
    DELETE_PROJECT_STATUS_SELECT_PROJECT_STATUSES,
    DELETE_PROJECT_STATUS_SELECT_PROJECTS,
    DELETE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES,
    FAVORITE_SELECT_PROJECT_FAVORITES,
    LIST_CUSTOM_FIELDS_SELECT_PROJECT_CUSTOM_FIELDS,
    LIST_MILESTONES_SELECT_PROJECT_MILESTONES,
    LIST_PROJECT_LABELS_SELECT_PROJECT_LABELS,
    LIST_PROJECT_TEMPLATES_SELECT_PROJECT_TEMPLATES,
    LIST_SUB_PROJECT_LABELS_SELECT_SUB_PROJECT_LABELS,
    MEMBERS_SELECT_PROJECT_MEMBERS,
    PROJECT_CUSTOM_FIELDS_SELECT_PROJECT_CUSTOM_FIELDS,
    PROJECT_ISSUE_ROWS_SELECT_BLOCKERS,
    PROJECT_ISSUE_ROWS_SELECT_ISSUE_CYCLES,
    PROJECT_ISSUE_ROWS_SELECT_ISSUE_LABELS,
    PROJECT_ISSUE_ROWS_SELECT_ISSUES,
    PROJECT_ISSUE_ROWS_SELECT_SUB_PROJECT_LABELS,
    PROJECT_SELECT_INITIATIVE_PROJECTS,
    PROJECT_SELECT_ISSUES,
    PROJECT_SELECT_ISSUES_2,
    PROJECT_SELECT_PROJECT_LABEL_LINKS,
    PROJECT_SELECT_PROJECT_RESOURCES,
    PROJECT_SELECT_TEAMS,
    PROJECT_STATUSES_SELECT_PROJECT_STATUSES,
    RESOLVE_PROJECT_SELECT_PROJECTS,
    SUB_PROJECT_LABEL_NAME_TAKEN_SELECT_SUB_PROJECT_LABELS,
    SUB_PROJECT_LABEL_SELECT_SUB_PROJECT_LABELS,
    SUBSCRIBE_SELECT_PROJECT_SUBSCRIPTIONS,
    SUBSCRIPTION_SELECT_PROJECT_SUBSCRIPTIONS,
    UPDATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS,
    UPDATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS_2,
    UPDATE_MEMBERS_SELECT_WORKSPACE_MEMBERS,
    UPDATE_MILESTONE_SELECT_PROJECT_MILESTONES,
    UPDATE_MILESTONE_SELECT_PROJECT_MILESTONES_2,
    UPDATE_PROJECT_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS,
    UPDATE_PROJECT_LABEL_SELECT_PROJECT_LABELS,
    UPDATE_PROJECT_LABEL_SELECT_PROJECT_LABELS_2,
    UPDATE_PROJECT_SELECT_PROJECT_LABELS,
    UPDATE_PROJECT_SELECT_PROJECT_STATUSES,
    UPDATE_PROJECT_SELECT_WORKSPACE_MEMBERS,
    UPDATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES,
    UPDATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES_2,
    UPDATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES,
    UPDATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES_2,
)

# This router is deliberately private until the complete Projects contract is
# ported. It lets us exercise real Python/database behavior without switching
# any web screen away from the stable legacy facade mid-migration.
# VI: Router này cố ý để riêng cho đến khi contract Projects được chuyển đủ. Nó
# cho phép chạy hành vi Python/database thật mà không chuyển màn web nào khỏi
# facade cũ ổn định khi đang chuyển đổi dở dang.
router = APIRouter(prefix='/api/v1/_native/projects', tags=['native-projects'])
# The public router intentionally exposes only the Project paths that have
# completed a Python contract audit. All other Project paths continue through
# the facade, so the web UI never observes a partial migration.
# VI: Public router chỉ mở các đường dẫn Project đã qua kiểm tra contract Python.
# Các đường dẫn khác vẫn đi qua facade nên giao diện web không thấy trạng thái
# chuyển đổi dở dang.
public_router = APIRouter(prefix='/api/v1/projects', tags=['projects'])
ProjectType = Literal['GENERAL', 'PRODUCT', 'MARKETING', 'OPERATIONS', 'EVENT', 'CLIENT', 'RESEARCH', 'CUSTOM']
ProjectCustomFieldType = Literal['TEXT', 'NUMBER', 'DATE', 'SELECT', 'MULTI_SELECT', 'BOOLEAN', 'URL']
ProjectStatusCategory = Literal['backlog', 'planned', 'in-progress', 'completed', 'canceled']

# Keep the persisted Project workflow compatible with the web status
# selector. The UI has this fixed catalog, so presentation does not depend on
# whichever partial status rows happened to exist before migration. The status
# keys are stored in the database and must not change.
# VI: Giữ workflow Project đã lưu tương thích với bộ chọn trạng thái trên web.
# UI dùng danh mục cố định này nên hiển thị không phụ thuộc vào các dòng trạng
# thái lẻ có sẵn trước khi chuyển đổi. Khoá trạng thái được lưu trong database
# nên không được đổi.
DEFAULT_PROJECT_STATUSES = (
    ('in-progress', 'in-progress', '#facc15'),
    ('technical-review', 'in-progress', '#22c55e'),
    ('done', 'completed', '#5e6ad2'),
    ('paused', 'in-progress', '#26b5ce'),
    ('to-do', 'planned', '#99a2b2'),
    ('backlog', 'backlog', '#95a2b3'),
    ('triage', 'backlog', '#f2790f'),
    ('idea', 'backlog', '#5e6ad2'),
    ('product-feedback', 'in-progress', '#f2994a'),
    ('blocked', 'in-progress', '#eb5757'),
    ('shipped', 'completed', '#4cb782'),
    ('canceled', 'canceled', '#95a2b3'),
    ('duplicate', 'canceled', '#95a2b3'),
)


def _project_slug(value: str) -> str:
    """Validates a project URL slug with the shared rules (`app.core.slugs`), without rewriting it.
    VI: Kiểm tra slug URL của dự án theo quy tắc dùng chung (`app.core.slugs`), không tự sửa.
    """
    return url_slug(value)


def _slug_conflict(error: IntegrityError) -> bool:
    return 'slug' in str(getattr(error, 'orig', error))


class CreateProjectInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    templateId: str | None = None
    teamId: str | None = None
    name: str = Field(min_length=2, max_length=120)
    identifier: str = Field(min_length=1, max_length=24)
    # Omitted: derived from the identifier by the database. VI: Bỏ trống: database tạo từ identifier.
    slug: str | None = Field(default=None, max_length=63)
    description: str | None = Field(default=None, max_length=2000)
    type: ProjectType | None = None


class UpdateProjectInput(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    # Emoji or short symbol, same limit as team icons; blank or null restores the default icon.
    # VI: Emoji hoặc ký hiệu ngắn, cùng giới hạn với icon team; rỗng hoặc null trả về icon mặc định.
    icon: str | None = Field(default=None, max_length=16)
    slug: str | None = Field(default=None, max_length=63)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, max_length=32)
    priority: str | None = Field(default=None, max_length=32)
    health: str | None = Field(default=None, max_length=32)
    leadId: str | None = None
    teamId: str | None = None
    startDate: str | None = None
    targetDate: str | None = None
    labelIds: list[str] | None = None
    type: ProjectType | None = None
    # A plain bool so an explicit null fails validation instead of reaching the NOT NULL column.
    # VI: Dùng bool thường để null tường minh bị từ chối ngay, không chạm tới cột NOT NULL.
    serviceDeskEnabled: bool = False


class ProjectMembersInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    userIds: list[str] = Field(max_length=100)


class MilestoneInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    title: str = Field(min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    targetDate: str | None = None
    position: int | None = Field(default=None, ge=0)


class UpdateMilestoneInput(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=2000)
    targetDate: str | None = None
    completed: bool | None = None
    position: int | None = Field(default=None, ge=0)


class SubProjectLabelInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    startDate: str | None = None
    endDate: str | None = None


class UpdateSubProjectLabelInput(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    # Null clears a date. VI: Null xoá ngày.
    startDate: str | None = None
    endDate: str | None = None
    # True archives (kept on issues, no new assignments), false restores. VI: True lưu trữ (giữ trên issue, không gán mới), false khôi phục.
    archived: bool | None = None


class ProjectUpdateInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    body: str = Field(min_length=1, max_length=4000)
    kind: Literal['update', 'comment'] | None = None
    health: Literal['on-track', 'at-risk', 'off-track'] | None = None


class ProjectResourceInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    label: str = Field(min_length=1, max_length=160)
    url: str = Field(min_length=1, max_length=2000)


class CreateProjectCustomFieldInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=80)
    type: ProjectCustomFieldType
    description: str | None = Field(default=None, max_length=500)
    options: list[str] | None = None
    required: bool | None = None
    position: int | None = Field(default=None, ge=0)


class UpdateProjectCustomFieldInput(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    type: ProjectCustomFieldType | None = None
    description: str | None = Field(default=None, max_length=500)
    options: list[str] | None = None
    required: bool | None = None
    position: int | None = Field(default=None, ge=0)


class ProjectCustomFieldValueInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    value: Any = None


class CreateProjectLabelInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    description: str | None = Field(default=None, max_length=500)


class UpdateProjectLabelInput(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    description: str | None = Field(default=None, max_length=500)


class CreateProjectStatusInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=1, max_length=32)
    category: ProjectStatusCategory
    color: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    position: int | None = Field(default=None, ge=0)


class UpdateProjectStatusInput(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=32)
    category: ProjectStatusCategory | None = None
    color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    position: int | None = Field(default=None, ge=0)


class CreateProjectTemplateInput(BaseModel):
    workspaceId: str = Field(min_length=1)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    type: ProjectType | None = None
    config: dict[str, Any] | None = None


class UpdateProjectTemplateInput(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=2000)
    type: ProjectType | None = None
    config: dict[str, Any] | None = None


def _readable(value: Any) -> str:
    """A project property as a person reads it: dates as dates, dashes as spaces."""

    if value is None or value == '':
        return '—'
    if isinstance(value, datetime):
        return value.date().isoformat()
    return str(value).replace('-', ' ').title() if isinstance(value, str) else str(value)






def _custom_field(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'name': row['name'],
        'type': row['type'], 'description': row['description'], 'options': row['options'],
        'required': row['required'], 'position': row['position'], 'createdAt': row['created_at'],
        'updatedAt': row['updated_at'],
    }


def _custom_field_options(field_type: ProjectCustomFieldType, options: list[str] | None) -> list[str] | None:
    if field_type not in {'SELECT', 'MULTI_SELECT'}:
        return None
    normalized = list(dict.fromkeys(option.strip() for option in (options or []) if option.strip()))
    if not normalized:
        raise ApiError(400, 'Select fields require at least one option.', 'Bad Request')
    return normalized


@router.get('/custom-fields')
@public_router.get('/custom-fields')
async def list_custom_fields(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await workspace_access(db, workspaceId, user['id'])
    rows = await db.execute(LIST_CUSTOM_FIELDS_SELECT_PROJECT_CUSTOM_FIELDS, {'workspace_id': workspaceId})
    return {'data': [_custom_field(row) for row in rows.mappings().all()]}


@router.post('/custom-fields')
@public_router.post('/custom-fields')
async def create_custom_field(payload: CreateProjectCustomFieldInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, payload.workspaceId, user['id'])
    now = utcnow()
    field_id = cuid()
    try:
        await db.execute(
            CREATE_CUSTOM_FIELD_INSERT_PROJECT_CUSTOM_FIELDS,
            {
                'id': field_id, 'workspace_id': payload.workspaceId, 'name': payload.name.strip(),
                'type': payload.type, 'description': payload.description.strip() if payload.description else None,
                'options': json.dumps(_custom_field_options(payload.type, payload.options)),
                'required': payload.required or False, 'position': payload.position or 0, 'now': now,
            },
        )
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project property with this name already exists.', 'Conflict') from error
    row = (await db.execute(CREATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS, {'id': field_id})).mappings().one()
    return {'data': _custom_field(row)}


@router.patch('/custom-fields/{field_id}')
@public_router.patch('/custom-fields/{field_id}')
async def update_custom_field(field_id: str, payload: UpdateProjectCustomFieldInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    current = (await db.execute(UPDATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS, {'id': field_id, 'workspace_id': workspaceId})).mappings().first()
    if not current:
        raise ApiError(404, 'Project custom field not found.', 'Not Found')
    values = payload.model_dump(exclude_unset=True)
    field_type = values.get('type', current['type'])
    options = _custom_field_options(field_type, values['options'] if 'options' in values else current['options'])
    assignments, params = ['type = CAST(:type AS "ProjectCustomFieldType")', 'options = CAST(:options AS jsonb)', 'updated_at = :now'], {'id': field_id, 'type': field_type, 'options': json.dumps(options), 'now': utcnow()}
    for field, column in {'name': 'name', 'description': 'description', 'required': 'required', 'position': 'position'}.items():
        if field in values:
            value = values[field]
            params[field] = value.strip() if field in {'name', 'description'} and isinstance(value, str) else value
            assignments.append(f'{column} = :{field}')
    try:
        if field_type != current['type']:
            await db.execute(UPDATE_CUSTOM_FIELD_DELETE_PROJECT_CUSTOM_FIELD_VALUES, {'id': field_id})
        await db.execute(update_custom_field_update_project_custom_fields_sql(assignments), params)
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project property with this name already exists.', 'Conflict') from error
    row = (await db.execute(UPDATE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS_2, {'id': field_id})).mappings().one()
    return {'data': _custom_field(row)}


@router.delete('/custom-fields/{field_id}')
@public_router.delete('/custom-fields/{field_id}')
async def delete_custom_field(field_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    exists = await db.execute(DELETE_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS, {'id': field_id, 'workspace_id': workspaceId})
    if exists.scalar_one_or_none() is None:
        raise ApiError(404, 'Project custom field not found.', 'Not Found')
    await db.execute(DELETE_CUSTOM_FIELD_DELETE_PROJECT_CUSTOM_FIELDS, {'id': field_id})
    await db.commit()
    return {'data': {'id': field_id, 'deleted': True}}


def _project_label(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'name': row['name'],
        'color': row['color'], 'description': row['description'], 'createdAt': row['created_at'],
        'updatedAt': row['updated_at'], '_count': {'projectLinks': row['project_count']},
    }


@router.get('/labels')
@public_router.get('/labels')
async def list_project_labels(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await workspace_access(db, workspaceId, user['id'])
    rows = await db.execute(
        LIST_PROJECT_LABELS_SELECT_PROJECT_LABELS,
        {'workspace_id': workspaceId},
    )
    return {'data': [_project_label(row) for row in rows.mappings().all()]}


@router.post('/labels')
@public_router.post('/labels')
async def create_project_label(payload: CreateProjectLabelInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_access(db, payload.workspaceId, user['id'])
    label_id, now = cuid(), utcnow()
    try:
        await db.execute(
            CREATE_PROJECT_LABEL_INSERT_PROJECT_LABELS,
            {'id': label_id, 'workspace_id': payload.workspaceId, 'name': payload.name.strip(), 'color': payload.color, 'description': payload.description.strip() if payload.description else None, 'now': now},
        )
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project label with this name already exists.', 'Conflict') from error
    row = (await db.execute(CREATE_PROJECT_LABEL_SELECT_PROJECT_LABELS, {'id': label_id})).mappings().one()
    return {'data': _project_label(row)}


@router.patch('/labels/{label_id}')
@public_router.patch('/labels/{label_id}')
async def update_project_label(label_id: str, payload: UpdateProjectLabelInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    current = (await db.execute(UPDATE_PROJECT_LABEL_SELECT_PROJECT_LABELS, {'id': label_id, 'workspace_id': workspaceId})).scalar_one_or_none()
    if current is None:
        raise ApiError(404, 'Project label not found.', 'Not Found')
    values = payload.model_dump(exclude_unset=True)
    if values:
        params, sets = {'id': label_id, 'now': utcnow()}, ['updated_at = :now']
        for field in ('name', 'color', 'description'):
            if field in values:
                params[field] = values[field].strip() if isinstance(values[field], str) and field in {'name', 'description'} else values[field]
                sets.append(f'{"description" if field == "description" else field} = :{field}')
        try:
            await db.execute(update_project_label_update_project_labels_sql(sets), params)
            await db.commit()
        except IntegrityError as error:
            await db.rollback()
            raise ApiError(409, 'A project label with this name already exists.', 'Conflict') from error
    row = (await db.execute(UPDATE_PROJECT_LABEL_SELECT_PROJECT_LABELS_2, {'id': label_id})).mappings().one()
    return {'data': _project_label(row)}


@router.delete('/labels/{label_id}')
@public_router.delete('/labels/{label_id}')
async def delete_project_label(label_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    exists = await db.execute(DELETE_PROJECT_LABEL_SELECT_PROJECT_LABELS, {'id': label_id, 'workspace_id': workspaceId})
    if exists.scalar_one_or_none() is None:
        raise ApiError(404, 'Project label not found.', 'Not Found')
    await db.execute(DELETE_PROJECT_LABEL_DELETE_PROJECT_LABELS, {'id': label_id})
    await db.commit()
    return {'data': {'id': label_id, 'deleted': True}}


def _project_status(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'name': row['name'],
        'category': row['category'], 'color': row['color'], 'position': row['position'],
        'projectCount': row['project_count'], 'createdAt': row['created_at'], 'updatedAt': row['updated_at'],
    }


def _status_name(value: str) -> str:
    return '-'.join(value.strip().lower().split())


async def _project_statuses(db: AsyncSession, workspace_id: str) -> list[dict[str, Any]]:
    await _ensure_default_project_statuses(db, workspace_id)
    rows = await db.execute(
        PROJECT_STATUSES_SELECT_PROJECT_STATUSES,
        {'workspace_id': workspace_id},
    )
    return [_project_status(row) for row in rows.mappings().all()]


@router.get('/statuses')
@public_router.get('/statuses')
async def list_project_statuses(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await workspace_access(db, workspaceId, user['id'])
    statuses = await _project_statuses(db, workspaceId)
    await db.commit()
    return {'data': statuses}


@router.post('/statuses')
@public_router.post('/statuses')
async def create_project_status(payload: CreateProjectStatusInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, payload.workspaceId, user['id'])
    status_id, now = cuid(), utcnow()
    try:
        await db.execute(
            CREATE_PROJECT_STATUS_INSERT_PROJECT_STATUSES,
            {'id': status_id, 'workspace_id': payload.workspaceId, 'name': _status_name(payload.name), 'category': payload.category, 'color': payload.color, 'position': payload.position or 0, 'now': now},
        )
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project status with this name already exists.', 'Conflict') from error
    row = (await db.execute(CREATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES, {'id': status_id})).mappings().one()
    return {'data': _project_status(row)}


@router.patch('/statuses/{status_id}')
@public_router.patch('/statuses/{status_id}')
async def update_project_status(status_id: str, payload: UpdateProjectStatusInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    current = (await db.execute(UPDATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES, {'id': status_id, 'workspace_id': workspaceId})).mappings().first()
    if not current:
        raise ApiError(404, 'Project status not found.', 'Not Found')
    values = payload.model_dump(exclude_unset=True)
    next_name = _status_name(values['name']) if 'name' in values else current['name']
    params, sets = {'id': status_id, 'now': utcnow(), 'name': next_name}, ['name = :name', 'updated_at = :now']
    for field in ('category', 'color', 'position'):
        if field in values:
            params[field] = values[field]
            sets.append(f'{field} = :{field}')
    try:
        if next_name != current['name']:
            await db.execute(UPDATE_PROJECT_STATUS_UPDATE_PROJECTS, {**params, 'workspace_id': workspaceId, 'previous': current['name']})
        await db.execute(update_project_status_update_project_statuses_sql(sets), params)
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project status with this name already exists.', 'Conflict') from error
    row = (await db.execute(UPDATE_PROJECT_STATUS_SELECT_PROJECT_STATUSES_2, {'id': status_id})).mappings().one()
    return {'data': _project_status(row)}


@router.delete('/statuses/{status_id}')
@public_router.delete('/statuses/{status_id}')
async def delete_project_status(status_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    status = (await db.execute(DELETE_PROJECT_STATUS_SELECT_PROJECT_STATUSES, {'id': status_id, 'workspace_id': workspaceId})).mappings().first()
    if not status:
        raise ApiError(404, 'Project status not found.', 'Not Found')
    in_use = await db.execute(DELETE_PROJECT_STATUS_SELECT_PROJECTS, {'workspace_id': workspaceId, 'status': status['name']})
    if in_use.scalar_one() > 0:
        raise ApiError(400, 'Move projects to another status before deleting it.', 'Bad Request')
    await db.execute(DELETE_PROJECT_STATUS_DELETE_PROJECT_STATUSES, {'id': status_id})
    await db.commit()
    return {'data': {'id': status_id, 'deleted': True}}


def _project_template(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'name': row['name'],
        'description': row['description'], 'type': row['type'], 'config': row['config'],
        'createdAt': row['created_at'], 'updatedAt': row['updated_at'],
    }


@router.get('/templates')
@public_router.get('/templates')
async def list_project_templates(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await workspace_access(db, workspaceId, user['id'])
    rows = await db.execute(LIST_PROJECT_TEMPLATES_SELECT_PROJECT_TEMPLATES, {'workspace_id': workspaceId})
    return {'data': [_project_template(row) for row in rows.mappings().all()]}


@router.post('/templates')
@public_router.post('/templates')
async def create_project_template(payload: CreateProjectTemplateInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, payload.workspaceId, user['id'])
    template_id, now = cuid(), utcnow()
    try:
        await db.execute(
            CREATE_PROJECT_TEMPLATE_INSERT_PROJECT_TEMPLATES,
            {'id': template_id, 'workspace_id': payload.workspaceId, 'name': payload.name.strip(), 'description': payload.description.strip() if payload.description else None, 'type': payload.type or 'GENERAL', 'config': json.dumps(payload.config or {}), 'now': now},
        )
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ApiError(409, 'A project template with this name already exists.', 'Conflict') from error
    row = (await db.execute(CREATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES, {'id': template_id})).mappings().one()
    return {'data': _project_template(row)}


@router.patch('/templates/{template_id}')
@public_router.patch('/templates/{template_id}')
async def update_project_template(template_id: str, payload: UpdateProjectTemplateInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    exists = await db.execute(UPDATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES, {'id': template_id, 'workspace_id': workspaceId})
    if exists.scalar_one_or_none() is None:
        raise ApiError(404, 'Project template not found.', 'Not Found')
    values = payload.model_dump(exclude_unset=True)
    if values:
        params, sets = {'id': template_id, 'now': utcnow()}, ['updated_at = :now']
        for field in ('name', 'description', 'type'):
            if field in values:
                params[field] = values[field].strip() if field in {'name', 'description'} and isinstance(values[field], str) else values[field]
                sets.append(f'{field} = :{field}')
        if 'config' in values:
            params['config'] = json.dumps(values['config'])
            sets.append('config = CAST(:config AS jsonb)')
        try:
            await db.execute(update_project_template_update_project_templates_sql(sets), params)
            await db.commit()
        except IntegrityError as error:
            await db.rollback()
            raise ApiError(409, 'A project template with this name already exists.', 'Conflict') from error
    row = (await db.execute(UPDATE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES_2, {'id': template_id})).mappings().one()
    return {'data': _project_template(row)}


@router.delete('/templates/{template_id}')
@public_router.delete('/templates/{template_id}')
async def delete_project_template(template_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_manager(db, workspaceId, user['id'])
    exists = await db.execute(DELETE_PROJECT_TEMPLATE_SELECT_PROJECT_TEMPLATES, {'id': template_id, 'workspace_id': workspaceId})
    if exists.scalar_one_or_none() is None:
        raise ApiError(404, 'Project template not found.', 'Not Found')
    await db.execute(DELETE_PROJECT_TEMPLATE_DELETE_PROJECT_TEMPLATES, {'id': template_id})
    await db.commit()
    return {'data': {'id': template_id, 'deleted': True}}


async def _ensure_default_project_statuses(db: AsyncSession, workspace_id: str) -> None:
    now = utcnow()
    for position, (name, category, color) in enumerate(DEFAULT_PROJECT_STATUSES):
        await db.execute(
            ENSURE_DEFAULT_PROJECT_STATUSES_INSERT_PROJECT_STATUSES,
            {
                'id': cuid(),
                'workspace_id': workspace_id,
                'name': name,
                'category': category,
                'color': color,
                'position': position,
                'now': now,
            },
        )






def _url(value: str) -> str:
    normalized = value.strip()
    parsed = urlparse(normalized)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc:
        raise ApiError(400, 'Resource URL must be a valid HTTP or HTTPS URL.', 'Bad Request')
    return normalized


def _custom_field_value(field: Any, value: Any) -> Any:
    if value is None:
        return None
    field_type = field['type']
    if field_type in {'TEXT', 'URL'}:
        if not isinstance(value, str):
            raise ApiError(400, f'{field["name"]} must be text.', 'Bad Request')
        return _url(value) if field_type == 'URL' and value.strip() else value.strip()
    if field_type == 'NUMBER':
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ApiError(400, f'{field["name"]} must be a number.', 'Bad Request')
        return value
    if field_type == 'DATE':
        if not isinstance(value, str):
            raise ApiError(400, f'{field["name"]} must be a date.', 'Bad Request')
        parse_date(value)
        return value
    if field_type == 'BOOLEAN':
        if not isinstance(value, bool):
            raise ApiError(400, f'{field["name"]} must be true or false.', 'Bad Request')
        return value
    options = field['options'] or []
    if field_type == 'SELECT':
        if not isinstance(value, str) or value not in options:
            raise ApiError(400, f'{field["name"]} must use a configured option.', 'Bad Request')
        return value
    if field_type == 'MULTI_SELECT':
        if not isinstance(value, list) or any(not isinstance(item, str) or item not in options for item in value):
            raise ApiError(400, f'{field["name"]} must use configured options.', 'Bad Request')
        return list(dict.fromkeys(value))
    raise ApiError(400, 'Unsupported project custom field type.', 'Bad Request')


async def _project_custom_fields(db: AsyncSession, project_id: str, workspace_id: str) -> list[dict[str, Any]]:
    rows = await db.execute(
        PROJECT_CUSTOM_FIELDS_SELECT_PROJECT_CUSTOM_FIELDS,
        {'project_id': project_id, 'workspace_id': workspace_id},
    )
    return [{**_custom_field(row), 'value': row['value']} for row in rows.mappings().all()]


async def _members(db: AsyncSession, project_id: str) -> list[dict[str, Any]]:
    members = await db.execute(MEMBERS_SELECT_PROJECT_MEMBERS, {'project_id': project_id})
    return [{'projectId': member['project_id'], 'userId': member['user_id'], 'createdAt': member['created_at'], 'user': {'id': member['id'], 'name': member['name'], 'avatarUrl': member['avatar_url']}} for member in members.mappings().all()]


async def _activity(db: AsyncSession, project_id: str) -> list[dict[str, Any]]:
    rows = await db.execute(ACTIVITY_SELECT_ACTIVITIES, {'project_id': project_id})
    return [{'id': row['id'], 'workspaceId': row['workspace_id'], 'projectId': row['project_id'], 'actorId': row['actor_id'], 'type': row['type'], 'data': row['data'], 'createdAt': row['created_at'], 'actor': {'id': row['actor_id_value'], 'name': row['actor_name'], 'avatarUrl': row['actor_avatar_url']} if row['actor_id_value'] else None} for row in rows.mappings().all()]


async def _project(db: AsyncSession, project_id: str, workspace_id: str, user_id: str, *, include_favorites: bool = True, writing: bool = False) -> dict[str, Any]:
    result = await db.execute(PROJECT_SELECT_ISSUES, {'project_id': project_id, 'workspace_id': workspace_id, 'user_id': user_id})
    row = result.mappings().first()
    if not row: raise ApiError(404, 'Project not found.', 'Not Found')
    if row['team_id']:
        await team_access(db, workspace_id, row['team_id'], user_id)
        # A write needs a writing team role; VIEWER reads only. VI: Thao tác ghi cần vai trò team được ghi; VIEWER chỉ đọc.
        if writing: await team_write_role(db, row['team_id'], user_id)
    team = None
    if row['team_id_value']:
        team_result = await db.execute(PROJECT_SELECT_TEAMS, {'team_id': row['team_id_value']})
        team_row = team_result.mappings().first()
        team = team_record(team_row) if team_row else None
    labels = await db.execute(PROJECT_SELECT_PROJECT_LABEL_LINKS, {'project_id': project_id})
    resources = await db.execute(PROJECT_SELECT_PROJECT_RESOURCES, {'project_id': project_id})
    initiatives = await db.execute(PROJECT_SELECT_INITIATIVE_PROJECTS, {'project_id': project_id})
    issues = await db.execute(PROJECT_SELECT_ISSUES_2, {'project_id': project_id,'user_id':user_id})
    issue_records=issues.mappings().all()
    return {
        'id': row['id'], 'manualOrder': str(row['manual_order']), 'workspaceId': row['workspace_id'], 'teamId': row['team_id'], 'name': row['name'], 'icon': row['icon'], 'identifier': row['identifier'], 'slug': row['slug'], 'serviceDeskEnabled': row['service_desk_enabled'], 'description': row['description'], 'type': row['type'], 'status': row['status'], 'priority': row['priority'], 'health': row['health'], 'leadId': row['lead_id'], 'startDate': row['start_date'], 'targetDate': row['target_date'], 'archivedAt': row['archived_at'], 'createdAt': row['created_at'], 'updatedAt': row['updated_at'], 'canDelete': row['can_delete'],
        'team': team,
        'lead': {'id': row['lead_id_value'], 'name': row['lead_name'], 'avatarUrl': row['lead_avatar_url']} if row['lead_id_value'] else None,
        '_count': {'issues': len(issue_records)}, 'labelLinks': [{'label': {'id': label['id'], 'workspaceId': label['workspace_id'], 'name': label['name'], 'color': label['color'], 'description': label['description'], 'createdAt': label['created_at'], 'updatedAt': label['updated_at']}} for label in labels.mappings().all()],
        'members': await _members(db, project_id),
        'issues': [{'id': issue['id'], 'status': {'category': issue['status_category']}, 'assignee': {'id': issue['assignee_id_value'], 'name': issue['assignee_name'], 'avatarUrl': issue['assignee_avatar_url']} if issue['assignee_id_value'] else None} for issue in issue_records],
        'initiativeLinks': [{'initiativeId': link['initiative_id'], 'projectId': link['project_id'], 'createdAt': link['created_at'], 'initiative': {'id': link['id'], 'name': link['name']}} for link in initiatives.mappings().all()],
        'resources': [{'id': resource['id'], 'workspaceId': resource['workspace_id'], 'projectId': resource['project_id'], 'createdById': resource['created_by'], 'label': resource['label'], 'url': resource['url'], 'createdAt': resource['created_at'], 'updatedAt': resource['updated_at'], 'createdBy': {'id': resource['creator_id_value'], 'name': resource['creator_name'], 'avatarUrl': resource['creator_avatar_url']}} for resource in resources.mappings().all()],
    } | ({'favorites': [{'userId': user_id}] if row['is_favorite'] else []} if include_favorites else {})


@router.get('')
async def list_projects(workspaceId: str = Query(min_length=1), teamId: str | None = None, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1,le=100)] = 100, cursor: Annotated[str | None, Query(max_length=2000)] = None, ordering: str | None = None, favorite: bool = False) -> dict:
    from ...core.config import Settings
    from .projects import project_page
    await workspace_access(db, workspaceId, user['id'])
    if teamId:
        await team_access(db, workspaceId, teamId, user['id'])
    settings = request.app.state.settings if request else Settings.from_environment()
    if ordering not in {None, 'manual'}:
        raise ApiError(400, 'Unsupported project ordering.', 'Bad Request')
    return await project_page(db,workspaceId,user['id'],settings.auth_jwt_secret,team=teamId,limit=limit,cursor=cursor,ordering=ordering,favorite=favorite)


@router.post('')
async def create_project(payload: CreateProjectInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_access(db, payload.workspaceId, user['id'])
    if payload.teamId: await team_writer(db, payload.workspaceId, payload.teamId, user['id'])
    template = None
    if payload.templateId:
        template = (await db.execute(CREATE_PROJECT_SELECT_PROJECT_TEMPLATES, {'id': payload.templateId, 'workspace_id': payload.workspaceId})).mappings().first()
        if template is None: raise ApiError(404, 'Project template not found.', 'Not Found')
    template_config = template['config'] if template and isinstance(template['config'], dict) else {}
    description = payload.description if payload.description is not None else (template['description'] if template else None)
    project_type = payload.type or (template['type'] if template else 'GENERAL')
    status = template_config.get('status', 'in-progress')
    priority = template_config.get('priority', 'none')
    health = template_config.get('health', 'no-update')
    project_id, now = cuid(), utcnow()
    slug = _project_slug(payload.slug) if payload.slug else None
    try:
        await db.execute(CREATE_PROJECT_INSERT_PROJECTS, {'id': project_id, 'workspace_id': payload.workspaceId, 'team_id': payload.teamId, 'name': payload.name.strip(), 'identifier': payload.identifier.strip().upper(), 'slug': slug, 'description': description, 'type': project_type, 'status': status, 'priority': priority, 'health': health, 'now': now})
        await db.execute(CREATE_PROJECT_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': payload.workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'data': '{"source":"python"}', 'now': now})
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        if _slug_conflict(error): raise ApiError(409, 'This slug is already used by a project in this workspace.', 'Conflict') from error
        raise ApiError(409, 'A project with this identifier already exists.', 'Conflict') from error
    return {'data': await _project(db, project_id, payload.workspaceId, user['id'], include_favorites=False)}


@public_router.get('/updates')
async def workspace_updates_public(workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1,le=100)] = 50, cursor: Annotated[str | None, Query(max_length=2000)] = None) -> dict:
    from ...core.config import Settings
    from .history import history_page
    settings=request.app.state.settings if request else Settings.from_environment()
    return await history_page(db,workspaceId,user['id'],settings.auth_jwt_secret,'project_updates',limit=limit,cursor=cursor)


@router.get('/{project_id}')
async def get_project(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await workspace_access(db, workspaceId, user['id'])
    return {'data': await _project(db, project_id, workspaceId, user['id'])}


@router.patch('/{project_id}')
async def update_project(project_id: str, payload: UpdateProjectInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    # _project only checks team membership, so a project without a team needs the workspace check here.
    # VI: _project chỉ kiểm tra thành viên team, nên dự án không thuộc team cần kiểm tra workspace ở đây.
    await workspace_access(db, workspaceId, user['id'])
    current = await _project(db, project_id, workspaceId, user['id'], writing=True)
    values = payload.model_dump(exclude_unset=True)
    # The length rule runs before strip(), so a null or whitespace-only name is rejected here.
    # VI: Giới hạn độ dài chạy trước strip(), nên tên null hoặc toàn khoảng trắng bị từ chối ở đây.
    if 'name' in values and len((values['name'] or '').strip()) < 2:
        raise ApiError(400, 'Project name must have at least 2 characters.', 'Bad Request')
    if 'icon' in values: values['icon'] = (values['icon'] or '').strip() or None
    if 'slug' in values: values['slug'] = _project_slug(values['slug'] or '')
    if values.get('leadId'):
        lead = await db.execute(UPDATE_PROJECT_SELECT_WORKSPACE_MEMBERS, {'workspace_id': workspaceId, 'user_id': values['leadId']})
        if lead.scalar_one_or_none() is None: raise ApiError(404, 'Project lead must be an active workspace member.', 'Not Found')
    if values.get('teamId'): await team_writer(db, workspaceId, values['teamId'], user['id'])
    # Every Ask needs a team, so a team-less project could never receive a ticket. Removing the team
    # later leaves the flag set but inert: Service Desk queries match on the project's team.
    # VI: Mỗi Ask cần một team nên dự án không có team không thể nhận ticket. Gỡ team sau đó vẫn giữ cờ
    # VI: nhưng cờ không còn tác dụng, vì truy vấn Service Desk so khớp theo team của dự án.
    if values.get('serviceDeskEnabled') and not values.get('teamId', current['teamId']):
        raise ApiError(400, 'Service Desk needs a project with a team.', 'Bad Request')
    if values.get('status'):
        await _ensure_default_project_statuses(db, workspaceId)
        status = await db.execute(UPDATE_PROJECT_SELECT_PROJECT_STATUSES, {'workspace_id': workspaceId, 'name': values['status']})
        if status.scalar_one_or_none() is None: raise ApiError(404, 'Project status is not configured in this workspace.', 'Not Found')
    label_ids = values.pop('labelIds', None)
    if label_ids is not None:
        ids = list(set(label_ids))
        if ids:
            labels = await db.execute(UPDATE_PROJECT_SELECT_PROJECT_LABELS, {'workspace_id': workspaceId, 'ids': ids})
            if labels.scalar_one() != len(ids): raise ApiError(404, 'One or more project labels are not available in this workspace.', 'Not Found')
    column_map = {'name':'name','icon':'icon','slug':'slug','description':'description','status':'status','priority':'priority','health':'health','leadId':'lead_id','teamId':'team_id','startDate':'start_date','targetDate':'target_date','type':'type','serviceDeskEnabled':'service_desk_enabled'}
    params, sets = {'id': project_id, 'now': utcnow()}, []
    for key, column in column_map.items():
        if key in values:
            value = parse_date(values[key]) if key in {'startDate','targetDate'} else values[key]
            params[key] = value.strip() if key in {'name','description'} and isinstance(value, str) else value; sets.append(f'{column} = :{key}')
    if sets:
        try:
            await db.execute(update_project_update_projects_sql(sets), params)
        except IntegrityError as error:
            # The slug trigger (current slugs and aliases are one namespace) settles races too.
            # VI: Trigger slug (slug hiện tại và alias chung một không gian tên) xử lý cả ghi đồng thời.
            await db.rollback()
            if _slug_conflict(error): raise ApiError(409, 'This slug is already used by a project in this workspace.', 'Conflict') from error
            raise
    if label_ids is not None:
        await db.execute(UPDATE_PROJECT_DELETE_PROJECT_LABEL_LINKS, {'project_id': project_id})
        for label_id in set(label_ids): await db.execute(UPDATE_PROJECT_INSERT_PROJECT_LABEL_LINKS, {'project_id': project_id, 'label_id': label_id})
    await db.execute(UPDATE_PROJECT_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'now': utcnow()})
    updated = await _project(db, project_id, workspaceId, user['id'])
    tracked = {
        'name': 'Name',
        'icon': 'Icon',
        'slug': 'URL slug',
        'status': 'Status',
        'priority': 'Priority',
        'health': 'Health',
        'startDate': 'Start date',
        'targetDate': 'Target date',
        'serviceDeskEnabled': 'Service Desk',
    }
    changes = [
        (label, f"{_readable(current.get(key))} → {_readable(updated.get(key))}")
        for key, label in tracked.items()
        if key in values and current.get(key) != updated.get(key)
    ]
    if 'leadId' in values and current.get('leadId') != updated.get('leadId'):
        changes.append(
            (
                'Lead',
                f"{_readable((current.get('lead') or {}).get('name'))} → "
                f"{_readable((updated.get('lead') or {}).get('name'))}",
            )
        )
    if label_ids is not None:
        changes.append(('Labels', ', '.join(link['label']['name'] for link in updated['labelLinks']) or '—'))
    # Nothing observable changed, so there is nothing to announce.
    batch = (
        await create_notification_batch(
            db,
            workspace_id=workspaceId,
            recipient_ids=await project_recipient_ids(db, project_id, current.get('leadId')),
            actor=user,
            event_type='project.updated',
            entity_type='project',
            entity_id=project_id,
            title=current['name'],
            message='updated project properties',
            entity_path=f'/project/{project_id}/overview',
            entity_label=current['identifier'],
            details=changes,
        )
        if changes
        else None
    )
    await db.commit()
    await publish_notification_batches(batch)
    return {'data': await _project(db, project_id, workspaceId, user['id'])}


@router.delete('/{project_id}')
async def archive_project(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict:
    from ..archive.service import archive_project as operation
    result=await operation(db,workspaceId,user,project_id)
    await db.commit()
    return {'data':result}


@router.delete('/{project_id}/permanently')
async def delete_project(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, str]]:
    """Deletes an empty project for good; only the owner of a personal workspace may. Other workspaces
    have the recoverable archive, and content is never deleted along with its project.
    VI: Xoá vĩnh viễn một dự án trống; chỉ chủ của workspace cá nhân được làm. Workspace khác có lưu trữ
    VI: khôi phục được, và nội dung không bao giờ bị xoá theo dự án.
    """
    await workspace_access(db, workspaceId, user['id'])
    await db.execute(DELETE_PROJECT_SELECT_WORKSPACES, {'workspace_id': workspaceId})
    scope = {'project_id': project_id, 'workspace_id': workspaceId}
    row = (await db.execute(DELETE_PROJECT_SELECT_PROJECTS, {**scope, 'user_id': user['id']})).mappings().first()
    if not row: raise ApiError(404, 'Project not found.', 'Not Found')
    if not row['can_delete']: raise ApiError(403, 'Only the owner of a personal workspace, one without other members or invitations, can delete a project.', 'Forbidden')
    if row['team_id']: await team_writer(db, workspaceId, row['team_id'], user['id'])
    content = (await db.execute(DELETE_PROJECT_SELECT_CONTENT, scope)).mappings().one()
    names = (('issues', 'issue', 'issues'), ('documents', 'document', 'documents'), ('ui_map', 'UI Map item', 'UI Map items'))
    left = [f'{content[key]} {one if content[key] == 1 else many}' for key, one, many in names if content[key]]
    if left: raise ApiError(409, f"This project still has {', '.join(left)}, archived ones included. Only an empty project can be deleted.", 'Conflict')
    await db.execute(DELETE_PROJECT_DELETE_DOCUMENT_FOLDERS, scope)
    await db.execute(DELETE_PROJECT_UPDATE_ISSUE_TEMPLATES, scope)
    await db.execute(DELETE_PROJECT_DELETE_PROJECTS, scope)
    await db.execute(DELETE_PROJECT_INSERT_AUDIT_LOGS, {**scope, 'id': cuid(), 'actor_id': user['id'], 'metadata': json.dumps({'source': 'web', 'name': row['name'], 'identifier': row['identifier']}), 'now': utcnow()})
    await db.commit()
    return {'data': {'id': project_id}}


@router.get('/{project_id}/activity')
async def project_activity(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await _project(db, project_id, workspaceId, user['id'])
    return {'data': await _activity(db, project_id)}


@router.get('/{project_id}/issues')
async def project_issues(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    return {'data': (await _project(db, project_id, workspaceId, user['id']))['issues']}


async def _project_issue_rows(db: AsyncSession, project_id: str, workspace_id: str, user_id: str) -> list[dict[str, Any]]:
    """Every issue of a project with the relations the Project screens render.

    Labels, cycles, blockers and sub projects are fetched once for the whole
    page rather than per issue, so the query count stays fixed no matter how
    large the project grows.
    """

    result = await db.execute(
        PROJECT_ISSUE_ROWS_SELECT_ISSUES,
        {'project_id': project_id, 'workspace_id': workspace_id,'user_id':user_id},
    )
    rows = result.mappings().all()
    if not rows:
        return []

    issue_ids = [row['id'] for row in rows]
    labels = await db.execute(
        PROJECT_ISSUE_ROWS_SELECT_ISSUE_LABELS,
        {'issue_ids': issue_ids},
    )
    cycles = await db.execute(
        PROJECT_ISSUE_ROWS_SELECT_ISSUE_CYCLES,
        {'issue_ids': issue_ids},
    )

    sub_projects = await db.execute(
        PROJECT_ISSUE_ROWS_SELECT_SUB_PROJECT_LABELS,
        {'issue_ids': issue_ids},
    )
    sub_project_labels: dict[str, list[dict[str, Any]]] = {}
    for link in sub_projects.mappings().all():
        sub_project_labels.setdefault(link['issue_id'], []).append(
            {'id': link['id'], 'name': link['name'], 'color': link['color'], 'startDate': link['start_date'], 'endDate': link['end_date']}
        )

    blockers = await db.execute(
        PROJECT_ISSUE_ROWS_SELECT_BLOCKERS,
        {'issue_ids': issue_ids},
    )
    blocked_by: dict[str, list[str]] = {}
    for link in blockers.mappings().all():
        blocked_by.setdefault(link['related_issue_id'], []).append(link['issue_id'])

    label_links: dict[str, list[dict[str, Any]]] = {}
    for link in labels.mappings().all():
        label_links.setdefault(link['issue_id'], []).append({
            'issueId': link['issue_id'], 'labelId': link['label_id'], 'createdAt': link['created_at'],
            'label': {'id': link['label_id'], 'name': link['name'], 'color': link['color']},
        })
    cycle_links: dict[str, list[dict[str, Any]]] = {}
    for link in cycles.mappings().all():
        cycle_links.setdefault(link['issue_id'], []).append({
            'issueId': link['issue_id'], 'cycleId': link['cycle_id'], 'createdAt': link['created_at'],
            'cycle': {'id': link['cycle_id'], 'name': link['name']},
        })

    return [
        {
            'id': row['id'], 'workspaceId': row['workspace_id'], 'teamId': row['team_id'],
            'statusId': row['status_id'], 'projectId': row['project_id'],
            'parentIssueId': row['parent_issue_id'], 'duplicateOfId': row['duplicate_of_id'],
            'identifier': row['identifier'], 'number': row['number'], 'title': row['title'],
            'description': row['description'], 'priority': row['priority'],
            'resolution': row['resolution'], 'estimatedEffort': row['estimated_effort'],
            'actualEffort': row['actual_effort'], 'startDate': row['start_date'],
            'targetDate': row['target_date'], 'dueDate': row['due_date'],
            'creatorId': row['creator_id'], 'assigneeId': row['assignee_id'],
            'completedAt': row['completed_at'], 'canceledAt': row['canceled_at'],
            'archivedAt': row['archived_at'], 'createdAt': row['created_at'],
            'updatedAt': row['updated_at'],
            # Version, manual order and the sort rule let the Timeline order sub-issues like their
            # parent does and save drags without overwriting newer changes.
            # VI: Version, thứ tự thủ công và quy tắc sort giúp Timeline sắp sub-issue như issue cha
            # VI: và lưu thao tác kéo mà không ghi đè thay đổi mới hơn.
            'version': row['version'], 'manualOrder': str(row['manual_order']),
            'subIssueSort': row['sub_issue_sort'],
            # Milestone and blockers let the Timeline group by milestone and draw dependency arrows.
            # VI: Milestone và issue chặn giúp Timeline nhóm theo milestone và vẽ mũi tên phụ thuộc.
            'milestoneId': row['milestone_id'], 'blockedBy': blocked_by.get(row['id'], []),
            'status': {
                'id': row['status_id_value'], 'name': row['status_name'],
                'category': row['status_category'], 'color': row['status_color'],
                'position': row['status_position'],
            },
            'team': {'id': row['team_id_value'], 'name': row['team_name'], 'identifier': row['team_identifier']} if row['team_id_value'] else None,
            'creator': {'id': row['creator_id_value'], 'name': row['creator_name'], 'avatarUrl': row['creator_avatar_url']},
            'assignee': {'id': row['assignee_id_value'], 'name': row['assignee_name'], 'avatarUrl': row['assignee_avatar_url']} if row['assignee_id_value'] else None,
            'labelLinks': label_links.get(row['id'], []),
            'cycleLinks': cycle_links.get(row['id'], []),
            # Sub projects let the Timeline group by sub project. VI: Sub project giúp Timeline nhóm theo sub project.
            'subProjectLabels': sub_project_labels.get(row['id'], []),
        }
        for row in rows
    ]


@router.get('/{project_id}/custom-fields')
async def project_custom_fields(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await _project(db, project_id, workspaceId, user['id'])
    return {'data': await _project_custom_fields(db, project_id, workspaceId)}


@router.patch('/{project_id}/custom-fields/{field_id}')
async def update_project_custom_field(project_id: str, field_id: str, payload: ProjectCustomFieldValueInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, payload.workspaceId, user['id'], writing=True)
    result = await db.execute(UPDATE_PROJECT_CUSTOM_FIELD_SELECT_PROJECT_CUSTOM_FIELDS, {'id': field_id, 'workspace_id': payload.workspaceId})
    field = result.mappings().first()
    if not field:
        raise ApiError(404, 'Project custom field not found.', 'Not Found')
    value = _custom_field_value(field, payload.value)
    now = utcnow()
    await db.execute(
        UPDATE_PROJECT_CUSTOM_FIELD_INSERT_PROJECT_CUSTOM_FIELD_VALUES,
        {'project_id': project_id, 'field_id': field_id, 'value': json.dumps(value), 'now': now},
    )
    await db.execute(UPDATE_PROJECT_CUSTOM_FIELD_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': payload.workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'data': json.dumps({'fieldId': field_id}), 'now': now})
    await db.commit()
    return {'data': {**_custom_field(field), 'value': value}}


@router.patch('/{project_id}/members')
async def update_members(project_id: str, payload: ProjectMembersInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await _project(db, project_id, payload.workspaceId, user['id'], writing=True)
    member_ids = list(set(payload.userIds))
    if len(member_ids) != len(payload.userIds):
        raise ApiError(400, 'Project members must be unique.', 'Bad Request')
    if member_ids:
        active = await db.execute(UPDATE_MEMBERS_SELECT_WORKSPACE_MEMBERS, {'workspace_id': payload.workspaceId, 'user_ids': member_ids})
        if active.scalar_one() != len(member_ids):
            raise ApiError(400, 'Project members must be active workspace members.', 'Bad Request')
    now = utcnow()
    await db.execute(UPDATE_MEMBERS_DELETE_PROJECT_MEMBERS, {'project_id': project_id})
    for member_id in member_ids:
        await db.execute(UPDATE_MEMBERS_INSERT_PROJECT_MEMBERS, {'project_id': project_id, 'user_id': member_id, 'now': now})
    await db.execute(UPDATE_MEMBERS_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': payload.workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'data': json.dumps({'memberIds': member_ids}), 'now': now})
    await db.commit()
    return {'data': await _members(db, project_id)}


@router.get('/{project_id}/subscription')
async def subscription(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await _project(db, project_id, workspaceId, user['id'])
    result = await db.execute(SUBSCRIPTION_SELECT_PROJECT_SUBSCRIPTIONS, {'project_id': project_id, 'user_id': user['id']})
    created_at = result.scalar_one_or_none()
    return {'data': {'subscribed': created_at is not None, 'subscribedAt': created_at}}


@router.post('/{project_id}/subscription')
async def subscribe(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await _project(db, project_id, workspaceId, user['id'])
    now = utcnow()
    await db.execute(SUBSCRIBE_INSERT_PROJECT_SUBSCRIPTIONS, {'project_id': project_id, 'user_id': user['id'], 'now': now})
    await db.commit()
    result = await db.execute(SUBSCRIBE_SELECT_PROJECT_SUBSCRIPTIONS, {'project_id': project_id, 'user_id': user['id']})
    return {'data': {'subscribed': True, 'subscribedAt': result.scalar_one()}}


@router.delete('/{project_id}/subscription')
async def unsubscribe(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await _project(db, project_id, workspaceId, user['id'])
    await db.execute(UNSUBSCRIBE_DELETE_PROJECT_SUBSCRIPTIONS, {'project_id': project_id, 'user_id': user['id']})
    await db.commit()
    return {'data': {'subscribed': False, 'subscribedAt': None}}


@router.post('/{project_id}/favorite')
async def favorite(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await _project(db, project_id, workspaceId, user['id'])
    now = utcnow()
    await db.execute(FAVORITE_INSERT_PROJECT_FAVORITES, {'project_id': project_id, 'user_id': user['id'], 'now': now})
    await db.commit()
    result = await db.execute(FAVORITE_SELECT_PROJECT_FAVORITES, {'project_id': project_id, 'user_id': user['id']})
    return {'data': {'favorite': True, 'favoritedAt': result.scalar_one()}}


@router.delete('/{project_id}/favorite')
async def unfavorite(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    await _project(db, project_id, workspaceId, user['id'])
    await db.execute(UNFAVORITE_DELETE_PROJECT_FAVORITES, {'project_id': project_id, 'user_id': user['id']})
    await db.commit()
    return {'data': {'favorite': False, 'favoritedAt': None}}


def _milestone(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'projectId': row['project_id'],
        'title': row['title'], 'description': row['description'], 'targetDate': row['target_date'],
        'position': row['position'], 'completedAt': row['completed_at'],
        'createdAt': row['created_at'], 'updatedAt': row['updated_at'],
        'issueCount': row['issue_count'], 'completedIssueCount': row['completed_issue_count'],
    }


@router.get('/{project_id}/milestones')
async def list_milestones(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await _project(db, project_id, workspaceId, user['id'])
    result = await db.execute(LIST_MILESTONES_SELECT_PROJECT_MILESTONES, {'project_id': project_id, 'workspace_id': workspaceId})
    return {'data': [_milestone(row) for row in result.mappings().all()]}


@router.post('/{project_id}/milestones')
async def create_milestone(project_id: str, payload: MilestoneInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, payload.workspaceId, user['id'], writing=True)
    data = await add_milestone(db, project_id, payload)
    await db.commit()
    return {'data': data}


async def add_milestone(db: AsyncSession, project_id: str, payload: MilestoneInput) -> dict[str, Any]:
    """Inserts a milestone without committing, so MCP commits it with its idempotency record.
    VI: Thêm milestone mà không commit, để MCP commit cùng bản ghi idempotency."""
    milestone_id = cuid()
    await db.execute(CREATE_MILESTONE_INSERT_PROJECT_MILESTONES, {'id': milestone_id, 'workspace_id': payload.workspaceId, 'project_id': project_id, 'title': payload.title.strip(), 'description': payload.description, 'target_date': parse_date(payload.targetDate), 'position': payload.position or 0, 'now': utcnow()})
    result = await db.execute(CREATE_MILESTONE_SELECT_PROJECT_MILESTONES, {'id': milestone_id})
    return _milestone(result.mappings().one())


@router.patch('/{project_id}/milestones/{milestone_id}')
async def update_milestone(project_id: str, milestone_id: str, payload: UpdateMilestoneInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, workspaceId, user['id'], writing=True)
    exists = await db.execute(UPDATE_MILESTONE_SELECT_PROJECT_MILESTONES, {'id': milestone_id, 'project_id': project_id, 'workspace_id': workspaceId})
    if exists.scalar_one_or_none() is None: raise ApiError(404, 'Project milestone not found.', 'Not Found')
    values, sets, params = payload.model_dump(exclude_unset=True), [], {'id': milestone_id, 'now': utcnow()}
    for key, column in {'title': 'title', 'description': 'description', 'position': 'position'}.items():
        if key in values:
            params[key] = values[key].strip() if key == 'title' and isinstance(values[key], str) else values[key]; sets.append(f'{column} = :{key}')
    if 'targetDate' in values: params['targetDate'] = parse_date(values['targetDate']); sets.append('target_date = :targetDate')
    if 'completed' in values: params['completedAt'] = utcnow() if values['completed'] else None; sets.append('completed_at = :completedAt')
    if sets: await db.execute(update_milestone_update_project_milestones_sql(sets), params); await db.commit()
    result = await db.execute(UPDATE_MILESTONE_SELECT_PROJECT_MILESTONES_2, {'id': milestone_id})
    return {'data': _milestone(result.mappings().one())}


@router.delete('/{project_id}/milestones/{milestone_id}')
async def remove_milestone(project_id: str, milestone_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, workspaceId, user['id'], writing=True)
    deleted = await db.execute(REMOVE_MILESTONE_DELETE_PROJECT_MILESTONES, {'id': milestone_id, 'project_id': project_id, 'workspace_id': workspaceId})
    if deleted.scalar_one_or_none() is None: raise ApiError(404, 'Project milestone not found.', 'Not Found')
    await db.commit()
    return {'data': {'id': milestone_id, 'deleted': True}}


def _sub_project_label(row: Any) -> dict[str, Any]:
    return {
        'id': row['id'], 'projectId': row['project_id'], 'name': row['name'], 'color': row['color'],
        'startDate': row['start_date'], 'endDate': row['end_date'], 'archivedAt': row['archived_at'], 'createdAt': row['created_at'], 'updatedAt': row['updated_at'],
    }


async def _sub_project_label_name(db: AsyncSession, project_id: str, name: str, label_id: str = '') -> str:
    """Trims a sub project name and refuses an empty one or one already used in the project
    (letter case ignored). VI: Bỏ khoảng trắng tên sub project, từ chối tên rỗng hoặc tên đã dùng
    VI: trong dự án (không phân biệt hoa thường)."""
    name = name.strip()
    if not name: raise ApiError(400, 'Sub project name cannot be empty.', 'Bad Request')
    taken = await db.execute(SUB_PROJECT_LABEL_NAME_TAKEN_SELECT_SUB_PROJECT_LABELS, {'project_id': project_id, 'name': name, 'id': label_id})
    if taken.scalar_one_or_none() is not None: raise ApiError(409, 'A sub project with this name already exists in the project.', 'Conflict')
    return name


def _sub_project_dates(start: Any, end: Any) -> None:
    if start and end and end < start: raise ApiError(400, 'Sub project end date cannot be before its start date.', 'Bad Request')


@router.get('/{project_id}/sub-project-labels')
async def list_sub_project_labels(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    await _project(db, project_id, workspaceId, user['id'])
    result = await db.execute(LIST_SUB_PROJECT_LABELS_SELECT_SUB_PROJECT_LABELS, {'project_id': project_id})
    return {'data': [_sub_project_label(row) for row in result.mappings().all()]}


# Writes use the milestone guard: whoever may edit the project manages its sub projects, and a
# team VIEWER is refused. VI: Thao tác ghi dùng guard của milestone: ai sửa được dự án thì quản lý
# VI: sub project của nó, VIEWER của team bị từ chối.
@router.post('/{project_id}/sub-project-labels')
async def create_sub_project_label(project_id: str, payload: SubProjectLabelInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, payload.workspaceId, user['id'], writing=True)
    data = await add_sub_project_label(db, project_id, payload)
    await db.commit()
    return {'data': data}


async def add_sub_project_label(db: AsyncSession, project_id: str, payload: SubProjectLabelInput) -> dict[str, Any]:
    """Inserts a sub project without committing, so MCP commits it with its idempotency record.
    VI: Thêm sub project mà không commit, để MCP commit cùng bản ghi idempotency."""
    name, label_id = await _sub_project_label_name(db, project_id, payload.name), cuid()
    start, end = parse_date(payload.startDate), parse_date(payload.endDate)
    _sub_project_dates(start, end)
    await db.execute(CREATE_SUB_PROJECT_LABEL_INSERT_SUB_PROJECT_LABELS, {'id': label_id, 'project_id': project_id, 'name': name, 'color': payload.color, 'start_date': start, 'end_date': end, 'now': utcnow()})
    result = await db.execute(SUB_PROJECT_LABEL_SELECT_SUB_PROJECT_LABELS, {'id': label_id, 'project_id': project_id})
    return _sub_project_label(result.mappings().one())


@router.patch('/{project_id}/sub-project-labels/{label_id}')
async def update_sub_project_label(project_id: str, label_id: str, payload: UpdateSubProjectLabelInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, workspaceId, user['id'], writing=True)
    params: dict[str, Any] = {'id': label_id, 'project_id': project_id}
    current = (await db.execute(SUB_PROJECT_LABEL_SELECT_SUB_PROJECT_LABELS, params)).mappings().first()
    if current is None: raise ApiError(404, 'Sub project not found.', 'Not Found')
    values, sets = payload.model_dump(exclude_unset=True), []
    if any(values[key] is None for key in values if key not in ('startDate', 'endDate')): raise ApiError(400, 'Sub project fields cannot be null.', 'Bad Request')
    if 'startDate' in values: params['start_date'] = parse_date(values['startDate']); sets.append('start_date = :start_date')
    if 'endDate' in values: params['end_date'] = parse_date(values['endDate']); sets.append('end_date = :end_date')
    _sub_project_dates(params.get('start_date', current['start_date']), params.get('end_date', current['end_date']))
    if 'name' in values: params['name'] = await _sub_project_label_name(db, project_id, values['name'], label_id); sets.append('name = :name')
    if 'color' in values: params['color'] = values['color']; sets.append('color = :color')
    if 'archived' in values: params['archived_at'] = utcnow() if values['archived'] else None; sets.append('archived_at = :archived_at')
    if sets: await db.execute(update_sub_project_label_update_sub_project_labels_sql(sets), {**params, 'now': utcnow()}); await db.commit()
    result = await db.execute(SUB_PROJECT_LABEL_SELECT_SUB_PROJECT_LABELS, params)
    return {'data': _sub_project_label(result.mappings().one())}


# Deleting cascades to issue_sub_project_labels, so every issue loses the label in the same statement.
# VI: Xoá lan sang issue_sub_project_labels, nên mọi issue mất label trong cùng một câu lệnh.
@router.delete('/{project_id}/sub-project-labels/{label_id}')
async def remove_sub_project_label(project_id: str, label_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, workspaceId, user['id'], writing=True)
    deleted = await db.execute(REMOVE_SUB_PROJECT_LABEL_DELETE_SUB_PROJECT_LABELS, {'id': label_id, 'project_id': project_id})
    if deleted.scalar_one_or_none() is None: raise ApiError(404, 'Sub project not found.', 'Not Found')
    await db.commit()
    return {'data': {'id': label_id, 'deleted': True}}


def _project_update(row: Any, *, include_project: bool = False) -> dict[str, Any]:
    value = {
        'id': row['id'], 'workspaceId': row['workspace_id'], 'projectId': row['project_id'],
        'authorId': row['author_id'], 'body': row['body'], 'kind': row['kind'], 'health': row['health'],
        'createdAt': row['created_at'], 'updatedAt': row['updated_at'],
        'author': {'id': row['author_id_value'], 'name': row['author_name'], 'avatarUrl': row['author_avatar_url']},
        'attachments': [],
    }
    if include_project:
        value['project'] = {'id': row['project_id_value'], 'name': row['project_name'], 'identifier': row['project_identifier']}
    return value


async def _workspace_updates(workspaceId: str, user: Any, db: AsyncSession) -> dict:
    from ...core.config import Settings
    from .history import history_page
    return await history_page(db,workspaceId,user['id'],Settings.from_environment().auth_jwt_secret,'project_updates')


@router.get('/{project_id}/updates')
@public_router.get('/{project_id}/updates')
async def list_updates(project_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1,le=100)] = 50, cursor: Annotated[str | None, Query(max_length=2000)] = None) -> dict:
    from ...core.config import Settings
    from .history import history_page
    settings=request.app.state.settings if request else Settings.from_environment()
    return await history_page(db,workspaceId,user['id'],settings.auth_jwt_secret,'project_updates',project_id,limit=limit,cursor=cursor)


@router.post('/{project_id}/updates')
@public_router.post('/{project_id}/updates')
async def create_update(project_id: str, payload: ProjectUpdateInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    project = await _project(db, project_id, payload.workspaceId, user['id']); body = payload.body.strip()
    if not body: raise ApiError(400, 'Project update cannot be empty.', 'Bad Request')
    update_id, now, kind = cuid(), utcnow(), payload.kind or 'update'
    # Comments stay open to VIEWER like issue comments; a status update changes project health.
    # VI: Comment vẫn mở cho VIEWER như comment issue; cập nhật trạng thái thì đổi health của dự án.
    if kind != 'comment': await team_write_role(db, project['teamId'], user['id'])
    await db.execute(CREATE_UPDATE_INSERT_PROJECT_UPDATES, {'id': update_id, 'workspace_id': payload.workspaceId, 'project_id': project_id, 'author_id': user['id'], 'body': body, 'kind': kind, 'health': None if kind == 'comment' else (payload.health or 'on-track'), 'now': now})
    if kind != 'comment' and payload.health: await db.execute(CREATE_UPDATE_UPDATE_PROJECTS, {'id': project_id, 'health': payload.health, 'now': now})
    await db.execute(CREATE_UPDATE_INSERT_PROJECT_SUBSCRIPTIONS, {'project_id': project_id, 'user_id': user['id'], 'now': now})
    await db.execute(CREATE_UPDATE_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': payload.workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'data': json.dumps({'updateId': update_id, 'preview': body[:200]}), 'now': now})
    batch = await create_notification_batch(
        db,
        workspace_id=payload.workspaceId,
        recipient_ids=await project_recipient_ids(db, project_id, project.get('leadId')),
        actor=user,
        event_type='project.update_created',
        entity_type='project',
        entity_id=project_id,
        title=project['name'],
        message='posted a project update' if kind != 'comment' else 'commented on a project update',
        entity_path=f'/project/{project_id}/overview',
        entity_label=project['identifier'],
        details=[('Health', (payload.health or project['health'] or '').replace('-', ' ').title())]
        if kind != 'comment'
        else None,
        body=body,
    )
    await db.commit()
    await publish_notification_batches(batch)
    return {'data': {'id': update_id, 'workspaceId': payload.workspaceId, 'projectId': project_id, 'authorId': user['id'], 'body': body, 'kind': kind, 'health': None if kind == 'comment' else (payload.health or 'on-track'), 'createdAt': now, 'updatedAt': now, 'author': {'id': user['id'], 'name': user['name'], 'avatarUrl': user['avatar_url']}, 'attachments': []}}


@router.post('/{project_id}/resources')
async def create_resource(project_id: str, payload: ProjectResourceInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    await _project(db, project_id, payload.workspaceId, user['id'], writing=True)
    resource_id, now, label, resource_url = cuid(), utcnow(), payload.label.strip(), _url(payload.url)
    await db.execute(CREATE_RESOURCE_INSERT_PROJECT_RESOURCES, {'id': resource_id, 'workspace_id': payload.workspaceId, 'project_id': project_id, 'created_by': user['id'], 'label': label, 'url': resource_url, 'now': now})
    await db.execute(CREATE_RESOURCE_INSERT_ACTIVITIES, {'id': cuid(), 'workspace_id': payload.workspaceId, 'project_id': project_id, 'actor_id': user['id'], 'data': json.dumps({'resourceId': resource_id, 'label': label, 'url': resource_url}), 'now': now})
    await db.commit()
    return {'data': {'id': resource_id, 'workspaceId': payload.workspaceId, 'projectId': project_id, 'createdById': user['id'], 'label': label, 'url': resource_url, 'createdAt': now, 'updatedAt': now, 'createdBy': {'id': user['id'], 'name': user['name'], 'avatarUrl': user['avatar_url']}}}


# Public cutover: only endpoints consumed by the unchanged Project UI whose
# response contracts are now audited. Issue detail, project settings and any
# future route not listed here deliberately remain on the legacy facade.
def _public_project_id(project_suffix: str) -> str:
    """Restore the CUID prefix consumed by the static-safe public route.

    The public routes use ``/c{project_suffix}`` so they do not shadow
    settings endpoints such as ``/updates``.  Project CUIDs always begin with
    ``c``; the database helper still expects the complete identifier.
    """
    return f'c{project_suffix}'


@public_router.get('')
async def public_list_projects(workspaceId: str = Query(min_length=1), teamId: str | None = None, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session), *,
    # FastAPI injects the request through the plain `Request` annotation; None is only for direct
    # calls outside a request, which read settings from the environment.
    # VI: FastAPI inject request qua annotation `Request` thuần; None chỉ dành cho lời gọi trực tiếp
    # VI: ngoài request, khi đó settings lấy từ biến môi trường.
    request: Request = None,  # type: ignore[assignment]
    limit: Annotated[int, Query(ge=1,le=100)] = 100, cursor: Annotated[str | None, Query(max_length=2000)] = None, favorite: bool = False) -> dict:
    return await list_projects(workspaceId,teamId,user,db,request=request,limit=limit,cursor=cursor,favorite=favorite)


@public_router.post('')
async def public_create_project(payload: CreateProjectInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await create_project(payload, user, db)


@public_router.get('/resolve')
async def resolve_project(key: str = Query(min_length=1, max_length=100), workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, str]]:
    """Turns the key of a /project/<key> link into the project's id and current slug. The key may
    be the id, the current slug or an earlier slug (alias), always within this workspace; an id
    wins over a slug. Access is checked like a project read, so knowing a slug grants nothing.
    VI: Đổi khoá trong link /project/<key> thành id và slug hiện tại của dự án. Khoá có thể là id,
    VI: slug hiện tại hoặc slug cũ (alias), luôn trong workspace này; id được ưu tiên hơn slug.
    VI: Quyền được kiểm tra như khi đọc dự án, nên biết slug không cho thêm quyền gì.
    """
    await workspace_access(db, workspaceId, user['id'])
    row = (await db.execute(RESOLVE_PROJECT_SELECT_PROJECTS, {'workspace_id': workspaceId, 'key': key})).mappings().first()
    if not row: raise ApiError(404, 'Project not found.', 'Not Found')
    if row['team_id']: await team_access(db, workspaceId, row['team_id'], user['id'])
    return {'data': {'id': row['id'], 'slug': row['slug']}}


@public_router.get('/c{project_suffix}')
async def public_get_project(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await get_project(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.patch('/c{project_suffix}')
async def public_update_project(project_suffix: str, payload: UpdateProjectInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await update_project(_public_project_id(project_suffix), payload, workspaceId, user, db)


@public_router.delete('/c{project_suffix}')
async def public_archive_project(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await archive_project(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.delete('/c{project_suffix}/permanently')
async def public_delete_project(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, str]]:
    return await delete_project(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.patch('/c{project_suffix}/members')
async def public_update_members(project_suffix: str, payload: ProjectMembersInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    return await update_members(_public_project_id(project_suffix), payload, user, db)


@public_router.get('/c{project_suffix}/issues')
async def public_project_issues(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    project_id = _public_project_id(project_suffix)
    # Access is decided exactly as the single-project read decides it.
    await workspace_access(db, workspaceId, user['id'])
    await _project(db, project_id, workspaceId, user['id'])
    return {'data': await _project_issue_rows(db, project_id, workspaceId, user['id'])}


@public_router.get('/c{project_suffix}/custom-fields')
async def public_project_custom_fields(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    return await project_custom_fields(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.patch('/c{project_suffix}/custom-fields/{field_id}')
async def public_update_project_custom_field(project_suffix: str, field_id: str, payload: ProjectCustomFieldValueInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await update_project_custom_field(_public_project_id(project_suffix), field_id, payload, user, db)


@public_router.post('/c{project_suffix}/resources')
async def public_create_resource(project_suffix: str, payload: ProjectResourceInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await create_resource(_public_project_id(project_suffix), payload, user, db)


@public_router.get('/c{project_suffix}/milestones')
async def public_list_milestones(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    return await list_milestones(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.post('/c{project_suffix}/milestones')
async def public_create_milestone(project_suffix: str, payload: MilestoneInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await create_milestone(_public_project_id(project_suffix), payload, user, db)


@public_router.patch('/c{project_suffix}/milestones/{milestone_id}')
async def public_update_milestone(project_suffix: str, milestone_id: str, payload: UpdateMilestoneInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await update_milestone(_public_project_id(project_suffix), milestone_id, payload, workspaceId, user, db)


@public_router.delete('/c{project_suffix}/milestones/{milestone_id}')
async def public_remove_milestone(project_suffix: str, milestone_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await remove_milestone(_public_project_id(project_suffix), milestone_id, workspaceId, user, db)


@public_router.get('/c{project_suffix}/sub-project-labels')
async def public_list_sub_project_labels(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, list[dict[str, Any]]]:
    return await list_sub_project_labels(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.post('/c{project_suffix}/sub-project-labels')
async def public_create_sub_project_label(project_suffix: str, payload: SubProjectLabelInput, user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await create_sub_project_label(_public_project_id(project_suffix), payload, user, db)


@public_router.patch('/c{project_suffix}/sub-project-labels/{label_id}')
async def public_update_sub_project_label(project_suffix: str, label_id: str, payload: UpdateSubProjectLabelInput, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await update_sub_project_label(_public_project_id(project_suffix), label_id, payload, workspaceId, user, db)


@public_router.delete('/c{project_suffix}/sub-project-labels/{label_id}')
async def public_remove_sub_project_label(project_suffix: str, label_id: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, dict[str, Any]]:
    return await remove_sub_project_label(_public_project_id(project_suffix), label_id, workspaceId, user, db)


@public_router.post('/c{project_suffix}/favorite')
async def public_favorite(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    return await favorite(_public_project_id(project_suffix), workspaceId, user, db)


@public_router.delete('/c{project_suffix}/favorite')
async def public_unfavorite(project_suffix: str, workspaceId: str = Query(min_length=1), user: Any = Depends(current_user), db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    return await unfavorite(_public_project_id(project_suffix), workspaceId, user, db)
