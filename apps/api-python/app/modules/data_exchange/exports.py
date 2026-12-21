import json
import re
from datetime import UTC
from io import BytesIO
from typing import Any
from zipfile import ZIP_DEFLATED, ZipFile
from zoneinfo import ZoneInfo

from ...core.csv_export import csv_bytes
from ...core.errors import ApiError
from ...core.xlsx_export import xlsx_bytes
from ..access.projects import workspace_access
from ..work_items.document_repository import document_team_access
from ..work_items.issue_search import issue_scope
from ..work_items.issue_secrets.blocks import redact_description
from ..work_items.issue_secrets.session import secret_unlocked
from .queries import (
    EXPORT_DOCUMENTS_SELECT_ATTACHMENTS,
    EXPORT_DOCUMENTS_SELECT_DOCUMENTS,
    export_issues_select_projects_sql,
)

VIETNAM = ZoneInfo("Asia/Ho_Chi_Minh")


async def export_issues(db, user, payload):
    await workspace_access(db, payload.workspaceId, user["id"])
    scope, params = issue_scope(
        payload.workspaceId, user["id"], payload.query.options()
    )
    rows = (
        (
            await db.execute(
                export_issues_select_projects_sql(scope),
                params,
            )
        )
        .mappings()
        .all()
    )
    if len(rows) > 10000:
        raise ApiError(
            400, "Narrow the filters to at most 10000 issues.", "Bad Request"
        )
    # Secret blocks in descriptions follow the same account unlock window as the issue screen,
    # so an export never hands out a secret the exporting account cannot see on screen.
    # VI: Khối bí mật trong mô tả theo cùng phiên mở khóa theo tài khoản như màn hình issue, nên
    # VI: bản xuất không bao giờ lộ bí mật mà tài khoản xuất không thấy được trên màn hình.
    unlocked = await secret_unlocked(db, user["id"])
    rows = [
        {**dict(row), "description": redact_description(row["description"], unlocked)}
        for row in rows
    ]
    if payload.format == "xlsx":
        return _issues_workbook(rows)
    columns = [
        "externalId",
        "identifier",
        "title",
        "description",
        "issueType",
        "priority",
        "severity",
        "statusId",
        "status",
        "teamId",
        "projectId",
        "assigneeId",
        "startDate",
        "targetDate",
        "dueDate",
        "createdAt",
        "updatedAt",
    ]
    fields = [
        "id",
        "identifier",
        "title",
        "description",
        "issue_type",
        "priority",
        "severity",
        "status_id",
        "status_name",
        "team_id",
        "project_id",
        "assignee_id",
        "start_date",
        "target_date",
        "due_date",
        "created_at",
        "updated_at",
    ]
    return csv_bytes(
        columns,
        [
            [
                row[field].isoformat()
                if hasattr(row[field], "isoformat")
                else row[field]
                for field in fields
            ]
            for row in rows
        ],
    )


def _day(value):
    """Planning dates are stored as midnight, so only the day is shown. VI: Ngày kế hoạch lưu nửa đêm nên chỉ hiện ngày."""
    return value and value.date().isoformat()


def _local(value):
    """Timestamps are stored in UTC and shown in Vietnam time. VI: Mốc thời gian lưu UTC, hiện theo giờ Việt Nam."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(VIETNAM).strftime("%Y-%m-%d %H:%M")


def _issues_workbook(rows):
    """Readable workbook of the matching issues: names instead of IDs, one row per issue.
    VI: Workbook dễ đọc của các công việc khớp bộ lọc: tên thay cho ID, mỗi công việc một dòng."""
    return xlsx_bytes(
        "Issues",
        [
            "ID",
            "Title",
            "Type",
            "Status",
            "Priority",
            "Severity",
            "Labels",
            "Sub projects",
            "Milestone",
            "Project",
            "Team",
            "Assignee",
            "Start",
            "End",
            "Due date",
            "Est. effort",
            "Act. effort",
            "Created",
            "Updated",
        ],
        [
            [
                row["identifier"],
                row["title"],
                row["issue_type"],
                row["status_name"],
                row["priority"],
                row["severity"],
                row["label_names"],
                row["sub_project_names"],
                row["milestone_title"],
                row["project_name"],
                row["team_name"],
                row["assignee_name"],
                _day(row["start_date"]),
                _day(row["target_date"]),
                _day(row["due_date"]),
                row["estimated_effort"],
                row["actual_effort"],
                _local(row["created_at"]),
                _local(row["updated_at"]),
            ]
            for row in rows
        ],
    )


async def export_documents(db, user, payload, storage):
    await workspace_access(db, payload.workspaceId, user["id"])
    identifiers = list(dict.fromkeys(payload.documentIds))
    documents = (
        (
            await db.execute(
                EXPORT_DOCUMENTS_SELECT_DOCUMENTS,
                {"workspace": payload.workspaceId, "ids": identifiers},
            )
        )
        .mappings()
        .all()
    )
    if len(documents) != len(identifiers):
        raise ApiError(404, "One or more documents are unavailable.", "Not Found")
    for document in documents:
        await document_team_access(db, payload.workspaceId, document["team_id"], user["id"])
    attachments = []
    if payload.includeAttachments:
        attachments = (
            (
                await db.execute(
                    EXPORT_DOCUMENTS_SELECT_ATTACHMENTS,
                    {"workspace": payload.workspaceId, "ids": identifiers},
                )
            )
            .mappings()
            .all()
        )
    size = sum(len((row["content"] or "").encode("utf8")) for row in documents) + sum(
        row["size"] for row in attachments
    )
    if len(attachments) > 200 or size > 25 * 1024 * 1024:
        raise ApiError(
            400, "Export at most 200 attachments and 25 MB uncompressed.", "Bad Request"
        )
    output = BytesIO()
    manifest: dict[str, Any] = {
        "documents": [],
        "attachments": [],
        "attachmentLinks": "Original authenticated links are preserved; packaged files are indexed by attachment ID. External source URLs are never fetched.",
    }
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        for row in documents:
            # Paths use server IDs, never document titles or user-supplied filenames.
            path = f"documents/{row['id']}.md"
            archive.writestr(path, row["content"] or "")
            manifest["documents"].append(
                {
                    "id": row["id"],
                    "title": row["title"],
                    "path": path,
                    "sourceType": row["source_type"],
                    "sourceUrl": row["source_url"],
                }
            )
        for row in attachments:
            suffix = re.search(r"\.[A-Za-z0-9]{1,10}$", row["filename"])
            path = f"attachments/{row['id']}{suffix[0] if suffix else ''}"
            body = await storage.get(row["object_key"], maximum_bytes=row["size"])
            if len(body) != row["size"]:
                raise ApiError(
                    409, "An attachment changed. Retry the export.", "Conflict"
                )
            archive.writestr(path, body)
            manifest["attachments"].append(
                {
                    "id": row["id"],
                    "documentId": row["entity_id"],
                    "filename": row["filename"],
                    "path": path,
                }
            )
        archive.writestr(
            "manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2)
        )
    return output.getvalue()
